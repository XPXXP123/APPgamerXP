// Contratos espelhados manualmente de Build-place/src/shared/place.ts,
// Build-place/src/shared/types.ts e das respostas HTTP de
// Build-place/src/main/placeServer.ts.
//
// Regra do monorepo: NUNCA importar direto de Build-place/. Os dois apps são
// builds independentes; a comunicação é exclusivamente HTTP/SSE pelo contrato
// /api/v1/*. Ao mudar o contrato no servidor, atualize este arquivo junto.

// ---------------------------------------------------------------------------
// Constantes canônicas de agendamento
// ---------------------------------------------------------------------------
export const MIN_BOOKING_SESSION_MS = 3_600_000 // 1 hora
export const BOOKING_LATE_ALERT_MS = 900_000 // 15 minutos
export const BOOKING_HOLD_GRACE_MS = 0 // sem liberação automática

// ---------------------------------------------------------------------------
// Place / Micro-servidor (espelho de shared/place.ts)
// ---------------------------------------------------------------------------
export type PlaceMode = 'server' | 'standalone'

export interface PlaceConfig {
  placeId: string // 'plc_7f3a91' — estável, gerado 1× e persistido
  name: string // 'GamerXP Centro'
  mode: PlaceMode // 'server' expõe HTTP; 'standalone' não
  host: string // '0.0.0.0' | '127.0.0.1'
  port: number // 4646
  scheme: 'http' | 'https'
  tailscaleHost: string | null // '100.84.12.7' (autodetectado)
  lanHosts: string[] // ['192.168.0.12']
  publicUrl: string | null // Cloudflare Tunnel
  startedAt: number
  appVersion: string
  allowRemoteWrites: boolean // default false (v1 read-only)
  createdAt: number
  updatedAt: number
}

export interface PlaceHealth {
  appVersion: string
  dbOk: boolean
  uptimeMs: number
}

export interface PlaceServerStatus {
  running: boolean
  mode: PlaceMode
  host: string
  port: number
  tailscaleHost: string | null
  lanHosts: string[]
  publicUrl: string | null
  clientsCount: number
  error?: string
}

export interface PairedDeviceInfo {
  tokenId: string
  deviceName: string
  createdAt: number
  lastSeenAt: number | null
  scopes: Array<'read'>
}

// Conteúdo do QR Code (nunca inclui o token de sessão).
export interface PairingPayload {
  v: 1
  type: 'gamerxp-pair'
  placeId: string
  name: string
  code: string
  host: string
  port: number
  scheme: 'http' | 'https'
  exp: number
}

export interface PairingRequest {
  code: string
  deviceName: string
}

// Resposta de POST /api/v1/pair.
export interface PairingResponse {
  token: string
  tokenId: string
  placeId: string
  scopes: Array<'read'>
  expiresAt: number | null
}

export interface PairingQrInfo {
  code: string
  expiresAt: number
  payload: PairingPayload
  svg: string
}

export type ApiErrorCode =
  | 'invalid_payload'
  | 'unauthorized'
  | 'forbidden_scope'
  | 'not_found'
  | 'conflict'
  | 'rule_violation'
  | 'rate_limited'
  | 'server_offline'
  | 'internal_error'

export interface ApiError {
  error: {
    code: ApiErrorCode
    message: string
    requestId: string
    details?: Record<string, unknown>
  }
}

// ---------------------------------------------------------------------------
// Estações e sessões (espelho de shared/types.ts)
// ---------------------------------------------------------------------------
export type StationCategory = 'pc' | 'console' | 'vr' | 'vr_console' | 'kart_kard'

export interface Station {
  id: string
  name: string
  category: StationCategory
  active: boolean
  createdAt: number
  updatedAt: number
}

export type SessionStatus = 'active' | 'paused_incident' | 'expired_unacked' | 'finished'

// 'timed' = contagem regressiva normal; 'unlimited' = Ilimitado (sem contagem);
// 'subscriber' = assinante (sem contagem quando initialDurationMs === 0).
export type SessionMode = 'timed' | 'unlimited' | 'subscriber'

export type SessionFinishReason = 'manual' | 'expired' | 'day_rollover' | 'cancelled'

export interface ClientSession {
  id: string
  customerName: string
  stationId: string
  originalStartedAt: number
  startedAt: number
  initialDurationMs: number
  expectedEndAt: number
  pausedRemainingMs: number | null
  status: SessionStatus
  notes: string | null
  groupId?: string | null
  mode: SessionMode
  subscriberId: string | null
  finishReason: SessionFinishReason | null
}

export type IncidentAction =
  | 'reset_initial_time'
  | 'pause'
  | 'resume'
  | 'station_swap'
  | 'bonus_time'

export interface IncidentLog {
  id: string
  sessionId: string
  action: IncidentAction
  reason: string
  previousStationId: string | null
  newStationId: string | null
  bonusMs: number | null
  createdAt: number
}

export interface AlertQueueItem {
  sessionId: string
  customerName: string
  stationId: string
  stationName: string
  stationCategory: StationCategory
  expectedEndAt: number
  expiredSinceMs: number
}

// ---------------------------------------------------------------------------
// Agendamentos (espelho de shared/place.ts)
// ---------------------------------------------------------------------------
export type BookingStatus =
  | 'scheduled' // criado, aguardando horário
  | 'active' // check-in feito, sessão vinculada
  | 'late_unacked' // passou 15 min do início sem check-in (ação manual exigida)
  | 'completed' // cliente saiu normalmente
  | 'canceled' // cancelado manualmente antes do início
  | 'no_show' // marcado como não compareceu
  | 'expired_unacked' // passou do fim sem check-in nem decisão

export type BookingAllocationMode = 'specific_stations' | 'category_pool'

export interface Booking {
  id: string
  customerName: string
  phone: string | null
  startsAt: number
  endsAt: number
  mode: BookingAllocationMode
  stationIds: string[] // usado quando mode = 'specific_stations'
  category: StationCategory | null // usado quando mode = 'category_pool'
  quantity: number // usado quando mode = 'category_pool'
  status: BookingStatus
  notes: string | null
  createdAt: number
  updatedAt: number
}

export interface CreateBookingInput {
  customerName: string
  phone?: string | null
  startsAt: number
  endsAt: number
  mode: BookingAllocationMode
  stationIds?: string[]
  category?: StationCategory | null
  quantity?: number
  notes?: string | null
}

export interface BookingSessionLink {
  bookingId: string
  sessionId: string
  stationId: string
  linkedAt: number
  releasedAt: number | null
}

export interface BookingAlertItem {
  bookingId: string
  customerName: string
  mode: BookingAllocationMode
  stationIds: string[]
  category: StationCategory | null
  quantity: number
  startsAt: number
  endsAt: number
  status: 'late_unacked' | 'expired_unacked'
  lateSinceMs: number
}

export interface ListBookingsFilter {
  from?: number
  to?: number
  status?: BookingStatus | BookingStatus[]
}

export interface CheckInBookingInput {
  bookingId: string
  stationIds: string[]
  overrideDurationMs?: number
}

// ---------------------------------------------------------------------------
// Disponibilidade (sweep-line)
// ---------------------------------------------------------------------------
export interface AvailabilityQuery {
  mode: BookingAllocationMode
  category?: StationCategory
  stationIds?: string[]
  from: number
  to: number
  needed?: number
}

export interface StationAvailability {
  stationId: string
  name: string
  category: StationCategory
  busy: boolean
  reservedNow: boolean
  nextFreeAt: number | null
  maxAllocatableMs: number
}

export interface AvailabilityWindow {
  startsAt: number
  endsAt: number
  freeCount: number // pool: estações livres; specific: 0|1
}

export interface PlaceAvailability {
  placeId: string
  generatedAt: number
  from: number
  to: number
  mode: BookingAllocationMode
  pool: {
    category: StationCategory
    total: number
    busy: number
    reserved: number
    free: number
  } | null
  stations: StationAvailability[] | null
  windows: AvailabilityWindow[]
  maxAllocatableMs: number
  blocked: boolean
  blockReason: 'min_session_not_met' | 'insufficient_capacity' | 'outside_hours' | null
}

// ---------------------------------------------------------------------------
// Assinantes (espelho de shared/types.ts)
// ---------------------------------------------------------------------------
export type SubscriberStatus = 'active' | 'paused' | 'expired'

export interface Subscriber {
  id: string
  name: string
  phone: string | null
  planName: string
  dailyQuotaMs: number | null // null = livre no dia até 00:00
  allowedCategories: StationCategory[]
  status: SubscriberStatus
  validUntil: number | null
  notes: string | null
  createdAt: number
  updatedAt: number
}

export interface SubscriberDailyUsage {
  subscriberId: string
  dateKey: string // 'YYYY-MM-DD' no fuso local
  quotaMs: number | null
  usedMs: number
  activeSessionId: string | null
  enabledAt: number | null
  lastUpdatedAt: number
}

export interface SubscriberWithTodayUsage {
  subscriber: Subscriber
  today: SubscriberDailyUsage
  liveUsedMs: number
  remainingMs: number | null
  isEnabledNow: boolean
  activeStationName: string | null
}

export interface EnableSubscriberDailyTimeInput {
  subscriberId: string
  stationId: string
  notes?: string | null
  nowMs?: number
}

export interface EnableSubscriberDailyTimeResult {
  session: ClientSession
  usage: SubscriberDailyUsage
  // Duração efetiva concedida à sessão (0 = livre até 00:00).
  durationMs: number
  // true quando o bookingEngine limitou a duração por reserva futura.
  limitedByBooking: boolean
}

// ---------------------------------------------------------------------------
// Histórico diário em pasta .csv (espelho de shared/types.ts)
// ---------------------------------------------------------------------------
export type DailyCsvFileStatus = 'valid' | 'warnings' | 'corrupt'

export interface DailyCsvFileSummary {
  fileName: string
  dateKey: string
  sizeBytes: number
  updatedAt: number
  status: DailyCsvFileStatus
  rowCount: number
  validRowCount: number
  warningCount: number
  errors: string[]
  totals: {
    sessionsCount: number
    unlimitedCount: number
    subscriberCount: number
    incidentsCount: number
    totalDurationMs: number
  }
}

export type DailyCsvRecordType = 'session' | 'incident' | 'subscriber_checkin'

export interface DailyCsvRow {
  lineNumber: number
  recordType: DailyCsvRecordType
  date: string
  id: string
  customerName: string
  stationName: string
  stationCategory: string
  sessionMode: string
  subscriberId: string
  startedAt: string
  endedAt: string
  durationMs: number
  durationFormatted: string
  status: string
  finishReason: string
  incidentAction: string
  reason: string
  notes: string
}

export interface DailyCsvWarning {
  lineNumber: number
  message: string
}

export interface DailyCsvFileDetail {
  summary: DailyCsvFileSummary
  headers: string[]
  rows: DailyCsvRow[]
  warnings: DailyCsvWarning[]
}

// ---------------------------------------------------------------------------
// Snapshot e respostas HTTP do PlaceServer
// ---------------------------------------------------------------------------
export interface PlaceSnapshot {
  place: PlaceConfig
  serverTime: number
  stations: Station[]
  sessions: ClientSession[]
  alerts: AlertQueueItem[]
  bookingAlerts: BookingAlertItem[]
  bookings: Booking[]
  subscribersToday: SubscriberWithTodayUsage[]
  dailyHistoryFiles: DailyCsvFileSummary[] // resumo dos últimos 30 dias
  recentIncidents: IncidentLog[]
  health: PlaceHealth
}

// GET /api/v1/health (público).
export interface PlaceHealthResponse {
  ok: true
  placeId: string
  placeName: string
  version: string
  uptimeMs: number
  timestamp: number
}

// GET /api/v1/snapshot (+ availability opcional via query).
export interface PlaceSnapshotResponse extends PlaceSnapshot {
  availability?: PlaceAvailability
}

// Nomes de evento emitidos em GET /api/v1/events (DomainEvent do servidor).
export type PlaceEventName =
  | 'snapshot'
  | 'tick'
  | 'alert'
  | 'bookingAlert'
  | 'booking'
  | 'subscriber'
  | 'dailyHistory'

export interface SessionsTickPayload {
  sessions: ClientSession[]
  serverTime: number
}

export type PlaceServerEvent =
  | { type: 'snapshot'; payload: PlaceSnapshotResponse }
  | { type: 'tick'; payload: SessionsTickPayload }
  | { type: 'alert'; payload: AlertQueueItem[] }
  | { type: 'bookingAlert'; payload: BookingAlertItem[] }
  | { type: 'booking'; payload: Booking[] }
  | { type: 'subscriber'; payload: SubscriberWithTodayUsage[] }
  | { type: 'dailyHistory'; payload: DailyCsvFileSummary[] }

// ---------------------------------------------------------------------------
// Estado local do app mobile
// ---------------------------------------------------------------------------

// Place pareada persistida no dispositivo (token no sandbox do app/PWA).
export interface SavedPlace {
  id: string // id local do registro
  placeId: string // 'plc_7f3a91'
  name: string
  baseUrl: string // 'http://100.84.12.7:4646'
  token: string // Bearer token (escopo read)
  pairedAt: number
  lastSyncedAt: number | null
}

// Resultado de parsePairingPayload: QR JSON, código puro ou URL manual.
export interface ParsedPairing {
  v: 1
  type: 'gamerxp-pair'
  placeId: string | null
  name: string | null
  code: string
  baseUrl: string | null
  exp: number | null
}

// ---------------------------------------------------------------------------
// Telemetria do PC (GET /api/v1/telemetry, Bearer) e log (GET /api/v1/logs)
// ---------------------------------------------------------------------------

// Valores não medidos vêm como null: a UI mostra "sem leitura", nunca zero.
export interface PlaceTelemetry {
  sampledAt: number
  host: {
    hostname: string
    platform: string // process.platform
    osRelease: string
    arch: string
    cpuModel: string
    cpuCores: number // threads lógicas
    uptimeMs: number // tempo ligado do PC
  }
  cpu: { usagePct: number | null } // 0-100, média de todas as threads
  memory: { totalBytes: number; usedBytes: number; usagePct: number }
  disk: { totalBytes: number; usedBytes: number; usagePct: number } | null // volume dos dados do app
  app: { version: string; uptimeMs: number; memoryBytes: number; dbOk: boolean }
  server: { connectedClients: number; requestsTotal: number; errorsTotal: number }
  history: PlaceTelemetryPoint[] // mais antigo primeiro, máx. 60 pontos
}

export interface PlaceTelemetryPoint {
  at: number
  cpuPct: number | null
  memoryPct: number
}

export type PlaceLogLevel = 'debug' | 'info' | 'warn' | 'error'
export type PlaceLogScope = 'app' | 'server' | 'pairing' | 'stream' | 'api' | 'db'

// Nunca contém token, código de pareamento, nome ou contato de cliente.
export interface PlaceLogEntry {
  id: number // crescente dentro da execução do app
  at: number
  level: PlaceLogLevel
  scope: PlaceLogScope
  message: string // pt-BR, curta
  data?: Record<string, string | number | boolean | null>
}

// Query: level (nível mínimo), limit (1-500, padrão 200), since (id exclusivo).
export interface PlaceLogsResponse {
  entries: PlaceLogEntry[] // mais recente primeiro
  lastId: number // 0 quando vazio
}
