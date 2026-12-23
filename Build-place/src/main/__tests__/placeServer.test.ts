// Testes de integração HTTP/SSE do PlaceServer (F8.2).
// Sobe o servidor real em 127.0.0.1:0 (porta efêmera) com banco temporário,
// PlaceDomainService, PlaceAuthService e DailyHistoryManager reais.
// Usa o fetch nativo do Node (sem supertest), seguindo o padrão de obsServer.test.ts.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type {
  ApiError,
  Booking,
  PairingResponse,
  PlaceAvailability
} from '../../shared/place'
import { BookingEngine } from '../bookingEngine'
import { DailyHistoryManager } from '../dailyHistory'
import { GamerXpDatabase } from '../db'
import { PlaceDomainService } from '../domainService'
import { PlaceAuthService } from '../placeAuth'
import { MAX_JSON_BODY_BYTES, PlaceServer, type PlaceHealthResponse, type PlaceSnapshotResponse } from '../placeServer'
import { SubscriberService } from '../subscriberService'
import { TimerEngine } from '../timerEngine'

const HOUR = 60 * 60 * 1000

let tmpDir: string
let db: GamerXpDatabase | null
let server: PlaceServer | null
let domain: PlaceDomainService
let auth: PlaceAuthService
let dailyHistory: DailyHistoryManager
let nowValue: number
let port: number
const openSseClients: SseClient[] = []

function clock(): number {
  return nowValue
}

interface ApiResult<T = unknown> {
  status: number
  headers: Headers
  body: T
}

async function api<T = unknown>(
  requestPath: string,
  options: {
    method?: string
    token?: string
    body?: unknown
    headers?: Record<string, string>
  } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { ...options.headers }
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  let bodyText: string | undefined
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    bodyText = JSON.stringify(options.body)
  }

  const response = await fetch(`http://127.0.0.1:${port}${requestPath}`, {
    method: options.method ?? 'GET',
    headers,
    ...(bodyText !== undefined ? { body: bodyText } : {})
  })
  const text = await response.text()
  let parsed: unknown = text
  try {
    parsed = text.length > 0 ? JSON.parse(text) : null
  } catch {
    // Resposta em texto puro: mantém o corpo original.
  }
  return { status: response.status, headers: response.headers, body: parsed as T }
}

async function pairDevice(deviceName = 'iPhone do gestor'): Promise<PairingResponse> {
  const session = auth.createPairingSession()
  const response = await api<PairingResponse>('/api/v1/pair', {
    method: 'POST',
    body: { code: session.code, deviceName }
  })
  expect(response.status).toBe(200)
  return response.body
}

// ---------------------------------------------------------------------------
// Cliente SSE mínimo sobre fetch streaming
// ---------------------------------------------------------------------------

interface SseFrame {
  event: string | null
  data: string | null
  comment: string | null
}

interface SseClient {
  next: (timeoutMs?: number) => Promise<SseFrame>
  waitFor: (predicate: (frame: SseFrame) => boolean, timeoutMs?: number) => Promise<SseFrame>
  close: () => void
  waitForClose: (timeoutMs?: number) => Promise<void>
}

function parseSseFrame(raw: string): SseFrame | null {
  let event: string | null = null
  let comment: string | null = null
  const dataLines: string[] = []
  for (const line of raw.split('\n')) {
    if (line.startsWith(':')) {
      comment = line.slice(1).trim()
    } else if (line.startsWith('event:')) {
      event = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
    }
  }
  if (event === null && comment === null && dataLines.length === 0) return null
  return { event, data: dataLines.length > 0 ? dataLines.join('\n') : null, comment }
}

async function connectSse(token: string): Promise<SseClient> {
  const controller = new AbortController()
  const response = await fetch(`http://127.0.0.1:${port}/api/v1/events`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
    signal: controller.signal
  })
  if (response.status !== 200 || !response.body) {
    throw new Error(`SSE status inesperado: ${response.status}`)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const queue: SseFrame[] = []
  const waiters: Array<{
    resolve: (frame: SseFrame) => void
    reject: (error: Error) => void
    timer: ReturnType<typeof setTimeout>
  }> = []
  const closeWaiters: Array<() => void> = []
  let buffer = ''
  let closed = false

  const pushFrame = (frame: SseFrame): void => {
    const waiter = waiters.shift()
    if (waiter) {
      clearTimeout(waiter.timer)
      waiter.resolve(frame)
      return
    }
    queue.push(frame)
  }

  const markClosed = (): void => {
    if (closed) return
    closed = true
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('Conexão SSE encerrada'))
    }
    for (const notify of closeWaiters.splice(0)) notify()
  }

  const readLoop = async (): Promise<void> => {
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let separator = buffer.indexOf('\n\n')
        while (separator !== -1) {
          const raw = buffer.slice(0, separator)
          buffer = buffer.slice(separator + 2)
          const frame = parseSseFrame(raw)
          if (frame) pushFrame(frame)
          separator = buffer.indexOf('\n\n')
        }
      }
    } catch {
      // abort/erro de rede: encerra normalmente
    } finally {
      markClosed()
    }
  }
  void readLoop()

  const client: SseClient = {
    next(timeoutMs = 2000) {
      const queued = queue.shift()
      if (queued) return Promise.resolve(queued)
      if (closed) return Promise.reject(new Error('Conexão SSE encerrada'))
      return new Promise<SseFrame>((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.findIndex((item) => item.timer === timer)
          if (index !== -1) waiters.splice(index, 1)
          reject(new Error(`Timeout aguardando frame SSE (${timeoutMs} ms)`))
        }, timeoutMs)
        waiters.push({ resolve, reject, timer })
      })
    },
    async waitFor(predicate, timeoutMs = 3000) {
      const deadline = Date.now() + timeoutMs
      while (true) {
        const remaining = deadline - Date.now()
        if (remaining <= 0) throw new Error('Timeout aguardando evento SSE')
        const frame = await client.next(remaining)
        if (predicate(frame)) return frame
      }
    },
    close() {
      controller.abort()
      try {
        void reader.cancel().catch(() => undefined)
      } catch {
        // Stream já encerrado.
      }
    },
    waitForClose(timeoutMs = 2000) {
      if (closed) return Promise.resolve()
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Timeout aguardando fechamento SSE')),
          timeoutMs
        )
        closeWaiters.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }

  openSseClients.push(client)
  return client
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-place-server-'))
  nowValue = new Date(2026, 0, 15, 14, 0, 0, 0).getTime()
  db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
  db.createStation({ name: 'PC-01', category: 'pc' })

  const bookings = new BookingEngine({ db, now: clock })
  const timer = new TimerEngine({
    db,
    bookings,
    now: clock,
    tickIntervalMs: HOUR,
    onSessionsTick: () => undefined,
    onAlertsChange: () => undefined
  })
  const subscribers = new SubscriberService({ db, bookings, now: clock })
  domain = new PlaceDomainService({ db, timer, bookings, subscribers, now: clock })
  dailyHistory = new DailyHistoryManager({
    baseDir: path.join(tmpDir, 'history-daily'),
    db,
    now: clock
  })
  auth = new PlaceAuthService({ db, now: clock })
  server = new PlaceServer({
    domain,
    auth,
    dailyHistory,
    heartbeatIntervalMs: 50,
    now: clock
  })

  const status = await server.start(0, '127.0.0.1')
  expect(status.running).toBe(true)
  expect(status.host).toBe('127.0.0.1')
  port = status.port
})

afterEach(async () => {
  for (const client of openSseClients.splice(0)) client.close()
  if (server) {
    await server.stop()
    server = null
  }
  if (db) {
    db.close()
    db = null
  }
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// Testes
// ---------------------------------------------------------------------------

describe('PlaceServer', () => {
  it('GET /api/v1/health responde 200 público com PlaceHealth', async () => {
    const response = await api<PlaceHealthResponse>('/api/v1/health')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.body).toMatchObject({
      ok: true,
      placeId: auth.getConfig().placeId,
      placeName: auth.getConfig().name,
      version: auth.getConfig().appVersion,
      timestamp: nowValue
    })
    expect(response.body.uptimeMs).toBeGreaterThanOrEqual(0)
  })

  it('GET /api/v1/snapshot sem token responde 401 ApiError padronizado', async () => {
    const response = await api<ApiError>('/api/v1/snapshot')
    expect(response.status).toBe(401)
    expect(response.body.error.code).toBe('unauthorized')
    expect(response.body.error.requestId).toMatch(/^req_/)
    expect(response.headers.get('x-request-id')).toBe(response.body.error.requestId)

    const invalid = await api<ApiError>('/api/v1/snapshot', { token: 'token-invalido' })
    expect(invalid.status).toBe(401)
  })

  it('POST /api/v1/pair entrega Bearer e GET /api/v1/snapshot devolve dados reais', async () => {
    const pairing = await pairDevice('Pixel do gestor')
    expect(pairing.token).toMatch(/^[0-9a-f]{64}$/)
    expect(pairing.scopes).toEqual(['read'])
    expect(pairing.placeId).toBe(auth.getConfig().placeId)

    const response = await api<PlaceSnapshotResponse>('/api/v1/snapshot', {
      token: pairing.token
    })
    expect(response.status).toBe(200)
    expect(response.body.place.placeId).toBe(auth.getConfig().placeId)
    expect(response.body.serverTime).toBe(nowValue)
    expect(response.body.stations.map((station) => station.name)).toContain('PC-01')
    expect(response.body.sessions).toEqual([])
    expect(response.body.bookings).toEqual([])
    expect(response.body.subscribersToday).toEqual([])
    expect(response.body.dailyHistoryFiles).toEqual([])
    expect(response.body.health.dbOk).toBe(true)
  })

  it('cria, lista e cancela reserva via REST', async () => {
    const pairing = await pairDevice()
    const station = db!.listStations()[0]

    const created = await api<Booking>('/api/v1/bookings', {
      method: 'POST',
      token: pairing.token,
      body: {
        customerName: 'Cliente HTTP',
        startsAt: nowValue + HOUR,
        endsAt: nowValue + 2 * HOUR,
        mode: 'specific_stations',
        stationIds: [station.id]
      }
    })
    expect(created.status).toBe(201)
    expect(created.body.id).toBeTruthy()
    expect(created.body.status).toBe('scheduled')

    const listed = await api<Booking[]>('/api/v1/bookings', { token: pairing.token })
    expect(listed.status).toBe(200)
    expect(listed.body.map((booking) => booking.id)).toContain(created.body.id)

    const canceled = await api<Booking>(`/api/v1/bookings/${created.body.id}/cancel`, {
      method: 'POST',
      token: pairing.token,
      body: { reason: 'Teste HTTP' }
    })
    expect(canceled.status).toBe(200)
    expect(canceled.body.status).toBe('canceled')

    // Reserva cancelada não pode ser cancelada de novo (409).
    const again = await api<ApiError>(`/api/v1/bookings/${created.body.id}/cancel`, {
      method: 'POST',
      token: pairing.token
    })
    expect(again.status).toBe(409)
    expect(again.body.error.code).toBe('conflict')
  })

  it('GET /api/v1/availability responde PlaceAvailability do pool de PCs', async () => {
    const pairing = await pairDevice()
    const from = nowValue
    const to = nowValue + HOUR

    const response = await api<PlaceAvailability>(
      `/api/v1/availability?category=pc&from=${from}&to=${to}`,
      { token: pairing.token }
    )
    expect(response.status).toBe(200)
    expect(response.body.mode).toBe('category_pool')
    expect(response.body.pool?.category).toBe('pc')
    expect(response.body.pool?.total).toBe(
      db!.listStations().filter((station) => station.category === 'pc').length
    )
    expect(response.body.from).toBe(from)
    expect(response.body.to).toBe(to)

    // O snapshot também aceita os mesmos parâmetros e anexa availability.
    const snapshot = await api<PlaceSnapshotResponse>('/api/v1/snapshot?category=pc', {
      token: pairing.token
    })
    expect(snapshot.status).toBe(200)
    expect(snapshot.body.availability?.mode).toBe('category_pool')
  })

  it('GET /api/v1/events envia snapshot inicial, heartbeat e broadcast de mutações', async () => {
    const pairing = await pairDevice()
    const client = await connectSse(pairing.token)

    const initial = await client.next()
    expect(initial.event).toBe('snapshot')
    const initialSnapshot = JSON.parse(initial.data ?? '{}') as PlaceSnapshotResponse
    expect(initialSnapshot.place.placeId).toBe(auth.getConfig().placeId)

    // Heartbeat configurado para 50 ms no teste.
    const ping = await client.waitFor((frame) => frame.comment === 'ping', 2000)
    expect(ping.comment).toBe('ping')

    const station = db!.listStations()[0]
    const booking = domain.createBooking({
      customerName: 'Cliente SSE',
      startsAt: nowValue + HOUR,
      endsAt: nowValue + 2 * HOUR,
      mode: 'specific_stations',
      stationIds: [station.id]
    })

    const frame = await client.waitFor((item) => item.event === 'bookings', 3000)
    const payload = JSON.parse(frame.data ?? '[]') as Booking[]
    expect(payload.map((item) => item.id)).toContain(booking.id)
  })

  it('stop() encerra conexões SSE ativas e libera o servidor', async () => {
    const pairing = await pairDevice()
    const client = await connectSse(pairing.token)
    const initial = await client.next()
    expect(initial.event).toBe('snapshot')
    expect(server!.getStatus().clientsCount).toBe(1)

    await server!.stop()
    await client.waitForClose()

    expect(server!.getStatus().running).toBe(false)
    expect(server!.getStatus().clientsCount).toBe(0)
    expect(server!.getAddress()).toBeNull()

    // stop() é idempotente.
    await server!.stop()
  })

  it('revogação do dispositivo invalida o Bearer na próxima chamada', async () => {
    const pairing = await pairDevice()
    const before = await api('/api/v1/snapshot', { token: pairing.token })
    expect(before.status).toBe(200)

    expect(auth.revokeDevice(pairing.tokenId)).toBe(true)

    const after = await api<ApiError>('/api/v1/snapshot', { token: pairing.token })
    expect(after.status).toBe(401)
    expect(after.body.error.code).toBe('unauthorized')
  })

  it('rejeita token em query string com 400 invalid_payload', async () => {
    const pairing = await pairDevice()
    const response = await api<ApiError>(`/api/v1/events?token=${pairing.token}`, {
      token: pairing.token
    })
    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('invalid_payload')
  })

  it('lista e lê CSVs diários via REST com validação de dateKey', async () => {
    const pairing = await pairDevice()
    const dateKey = '2026-01-15'
    dailyHistory.generateDailyCsv(dateKey)

    const list = await api<unknown[]>('/api/v1/history/daily', { token: pairing.token })
    expect(list.status).toBe(200)
    expect(list.body).toHaveLength(1)

    const detail = await api<{ summary: { dateKey: string } }>(
      `/api/v1/history/daily/${dateKey}`,
      { token: pairing.token }
    )
    expect(detail.status).toBe(200)
    expect(detail.body.summary.dateKey).toBe(dateKey)

    const invalid = await api<ApiError>('/api/v1/history/daily/2026-13-99', {
      token: pairing.token
    })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error.code).toBe('invalid_payload')

    const missing = await api<ApiError>('/api/v1/history/daily/2026-01-14', {
      token: pairing.token
    })
    expect(missing.status).toBe(404)
    expect(missing.body.error.code).toBe('not_found')
  })

  it('rejeita corpo JSON acima de 256 KB com 413', async () => {
    const response = await api<ApiError>('/api/v1/pair', {
      method: 'POST',
      body: { code: '000000', deviceName: 'x'.repeat(MAX_JSON_BODY_BYTES + 1) }
    })
    expect(response.status).toBe(413)
    expect(response.body.error.code).toBe('invalid_payload')
  })

  it('responde preflight OPTIONS com CORS restrito ao app mobile', async () => {
    const mobile = await api('/api/v1/snapshot', {
      method: 'OPTIONS',
      headers: {
        Origin: 'capacitor://localhost',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization'
      }
    })
    expect(mobile.status).toBe(204)
    expect(mobile.headers.get('access-control-allow-origin')).toBe('capacitor://localhost')
    expect(mobile.headers.get('access-control-allow-methods')).toContain('GET')
    expect(mobile.headers.get('access-control-allow-headers')).toContain('Authorization')

    const unknown = await api('/api/v1/snapshot', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' }
    })
    expect(unknown.status).toBe(204)
    expect(unknown.headers.get('access-control-allow-origin')).toBeNull()
  })
})
