// Rotas /telemetry e /logs e a instrumentação do PlaceServer.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ApiError,
  PairingResponse,
  PlaceLogsResponse,
  PlaceTelemetry
} from '../../shared/place'
import { BookingEngine } from '../bookingEngine'
import { GamerXpDatabase } from '../db'
import { PlaceDomainService } from '../domainService'
import { Logger } from '../logger'
import { PlaceAuthService } from '../placeAuth'
import { PlaceServer } from '../placeServer'
import { SubscriberService } from '../subscriberService'
import { TelemetrySampler } from '../telemetry'
import { TimerEngine } from '../timerEngine'

const silent = { warn: vi.fn(), error: vi.fn() }

let tmpDir: string
let db: GamerXpDatabase
let domain: PlaceDomainService
let auth: PlaceAuthService
let logger: Logger
let server: PlaceServer
let port: number

async function startServer(instrumented: boolean): Promise<void> {
  server = new PlaceServer({
    domain,
    auth,
    ...(instrumented
      ? { logger, telemetry: new TelemetrySampler({ diskPath: tmpDir }) }
      : {})
  })
  const status = await server.start(0, '127.0.0.1')
  port = status.port
}

async function api<T>(
  route: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: T; text: string }> {
  const response = await fetch(`http://127.0.0.1:${port}/api/v1${route}`, {
    method: options.method ?? 'GET',
    headers: options.token ? { Authorization: `Bearer ${options.token}` } : {},
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  })
  const text = await response.text()
  return { status: response.status, body: JSON.parse(text) as T, text }
}

async function pair(): Promise<{ token: string; code: string }> {
  const { code } = auth.createPairingSession()
  const response = await api<PairingResponse>('/pair', {
    method: 'POST',
    body: { code, deviceName: 'Celular da Fulana' }
  })
  expect(response.status).toBe(200)
  return { token: response.body.token, code }
}

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gxp-tel-'))
  db = await GamerXpDatabase.open({
    dbPath: path.join(tmpDir, 'gamerxp.sqlite'),
    backupPath: path.join(tmpDir, 'backup.json')
  })
  const bookings = new BookingEngine({ db })
  const subscribers = new SubscriberService({ db, bookings })
  const timer = new TimerEngine({
    db,
    bookings,
    onSessionsTick: () => {},
    onAlertsChange: () => {}
  })
  domain = new PlaceDomainService({ db, timer, bookings, subscribers })
  auth = new PlaceAuthService({ db, appVersion: '9.9.9' })
  logger = new Logger({ dir: path.join(tmpDir, 'logs'), console: silent })
})

afterEach(async () => {
  await server.stop()
  await logger.flush()
  db.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('PlaceServer: telemetria e log', () => {
  it('responde 404 quando logger/telemetria não são injetados', async () => {
    await startServer(false)
    const { token } = await pair()
    for (const route of ['/telemetry', '/logs']) {
      const response = await api<ApiError>(route, { token })
      expect(response.status).toBe(404)
      expect(response.body.error.code).toBe('not_found')
    }
  })

  it('exige Bearer e só aceita GET', async () => {
    await startServer(true)
    const { token } = await pair()
    for (const route of ['/telemetry', '/logs']) {
      expect((await api(route)).status).toBe(401)
      expect((await api(route, { token: 'errado' })).status).toBe(401)
      expect((await api(route, { token, method: 'POST' })).status).toBe(405)
    }
  })

  it('devolve a telemetria com app, servidor e histórico', async () => {
    await startServer(true)
    const { token } = await pair()
    const response = await api<PlaceTelemetry>('/telemetry', { token })
    expect(response.status).toBe(200)
    expect(response.body.app).toMatchObject({ version: '9.9.9', dbOk: true })
    expect(response.body.server).toEqual({
      connectedClients: 0,
      requestsTotal: 2,
      errorsTotal: 0
    })
    expect(response.body.history.length).toBeGreaterThan(0)
    expect(response.body.memory.totalBytes).toBeGreaterThan(0)
    expect(response.body).not.toHaveProperty('process')
  })

  it('dbOk vira false quando a consulta ao banco falha', async () => {
    await startServer(true)
    const { token } = await pair()
    vi.spyOn(domain, 'listStations').mockImplementation(() => {
      throw new Error('banco fechado')
    })
    const response = await api<PlaceTelemetry>('/telemetry', { token })
    expect(response.body.app.dbOk).toBe(false)
  })

  it('filtra o log e valida level/limit/since', async () => {
    await startServer(true)
    const { token } = await pair()
    logger.warn('app', 'aviso')
    const all = await api<PlaceLogsResponse>('/logs', { token })
    expect(all.status).toBe(200)
    expect(all.body.entries[0].message).toBe('aviso')
    expect(all.body.lastId).toBe(all.body.entries[0].id)

    const warnings = await api<PlaceLogsResponse>('/logs?level=warn&limit=1', { token })
    expect(warnings.body.entries).toHaveLength(1)
    const fresh = await api<PlaceLogsResponse>(`/logs?since=${all.body.lastId}`, { token })
    expect(fresh.body).toEqual({ entries: [], lastId: all.body.lastId })

    for (const query of ['level=x', 'limit=0', 'limit=501', 'limit=1.5', 'since=-1', 'since=a']) {
      const response = await api<ApiError>(`/logs?${query}`, { token })
      expect(response.status, query).toBe(400)
      expect(response.body.error.code).toBe('invalid_payload')
    }
  })

  it('registra pareamento, recusa, 401 e 500 sem vazar token, código ou nome', async () => {
    await startServer(true)
    const { token, code } = await pair()
    await api('/pair', { method: 'POST', body: { code: '000000x', deviceName: 'Outro' } })
    await api('/snapshot', { token: 'errado' })
    await api('/snapshot', { token })
    vi.spyOn(domain, 'listSubscribers').mockImplementation(() => {
      throw new Error('explodiu feio')
    })
    const failure = await api<ApiError>('/subscribers', { token })
    expect(failure.status).toBe(500)
    expect(failure.text).not.toContain('explodiu')

    const logs = await api<PlaceLogsResponse>('/logs', { token })
    const messages = logs.body.entries.map((entry) => entry.message)
    expect(messages).toEqual(
      expect.arrayContaining([
        'Servidor Place iniciado',
        'Dispositivo pareado',
        'Pareamento recusado',
        'Requisição não autorizada',
        'Erro interno na API'
      ])
    )
    expect(logs.text).not.toContain('explodiu')
    expect(logs.body.entries.some((entry) => entry.data?.route === '/snapshot')).toBe(true)
    expect(logs.body.entries.filter((entry) => entry.data?.route === '/snapshot')).toHaveLength(1)

    await server.stop()
    await logger.flush()
    const file = fs.readFileSync(path.join(tmpDir, 'logs', 'place.log'), 'utf8')
    expect(file).toContain('explodiu feio')
    for (const secret of [token, code, 'Fulana', 'errado']) {
      expect(file).not.toContain(secret)
      expect(logs.text).not.toContain(secret)
    }
  })

  it('registra SSE e porta em uso', async () => {
    await startServer(true)
    const { token } = await pair()
    const controller = new AbortController()
    const stream = await fetch(`http://127.0.0.1:${port}/api/v1/events`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal
    })
    expect(stream.status).toBe(200)
    await stream.body!.getReader().read()
    controller.abort()
    await vi.waitFor(() => {
      expect(logger.entries().map((entry) => entry.message)).toContain('Stream desconectado')
    })
    expect(logger.entries().map((entry) => entry.message)).toContain('Stream conectado')

    const second = new PlaceServer({ domain, auth, logger })
    await second.start(port, '127.0.0.1')
    expect(logger.entries({ level: 'error' })[0]).toMatchObject({
      message: 'Porta já está em uso',
      data: { port, errno: 'EADDRINUSE' }
    })
  })
})
