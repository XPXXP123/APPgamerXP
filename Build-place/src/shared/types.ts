// Contratos compartilhados entre main, preload e renderer do GamerXP.

// ---------------------------------------------------------------------------
// Estações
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

export interface CreateStationInput {
  name: string
  category: StationCategory
  active?: boolean
}

export interface UpdateStationInput {
  id: string
  name?: string
  category?: StationCategory
  active?: boolean
}

// ---------------------------------------------------------------------------
// Sessões de clientes
// ---------------------------------------------------------------------------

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

export interface CreateSessionInput {
  customerName: string
  stationId: string
  durationMs: number
  startedAt?: number
  groupId?: string | null
  notes?: string | null
  mode?: SessionMode
  subscriberId?: string | null
}

export interface CreateBatchSessionInput {
  customerName: string
  stationIds: string[]
  durationMs: number
  startedAt?: number
  notes?: string | null
  mode?: SessionMode
  subscriberId?: string | null
}

export interface ChangeStationInput {
  sessionId: string
  newStationId: string
}

export interface ExtendGroupInput {
  groupId: string
  addMs: number
}

export interface ExtendSessionInput {
  sessionId: string
  addMs: number
}

// ---------------------------------------------------------------------------
// Incidentes
// ---------------------------------------------------------------------------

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

export interface CreateIncidentInput {
  sessionId: string
  action: IncidentAction
  reason: string
  newStationId?: string | null
  bonusMs?: number | null
}

// ---------------------------------------------------------------------------
// Fila de alertas (sessões vencidas)
// ---------------------------------------------------------------------------

export interface AlertQueueItem {
  sessionId: string
  customerName: string
  stationId: string
  stationName: string
  stationCategory: StationCategory
  expectedEndAt: number
  expiredSinceMs: number
}

export interface AckAlertInput {
  sessionId: string
  resolution: 'finish' | 'extend'
  addMs?: number
}

// ---------------------------------------------------------------------------
// HUD de transmissão
// ---------------------------------------------------------------------------

export type GameTemplateId =
  | 'valorant'
  | 'cs2'
  | 'lol'
  | 'rocket-league'
  | 'r6'
  | 'eafc'
  | 'fighting'
  | 'ow2'
  | 'marvel-rivals'
  | 'fortnite'
  | 'brawlhalla'
  | 'generic'

export type ValorantRoundWinType =
  | 'elimination'
  | 'spike_detonated'
  | 'spike_defused'
  | 'time_expired'

export interface RoundHistoryEntry {
  roundNumber: number
  winner: 'A' | 'B'
  winnerSide: string
  winType: string
}

export interface HudTeam {
  name: string
  tag: string
  color: string
  logoUrl: string | null
  score: number
  seriesScore: number
  side?: string
}

export type SeriesFormat = 'BO1' | 'BO3' | 'BO5' | 'FT2' | 'FT3'

export interface HudState {
  templateId: GameTemplateId
  tournamentName: string
  seriesFormat: SeriesFormat
  currentMap: string
  teamA: HudTeam
  teamB: HudTeam
  rounds: RoundHistoryEntry[]
  currentRound: number
  isOvertime: boolean
  clockSeconds: number
  clockRunning: boolean
  extra: Record<string, unknown>
  updatedAt: number
}

export type HudAction =
  | { type: 'SET_TEMPLATE'; templateId: GameTemplateId; currentMap?: string }
  | { type: 'UPDATE_TEAMS'; teamA?: Partial<HudTeam>; teamB?: Partial<HudTeam> }
  | {
      type: 'UPDATE_MATCH'
      tournamentName?: string
      seriesFormat?: SeriesFormat
      currentMap?: string
      isOvertime?: boolean
      clockSeconds?: number
      clockRunning?: boolean
      extra?: Record<string, unknown>
    }
  | { type: 'ADD_ROUND'; winner: 'A' | 'B'; winnerSide?: string; winType: string }
  | {
      type: 'UPDATE_ROUND'
      roundNumber: number
      winner: 'A' | 'B'
      winnerSide?: string
      winType: string
    }
  | { type: 'ADJUST_SCORE'; team: 'A' | 'B'; delta: number; target?: 'score' | 'seriesScore' }
  | { type: 'UNDO_ROUND' }
  | { type: 'SWAP_SIDES' }
  | { type: 'RESET_MATCH'; resetSeries?: boolean }
  | { type: 'LOAD_STATE'; state: HudState }

export interface HudPreset {
  id: string
  name: string
  templateId: GameTemplateId
  state: HudState
  createdAt: number
  updatedAt: number
}

export interface SaveHudPresetInput {
  id?: string
  name: string
  templateId: GameTemplateId
  state: HudState
}

// ---------------------------------------------------------------------------
// Monitores e janela HUD
// ---------------------------------------------------------------------------

export interface DisplayInfo {
  id: number
  label: string
  bounds: { x: number; y: number; width: number; height: number }
  isPrimary: boolean
}

export interface HudWindowStatus {
  isOpen: boolean
  displayId: number | null
  isFullscreen: boolean
}

export interface ObsServerStatus {
  running: boolean
  port: number
  url: string
  clientsCount: number
  error?: string
}

export interface TeamLogoAsset {
  id: string
  name: string
  fileName: string
  dataUrl: string
  bytes: number
  createdAt: number
}

export interface TeamLogoPickResult {
  ok: boolean
  canceled?: boolean
  logo?: TeamLogoAsset
  error?: string
}

// ---------------------------------------------------------------------------
// Dashboard e saúde do app
// ---------------------------------------------------------------------------

export type DashboardTab = 'time' | 'bookings' | 'subscribers' | 'corujao' | 'stations' | 'history'

export interface AppHealthInfo {
  appVersion: string
  electronVersion: string
  dbPath: string
  stationsCount: number
  activeSessionsCount: number
  displaysCount: number
}

// ---------------------------------------------------------------------------
// Eventos push (main -> renderer)
// ---------------------------------------------------------------------------

export interface SessionsTickPayload {
  sessions: ClientSession[]
  serverTime: number
}

// ---------------------------------------------------------------------------
// Assinantes e tempo diário (mínimo exigido por PlaceSnapshot na F7.1)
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
  dateKey: string // 'YYYY-MM-DD' no fuso local (getLocalDateKey)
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

export interface CreateSubscriberInput {
  name: string
  phone?: string | null
  planName: string
  dailyQuotaMs?: number | null
  allowedCategories: StationCategory[]
  status?: SubscriberStatus
  validUntil?: number | null
  notes?: string | null
}

export interface UpdateSubscriberInput {
  id: string
  name?: string
  phone?: string | null
  planName?: string
  dailyQuotaMs?: number | null
  allowedCategories?: StationCategory[]
  status?: SubscriberStatus
  validUntil?: number | null
  notes?: string | null
}

// Botão "Habilitar": inicia a contagem diária do assinante em uma estação.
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
// Histórico diário em pasta .csv (mínimo exigido por PlaceSnapshot na F7.1)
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

// Contratos de leitura/verificação usados pela UI (movidos de main/dailyHistory.ts).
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

export interface DailyCsvVerifyResult {
  status: DailyCsvFileStatus
  rowCount: number
  issues: string[]
}
