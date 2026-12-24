// Contratos compartilhados do servidor Multi-Place e do motor de agendamentos.
// Nunca inclui segredos: hashes de token e pairing codes vivem isolados em
// app_settings ('place.tokens' / 'place.pairing').
import type {
  AlertQueueItem,
  ClientSession,
  DailyCsvFileSummary,
  IncidentLog,
  Station,
  StationCategory,
  SubscriberWithTodayUsage
} from './types'

// ---------------------------------------------------------------------------
// Constantes canônicas de agendamento (Seção 4.1)
// ---------------------------------------------------------------------------

export const MIN_BOOKING_SESSION_MS = 3_600_000 // 1 hora
export const BOOKING_LATE_ALERT_MS = 900_000 // 15 minutos
export const BOOKING_HOLD_GRACE_MS = 0 // sem liberação automática

// ---------------------------------------------------------------------------
// Place / Micro-servidor (Seção 3.3)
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
// Agendamentos (Seção 4.2)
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
// Snapshot para o gestor mobile (cache offline)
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
  dailyHistoryFiles: DailyCsvFileSummary[] // resumo dos últimos 30 dias para cache offline
  recentIncidents: IncidentLog[]
  health: PlaceHealth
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
