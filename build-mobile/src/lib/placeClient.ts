// Cliente HTTP REST + SSE do micro-servidor Place (/api/v1/*).
//
// Regras do contrato (DOCUMENTACAO_ATUALIZACAO_V2.md, Seções 2.3 e 3):
// - Token SEMPRE no header Authorization: Bearer <token> (nunca em query string).
// - SSE via fetch streaming, pois EventSource nativo não envia headers.
// - Somente leitura na v0.2.0; as mutações existem para a v1.1 (allowRemoteWrites).
import type {
  ApiError,
  ApiErrorCode,
  AvailabilityQuery,
  Booking,
  CheckInBookingInput,
  ClientSession,
  CreateBookingInput,
  DailyCsvFileDetail,
  DailyCsvFileSummary,
  EnableSubscriberDailyTimeInput,
  EnableSubscriberDailyTimeResult,
  ListBookingsFilter,
  PairingResponse,
  ParsedPairing,
  PlaceAvailability,
  PlaceEventName,
  PlaceHealthResponse,
  PlaceLogLevel,
  PlaceLogsResponse,
  PlaceSnapshotResponse,
  PlaceTelemetry,
  SavedPlace,
  SubscriberWithTodayUsage
} from '../types/place'
import { appLog } from './appLog'

export const PLACE_API_PREFIX = '/api/v1'
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000
export const SSE_INITIAL_BACKOFF_MS = 1_000
export const SSE_MAX_BACKOFF_MS = 30_000

// ---------------------------------------------------------------------------
// Erros
// ---------------------------------------------------------------------------

// Códigos do servidor (ApiErrorCode) + falhas locais de transporte.
export type PlaceClientErrorCode = ApiErrorCode | 'network_error' | 'timeout' | 'invalid_response'

export class PlaceApiError extends Error {
  readonly code: PlaceClientErrorCode
  readonly status: number | null
  readonly requestId: string | null
  readonly details: Record<string, unknown> | undefined

  constructor(
    code: PlaceClientErrorCode,
    message: string,
    options: {
      status?: number | null
      requestId?: string | null
      details?: Record<string, unknown>
      cause?: unknown
    } = {}
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'PlaceApiError'
    this.code = code
    this.status = options.status ?? null
    this.requestId = options.requestId ?? null
    this.details = options.details
  }
}

// 401: o token foi revogado/expirou; a UI deve limpar o SavedPlace e pedir novo pareamento.
export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof PlaceApiError && error.code === 'unauthorized'
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

// Aceita '100.84.12.7:4646', 'http://host:porta' ou URL com path; remove barra final.
export function normalizeBaseUrl(raw: string): string {
  let value = raw.trim()
  if (value === '') {
    throw new PlaceApiError('invalid_payload', 'Informe o endereço do Place.')
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `http://${value}`

  let url: URL
  try {
    url = new URL(value)
  } catch (error) {
    throw new PlaceApiError('invalid_payload', `Endereço inválido: ${raw}`, { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PlaceApiError('invalid_payload', `Protocolo não suportado: ${url.protocol}`)
  }
  url.hash = ''
  url.search = ''
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.origin}${path}`
}

// Código de pareamento canônico: maiúsculo, sem espaços, formato XXXX-XXXX.
export function normalizePairingCode(raw: string): string {
  const compact = raw.trim().toUpperCase().replace(/\s+/g, '')
  if (compact === '') return ''
  const clean = compact.replace(/[^A-Z0-9-]/g, '')
  const withoutDash = clean.replace(/-/g, '')
  if (withoutDash.length === 8) return `${withoutDash.slice(0, 4)}-${withoutDash.slice(4)}`
  return clean
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function asApiError(value: unknown): ApiError | null {
  if (typeof value !== 'object' || value === null) return null
  const error = (value as Record<string, unknown>).error
  if (typeof error !== 'object' || error === null) return null
  const record = error as Record<string, unknown>
  if (typeof record.code !== 'string' || typeof record.message !== 'string') return null
  return value as ApiError
}

export type QueryValue = string | number | boolean | undefined | null | string[]

// Configuração comum a todas as requisições.
export interface RequestConfig {
  timeoutMs?: number
  signal?: AbortSignal
}

// SavedPlace ou apenas endpoint+token (útil antes de persistir o pareamento).
export type PlaceRef = Pick<SavedPlace, 'baseUrl' | 'token'>

interface RequestOptions extends RequestConfig {
  method?: 'GET' | 'POST'
  token?: string
  body?: unknown
  query?: Record<string, QueryValue>
  headers?: Record<string, string>
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const url = new URL(`${normalizeBaseUrl(baseUrl)}${PLACE_API_PREFIX}${path}`)
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value === undefined || value === null) continue
    url.searchParams.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  const controller = new AbortController()
  let timedOut = false
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true
          controller.abort()
        }, timeoutMs)
      : null
  const onExternalAbort = (): void => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  try {
    let response: Response
    try {
      response = await fetch(url.toString(), {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
        signal: controller.signal
      })
    } catch (error) {
      if (timedOut) {
        throw new PlaceApiError(
          'timeout',
          `Tempo esgotado ao falar com o Place (${timeoutMs} ms).`,
          { cause: error }
        )
      }
      if (controller.signal.aborted) {
        throw new PlaceApiError('network_error', 'Requisição cancelada.', { cause: error })
      }
      throw new PlaceApiError(
        'network_error',
        'Não foi possível conectar. Verifique se o Tailscale está ativo.',
        { cause: error }
      )
    }

    const text = await response.text().catch(() => '')
    let parsed: unknown = null
    if (text.trim() !== '') {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = null
      }
    }

    if (!response.ok) {
      const apiError = asApiError(parsed)
      throw new PlaceApiError(
        apiError?.error.code ?? 'invalid_response',
        apiError?.error.message ?? `HTTP ${response.status} ao falar com o Place.`,
        {
          status: response.status,
          requestId: apiError?.error.requestId ?? null,
          details: apiError?.error.details
        }
      )
    }

    if (parsed === null && text.trim() !== '') {
      throw new PlaceApiError('invalid_response', 'Resposta do Place não é JSON válido.', {
        status: response.status
      })
    }

    return parsed as T
  } finally {
    if (timer !== null) clearTimeout(timer)
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}

// ---------------------------------------------------------------------------
// Pareamento (QR JSON / código / URL)
// ---------------------------------------------------------------------------

export type PairingPayloadErrorReason = 'invalid_json' | 'invalid_payload' | 'expired'

export class PairingPayloadError extends Error {
  readonly reason: PairingPayloadErrorReason

  constructor(reason: PairingPayloadErrorReason, message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined)
    this.name = 'PairingPayloadError'
    this.reason = reason
  }
}

// Aceita: JSON do QR (PairingPayload), código puro 'XXXX-XXXX' ou URL
// (ex.: 'http://100.84.12.7:4646' ou '...?code=K7Q2-9F4M').
// Valida v, type e exp do QR (Seção 6.5).
export function parsePairingPayload(raw: string, now: number = Date.now()): ParsedPairing {
  const text = raw.trim()
  if (text === '') {
    throw new PairingPayloadError('invalid_payload', 'QR Code vazio.')
  }

  if (text.startsWith('{')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      throw new PairingPayloadError(
        'invalid_json',
        'QR Code não contém JSON válido.',
        error
      )
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new PairingPayloadError('invalid_payload', 'QR Code não é um objeto de pareamento.')
    }
    const record = parsed as Record<string, unknown>
    if (record.v !== 1) {
      throw new PairingPayloadError('invalid_payload', 'Versão de pareamento não suportada.')
    }
    if (record.type !== 'gamerxp-pair') {
      throw new PairingPayloadError('invalid_payload', 'QR Code não é do GamerXP.')
    }
    const code = normalizePairingCode(typeof record.code === 'string' ? record.code : '')
    if (code === '') {
      throw new PairingPayloadError('invalid_payload', 'QR Code sem código de pareamento.')
    }
    const host = typeof record.host === 'string' ? record.host.trim() : ''
    const port =
      typeof record.port === 'number' && Number.isFinite(record.port) ? record.port : 4646
    const scheme = record.scheme === 'https' ? 'https' : 'http'
    const exp =
      typeof record.exp === 'number' && Number.isFinite(record.exp) ? record.exp : null
    if (exp !== null && exp < now) {
      throw new PairingPayloadError('expired', 'Código expirado. Gere um novo no PC.')
    }
    return {
      v: 1,
      type: 'gamerxp-pair',
      placeId: stringOrNull(record.placeId),
      name: stringOrNull(record.name),
      code,
      baseUrl: host !== '' ? `${scheme}://${host}:${port}` : null,
      exp
    }
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    let url: URL
    try {
      url = new URL(text)
    } catch (error) {
      throw new PairingPayloadError('invalid_payload', `URL de pareamento inválida: ${text}`, error)
    }
    const code = normalizePairingCode(
      url.searchParams.get('code') ?? url.searchParams.get('pairingCode') ?? ''
    )
    const isHttp = url.protocol === 'http:' || url.protocol === 'https:'
    if (!isHttp && code === '') {
      throw new PairingPayloadError('invalid_payload', 'Link de pareamento sem código.')
    }
    return {
      v: 1,
      type: 'gamerxp-pair',
      placeId: stringOrNull(url.searchParams.get('placeId')),
      name: stringOrNull(url.searchParams.get('name')),
      code,
      baseUrl: isHttp ? url.origin : null,
      exp: null
    }
  }

  const code = normalizePairingCode(text)
  if (code === '') {
    throw new PairingPayloadError('invalid_payload', 'Código de pareamento inválido.')
  }
  return { v: 1, type: 'gamerxp-pair', placeId: null, name: null, code, baseUrl: null, exp: null }
}

// GET /api/v1/health (público).
export function checkHealth(
  baseUrl: string,
  options: RequestConfig = {}
): Promise<PlaceHealthResponse> {
  return requestJson<PlaceHealthResponse>(baseUrl, '/health', options)
}

// POST /api/v1/pair (público) → Bearer token de escopo read.
export function pairWithPlace(
  baseUrl: string,
  pairingCode: string,
  deviceName: string,
  options: RequestConfig = {}
): Promise<PairingResponse> {
  appLog.info('pairing', 'Pareamento iniciado')
  return requestJson<PairingResponse>(baseUrl, '/pair', {
    ...options,
    method: 'POST',
    body: { code: pairingCode.trim(), deviceName: deviceName.trim() }
  }).then(
    (response) => {
      appLog.info('pairing', 'Pareamento concluído', { placeId: response.placeId })
      return response
    },
    (error: unknown) => {
      appLog.error('pairing', 'Pareamento falhou', {
        motivo: error instanceof PlaceApiError ? error.code : 'unknown'
      })
      throw error
    }
  )
}

// Monta o SavedPlace após o pareamento (token só existe em memória até aqui).
export function createSavedPlace(input: {
  pairing: PairingResponse
  baseUrl: string
  payload?: ParsedPairing | null
  name?: string
  id?: string
  now?: number
}): SavedPlace {
  const now = input.now ?? Date.now()
  return {
    id: input.id ?? `place_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    placeId: input.pairing.placeId,
    name: input.name ?? input.payload?.name ?? input.pairing.placeId,
    baseUrl: normalizeBaseUrl(input.baseUrl),
    token: input.pairing.token,
    pairedAt: now,
    lastSyncedAt: null
  }
}

// ---------------------------------------------------------------------------
// Leitura autenticada (Bearer)
// ---------------------------------------------------------------------------

export interface SnapshotOptions extends RequestConfig {
  availability?: Partial<AvailabilityQuery>
}

// GET /api/v1/snapshot (+ availability opcional via query).
export function getSnapshot(
  place: PlaceRef,
  options: SnapshotOptions = {}
): Promise<PlaceSnapshotResponse> {
  const availability = options.availability
  return requestJson<PlaceSnapshotResponse>(place.baseUrl, '/snapshot', {
    timeoutMs: options.timeoutMs,
    signal: options.signal,
    token: place.token,
    query: availability
      ? {
          mode: availability.mode,
          category: availability.category,
          stationIds: availability.stationIds,
          from: availability.from,
          to: availability.to
        }
      : undefined
  })
}

// GET /api/v1/telemetry
export function getTelemetry(
  baseUrl: string,
  token: string,
  signal?: AbortSignal
): Promise<PlaceTelemetry> {
  return requestJson<PlaceTelemetry>(baseUrl, '/telemetry', { token, signal })
}

// GET /api/v1/logs
export function getPlaceLogs(
  baseUrl: string,
  token: string,
  query: { level?: PlaceLogLevel; limit?: number; since?: number } = {},
  signal?: AbortSignal
): Promise<PlaceLogsResponse> {
  return requestJson<PlaceLogsResponse>(baseUrl, '/logs', {
    token,
    signal,
    query: { level: query.level, limit: query.limit, since: query.since }
  })
}

// GET /api/v1/availability
export function getAvailability(
  place: PlaceRef,
  query: AvailabilityQuery,
  options: RequestConfig = {}
): Promise<PlaceAvailability> {
  return requestJson<PlaceAvailability>(place.baseUrl, '/availability', {
    ...options,
    token: place.token,
    query: {
      mode: query.mode,
      category: query.category,
      stationIds: query.stationIds,
      from: query.from,
      to: query.to
    }
  })
}

// GET /api/v1/bookings
export function listBookings(
  place: PlaceRef,
  filter: ListBookingsFilter = {},
  options: RequestConfig = {}
): Promise<Booking[]> {
  return requestJson<Booking[]>(place.baseUrl, '/bookings', {
    ...options,
    token: place.token,
    query: {
      from: filter.from,
      to: filter.to,
      status: Array.isArray(filter.status) ? filter.status : filter.status
    }
  })
}

// POST /api/v1/bookings (201)
export function createBooking(
  place: PlaceRef,
  input: CreateBookingInput,
  options: RequestConfig = {}
): Promise<Booking> {
  return requestJson<Booking>(place.baseUrl, '/bookings', {
    ...options,
    method: 'POST',
    token: place.token,
    body: input
  })
}

// POST /api/v1/bookings/:id/checkin
export function checkInBooking(
  place: PlaceRef,
  input: CheckInBookingInput,
  options: RequestConfig = {}
): Promise<ClientSession[]> {
  const { bookingId, ...body } = input
  return requestJson<ClientSession[]>(
    place.baseUrl,
    `/bookings/${encodeURIComponent(bookingId)}/checkin`,
    { ...options, method: 'POST', token: place.token, body }
  )
}

// POST /api/v1/bookings/:id/cancel
export function cancelBooking(
  place: PlaceRef,
  bookingId: string,
  reason?: string,
  options: RequestConfig = {}
): Promise<Booking> {
  return requestJson<Booking>(
    place.baseUrl,
    `/bookings/${encodeURIComponent(bookingId)}/cancel`,
    { ...options, method: 'POST', token: place.token, body: reason ? { reason } : {} }
  )
}

// POST /api/v1/bookings/:id/no-show
export function markBookingNoShow(
  place: PlaceRef,
  bookingId: string,
  reason?: string,
  options: RequestConfig = {}
): Promise<Booking> {
  return requestJson<Booking>(
    place.baseUrl,
    `/bookings/${encodeURIComponent(bookingId)}/no-show`,
    { ...options, method: 'POST', token: place.token, body: reason ? { reason } : {} }
  )
}

// GET /api/v1/subscribers
export function listSubscribers(
  place: PlaceRef,
  options: RequestConfig = {}
): Promise<SubscriberWithTodayUsage[]> {
  return requestJson<SubscriberWithTodayUsage[]>(place.baseUrl, '/subscribers', {
    ...options,
    token: place.token
  })
}

// POST /api/v1/subscribers/:id/enable
export function enableSubscriberDailyTime(
  place: PlaceRef,
  input: EnableSubscriberDailyTimeInput,
  options: RequestConfig = {}
): Promise<EnableSubscriberDailyTimeResult> {
  const { subscriberId, ...body } = input
  return requestJson<EnableSubscriberDailyTimeResult>(
    place.baseUrl,
    `/subscribers/${encodeURIComponent(subscriberId)}/enable`,
    { ...options, method: 'POST', token: place.token, body }
  )
}

// GET /api/v1/history/daily
export function listDailyHistory(
  place: PlaceRef,
  options: RequestConfig = {}
): Promise<DailyCsvFileSummary[]> {
  return requestJson<DailyCsvFileSummary[]>(place.baseUrl, '/history/daily', {
    ...options,
    token: place.token
  })
}

// GET /api/v1/history/daily/:dateKey
export function readDailyHistory(
  place: PlaceRef,
  dateKey: string,
  options: RequestConfig = {}
): Promise<DailyCsvFileDetail> {
  return requestJson<DailyCsvFileDetail>(
    place.baseUrl,
    `/history/daily/${encodeURIComponent(dateKey)}`,
    { ...options, token: place.token }
  )
}

// ---------------------------------------------------------------------------
// SSE (GET /api/v1/events) via fetch streaming
// ---------------------------------------------------------------------------

export type PlaceConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

export interface PlaceEventHandlers {
  onEvent?: (name: PlaceEventName, data: unknown, id: string | null) => void
  // Atalho conveniente: o servidor envia um snapshot completo ao abrir o stream.
  onSnapshot?: (snapshot: PlaceSnapshotResponse) => void
  onStatus?: (status: PlaceConnectionStatus) => void
  onError?: (error: unknown) => void
}

export interface PlaceEventConnection {
  readonly closed: boolean
  close(): void
}

export interface ConnectPlaceEventsOptions {
  signal?: AbortSignal
  initialBackoffMs?: number
  maxBackoffMs?: number
  // Injetável para testes (default: fetch global).
  fetchImpl?: typeof fetch
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

interface SseFrame {
  name: PlaceEventName
  data: unknown
  id: string | null
}

function parseSseFrame(raw: string): SseFrame | null {
  let name = 'message'
  let id: string | null = null
  const dataLines: string[] = []

  for (const line of raw.split('\n')) {
    if (line === '' || line.startsWith(':')) continue // comentário/heartbeat ': ping'
    const sep = line.indexOf(':')
    const field = sep === -1 ? line : line.slice(0, sep)
    const value = sep === -1 ? '' : line.slice(sep + 1).replace(/^ /, '')
    if (field === 'event') name = value
    else if (field === 'id') id = value
    else if (field === 'data') dataLines.push(value)
  }

  if (dataLines.length === 0) return null
  const rawData = dataLines.join('\n')
  let data: unknown = rawData
  try {
    data = JSON.parse(rawData)
  } catch {
    // Mantém texto puro quando o servidor não enviar JSON.
  }
  return { name: name as PlaceEventName, data, id }
}

async function readEventStream(
  body: ReadableStream<Uint8Array>,
  onFrame: (frame: SseFrame) => void
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buffer += decoder.decode(value, { stream: true })
      buffer = buffer.replace(/\r\n/g, '\n')

      let index: number
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        const raw = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        const frame = parseSseFrame(raw)
        if (frame) onFrame(frame)
      }
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // Stream já encerrado/abortado.
    }
  }
}

// Abre o stream SSE com reconexão exponencial. O token vai no header
// Authorization (EventSource nativo não suporta headers e token na URL é proibido).
// Retorna um handle: chame close() para abortar fetch, reader e timers.
export function connectPlaceEvents(
  place: PlaceRef,
  handlers: PlaceEventHandlers = {},
  options: ConnectPlaceEventsOptions = {}
): PlaceEventConnection {
  const baseUrl = normalizeBaseUrl(place.baseUrl)
  const token = place.token
  const fetchImpl: typeof fetch = options.fetchImpl ?? fetch
  const initialBackoff = Math.max(1, options.initialBackoffMs ?? SSE_INITIAL_BACKOFF_MS)
  const maxBackoff = Math.max(initialBackoff, options.maxBackoffMs ?? SSE_MAX_BACKOFF_MS)

  let closed = false
  let controller = new AbortController()
  let lastEventId: string | null = null
  let attempt = 0

  const close = (): void => {
    if (closed) return
    closed = true
    controller.abort()
    handlers.onStatus?.('closed')
  }

  if (options.signal) {
    if (options.signal.aborted) close()
    else options.signal.addEventListener('abort', close, { once: true })
  }

  const run = async (): Promise<void> => {
    while (!closed) {
      if (attempt === 0) handlers.onStatus?.('connecting')
      const attemptController = controller
      try {
        const response = await fetchImpl(`${baseUrl}${PLACE_API_PREFIX}/events`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
            ...(lastEventId !== null ? { 'Last-Event-ID': lastEventId } : {})
          },
          cache: 'no-store',
          signal: attemptController.signal
        })

        if (!response.ok || !response.body) {
          throw new PlaceApiError(
            response.status === 401 ? 'unauthorized' : 'invalid_response',
            `SSE falhou: HTTP ${response.status}`,
            { status: response.status }
          )
        }

        handlers.onStatus?.('open')
        attempt = 0
        await readEventStream(response.body, (frame) => {
          if (frame.id !== null) lastEventId = frame.id
          handlers.onEvent?.(frame.name, frame.data, frame.id)
          if (frame.name === 'snapshot') {
            handlers.onSnapshot?.(frame.data as PlaceSnapshotResponse)
          }
        })
      } catch (error) {
        if (closed) return
        handlers.onError?.(error)
      }

      if (closed) return
      handlers.onStatus?.('reconnecting')
      attempt += 1
      const delay = Math.min(maxBackoff, initialBackoff * 2 ** (attempt - 1))
      await sleep(delay, attemptController.signal)
      if (closed) return
      controller = new AbortController()
    }
  }

  void run()

  return {
    get closed(): boolean {
      return closed
    },
    close
  }
}
