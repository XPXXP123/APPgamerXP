// Micro-servidor HTTP REST + SSE do Place (F8.2).
// Módulo puro Node: ZERO imports de electron (roda no Node/Vitest).
// Toda leitura/escrita de estado passa pelo PlaceDomainService; autenticação,
// pareamento e rate limit pelo PlaceAuthService; CSVs pelo DailyHistoryManager.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import type {
  ApiError,
  ApiErrorCode,
  AvailabilityQuery,
  BookingStatus,
  CreateBookingInput,
  ListBookingsFilter,
  PlaceAvailability,
  PlaceHealth,
  PlaceLogLevel,
  PlaceLogScope,
  PlaceLogsResponse,
  PlaceServerStatus,
  PlaceSnapshot,
  PlaceTelemetry
} from '../shared/place'
import type { StationCategory } from '../shared/types'
import { isValidDateKey, type DailyHistoryManager } from './dailyHistory'
import { DomainError, type DomainEvent, type PlaceDomainService } from './domainService'
import type { LogData, Logger } from './logger'
import { PlaceAuthError, type PlaceAuthService } from './placeAuth'
import type { TelemetrySampler } from './telemetry'

export const PLACE_API_PREFIX = '/api/v1'
// Limite do corpo JSON aceito (anti-DoS): 256 KB.
export const MAX_JSON_BODY_BYTES = 256 * 1024
// Heartbeat SSE padrão; configurável para testes curtos.
export const SSE_HEARTBEAT_INTERVAL_MS = 25_000
// Cliente SSE que atrasar acima disso é derrubado em vez de crescer memória.
export const SSE_MAX_BACKPRESSURE_BYTES = 2 * 1024 * 1024
const SSE_STOP_FORCE_CLOSE_MS = 250
export const PLACE_CORS_METHODS = 'GET, POST, PATCH, DELETE, OPTIONS'
export const PLACE_CORS_HEADERS = 'Authorization, Content-Type'

const VALID_STATION_CATEGORIES: ReadonlySet<string> = new Set([
  'pc',
  'console',
  'vr',
  'vr_console',
  'kart_kard'
])

const VALID_LOG_LEVELS: ReadonlySet<string> = new Set(['debug', 'info', 'warn', 'error'])
export const LOGS_DEFAULT_LIMIT = 200
export const LOGS_MAX_LIMIT = 500
// Acessos a estas rotas não entram no log (o polling do app o encheria).
const UNLOGGED_PATHS: ReadonlySet<string> = new Set([
  `${PLACE_API_PREFIX}/logs`,
  `${PLACE_API_PREFIX}/telemetry`
])

const STATUS_BY_API_ERROR_CODE: Record<ApiErrorCode, number> = {
  invalid_payload: 400,
  unauthorized: 401,
  forbidden_scope: 403,
  not_found: 404,
  conflict: 409,
  rule_violation: 422,
  rate_limited: 429,
  server_offline: 503,
  internal_error: 500
}

// ---------------------------------------------------------------------------
// Contratos públicos do módulo
// ---------------------------------------------------------------------------

// Resposta de GET /api/v1/health (público).
export interface PlaceHealthResponse {
  ok: true
  placeId: string
  placeName: string
  version: string
  uptimeMs: number
  timestamp: number
}

// PlaceSnapshot + availability opcional (calculada quando a query pede).
export interface PlaceSnapshotResponse extends PlaceSnapshot {
  availability?: PlaceAvailability
}

export interface PlaceServerOptions {
  domain: PlaceDomainService
  auth: PlaceAuthService
  dailyHistory?: DailyHistoryManager | null
  // Sem eles, /logs e /telemetry respondem 404.
  logger?: Logger | null
  telemetry?: TelemetrySampler | null
  // Defaults de bind; start(port, host) sobrescreve.
  host?: string
  port?: number
  heartbeatIntervalMs?: number
  now?: () => number
}

// Erro interno de transporte (body inválido, query inválida, etc.).
class HttpError extends Error {
  readonly statusCode: number
  readonly code: ApiErrorCode
  readonly details: Record<string, unknown> | undefined

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message)
    this.name = 'HttpError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseIntParam(
  raw: string | null,
  field: string,
  min: number,
  max: number
): number | undefined {
  if (raw === null || raw.trim() === '') return undefined
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, 'invalid_payload', `Parâmetro inválido: ${field}.`)
  }
  return value
}

// Caminho seguro para o log: ids viram ":id" e rotas desconhecidas não são copiadas.
function describeRoute(pathname: string): string {
  const relative = pathname.startsWith(PLACE_API_PREFIX)
    ? pathname.slice(PLACE_API_PREFIX.length)
    : null
  if (relative === null) return 'desconhecida'
  if (
    /^\/(health|pair|events|snapshot|availability|bookings|subscribers|history\/daily)$/.test(relative)
  ) {
    return relative
  }
  const booking = /^\/bookings\/[^/]+\/(checkin|cancel|no-show)$/.exec(relative)
  if (booking) return `/bookings/:id/${booking[1]}`
  if (/^\/subscribers\/[^/]+\/enable$/.test(relative)) return '/subscribers/:id/enable'
  if (/^\/history\/daily\/[^/]+$/.test(relative)) return '/history/daily/:date'
  return 'desconhecida'
}

function parseMsParam(raw: string | null, field: string): number | undefined {
  if (raw === null || raw.trim() === '') return undefined
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) {
    throw new HttpError(400, 'invalid_payload', `Parâmetro inválido: ${field}.`)
  }
  return value
}

// decodeURIComponent lança URIError em percent-encoding malformado (ex.: "%E0").
// Rota com parâmetro inválido vira 400 invalid_payload, nunca 500.
function decodeRouteParam(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new HttpError(400, 'invalid_payload', 'Parâmetro de rota com percent-encoding inválido.')
  }
}

function formatServerError(error: unknown, port: number): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : undefined
  if (code === 'EADDRINUSE') return `Porta ${port} já está em uso.`
  if (code === 'EACCES') return `Sem permissão para abrir a porta ${port}.`
  if (code === 'EADDRNOTAVAIL') return `Endereço local indisponível na porta ${port}.`
  if (error instanceof Error) {
    return `Falha ao iniciar servidor Place na porta ${port}: ${error.message}`
  }
  return `Falha ao iniciar servidor Place na porta ${port}.`
}

// ---------------------------------------------------------------------------
// PlaceServer
// ---------------------------------------------------------------------------

export class PlaceServer {
  private readonly domain: PlaceDomainService
  private readonly auth: PlaceAuthService
  private readonly dailyHistory: DailyHistoryManager | null
  private readonly logger: Logger | null
  private readonly telemetry: TelemetrySampler | null
  private requestsTotal = 0
  private errorsTotal = 0
  // Motivo do erro por resposta, para o log de acesso (nunca a mensagem).
  private readonly errorReasons = new WeakMap<http.ServerResponse, string>()
  private readonly now: () => number
  private readonly heartbeatIntervalMs: number
  private readonly defaultHost: string | undefined
  private readonly defaultPort: number | undefined

  private server: http.Server | null = null
  private startPromise: Promise<PlaceServerStatus> | null = null
  private stopPromise: Promise<void> | null = null
  private startSeq = 0
  private running = false
  private activeHost: string
  private activePort: number
  private lastError: string | null = null
  private startedAtMs: number | null = null

  // Clientes SSE ativos: resposta -> id do dispositivo autenticado que abriu
  // o stream (permite derrubar só os streams de um dispositivo revogado).
  private readonly sseClients = new Map<http.ServerResponse, string>()
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private unsubscribeDomain: (() => void) | null = null

  constructor(options: PlaceServerOptions) {
    this.domain = options.domain
    this.auth = options.auth
    this.dailyHistory = options.dailyHistory ?? null
    this.logger = options.logger ?? null
    this.telemetry = options.telemetry ?? null
    this.now = options.now ?? (() => Date.now())
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? SSE_HEARTBEAT_INTERVAL_MS
    this.defaultHost = options.host
    this.defaultPort = options.port

    const config = this.auth.getConfig()
    this.activeHost = options.host ?? config.host
    this.activePort = options.port ?? config.port
  }

  // -------------------------------------------------------------------------
  // Ciclo de vida
  // -------------------------------------------------------------------------

  async start(port?: number, host?: string): Promise<PlaceServerStatus> {
    if (this.stopPromise) await this.stopPromise
    if (this.running) return this.getStatus()
    if (this.startPromise) return this.startPromise

    const config = this.auth.getConfig()
    const targetPort = port ?? this.defaultPort ?? config.port
    const targetHost = host ?? this.defaultHost ?? config.host
    this.activePort = targetPort
    this.activeHost = targetHost

    const mySeq = ++this.startSeq

    this.startPromise = new Promise<PlaceServerStatus>((resolve) => {
      const server = http.createServer((req, res) => {
        void this.handleRequest(req, res).catch((error: unknown) => {
          // handleRequest já converte os erros conhecidos; fallback defensivo.
          if (!res.headersSent) {
            this.sendApiError(
              res,
              500,
              'internal_error',
              'Erro interno do servidor.',
              `req_${randomUUID()}`
            )
          } else if (!res.writableEnded && !res.destroyed) {
            res.end()
          }
          this.logError('api', 'Erro não tratado na requisição', error)
        })
      })

      let settled = false

      const onStartupError = (error: unknown): void => {
        if (settled) return
        settled = true
        server.removeListener('listening', onListening)
        if (mySeq === this.startSeq) {
          this.server = null
          this.running = false
          this.lastError = formatServerError(error, targetPort)
          const errno = (error as NodeJS.ErrnoException | null)?.code
          this.logger?.error(
            'server',
            errno === 'EADDRINUSE' ? 'Porta já está em uso' : 'Falha ao iniciar o servidor Place',
            { port: targetPort, errno: errno ?? null },
            error
          )
          this.unsubscribeDomainEvents()
          this.clearHeartbeat()
        }
        try {
          server.close()
        } catch {
          // Ignora erro ao fechar servidor que não subiu.
        }
        resolve(this.getStatus())
      }

      const onListening = (): void => {
        if (settled) return
        settled = true
        server.removeListener('error', onStartupError)

        // stop() foi chamado enquanto aguardávamos 'listening': descarta.
        if (mySeq !== this.startSeq) {
          try {
            server.closeAllConnections?.()
            server.close()
          } catch {
            // Ignora erro ao descartar servidor cancelado.
          }
          resolve(this.getStatus())
          return
        }

        server.on('error', (error: unknown) => {
          this.lastError = formatServerError(error, this.activePort)
          this.logError('server', 'Erro no servidor Place', error)
        })

        const address = server.address()
        if (address && typeof address === 'object') {
          this.activePort = address.port
          this.activeHost = address.address
        }

        this.server = server
        this.running = true
        this.lastError = null
        this.startedAtMs = this.now()
        this.subscribeDomainEvents()
        this.startHeartbeat()
        this.telemetry?.start()
        this.logger?.info('server', 'Servidor Place iniciado', {
          host: this.activeHost,
          port: this.activePort
        })
        resolve(this.getStatus())
      }

      server.once('error', onStartupError)
      server.once('listening', onListening)

      try {
        server.listen(targetPort, targetHost)
      } catch (error) {
        onStartupError(error)
      }
    }).finally(() => {
      this.startPromise = null
    })

    return this.startPromise
  }

  async stop(): Promise<void> {
    this.startSeq += 1

    if (this.stopPromise) return this.stopPromise

    this.stopPromise = (async (): Promise<void> => {
      if (this.startPromise) {
        try {
          await this.startPromise
        } catch {
          // start() nunca rejeita; defensivo.
        }
      }

      this.unsubscribeDomainEvents()
      this.clearHeartbeat()
      this.telemetry?.stop()
      const wasRunning = this.running
      this.running = false
      this.startedAtMs = null

      const clients = Array.from(this.sseClients.keys())
      this.sseClients.clear()
      this.endSseResponses(clients)

      const serverToClose = this.server
      this.server = null

      if (serverToClose) await this.closeHttpServer(serverToClose)
      if (wasRunning) this.logger?.info('server', 'Servidor Place parado', { port: this.activePort })
    })().finally(() => {
      this.stopPromise = null
    })

    return this.stopPromise
  }

  getStatus(): PlaceServerStatus {
    const config = this.auth.getConfig()
    return {
      running: this.running,
      mode: config.mode,
      host: this.activeHost,
      port: this.activePort,
      tailscaleHost: config.tailscaleHost,
      lanHosts: config.lanHosts,
      publicUrl: config.publicUrl,
      clientsCount: this.sseClients.size,
      ...(this.lastError ? { error: this.lastError } : {})
    }
  }

  getAddress(): { host: string; port: number } | null {
    if (!this.running) return null
    return { host: this.activeHost, port: this.activePort }
  }

  // Encerra imediatamente os streams SSE abertos pelo dispositivo informado
  // (chamado após revogação do pareamento). Retorna quantos foram derrubados.
  disconnectDevice(deviceId: string): number {
    const responses: http.ServerResponse[] = []
    for (const [res, clientDeviceId] of Array.from(this.sseClients)) {
      if (clientDeviceId !== deviceId) continue
      this.sseClients.delete(res)
      responses.push(res)
    }
    this.endSseResponses(responses)
    this.logger?.info('pairing', 'Dispositivo desconectado após revogação', {
      deviceId,
      streams: responses.length
    })
    return responses.length
  }

  // -------------------------------------------------------------------------
  // SSE
  // -------------------------------------------------------------------------

  // Envia um frame `event: <eventName>` para todos os clientes SSE conectados.
  broadcast(eventName: string, payload: unknown): void {
    if (this.sseClients.size === 0) return
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
    this.writeToSseClients(frame)
  }

  private subscribeDomainEvents(): void {
    if (this.unsubscribeDomain) return
    this.unsubscribeDomain = this.domain.subscribe((event: DomainEvent) => {
      this.broadcast(event.type, event.payload)
    })
  }

  private unsubscribeDomainEvents(): void {
    if (!this.unsubscribeDomain) return
    this.unsubscribeDomain()
    this.unsubscribeDomain = null
  }

  private startHeartbeat(): void {
    this.clearHeartbeat()
    const intervalMs = Math.max(1, this.heartbeatIntervalMs)
    this.heartbeatTimer = setInterval(() => {
      if (this.sseClients.size === 0) return
      this.writeToSseClients(': ping\n\n')
    }, intervalMs)
    this.heartbeatTimer.unref?.()
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer === null) return
    clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = null
  }

  private writeToSseClients(chunk: string): void {
    for (const res of Array.from(this.sseClients.keys())) {
      if (res.destroyed || res.writableEnded || res.writableLength > SSE_MAX_BACKPRESSURE_BYTES) {
        this.sseClients.delete(res)
        this.destroyResponse(res)
        continue
      }
      try {
        res.write(chunk)
      } catch {
        this.sseClients.delete(res)
        this.destroyResponse(res)
      }
    }
  }

  private endSseResponses(clients: http.ServerResponse[]): void {
    for (const res of clients) {
      try {
        if (!res.destroyed && !res.writableEnded) {
          res.end(() => {
            try {
              res.socket?.end()
            } catch {
              // Ignora erro ao encerrar socket já fechado.
            }
          })
        } else {
          res.socket?.end()
        }
      } catch {
        // Ignora erro ao encerrar resposta SSE já fechada.
      }
    }
  }

  private destroyResponse(res: http.ServerResponse): void {
    try {
      res.destroy()
    } catch {
      // Ignora erro ao destruir resposta SSE já fechada.
    }
  }

  private handleSse(req: http.IncomingMessage, res: http.ServerResponse, deviceId: string): void {
    if (!this.running) {
      this.sendApiError(
        res,
        503,
        'server_offline',
        'Servidor Place não está em execução.',
        `req_${randomUUID()}`
      )
      return
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })
    res.flushHeaders?.()

    try {
      res.write(`event: snapshot\ndata: ${JSON.stringify(this.buildSnapshot())}\n\n`)
    } catch {
      this.destroyResponse(res)
      return
    }

    this.sseClients.set(res, deviceId)
    this.logger?.info('stream', 'Stream conectado', { deviceId, clients: this.sseClients.size })

    let cleaned = false
    const cleanup = (): void => {
      if (cleaned) return
      cleaned = true
      this.sseClients.delete(res)
      this.logger?.info('stream', 'Stream desconectado', {
        deviceId,
        clients: this.sseClients.size
      })
    }
    req.on('close', cleanup)
    req.on('error', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)

    if (res.destroyed || res.writableEnded) cleanup()
  }

  // -------------------------------------------------------------------------
  // Snapshot / health
  // -------------------------------------------------------------------------

  private uptimeMs(): number {
    if (this.startedAtMs === null) return 0
    return Math.max(0, this.now() - this.startedAtMs)
  }

  private buildHealth(): PlaceHealth {
    const config = this.auth.getConfig()
    return {
      appVersion: config.appVersion,
      dbOk: this.checkDb(),
      uptimeMs: this.uptimeMs()
    }
  }

  // Leitura real e barata do banco.
  private checkDb(): boolean {
    try {
      this.domain.listStations()
      return true
    } catch (error) {
      this.logError('db', 'Falha ao consultar o banco', error)
      return false
    }
  }

  private async buildTelemetry(sampler: TelemetrySampler): Promise<PlaceTelemetry> {
    const { process: proc, history, ...reading } = await sampler.read()
    return {
      ...reading,
      app: {
        version: this.auth.getConfig().appVersion,
        uptimeMs: proc.uptimeMs,
        memoryBytes: proc.memoryBytes,
        dbOk: this.checkDb()
      },
      server: {
        connectedClients: this.sseClients.size,
        requestsTotal: this.requestsTotal,
        errorsTotal: this.errorsTotal
      },
      history
    }
  }

  private buildLogs(logger: Logger, url: URL): PlaceLogsResponse {
    const rawLevel = url.searchParams.get('level')
    const level = rawLevel === null || rawLevel.trim() === '' ? undefined : rawLevel
    if (level !== undefined && !VALID_LOG_LEVELS.has(level)) {
      throw new HttpError(400, 'invalid_payload', 'Parâmetro inválido: level.')
    }
    const limit =
      parseIntParam(url.searchParams.get('limit'), 'limit', 1, LOGS_MAX_LIMIT) ??
      LOGS_DEFAULT_LIMIT
    const since =
      parseIntParam(url.searchParams.get('since'), 'since', 0, Number.MAX_SAFE_INTEGER) ?? 0
    return {
      entries: logger.entries({ level: level as PlaceLogLevel | undefined, limit, since }),
      lastId: logger.lastId
    }
  }

  // Usa o logger quando injetado; senão mantém o console.
  private logError(scope: PlaceLogScope, message: string, error: unknown, data?: LogData): void {
    if (this.logger) this.logger.error(scope, message, data, error)
    else console.error(`[placeServer] ${message}:`, error)
  }

  // Só respostas com erro são registradas; GET bem-sucedido não entra no log.
  private trackResponse(
    method: string,
    pathname: string,
    res: http.ServerResponse,
    requestId: string
  ): void {
    this.requestsTotal += 1
    res.once('finish', () => {
      const status = res.statusCode
      if (status >= 500) this.errorsTotal += 1
      if (status < 400 || !this.logger || UNLOGGED_PATHS.has(pathname)) return
      const route = describeRoute(pathname)
      const data = {
        method,
        route,
        status,
        reason: this.errorReasons.get(res) ?? null,
        requestId
      }
      if (status >= 500) this.logger.error('api', 'Erro interno na API', data)
      else if (route === '/pair') this.logger.warn('pairing', 'Pareamento recusado', data)
      else if (status === 401) this.logger.warn('api', 'Requisição não autorizada', data)
      else this.logger.warn('api', 'Requisição recusada', data)
    })
  }

  private buildHealthResponse(): PlaceHealthResponse {
    const config = this.auth.getConfig()
    return {
      ok: true,
      placeId: config.placeId,
      placeName: config.name,
      version: config.appVersion,
      uptimeMs: this.uptimeMs(),
      timestamp: this.now()
    }
  }

  private buildSnapshot(url?: URL): PlaceSnapshotResponse {
    const config = this.auth.getConfig()
    const availability =
      url && this.hasAvailabilityParams(url)
        ? this.domain.getAvailability(this.parseAvailabilityQuery(url))
        : undefined

    return {
      place: config,
      serverTime: this.now(),
      stations: this.domain.listStations(),
      sessions: this.domain.listSessions(false),
      alerts: this.domain.listAlerts(),
      bookingAlerts: this.domain.listBookingAlerts(),
      bookings: this.domain.listBookings(),
      subscribersToday: this.domain.listSubscribers(),
      dailyHistoryFiles: (this.dailyHistory?.listDailyCsvFiles() ?? []).slice(0, 30),
      recentIncidents: this.domain.listIncidents().slice(0, 200),
      health: this.buildHealth(),
      ...(availability ? { availability } : {})
    }
  }

  // -------------------------------------------------------------------------
  // Roteamento HTTP
  // -------------------------------------------------------------------------

  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    const requestId = `req_${randomUUID()}`
    res.setHeader('X-Request-Id', requestId)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    this.applyCors(req.headers.origin, res)

    const method = (req.method ?? 'GET').toUpperCase()
    const rawPath = (req.url ?? '/').split('?')[0].replace(/\/+$/, '') || '/'
    this.trackResponse(method, rawPath, res, requestId)

    if (method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    let url: URL
    try {
      // Base fixa: só pathname/searchParams interessam.
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      this.sendApiError(res, 400, 'invalid_payload', 'URL inválida.', requestId)
      return
    }

    const pathname = url.pathname.replace(/\/+$/, '') || '/'

    // Nenhum token em query string (SSE incluído): sempre header Bearer.
    if (url.searchParams.has('token')) {
      this.sendApiError(
        res,
        400,
        'invalid_payload',
        'Token em query string não é aceito; use Authorization: Bearer.',
        requestId
      )
      return
    }

    if (!pathname.startsWith(PLACE_API_PREFIX)) {
      this.sendApiError(res, 404, 'not_found', 'Rota inexistente.', requestId)
      return
    }

    try {
      // Rotas públicas (health e pair).
      if (pathname === `${PLACE_API_PREFIX}/health`) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.sendJson(res, 200, this.buildHealthResponse())
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/pair`) {
        if (method !== 'POST') {
          this.sendMethodNotAllowed(res, ['POST'], requestId)
          return
        }
        const body = await this.readJsonBody(req)
        if (!isRecord(body)) {
          throw new HttpError(400, 'invalid_payload', 'Corpo JSON deve ser um objeto.')
        }
        const remoteIp = req.socket.remoteAddress ?? 'unknown'
        const pairing = this.auth.redeemPairing(
          {
            code: typeof body.code === 'string' ? body.code : '',
            deviceName: typeof body.deviceName === 'string' ? body.deviceName : '',
            ...(typeof body.platform === 'string' ? { platform: body.platform } : {})
          },
          remoteIp
        )
        this.logger?.info('pairing', 'Dispositivo pareado', { deviceId: pairing.tokenId })
        this.sendJson(res, 200, pairing)
        return
      }

      // Daqui em diante: Bearer obrigatório.
      const device = this.auth.authenticateBearer(req.headers.authorization)
      if (!device) {
        this.sendApiError(
          res,
          401,
          'unauthorized',
          'Token ausente, inválido ou revogado.',
          requestId
        )
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/events`) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.handleSse(req, res, device.tokenId)
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/telemetry` && this.telemetry) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.sendJson(res, 200, await this.buildTelemetry(this.telemetry))
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/logs` && this.logger) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.sendJson(res, 200, this.buildLogs(this.logger, url))
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/snapshot`) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.sendJson(res, 200, this.buildSnapshot(url))
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/availability`) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.sendJson(res, 200, this.domain.getAvailability(this.parseAvailabilityQuery(url)))
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/bookings`) {
        if (method === 'GET') {
          this.sendJson(res, 200, this.domain.listBookings(this.parseBookingsFilter(url)))
          return
        }
        if (method === 'POST') {
          const body = await this.readJsonBody(req)
          if (!isRecord(body)) {
            throw new HttpError(400, 'invalid_payload', 'Corpo JSON deve ser um objeto.')
          }
          this.sendJson(
            res,
            201,
            this.domain.createBooking(body as unknown as CreateBookingInput)
          )
          return
        }
        this.sendMethodNotAllowed(res, ['GET', 'POST'], requestId)
        return
      }

      const bookingAction = new RegExp(
        `^${PLACE_API_PREFIX}/bookings/([^/]+)/(checkin|cancel|no-show)$`
      ).exec(pathname)
      if (bookingAction) {
        if (method !== 'POST') {
          this.sendMethodNotAllowed(res, ['POST'], requestId)
          return
        }
        const bookingId = decodeRouteParam(bookingAction[1])
        const body = await this.readJsonBody(req)
        const input = isRecord(body) ? body : {}
        const reason = typeof input.reason === 'string' ? input.reason : undefined

        if (bookingAction[2] === 'checkin') {
          const stationIds = Array.isArray(input.stationIds)
            ? input.stationIds.filter((item): item is string => typeof item === 'string')
            : []
          const overrideDurationMs =
            typeof input.overrideDurationMs === 'number'
              ? input.overrideDurationMs
              : undefined
          this.sendJson(
            res,
            200,
            this.domain.checkInBooking({
              bookingId,
              stationIds,
              ...(overrideDurationMs !== undefined ? { overrideDurationMs } : {})
            })
          )
          return
        }

        if (bookingAction[2] === 'cancel') {
          this.sendJson(res, 200, this.domain.cancelBooking(bookingId, reason))
          return
        }

        this.sendJson(res, 200, this.domain.markBookingNoShow(bookingId, reason))
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/subscribers`) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.sendJson(res, 200, this.domain.listSubscribers())
        return
      }

      const subscriberAction = new RegExp(
        `^${PLACE_API_PREFIX}/subscribers/([^/]+)/enable$`
      ).exec(pathname)
      if (subscriberAction) {
        if (method !== 'POST') {
          this.sendMethodNotAllowed(res, ['POST'], requestId)
          return
        }
        const subscriberId = decodeRouteParam(subscriberAction[1])
        const body = await this.readJsonBody(req)
        const input = isRecord(body) ? body : {}
        if (typeof input.stationId !== 'string' || input.stationId.trim() === '') {
          throw new HttpError(400, 'invalid_payload', 'stationId é obrigatório.')
        }
        this.sendJson(
          res,
          200,
          this.domain.enableSubscriberDailyTime({
            subscriberId,
            stationId: input.stationId,
            ...(typeof input.notes === 'string' ? { notes: input.notes } : {})
          })
        )
        return
      }

      if (pathname === `${PLACE_API_PREFIX}/history/daily`) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        this.sendJson(res, 200, this.dailyHistory?.listDailyCsvFiles() ?? [])
        return
      }

      const historyDay = new RegExp(`^${PLACE_API_PREFIX}/history/daily/([^/]+)$`).exec(
        pathname
      )
      if (historyDay) {
        if (method !== 'GET') {
          this.sendMethodNotAllowed(res, ['GET'], requestId)
          return
        }
        const dateKey = decodeRouteParam(historyDay[1])
        if (!isValidDateKey(dateKey)) {
          throw new HttpError(400, 'invalid_payload', `dateKey inválido: "${dateKey}".`)
        }
        if (!this.dailyHistory) {
          throw new HttpError(503, 'server_offline', 'Histórico diário indisponível.')
        }
        const filePath = path.join(this.dailyHistory.getBaseDir(), `${dateKey}.csv`)
        if (!fs.existsSync(filePath)) {
          throw new HttpError(404, 'not_found', `Arquivo diário inexistente: ${dateKey}.`)
        }
        this.sendJson(res, 200, this.dailyHistory.readDailyCsvFile(dateKey))
        return
      }

      this.sendApiError(res, 404, 'not_found', 'Rota inexistente.', requestId)
    } catch (error) {
      this.handleRouteError(res, error, requestId)
    }
  }

  private handleRouteError(
    res: http.ServerResponse,
    error: unknown,
    requestId: string
  ): void {
    if (res.headersSent) {
      if (!res.writableEnded && !res.destroyed) res.end()
      return
    }

    if (error instanceof HttpError) {
      this.sendApiError(
        res,
        error.statusCode,
        error.code,
        error.message,
        requestId,
        error.details
      )
      return
    }

    if (error instanceof DomainError) {
      const status = STATUS_BY_API_ERROR_CODE[error.code] ?? 500
      if (status >= 500) {
        this.logError('api', 'Falha no domínio ao atender a requisição', error, { requestId })
      }
      this.sendApiError(
        res,
        status,
        error.code,
        error.message,
        requestId,
        error.details
      )
      return
    }

    if (error instanceof PlaceAuthError) {
      this.errorReasons.set(res, error.code)
      if (error.code === 'rate_limited') {
        if (error.retryAfterMs !== null) {
          res.setHeader('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))))
        }
        this.sendApiError(res, 429, 'rate_limited', error.message, requestId)
        return
      }
      if (error.code === 'invalid_payload') {
        this.sendApiError(res, 400, 'invalid_payload', error.message, requestId)
        return
      }
      // invalid_pairing_code / pairing_expired não vazam detalhe ao cliente.
      this.sendApiError(res, 401, 'unauthorized', error.message, requestId)
      return
    }

    this.logError('api', 'Exceção ao atender a requisição', error, { requestId })
    this.sendApiError(res, 500, 'internal_error', 'Erro interno do servidor.', requestId)
  }

  // -------------------------------------------------------------------------
  // Parsing de body/query
  // -------------------------------------------------------------------------

  private readJsonBody(req: http.IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = []
      let size = 0
      let settled = false

      const settle = (fn: () => void): void => {
        if (settled) return
        settled = true
        fn()
      }

      req.on('data', (chunk: Buffer) => {
        if (settled) return
        size += chunk.length
        if (size > MAX_JSON_BODY_BYTES) {
          settle(() => {
            reject(
              new HttpError(
                413,
                'invalid_payload',
                `Corpo JSON excede o limite de ${MAX_JSON_BODY_BYTES} bytes.`
              )
            )
          })
          // Drena o restante sem acumular: preserva a conexão para o 413.
          req.removeAllListeners('data')
          req.resume()
          return
        }
        chunks.push(chunk)
      })

      req.on('end', () => {
        settle(() => {
          const text = Buffer.concat(chunks).toString('utf8').trim()
          if (text.length === 0) {
            resolve(undefined)
            return
          }
          try {
            resolve(JSON.parse(text))
          } catch {
            reject(new HttpError(400, 'invalid_payload', 'JSON malformado.'))
          }
        })
      })

      req.on('error', (error) => settle(() => reject(error)))
    })
  }

  private hasAvailabilityParams(url: URL): boolean {
    return ['mode', 'category', 'stationId', 'stationIds', 'from', 'to'].some((key) =>
      url.searchParams.has(key)
    )
  }

  private parseAvailabilityQuery(url: URL): AvailabilityQuery {
    const params = url.searchParams
    const from = parseMsParam(params.get('from'), 'from') ?? this.now()
    const to = parseMsParam(params.get('to'), 'to') ?? from + 60 * 60 * 1000
    if (to <= from) {
      throw new HttpError(400, 'invalid_payload', '"to" deve ser maior que "from".')
    }

    const stationIdsRaw = params.get('stationIds') ?? params.get('stationId')
    if (stationIdsRaw !== null) {
      const stationIds = stationIdsRaw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
      if (stationIds.length === 0) {
        throw new HttpError(400, 'invalid_payload', 'Informe ao menos uma estação.')
      }
      return { mode: 'specific_stations', stationIds, from, to }
    }

    const category = params.get('category') ?? 'pc'
    if (!VALID_STATION_CATEGORIES.has(category)) {
      throw new HttpError(400, 'invalid_payload', `Categoria inválida: ${category}.`)
    }
    return { mode: 'category_pool', category: category as StationCategory, from, to }
  }

  private parseBookingsFilter(url: URL): ListBookingsFilter {
    const filter: ListBookingsFilter = {}
    const from = parseMsParam(url.searchParams.get('from'), 'from')
    const to = parseMsParam(url.searchParams.get('to'), 'to')
    if (from !== undefined) filter.from = from
    if (to !== undefined) filter.to = to
    const status = url.searchParams.get('status')
    if (status !== null && status.trim() !== '') {
      filter.status = status
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean) as BookingStatus[]
    }
    return filter
  }

  // -------------------------------------------------------------------------
  // Respostas / headers
  // -------------------------------------------------------------------------

  private applyCors(origin: string | undefined, res: http.ServerResponse): void {
    if (!origin || !this.isAllowedOrigin(origin)) return
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', PLACE_CORS_METHODS)
    res.setHeader('Access-Control-Allow-Headers', PLACE_CORS_HEADERS)
    res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, Retry-After')
    res.setHeader('Access-Control-Max-Age', '600')
  }

  // Allow-list: localhost em qualquer porta (dev/PWA), Capacitor/Ionic e o
  // publicUrl configurado. Qualquer outra origem não recebe headers CORS.
  private isAllowedOrigin(origin: string): boolean {
    let parsed: URL
    try {
      parsed = new URL(origin)
    } catch {
      return false
    }
    if (parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:') {
      return parsed.hostname === 'localhost'
    }
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true

    const publicUrl = this.auth.getConfig().publicUrl
    if (publicUrl) {
      try {
        return new URL(publicUrl).origin === origin
      } catch {
        return false
      }
    }
    return false
  }

  private sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
    if (res.writableEnded || res.destroyed) return
    const body = Buffer.from(JSON.stringify(payload), 'utf8')
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': body.byteLength
    })
    res.end(body)
  }

  private sendApiError(
    res: http.ServerResponse,
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    requestId: string,
    details?: Record<string, unknown>
  ): void {
    if (!this.errorReasons.has(res)) this.errorReasons.set(res, code)
    const payload: ApiError = {
      error: {
        code,
        message,
        requestId,
        ...(details ? { details } : {})
      }
    }
    this.sendJson(res, statusCode, payload)
  }

  private sendMethodNotAllowed(
    res: http.ServerResponse,
    allowed: string[],
    requestId: string
  ): void {
    res.setHeader('Allow', allowed.join(', '))
    this.sendApiError(res, 405, 'invalid_payload', 'Método não permitido.', requestId)
  }

  // -------------------------------------------------------------------------
  // Shutdown
  // -------------------------------------------------------------------------

  private closeHttpServer(server: http.Server): Promise<void> {
    return new Promise((resolve) => {
      let done = false
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null

      const finish = (): void => {
        if (done) return
        done = true
        if (fallbackTimer !== null) {
          clearTimeout(fallbackTimer)
          fallbackTimer = null
        }
        resolve()
      }

      fallbackTimer = setTimeout(() => {
        server.closeAllConnections?.()
        finish()
      }, SSE_STOP_FORCE_CLOSE_MS)
      fallbackTimer.unref?.()

      try {
        server.close(() => finish())
        server.closeIdleConnections?.()
      } catch {
        finish()
      }
    })
  }
}
