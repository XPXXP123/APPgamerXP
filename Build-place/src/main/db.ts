// Banco local SQLite (sql.js / WASM) — roda puro no Node/Vitest, sem Electron.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import initSqlJs, { type BindParams, type Database, type SqlValue } from 'sql.js'
import type {
  Booking,
  BookingAllocationMode,
  BookingSessionLink,
  BookingStatus,
  CreateBookingInput,
  ListBookingsFilter,
  PlaceConfig
} from '../shared/place'
import type {
  ClientSession,
  CreateSessionInput,
  CreateStationInput,
  CreateSubscriberInput,
  GameTemplateId,
  HudPreset,
  HudState,
  IncidentAction,
  IncidentLog,
  SaveHudPresetInput,
  SessionFinishReason,
  SessionMode,
  SessionStatus,
  Station,
  StationCategory,
  Subscriber,
  SubscriberDailyUsage,
  SubscriberStatus,
  UpdateStationInput,
  UpdateSubscriberInput
} from '../shared/types'

export interface GamerXpDbOptions {
  dbPath: string
  backupPath?: string
  wasmPath?: string
}

// Vínculo reserva <-> estação (tabela booking_stations).
export interface BookingStationLink {
  bookingId: string
  stationId: string
}

// Booking do contrato + vínculos e metadados de ciclo de vida persistidos no banco.
export interface BookingRecord extends Booking {
  sessionIds: string[]
  lateAlertSentAt: number | null
  checkedInAt: number | null
  cancelledAt: number | null
  cancelledReason: string | null
}

// Dispositivo pareado no Place (F8.1). O token em claro nunca é persistido:
// apenas o hash SHA-256 em hex.
export interface PlaceDeviceRecord {
  id: string
  deviceName: string
  platform: string
  tokenHash: string
  createdAt: number
  lastSeenAt: number | null
  revokedAt: number | null
}

export interface InsertPlaceDeviceInput {
  id: string
  deviceName: string
  platform: string
  tokenHash: string
  createdAt?: number
}

// Formato do backup JSON gravado por writeBackup().
interface BackupSnapshot {
  stations: Station[]
  sessions: ClientSession[]
  incidents: IncidentLog[]
  hudPresets: HudPreset[]
  settings: Record<string, string>
  bookings: BookingRecord[]
  bookingStations: BookingStationLink[]
  bookingSessions: BookingSessionLink[]
  subscribers: Subscriber[]
  subscriberDailyUsage: SubscriberDailyUsage[]
}

// Backups v0.1.0 não têm os campos de agendamento: ausente vira [].
// Presente com tipo errado invalida o snapshot (evita restaurar dados corrompidos).
function parseBackupArray<T>(value: unknown): T[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return null
  return value as T[]
}

// Backups v0.1.0 também não têm modo/assinante/motivo de término de sessão:
// cada campo ausente cai no default seguro em vez de invalidar o snapshot.
function normalizeBackupSession(value: unknown): ClientSession | null {
  if (!value || typeof value !== 'object') return null
  const session = value as Partial<ClientSession> & Record<string, unknown>
  if (typeof session.id !== 'string') return null
  const mode: SessionMode =
    session.mode === 'unlimited' || session.mode === 'subscriber' ? session.mode : 'timed'
  const finishReason: SessionFinishReason | null =
    session.finishReason === 'manual' ||
    session.finishReason === 'expired' ||
    session.finishReason === 'day_rollover' ||
    session.finishReason === 'cancelled'
      ? session.finishReason
      : null
  return {
    ...(session as ClientSession),
    mode,
    subscriberId: session.subscriberId ?? null,
    finishReason
  }
}

function parseBackupSnapshot(value: unknown): BackupSnapshot | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (
    !Array.isArray(record.stations) ||
    !Array.isArray(record.sessions) ||
    !Array.isArray(record.incidents) ||
    !Array.isArray(record.hudPresets) ||
    !record.settings ||
    typeof record.settings !== 'object' ||
    Array.isArray(record.settings)
  ) {
    return null
  }
  const bookings = parseBackupArray<BookingRecord>(record.bookings)
  const bookingStations = parseBackupArray<BookingStationLink>(record.bookingStations)
  const bookingSessions = parseBackupArray<BookingSessionLink>(record.bookingSessions)
  // Backups anteriores a F7.8 não têm assinantes: ausente vira [].
  const subscribers = parseBackupArray<Subscriber>(record.subscribers)
  const subscriberDailyUsage = parseBackupArray<SubscriberDailyUsage>(record.subscriberDailyUsage)
  if (!bookings || !bookingStations || !bookingSessions || !subscribers || !subscriberDailyUsage) {
    return null
  }
  const sessions: ClientSession[] = []
  for (const rawSession of record.sessions) {
    const session = normalizeBackupSession(rawSession)
    if (!session) return null
    sessions.push(session)
  }
  return {
    stations: record.stations as Station[],
    sessions,
    incidents: record.incidents as IncidentLog[],
    hudPresets: record.hudPresets as HudPreset[],
    settings: record.settings as Record<string, string>,
    bookings,
    bookingStations,
    bookingSessions,
    subscribers,
    subscriberDailyUsage
  }
}

// ---------------------------------------------------------------------------
// SQL do schema
// ---------------------------------------------------------------------------

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS stations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  station_id TEXT NOT NULL,
  original_started_at INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  initial_duration_ms INTEGER NOT NULL,
  expected_end_at INTEGER NOT NULL,
  paused_remaining_ms INTEGER,
  status TEXT NOT NULL,
  notes TEXT,
  group_id TEXT,
  mode TEXT NOT NULL DEFAULT 'timed',
  subscriber_id TEXT,
  finish_reason TEXT
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  previous_station_id TEXT,
  new_station_id TEXT,
  bonus_ms INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hud_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  template_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hud_match_history (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  tournament_name TEXT NOT NULL,
  team_a_name TEXT NOT NULL,
  team_b_name TEXT NOT NULL,
  team_a_score INTEGER NOT NULL,
  team_b_score INTEGER NOT NULL,
  state_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_expected_end ON sessions(expected_end_at);
CREATE INDEX IF NOT EXISTS idx_incidents_session ON incidents(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_hud_match_history_created ON hud_match_history(created_at);
`

const STATION_COLUMNS = 'id, name, category, active, created_at, updated_at'
const SESSION_COLUMNS =
  'id, customer_name, station_id, original_started_at, started_at, initial_duration_ms, expected_end_at, paused_remaining_ms, status, notes, group_id, mode, subscriber_id, finish_reason'
const INCIDENT_COLUMNS =
  'id, session_id, action, reason, previous_station_id, new_station_id, bonus_ms, created_at'
const HUD_PRESET_COLUMNS = 'id, name, template_id, state_json, created_at, updated_at'
const BOOKING_COLUMNS =
  'id, customer_name, phone, starts_at, ends_at, mode, category, quantity, status, notes, created_at, updated_at, late_alert_sent_at, checked_in_at, cancelled_at, cancelled_reason'
const BOOKING_STATION_COLUMNS = 'booking_id, station_id'
const BOOKING_SESSION_COLUMNS = 'booking_id, session_id, station_id, linked_at, released_at'
const SUBSCRIBER_COLUMNS =
  'id, name, phone, plan_name, daily_quota_ms, allowed_categories_json, status, valid_until, notes, created_at, updated_at'
const SUB_DAILY_USAGE_COLUMNS =
  'subscriber_id, date_key, quota_ms, used_ms, active_session_id, enabled_at, last_updated_at'

// Passo 1 da migração de agendamentos: apenas tabelas (nunca índices aqui).
const BOOKINGS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  phone TEXT,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  mode TEXT NOT NULL,
  category TEXT,
  quantity INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  late_alert_sent_at INTEGER,
  checked_in_at INTEGER,
  cancelled_at INTEGER,
  cancelled_reason TEXT
);

CREATE TABLE IF NOT EXISTS booking_stations (
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  station_id TEXT NOT NULL,
  PRIMARY KEY (booking_id, station_id)
);

CREATE TABLE IF NOT EXISTS booking_sessions (
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  station_id TEXT NOT NULL,
  linked_at INTEGER NOT NULL,
  released_at INTEGER,
  PRIMARY KEY (booking_id, session_id)
);
`

// Passo 2: colunas que podem faltar em bancos criados por versões intermediárias.
const BOOKING_COLUMN_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['customer_name', "customer_name TEXT NOT NULL DEFAULT ''"],
  ['phone', 'phone TEXT'],
  ['starts_at', 'starts_at INTEGER NOT NULL DEFAULT 0'],
  ['ends_at', 'ends_at INTEGER NOT NULL DEFAULT 0'],
  ['mode', "mode TEXT NOT NULL DEFAULT 'specific_stations'"],
  ['category', 'category TEXT'],
  ['quantity', 'quantity INTEGER NOT NULL DEFAULT 0'],
  ['status', "status TEXT NOT NULL DEFAULT 'scheduled'"],
  ['notes', 'notes TEXT'],
  ['created_at', 'created_at INTEGER NOT NULL DEFAULT 0'],
  ['updated_at', 'updated_at INTEGER NOT NULL DEFAULT 0'],
  ['late_alert_sent_at', 'late_alert_sent_at INTEGER'],
  ['checked_in_at', 'checked_in_at INTEGER'],
  ['cancelled_at', 'cancelled_at INTEGER'],
  ['cancelled_reason', 'cancelled_reason TEXT']
]
const BOOKING_STATION_COLUMN_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['station_id', 'station_id TEXT']
]
const BOOKING_SESSION_COLUMN_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['station_id', 'station_id TEXT'],
  ['linked_at', 'linked_at INTEGER NOT NULL DEFAULT 0'],
  ['released_at', 'released_at INTEGER']
]

// Passo 3: índices SEMPRE por último, depois de qualquer ALTER TABLE.
const BOOKINGS_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_bookings_window ON bookings(starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE INDEX IF NOT EXISTS idx_booking_stations_station ON booking_stations(station_id);
CREATE INDEX IF NOT EXISTS idx_booking_sessions_booking ON booking_sessions(booking_id);
CREATE INDEX IF NOT EXISTS idx_booking_sessions_session ON booking_sessions(session_id);
`

function tableColumns(db: Database, table: string): string[] {
  const result = db.exec(`PRAGMA table_info(${table})`)
  return (result[0]?.values ?? []).map((row) => String(row[1]))
}

function ensureTableColumns(
  db: Database,
  table: string,
  migrations: ReadonlyArray<readonly [string, string]>
): boolean {
  const columns = tableColumns(db, table)
  let migrated = false
  for (const [name, ddl] of migrations) {
    if (columns.includes(name)) continue
    db.run(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
    columns.push(name)
    migrated = true
  }
  return migrated
}

// Migração idempotente de agendamentos: tabelas -> ALTER TABLE -> índices.
function migrateBookings(db: Database): boolean {
  const existingTables = new Set(
    (db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values ?? []).map((row) =>
      String(row[0])
    )
  )

  // Passo 1: tabelas.
  db.run(BOOKINGS_SCHEMA_SQL)
  let migrated =
    !existingTables.has('bookings') ||
    !existingTables.has('booking_stations') ||
    !existingTables.has('booking_sessions')

  // Passo 2: colunas legadas.
  if (ensureTableColumns(db, 'bookings', BOOKING_COLUMN_MIGRATIONS)) migrated = true
  if (ensureTableColumns(db, 'booking_stations', BOOKING_STATION_COLUMN_MIGRATIONS)) migrated = true
  if (ensureTableColumns(db, 'booking_sessions', BOOKING_SESSION_COLUMN_MIGRATIONS)) migrated = true

  // Passo 3: índices (depois do ALTER, nunca antes).
  db.run(BOOKINGS_INDEXES_SQL)
  return migrated
}

// Assinantes e tempo diário (Seção 5.7): mesmos 3 passos da migração de reservas.
const SUBSCRIBERS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS subscribers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  plan_name TEXT NOT NULL,
  daily_quota_ms INTEGER,
  allowed_categories_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  valid_until INTEGER,
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriber_daily_usage (
  subscriber_id TEXT NOT NULL,
  date_key TEXT NOT NULL,
  quota_ms INTEGER,
  used_ms INTEGER NOT NULL DEFAULT 0,
  active_session_id TEXT,
  enabled_at INTEGER,
  last_updated_at INTEGER NOT NULL,
  PRIMARY KEY (subscriber_id, date_key)
);
`

const SUBSCRIBER_COLUMN_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['name', "name TEXT NOT NULL DEFAULT ''"],
  ['phone', 'phone TEXT'],
  ['plan_name', "plan_name TEXT NOT NULL DEFAULT ''"],
  ['daily_quota_ms', 'daily_quota_ms INTEGER'],
  ['allowed_categories_json', "allowed_categories_json TEXT NOT NULL DEFAULT '[]'"],
  ['status', "status TEXT NOT NULL DEFAULT 'active'"],
  ['valid_until', 'valid_until INTEGER'],
  ['notes', 'notes TEXT'],
  ['created_at', 'created_at INTEGER NOT NULL DEFAULT 0'],
  ['updated_at', 'updated_at INTEGER NOT NULL DEFAULT 0']
]
const SUB_DAILY_USAGE_COLUMN_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['quota_ms', 'quota_ms INTEGER'],
  ['used_ms', 'used_ms INTEGER NOT NULL DEFAULT 0'],
  ['active_session_id', 'active_session_id TEXT'],
  ['enabled_at', 'enabled_at INTEGER'],
  ['last_updated_at', 'last_updated_at INTEGER NOT NULL DEFAULT 0']
]

const SUBSCRIBERS_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_subscribers_status ON subscribers(status);
CREATE INDEX IF NOT EXISTS idx_sub_usage_date ON subscriber_daily_usage(date_key);
CREATE INDEX IF NOT EXISTS idx_sub_usage_session ON subscriber_daily_usage(active_session_id);
`

function migrateSubscribers(db: Database): boolean {
  const existingTables = new Set(
    (db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values ?? []).map((row) =>
      String(row[0])
    )
  )

  // Passo 1: tabelas.
  db.run(SUBSCRIBERS_SCHEMA_SQL)
  let migrated =
    !existingTables.has('subscribers') || !existingTables.has('subscriber_daily_usage')

  // Passo 2: colunas legadas.
  if (ensureTableColumns(db, 'subscribers', SUBSCRIBER_COLUMN_MIGRATIONS)) migrated = true
  if (ensureTableColumns(db, 'subscriber_daily_usage', SUB_DAILY_USAGE_COLUMN_MIGRATIONS)) {
    migrated = true
  }

  // Passo 3: índices (depois do ALTER, nunca antes).
  db.run(SUBSCRIBERS_INDEXES_SQL)
  return migrated
}

// Dispositivos pareados do Place (F8.1): mesmos 3 passos das demais migrações.
const PLACE_DEVICES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS place_devices (
  id TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NULL,
  revoked_at INTEGER NULL
);
`

const PLACE_DEVICE_COLUMN_MIGRATIONS: ReadonlyArray<readonly [string, string]> = [
  ['device_name', "device_name TEXT NOT NULL DEFAULT ''"],
  ['platform', "platform TEXT NOT NULL DEFAULT 'unknown'"],
  ['token_hash', "token_hash TEXT NOT NULL DEFAULT ''"],
  ['created_at', 'created_at INTEGER NOT NULL DEFAULT 0'],
  ['last_seen_at', 'last_seen_at INTEGER'],
  ['revoked_at', 'revoked_at INTEGER']
]

const PLACE_DEVICES_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_place_devices_token_hash ON place_devices(token_hash);
CREATE INDEX IF NOT EXISTS idx_place_devices_revoked ON place_devices(revoked_at);
`

const PLACE_DEVICE_COLUMNS =
  'id, device_name, platform, token_hash, created_at, last_seen_at, revoked_at'

function migratePlaceDevices(db: Database): boolean {
  const existingTables = new Set(
    (db.exec("SELECT name FROM sqlite_master WHERE type = 'table'")[0]?.values ?? []).map((row) =>
      String(row[0])
    )
  )

  // Passo 1: tabela.
  db.run(PLACE_DEVICES_SCHEMA_SQL)
  let migrated = !existingTables.has('place_devices')

  // Passo 2: colunas legadas.
  if (ensureTableColumns(db, 'place_devices', PLACE_DEVICE_COLUMN_MIGRATIONS)) migrated = true

  // Passo 3: índices (depois do ALTER, nunca antes).
  db.run(PLACE_DEVICES_INDEXES_SQL)
  return migrated
}

function migrateSessions(db: Database): boolean {
  const result = db.exec('PRAGMA table_info(sessions)')
  const columns = (result[0]?.values ?? []).map((row) => String(row[1]))
  let migrated = false
  if (!columns.includes('group_id')) {
    db.run('ALTER TABLE sessions ADD COLUMN group_id TEXT')
    columns.push('group_id')
    migrated = true
  }
  if (!columns.includes('mode')) {
    db.run("ALTER TABLE sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'timed'")
    columns.push('mode')
    migrated = true
  }
  if (!columns.includes('subscriber_id')) {
    db.run('ALTER TABLE sessions ADD COLUMN subscriber_id TEXT')
    columns.push('subscriber_id')
    migrated = true
  }
  if (!columns.includes('finish_reason')) {
    db.run('ALTER TABLE sessions ADD COLUMN finish_reason TEXT')
    columns.push('finish_reason')
    migrated = true
  }
  // Índices SEMPRE depois de qualquer ALTER TABLE.
  db.run('CREATE INDEX IF NOT EXISTS idx_sessions_group ON sessions(group_id)')
  db.run('CREATE INDEX IF NOT EXISTS idx_sessions_mode ON sessions(mode)')
  db.run('CREATE INDEX IF NOT EXISTS idx_sessions_subscriber ON sessions(subscriber_id)')
  return migrated
}

// Fim do dia local de `nowMs` (00:00:00.000 do dia seguinte), usado como
// expectedEndAt de sessões sem contagem regressiva (Ilimitado/assinante livre).
export function getEndOfLocalDayMs(nowMs: number): number {
  const date = new Date(nowMs)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, 0).getTime()
}

// ---------------------------------------------------------------------------
// Mapeadores linha -> contrato
// ---------------------------------------------------------------------------

function mapStation(row: SqlValue[]): Station {
  return {
    id: row[0] as string,
    name: row[1] as string,
    category: row[2] as StationCategory,
    active: Number(row[3]) === 1,
    createdAt: Number(row[4]),
    updatedAt: Number(row[5])
  }
}

function mapSession(row: SqlValue[]): ClientSession {
  const rawMode = row[11]
  const mode: SessionMode =
    rawMode === 'unlimited' || rawMode === 'subscriber' ? rawMode : 'timed'
  const rawFinishReason = row[13]
  const finishReason: SessionFinishReason | null =
    rawFinishReason === 'manual' ||
    rawFinishReason === 'expired' ||
    rawFinishReason === 'day_rollover' ||
    rawFinishReason === 'cancelled'
      ? rawFinishReason
      : null
  return {
    id: row[0] as string,
    customerName: row[1] as string,
    stationId: row[2] as string,
    originalStartedAt: Number(row[3]),
    startedAt: Number(row[4]),
    initialDurationMs: Number(row[5]),
    expectedEndAt: Number(row[6]),
    pausedRemainingMs: row[7] === null ? null : Number(row[7]),
    status: row[8] as SessionStatus,
    notes: row[9] === null ? null : (row[9] as string),
    groupId: row[10] === null || row[10] === undefined ? null : (row[10] as string),
    mode,
    subscriberId: row[12] === null || row[12] === undefined ? null : (row[12] as string),
    finishReason
  }
}

function mapIncident(row: SqlValue[]): IncidentLog {
  return {
    id: row[0] as string,
    sessionId: row[1] as string,
    action: row[2] as IncidentAction,
    reason: row[3] as string,
    previousStationId: row[4] === null ? null : (row[4] as string),
    newStationId: row[5] === null ? null : (row[5] as string),
    bonusMs: row[6] === null ? null : Number(row[6]),
    createdAt: Number(row[7])
  }
}

function mapHudPreset(row: SqlValue[]): HudPreset {
  return {
    id: row[0] as string,
    name: row[1] as string,
    templateId: row[2] as GameTemplateId,
    state: JSON.parse(row[3] as string) as HudState,
    createdAt: Number(row[4]),
    updatedAt: Number(row[5])
  }
}

function mapBooking(row: SqlValue[]): BookingRecord {
  return {
    id: row[0] as string,
    customerName: row[1] as string,
    phone: row[2] === null ? null : (row[2] as string),
    startsAt: Number(row[3]),
    endsAt: Number(row[4]),
    mode: row[5] as BookingAllocationMode,
    stationIds: [],
    category: row[6] === null ? null : (row[6] as StationCategory),
    quantity: Number(row[7]),
    status: row[8] as BookingStatus,
    notes: row[9] === null ? null : (row[9] as string),
    createdAt: Number(row[10]),
    updatedAt: Number(row[11]),
    lateAlertSentAt: row[12] === null ? null : Number(row[12]),
    checkedInAt: row[13] === null ? null : Number(row[13]),
    cancelledAt: row[14] === null ? null : Number(row[14]),
    cancelledReason: row[15] === null ? null : (row[15] as string),
    sessionIds: []
  }
}

function mapBookingSession(row: SqlValue[]): BookingSessionLink {
  return {
    bookingId: row[0] as string,
    sessionId: row[1] as string,
    stationId: row[2] as string,
    linkedAt: Number(row[3]),
    releasedAt: row[4] === null ? null : Number(row[4])
  }
}

// Fuso local sem depender de dailyHistory.ts (evita ciclo de import).
function localDateKey(ms: number): string {
  const date = new Date(ms)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function parseAllowedCategories(raw: SqlValue): StationCategory[] {
  if (typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is StationCategory => typeof item === 'string')
  } catch {
    return []
  }
}

function mapSubscriber(row: SqlValue[]): Subscriber {
  return {
    id: row[0] as string,
    name: row[1] as string,
    phone: row[2] === null || row[2] === undefined ? null : (row[2] as string),
    planName: row[3] as string,
    dailyQuotaMs: row[4] === null || row[4] === undefined ? null : Number(row[4]),
    allowedCategories: parseAllowedCategories(row[5]),
    status: row[6] as SubscriberStatus,
    validUntil: row[7] === null || row[7] === undefined ? null : Number(row[7]),
    notes: row[8] === null || row[8] === undefined ? null : (row[8] as string),
    createdAt: Number(row[9]),
    updatedAt: Number(row[10])
  }
}

function mapSubscriberDailyUsage(row: SqlValue[]): SubscriberDailyUsage {
  return {
    subscriberId: row[0] as string,
    dateKey: row[1] as string,
    quotaMs: row[2] === null || row[2] === undefined ? null : Number(row[2]),
    usedMs: Number(row[3]),
    activeSessionId: row[4] === null || row[4] === undefined ? null : (row[4] as string),
    enabledAt: row[5] === null || row[5] === undefined ? null : Number(row[5]),
    lastUpdatedAt: Number(row[6])
  }
}

function mapPlaceDevice(row: SqlValue[]): PlaceDeviceRecord {
  return {
    id: row[0] as string,
    deviceName: row[1] as string,
    platform: row[2] as string,
    tokenHash: row[3] as string,
    createdAt: Number(row[4]),
    lastSeenAt: row[5] === null || row[5] === undefined ? null : Number(row[5]),
    revokedAt: row[6] === null || row[6] === undefined ? null : Number(row[6])
  }
}

// Tempo efetivamente consumido da sessão (desconta pausa por incidente).
function consumedSessionMs(session: ClientSession, endedAt: number): number {
  if (session.initialDurationMs === 0) {
    // Sem contagem regressiva: tempo de parede desde o início.
    return Math.max(0, endedAt - session.startedAt)
  }
  const remaining =
    session.status === 'paused_incident'
      ? Math.max(0, session.pausedRemainingMs ?? 0)
      : Math.max(0, session.expectedEndAt - endedAt)
  return Math.min(session.initialDurationMs, Math.max(0, session.initialDurationMs - remaining))
}

// ---------------------------------------------------------------------------
// Place: configuração persistida em app_settings (F8.1)
// ---------------------------------------------------------------------------

export const PLACE_CONFIG_SETTING_KEY = 'place.config'
export const DEFAULT_PLACE_NAME = 'GamerXP Arena'
export const DEFAULT_PLACE_PORT = 4646
export const DEFAULT_PLACE_APP_VERSION = '0.1.0'

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNullableString(value: unknown, fallback: string | null): string | null {
  if (value === null) return null
  if (typeof value === 'string' && value.trim().length > 0) return value
  return fallback
}

function readFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function readStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback
  const items = value.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0
  )
  return [...new Set(items)]
}

// Normaliza o JSON persistido contra defaults seguros: qualquer campo
// ausente/inválido cai no fallback em vez de corromper a configuração.
function normalizePlaceConfig(raw: unknown, fallback: PlaceConfig): PlaceConfig {
  if (!isPlainRecord(raw)) return { ...fallback }

  const placeId =
    typeof raw.placeId === 'string' && raw.placeId.trim().length > 0
      ? raw.placeId
      : fallback.placeId
  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0 ? raw.name : fallback.name
  const mode: PlaceConfig['mode'] =
    raw.mode === 'server' || raw.mode === 'standalone' ? raw.mode : fallback.mode
  const host =
    typeof raw.host === 'string' && raw.host.trim().length > 0 ? raw.host : fallback.host
  const port =
    typeof raw.port === 'number' &&
    Number.isInteger(raw.port) &&
    raw.port > 0 &&
    raw.port <= 65_535
      ? raw.port
      : fallback.port
  const scheme: PlaceConfig['scheme'] =
    raw.scheme === 'http' || raw.scheme === 'https' ? raw.scheme : fallback.scheme

  return {
    placeId,
    name,
    mode,
    host,
    port,
    scheme,
    tailscaleHost: readNullableString(raw.tailscaleHost, fallback.tailscaleHost),
    lanHosts: readStringArray(raw.lanHosts, fallback.lanHosts),
    publicUrl: readNullableString(raw.publicUrl, fallback.publicUrl),
    startedAt: readFiniteNumber(raw.startedAt, fallback.startedAt),
    appVersion:
      typeof raw.appVersion === 'string' && raw.appVersion.trim().length > 0
        ? raw.appVersion
        : fallback.appVersion,
    allowRemoteWrites:
      typeof raw.allowRemoteWrites === 'boolean'
        ? raw.allowRemoteWrites
        : fallback.allowRemoteWrites,
    createdAt: readFiniteNumber(raw.createdAt, fallback.createdAt),
    updatedAt: readFiniteNumber(raw.updatedAt, fallback.updatedAt)
  }
}

function defaultPlaceConfig(now: number, overrides: Partial<PlaceConfig> = {}): PlaceConfig {
  const base: PlaceConfig = {
    placeId: `plc_${randomUUID()}`,
    name: DEFAULT_PLACE_NAME,
    // Modo seguro: sem exposição HTTP. O contrato atual só conhece
    // 'server' | 'standalone' (o antigo 'local_only' equivale a 'standalone').
    mode: 'standalone',
    host: '127.0.0.1',
    port: DEFAULT_PLACE_PORT,
    scheme: 'http',
    tailscaleHost: null,
    lanHosts: [],
    publicUrl: null,
    startedAt: now,
    appVersion: DEFAULT_PLACE_APP_VERSION,
    allowRemoteWrites: false,
    createdAt: now,
    updatedAt: now
  }
  return normalizePlaceConfig(overrides, base)
}

// ---------------------------------------------------------------------------
// Banco
// ---------------------------------------------------------------------------

export class GamerXpDatabase {
  private readonly db: Database
  private readonly dbPath: string
  private readonly backupPath: string | null
  private closed = false
  private inTransaction = false

  private constructor(db: Database, dbPath: string, backupPath: string | null) {
    this.db = db
    this.dbPath = dbPath
    this.backupPath = backupPath
  }

  static async open(options: GamerXpDbOptions): Promise<GamerXpDatabase> {
    const wasmPath =
      options.wasmPath ??
      path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
    const wasmBuffer = fs.readFileSync(wasmPath)
    // Passar o binário evita falhas de resolução de caminho no Windows/Electron empacotado.
    const wasmBinary = wasmBuffer.buffer.slice(
      wasmBuffer.byteOffset,
      wasmBuffer.byteOffset + wasmBuffer.byteLength
    ) as ArrayBuffer
    const SQL = await initSqlJs({ wasmBinary })

    const dbPath = path.resolve(options.dbPath)
    const backupPath = options.backupPath ? path.resolve(options.backupPath) : null

    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    if (backupPath) {
      fs.mkdirSync(path.dirname(backupPath), { recursive: true })
    }

    let database: Database
    let recoveredFromCorruptFile = false
    let migrated = false

    if (fs.existsSync(dbPath)) {
      let loaded: Database | null = null
      try {
        loaded = new SQL.Database(new Uint8Array(fs.readFileSync(dbPath)))
        // Força a validação do arquivo SQLite: lixo binário falha aqui.
        loaded.exec(SCHEMA_SQL)
        migrated = migrateSessions(loaded)
        if (migrateBookings(loaded)) migrated = true
        if (migrateSubscribers(loaded)) migrated = true
        if (migratePlaceDevices(loaded)) migrated = true
        loaded.exec("SELECT name FROM sqlite_master WHERE type = 'table'")
        database = loaded
      } catch {
        try {
          loaded?.close()
        } catch {
          // Arquivo parcialmente carregado: descarta e segue com um banco novo.
        }
        const corruptPath = `${dbPath}.corrupt-${Date.now()}`
        fs.renameSync(dbPath, corruptPath)
        console.warn(`[db] Arquivo SQLite corrompido movido para: ${corruptPath}`)
        database = new SQL.Database()
        database.exec(SCHEMA_SQL)
        migrateSessions(database)
        migrateBookings(database)
        migrateSubscribers(database)
        migratePlaceDevices(database)
        recoveredFromCorruptFile = true
      }
    } else {
      database = new SQL.Database()
    }

    const instance = new GamerXpDatabase(database, dbPath, backupPath)
    try {
      if (!recoveredFromCorruptFile) {
        const schemaMigrated = instance.initSchema()
        migrated = migrated || schemaMigrated
      }
      if (recoveredFromCorruptFile) {
        try {
          instance.restoreBackupIfAvailable()
        } catch (restoreError) {
          console.warn('[db] Falha ao restaurar backup JSON; iniciando com seed padrão:', restoreError)
        }
      }
      // Backup ausente/vazio ou banco novo: mantém o seed inicial.
      instance.seedIfEmpty()
      if (recoveredFromCorruptFile || migrated) {
        // Regrava o .sqlite íntegro após a recuperação ou migração.
        instance.save()
      }
    } catch (error) {
      database.close()
      throw error
    }
    return instance
  }

  // -------------------------------------------------------------------------
  // Infra interna
  // -------------------------------------------------------------------------

  private initSchema(): boolean {
    this.db.run(SCHEMA_SQL)
    const sessionsMigrated = migrateSessions(this.db)
    const bookingsMigrated = migrateBookings(this.db)
    const subscribersMigrated = migrateSubscribers(this.db)
    const placeDevicesMigrated = migratePlaceDevices(this.db)
    return sessionsMigrated || bookingsMigrated || subscribersMigrated || placeDevicesMigrated
  }

  private seedIfEmpty(): void {
    const count = Number(
      this.query('SELECT COUNT(*) FROM stations', null, (row) => Number(row[0]))[0] ?? 0
    )
    if (count > 0) return

    const now = Date.now()
    const seeds: Array<{ name: string; category: StationCategory }> = [
      { name: 'PC-01', category: 'pc' },
      { name: 'PC-02', category: 'pc' },
      { name: 'PC-03', category: 'pc' },
      { name: 'PC-04', category: 'pc' },
      { name: 'PC-05', category: 'pc' },
      { name: 'PC-06', category: 'pc' },
      { name: 'Console-01', category: 'console' },
      { name: 'Console-02', category: 'console' },
      { name: 'VR-01', category: 'vr' },
      { name: 'VR/Console-01', category: 'vr_console' },
      { name: 'Kart/Kard-01', category: 'kart_kard' }
    ]

    this.db.run('BEGIN')
    try {
      for (const seed of seeds) {
        this.db.run(
          `INSERT INTO stations (${STATION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`,
          [randomUUID(), seed.name, seed.category, 1, now, now]
        )
      }
      this.db.run('COMMIT')
    } catch (error) {
      this.db.run('ROLLBACK')
      throw error
    }
    this.save()
  }

  private query<T>(
    sql: string,
    params: BindParams,
    mapper: (row: SqlValue[]) => T
  ): T[] {
    const stmt = this.db.prepare(sql)
    try {
      if (params) {
        stmt.bind(params)
      }
      const rows: T[] = []
      while (stmt.step()) {
        rows.push(mapper(stmt.get()))
      }
      return rows
    } finally {
      stmt.free()
    }
  }

  private run(sql: string, params?: BindParams): number {
    this.db.run(sql, params ?? undefined)
    return this.db.getRowsModified()
  }

  private save(): void {
    if (this.closed || this.inTransaction) return

    const exported = Buffer.from(this.db.export())
    const tmpPath = `${this.dbPath}.tmp`
    fs.writeFileSync(tmpPath, exported)
    fs.renameSync(tmpPath, this.dbPath)

    if (this.backupPath) {
      this.writeBackup()
    }
  }

  transaction<T>(fn: () => T): T {
    if (this.inTransaction) {
      return fn()
    }
    this.inTransaction = true
    this.db.run('BEGIN')
    let committed = false
    let result: T
    try {
      result = fn()
      this.db.run('COMMIT')
      committed = true
    } catch (error) {
      if (!committed) {
        try {
          this.db.run('ROLLBACK')
        } catch {
          // Ignora falha de rollback caso o SQLite já tenha revertido.
        }
      }
      this.inTransaction = false
      throw error
    }
    this.inTransaction = false
    this.save()
    return result
  }

  private writeBackup(): void {
    if (!this.backupPath) return

    const backup = {
      exportedAt: Date.now(),
      stations: this.listStations(),
      sessions: this.listSessions(true),
      incidents: this.listIncidents(),
      hudPresets: this.listHudPresets(),
      settings: this.allSettings(),
      bookings: this.listBookings(),
      bookingStations: this.listBookingStations(),
      bookingSessions: this.listBookingSessions(),
      subscribers: this.listSubscribers(),
      subscriberDailyUsage: this.listSubscriberDailyUsage()
    }
    const tmpPath = `${this.backupPath}.tmp`
    fs.writeFileSync(tmpPath, JSON.stringify(backup, null, 2), 'utf8')
    fs.renameSync(tmpPath, this.backupPath)
  }

  private allSettings(): Record<string, string> {
    const rows = this.query(
      'SELECT key, value FROM app_settings ORDER BY key ASC',
      null,
      (row) => [row[0] as string, row[1] as string] as const
    )
    const settings: Record<string, string> = {}
    for (const [key, value] of rows) {
      settings[key] = value
    }
    return settings
  }

  // Restaura o backup JSON após corrupção do .sqlite. Retorna false se ausente/inválido.
  private restoreBackupIfAvailable(): boolean {
    if (!this.backupPath || !fs.existsSync(this.backupPath)) return false

    let data: BackupSnapshot | null = null
    try {
      data = parseBackupSnapshot(JSON.parse(fs.readFileSync(this.backupPath, 'utf8')) as unknown)
    } catch {
      data = null
    }
    if (!data) return false

    const snapshot = data
    this.transaction(() => {
      for (const station of snapshot.stations) {
        this.run(`INSERT OR REPLACE INTO stations (${STATION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`, [
          station.id,
          station.name,
          station.category,
          station.active ? 1 : 0,
          station.createdAt,
          station.updatedAt
        ])
      }
      for (const session of snapshot.sessions) {
        this.run(
          `INSERT OR REPLACE INTO sessions (${SESSION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            session.id,
            session.customerName,
            session.stationId,
            session.originalStartedAt,
            session.startedAt,
            session.initialDurationMs,
            session.expectedEndAt,
            session.pausedRemainingMs,
            session.status,
            session.notes,
            session.groupId ?? null,
            session.mode ?? 'timed',
            session.subscriberId ?? null,
            session.finishReason ?? null
          ]
        )
      }
      for (const incident of snapshot.incidents) {
        this.run(
          `INSERT OR REPLACE INTO incidents (${INCIDENT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            incident.id,
            incident.sessionId,
            incident.action,
            incident.reason,
            incident.previousStationId,
            incident.newStationId,
            incident.bonusMs,
            incident.createdAt
          ]
        )
      }
      for (const preset of snapshot.hudPresets) {
        this.run(
          `INSERT OR REPLACE INTO hud_presets (${HUD_PRESET_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`,
          [
            preset.id,
            preset.name,
            preset.templateId,
            JSON.stringify(preset.state),
            preset.createdAt,
            preset.updatedAt
          ]
        )
      }
      const settingsUpdatedAt = Date.now()
      for (const [key, value] of Object.entries(snapshot.settings)) {
        this.run(
          'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
          [key, value, settingsUpdatedAt]
        )
      }
      // Backups v0.1.0 chegam com listas vazias: o laço simplesmente não roda.
      for (const booking of snapshot.bookings) {
        this.run(
          `INSERT OR REPLACE INTO bookings (${BOOKING_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            booking.id,
            booking.customerName,
            booking.phone ?? null,
            booking.startsAt,
            booking.endsAt,
            booking.mode,
            booking.category ?? null,
            booking.quantity ?? 0,
            booking.status,
            booking.notes ?? null,
            booking.createdAt,
            booking.updatedAt,
            booking.lateAlertSentAt ?? null,
            booking.checkedInAt ?? null,
            booking.cancelledAt ?? null,
            booking.cancelledReason ?? null
          ]
        )
      }
      for (const link of snapshot.bookingStations) {
        this.run(
          `INSERT OR REPLACE INTO booking_stations (${BOOKING_STATION_COLUMNS}) VALUES (?, ?)`,
          [link.bookingId, link.stationId]
        )
      }
      for (const link of snapshot.bookingSessions) {
        this.run(
          `INSERT OR REPLACE INTO booking_sessions (${BOOKING_SESSION_COLUMNS}) VALUES (?, ?, ?, ?, ?)`,
          [link.bookingId, link.sessionId, link.stationId, link.linkedAt, link.releasedAt ?? null]
        )
      }
      // Backups anteriores a F7.8 chegam com listas vazias.
      for (const subscriber of snapshot.subscribers) {
        this.run(
          `INSERT OR REPLACE INTO subscribers (${SUBSCRIBER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            subscriber.id,
            subscriber.name,
            subscriber.phone ?? null,
            subscriber.planName,
            subscriber.dailyQuotaMs ?? null,
            JSON.stringify(subscriber.allowedCategories ?? []),
            subscriber.status,
            subscriber.validUntil ?? null,
            subscriber.notes ?? null,
            subscriber.createdAt,
            subscriber.updatedAt
          ]
        )
      }
      for (const usage of snapshot.subscriberDailyUsage) {
        this.run(
          `INSERT OR REPLACE INTO subscriber_daily_usage (${SUB_DAILY_USAGE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            usage.subscriberId,
            usage.dateKey,
            usage.quotaMs ?? null,
            usage.usedMs,
            usage.activeSessionId ?? null,
            usage.enabledAt ?? null,
            usage.lastUpdatedAt
          ]
        )
      }
    })
    return true
  }

  // -------------------------------------------------------------------------
  // Estações
  // -------------------------------------------------------------------------

  listStations(): Station[] {
    return this.query(
      `SELECT ${STATION_COLUMNS} FROM stations ORDER BY name ASC`,
      null,
      mapStation
    )
  }

  getStation(id: string): Station | null {
    const rows = this.query(
      `SELECT ${STATION_COLUMNS} FROM stations WHERE id = ? LIMIT 1`,
      [id],
      mapStation
    )
    return rows[0] ?? null
  }

  createStation(input: CreateStationInput): Station {
    const now = Date.now()
    const station: Station = {
      id: randomUUID(),
      name: input.name,
      category: input.category,
      active: input.active ?? true,
      createdAt: now,
      updatedAt: now
    }

    this.run(`INSERT INTO stations (${STATION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`, [
      station.id,
      station.name,
      station.category,
      station.active ? 1 : 0,
      station.createdAt,
      station.updatedAt
    ])
    this.save()
    return station
  }

  updateStation(input: UpdateStationInput): Station {
    const existing = this.getStation(input.id)
    if (!existing) {
      throw new Error(`Estação não encontrada: ${input.id}`)
    }

    const updated: Station = {
      id: existing.id,
      name: input.name ?? existing.name,
      category: input.category ?? existing.category,
      active: input.active ?? existing.active,
      createdAt: existing.createdAt,
      updatedAt: Date.now()
    }

    this.run(
      'UPDATE stations SET name = ?, category = ?, active = ?, updated_at = ? WHERE id = ?',
      [updated.name, updated.category, updated.active ? 1 : 0, updated.updatedAt, updated.id]
    )
    this.save()
    return updated
  }

  deleteStation(id: string): boolean {
    const changed = this.run('DELETE FROM stations WHERE id = ?', [id])
    if (changed > 0) {
      this.save()
    }
    return changed > 0
  }

  // -------------------------------------------------------------------------
  // Sessões
  // -------------------------------------------------------------------------

  listSessions(includeFinished = false): ClientSession[] {
    const sql = includeFinished
      ? `SELECT ${SESSION_COLUMNS} FROM sessions ORDER BY started_at DESC`
      : `SELECT ${SESSION_COLUMNS} FROM sessions WHERE status <> 'finished' ORDER BY started_at DESC`
    return this.query(sql, null, mapSession)
  }

  listSessionsByGroup(groupId: string): ClientSession[] {
    return this.query(
      `SELECT ${SESSION_COLUMNS} FROM sessions WHERE group_id = ? ORDER BY started_at ASC`,
      [groupId],
      mapSession
    )
  }

  getSession(id: string): ClientSession | null {
    const rows = this.query(
      `SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = ? LIMIT 1`,
      [id],
      mapSession
    )
    return rows[0] ?? null
  }

  createSession(input: CreateSessionInput): ClientSession {
    const startTs =
      typeof input.startedAt === 'number' &&
      Number.isFinite(input.startedAt) &&
      input.startedAt > 0
        ? input.startedAt
        : Date.now()
    const mode = input.mode ?? 'timed'
    // Ilimitado (ou assinante sem cota fixa, sinalizado por durationMs = 0):
    // sem contagem regressiva; o fim lógico é a virada do dia local.
    const countdownless =
      mode === 'unlimited' || (mode === 'subscriber' && input.durationMs === 0)
    const session: ClientSession = {
      id: randomUUID(),
      customerName: input.customerName,
      stationId: input.stationId,
      originalStartedAt: startTs,
      startedAt: startTs,
      initialDurationMs: countdownless ? 0 : input.durationMs,
      expectedEndAt: countdownless ? getEndOfLocalDayMs(startTs) : startTs + input.durationMs,
      pausedRemainingMs: null,
      status: 'active',
      notes: input.notes ?? null,
      groupId: input.groupId ?? null,
      mode,
      subscriberId: input.subscriberId ?? null,
      finishReason: null
    }

    this.run(
      `INSERT INTO sessions (${SESSION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        session.id,
        session.customerName,
        session.stationId,
        session.originalStartedAt,
        session.startedAt,
        session.initialDurationMs,
        session.expectedEndAt,
        session.pausedRemainingMs,
        session.status,
        session.notes,
        session.groupId ?? null,
        session.mode,
        session.subscriberId,
        session.finishReason
      ]
    )
    this.save()
    return session
  }

  updateSession(session: ClientSession): ClientSession {
    const changed = this.run(
      `UPDATE sessions SET customer_name = ?, station_id = ?, original_started_at = ?, started_at = ?,
        initial_duration_ms = ?, expected_end_at = ?, paused_remaining_ms = ?, status = ?, notes = ?, group_id = ?,
        mode = ?, subscriber_id = ?, finish_reason = ?
        WHERE id = ?`,
      [
        session.customerName,
        session.stationId,
        session.originalStartedAt,
        session.startedAt,
        session.initialDurationMs,
        session.expectedEndAt,
        session.pausedRemainingMs,
        session.status,
        session.notes,
        session.groupId ?? null,
        session.mode,
        session.subscriberId,
        session.finishReason,
        session.id
      ]
    )
    if (changed === 0) {
      throw new Error(`Sessão não encontrada: ${session.id}`)
    }
    this.save()
    return session
  }

  // Encerramento com motivo (default manual, preservando chamadas antigas).
  // Sessões de assinante acumulam o tempo consumido em subscriber_daily_usage
  // (cobre também o rollover do TimerEngine, que chama este método direto).
  finishSession(
    sessionId: string,
    finishReason: SessionFinishReason = 'manual',
    endedAt = Date.now()
  ): ClientSession {
    const session = this.getSession(sessionId)
    if (!session) {
      throw new Error(`Sessão não encontrada: ${sessionId}`)
    }
    const finished: ClientSession = {
      ...session,
      status: 'finished',
      pausedRemainingMs: null,
      finishReason
    }
    if (session.mode === 'subscriber' && session.subscriberId && session.status !== 'finished') {
      return this.transaction(() => {
        const saved = this.updateSession(finished)
        this.recordSubscriberSessionUsageInternal(saved, endedAt)
        return saved
      })
    }
    return this.updateSession(finished)
  }

  finishSessionGroup(
    groupId: string,
    finishReason: SessionFinishReason = 'manual',
    endedAt = Date.now()
  ): ClientSession[] {
    return this.transaction(() =>
      this.listSessionsByGroup(groupId)
        .filter((session) => session.status !== 'finished')
        .map((session) => this.finishSession(session.id, finishReason, endedAt))
    )
  }

  // -------------------------------------------------------------------------
  // Agendamentos
  // -------------------------------------------------------------------------

  private attachBookingLinks(bookings: BookingRecord[]): BookingRecord[] {
    if (bookings.length === 0) return bookings

    const byId = new Map(bookings.map((booking) => [booking.id, booking]))
    const ids = [...byId.keys()]
    const placeholders = ids.map(() => '?').join(', ')

    const stations = this.query(
      `SELECT ${BOOKING_STATION_COLUMNS} FROM booking_stations WHERE booking_id IN (${placeholders})
        ORDER BY rowid ASC`,
      ids,
      (row) => [row[0] as string, row[1] as string] as const
    )
    for (const [bookingId, stationId] of stations) {
      byId.get(bookingId)?.stationIds.push(stationId)
    }

    const sessions = this.query(
      `SELECT booking_id, session_id FROM booking_sessions WHERE booking_id IN (${placeholders})
        ORDER BY linked_at ASC, rowid ASC`,
      ids,
      (row) => [row[0] as string, row[1] as string] as const
    )
    for (const [bookingId, sessionId] of sessions) {
      byId.get(bookingId)?.sessionIds.push(sessionId)
    }

    return bookings
  }

  listBookings(filter?: ListBookingsFilter): BookingRecord[] {
    const where: string[] = []
    const params: SqlValue[] = []

    if (typeof filter?.from === 'number') {
      // Intervalo semiaberto [startsAt, endsAt): inclui reservas que sobrepõem a janela.
      where.push('ends_at > ?')
      params.push(filter.from)
    }
    if (typeof filter?.to === 'number') {
      where.push('starts_at < ?')
      params.push(filter.to)
    }
    if (filter?.status !== undefined) {
      const statuses = Array.isArray(filter.status) ? filter.status : [filter.status]
      if (statuses.length === 0) return []
      where.push(`status IN (${statuses.map(() => '?').join(', ')})`)
      params.push(...statuses)
    }

    const sql = `SELECT ${BOOKING_COLUMNS} FROM bookings${
      where.length > 0 ? ` WHERE ${where.join(' AND ')}` : ''
    } ORDER BY starts_at ASC, created_at ASC`
    return this.attachBookingLinks(this.query(sql, params.length > 0 ? params : null, mapBooking))
  }

  getBookingById(id: string): BookingRecord | null {
    const rows = this.query(
      `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = ? LIMIT 1`,
      [id],
      mapBooking
    )
    return this.attachBookingLinks(rows)[0] ?? null
  }

  createBooking(input: CreateBookingInput): BookingRecord {
    const now = Date.now()
    const id = randomUUID()
    const stationIds = [...new Set(input.stationIds ?? [])]

    this.transaction(() => {
      this.run(
        `INSERT INTO bookings (${BOOKING_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.customerName,
          input.phone ?? null,
          input.startsAt,
          input.endsAt,
          input.mode,
          input.category ?? null,
          input.quantity ?? 0,
          'scheduled',
          input.notes ?? null,
          now,
          now,
          null,
          null,
          null,
          null
        ]
      )
      for (const stationId of stationIds) {
        this.run(`INSERT INTO booking_stations (${BOOKING_STATION_COLUMNS}) VALUES (?, ?)`, [
          id,
          stationId
        ])
      }
    })

    const created = this.getBookingById(id)
    if (!created) throw new Error(`Falha ao criar reserva: ${id}`)
    return created
  }

  updateBookingStatus(id: string, status: BookingStatus, now = Date.now()): BookingRecord {
    if (!this.getBookingById(id)) throw new Error(`Reserva não encontrada: ${id}`)

    const sets = ['status = ?', 'updated_at = ?']
    const params: SqlValue[] = [status, now]
    if (status === 'active') {
      sets.push('checked_in_at = COALESCE(checked_in_at, ?)')
      params.push(now)
    }
    if (status === 'canceled') {
      sets.push('cancelled_at = COALESCE(cancelled_at, ?)')
      params.push(now)
    }
    params.push(id)

    this.run(`UPDATE bookings SET ${sets.join(', ')} WHERE id = ?`, params)
    this.save()
    return this.getBookingById(id) as BookingRecord
  }

  markBookingLateAlert(id: string, now = Date.now()): BookingRecord {
    const existing = this.getBookingById(id)
    if (!existing) throw new Error(`Reserva não encontrada: ${id}`)

    const status: BookingStatus = existing.status === 'scheduled' ? 'late_unacked' : existing.status
    this.run(
      `UPDATE bookings SET status = ?, late_alert_sent_at = COALESCE(late_alert_sent_at, ?), updated_at = ?
        WHERE id = ?`,
      [status, now, now, id]
    )
    this.save()
    return this.getBookingById(id) as BookingRecord
  }

  markBookingCheckedIn(id: string, now = Date.now()): BookingRecord {
    if (!this.getBookingById(id)) throw new Error(`Reserva não encontrada: ${id}`)

    this.run(
      `UPDATE bookings SET status = 'active', checked_in_at = COALESCE(checked_in_at, ?), updated_at = ?
        WHERE id = ?`,
      [now, now, id]
    )
    this.save()
    return this.getBookingById(id) as BookingRecord
  }

  cancelBooking(id: string, reason: string | null = null, now = Date.now()): BookingRecord {
    if (!this.getBookingById(id)) throw new Error(`Reserva não encontrada: ${id}`)

    this.run(
      `UPDATE bookings SET status = 'canceled', cancelled_at = COALESCE(cancelled_at, ?),
        cancelled_reason = COALESCE(cancelled_reason, ?), updated_at = ?
        WHERE id = ?`,
      [now, reason, now, id]
    )
    this.save()
    return this.getBookingById(id) as BookingRecord
  }

  markBookingNoShow(id: string, reason: string | null = null, now = Date.now()): BookingRecord {
    if (!this.getBookingById(id)) throw new Error(`Reserva não encontrada: ${id}`)

    this.run(
      `UPDATE bookings SET status = 'no_show', cancelled_reason = COALESCE(cancelled_reason, ?),
        updated_at = ?
        WHERE id = ?`,
      [reason, now, id]
    )
    this.save()
    return this.getBookingById(id) as BookingRecord
  }

  expireBooking(id: string, now = Date.now()): BookingRecord {
    if (!this.getBookingById(id)) throw new Error(`Reserva não encontrada: ${id}`)

    this.run(`UPDATE bookings SET status = 'expired_unacked', updated_at = ? WHERE id = ?`, [
      now,
      id
    ])
    this.save()
    return this.getBookingById(id) as BookingRecord
  }

  listBookingStations(bookingId?: string): BookingStationLink[] {
    const sql = `SELECT ${BOOKING_STATION_COLUMNS} FROM booking_stations${
      bookingId ? ' WHERE booking_id = ?' : ''
    } ORDER BY booking_id ASC, rowid ASC`
    return this.query(sql, bookingId ? [bookingId] : null, (row) => ({
      bookingId: row[0] as string,
      stationId: row[1] as string
    }))
  }

  insertBookingSession(link: BookingSessionLink): BookingSessionLink {
    this.run(
      `INSERT OR REPLACE INTO booking_sessions (${BOOKING_SESSION_COLUMNS}) VALUES (?, ?, ?, ?, ?)`,
      [link.bookingId, link.sessionId, link.stationId, link.linkedAt, link.releasedAt ?? null]
    )
    this.save()
    return link
  }

  listBookingSessions(bookingId?: string): BookingSessionLink[] {
    const sql = `SELECT ${BOOKING_SESSION_COLUMNS} FROM booking_sessions${
      bookingId ? ' WHERE booking_id = ?' : ''
    } ORDER BY linked_at ASC, rowid ASC`
    return this.query(sql, bookingId ? [bookingId] : null, mapBookingSession)
  }

  releaseBookingSession(bookingId: string, sessionId: string, releasedAt = Date.now()): boolean {
    const changed = this.run(
      `UPDATE booking_sessions SET released_at = ?
        WHERE booking_id = ? AND session_id = ? AND released_at IS NULL`,
      [releasedAt, bookingId, sessionId]
    )
    if (changed > 0) {
      this.save()
    }
    return changed > 0
  }

  // -------------------------------------------------------------------------
  // Incidentes
  // -------------------------------------------------------------------------

  listIncidents(sessionId?: string): IncidentLog[] {
    if (sessionId) {
      return this.query(
        `SELECT ${INCIDENT_COLUMNS} FROM incidents WHERE session_id = ?
          ORDER BY created_at DESC, rowid DESC`,
        [sessionId],
        mapIncident
      )
    }
    return this.query(
      `SELECT ${INCIDENT_COLUMNS} FROM incidents ORDER BY created_at DESC, rowid DESC`,
      null,
      mapIncident
    )
  }

  createIncident(
    data: Omit<IncidentLog, 'id' | 'createdAt'> & { createdAt?: number }
  ): IncidentLog {
    const incident: IncidentLog = {
      id: randomUUID(),
      sessionId: data.sessionId,
      action: data.action,
      reason: data.reason,
      previousStationId: data.previousStationId,
      newStationId: data.newStationId,
      bonusMs: data.bonusMs,
      createdAt: data.createdAt ?? Date.now()
    }

    this.run(`INSERT INTO incidents (${INCIDENT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
      incident.id,
      incident.sessionId,
      incident.action,
      incident.reason,
      incident.previousStationId,
      incident.newStationId,
      incident.bonusMs,
      incident.createdAt
    ])
    this.save()
    return incident
  }

  // -------------------------------------------------------------------------
  // Presets de HUD
  // -------------------------------------------------------------------------

  listHudPresets(): HudPreset[] {
    return this.query(
      `SELECT ${HUD_PRESET_COLUMNS} FROM hud_presets ORDER BY updated_at DESC, rowid DESC`,
      null,
      mapHudPreset
    )
  }

  private getHudPreset(id: string): HudPreset | null {
    const rows = this.query(
      `SELECT ${HUD_PRESET_COLUMNS} FROM hud_presets WHERE id = ? LIMIT 1`,
      [id],
      mapHudPreset
    )
    return rows[0] ?? null
  }

  saveHudPreset(input: SaveHudPresetInput): HudPreset {
    const now = Date.now()
    const stateJson = JSON.stringify(input.state)

    if (input.id) {
      const existing = this.getHudPreset(input.id)
      if (existing) {
        this.run(
          'UPDATE hud_presets SET name = ?, template_id = ?, state_json = ?, updated_at = ? WHERE id = ?',
          [input.name, input.templateId, stateJson, now, input.id]
        )
        this.save()
        return {
          id: existing.id,
          name: input.name,
          templateId: input.templateId,
          state: input.state,
          createdAt: existing.createdAt,
          updatedAt: now
        }
      }
    }

    const preset: HudPreset = {
      id: input.id ?? randomUUID(),
      name: input.name,
      templateId: input.templateId,
      state: input.state,
      createdAt: now,
      updatedAt: now
    }

    this.run(`INSERT INTO hud_presets (${HUD_PRESET_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`, [
      preset.id,
      preset.name,
      preset.templateId,
      stateJson,
      preset.createdAt,
      preset.updatedAt
    ])
    this.save()
    return preset
  }

  deleteHudPreset(id: string): boolean {
    const changed = this.run('DELETE FROM hud_presets WHERE id = ?', [id])
    if (changed > 0) {
      this.save()
    }
    return changed > 0
  }

  // -------------------------------------------------------------------------
  // Assinantes e tempo diário
  // -------------------------------------------------------------------------

  listSubscribers(): Subscriber[] {
    return this.query(
      `SELECT ${SUBSCRIBER_COLUMNS} FROM subscribers ORDER BY name COLLATE NOCASE ASC, created_at ASC`,
      null,
      mapSubscriber
    )
  }

  getSubscriber(id: string): Subscriber | null {
    const rows = this.query(
      `SELECT ${SUBSCRIBER_COLUMNS} FROM subscribers WHERE id = ? LIMIT 1`,
      [id],
      mapSubscriber
    )
    return rows[0] ?? null
  }

  createSubscriber(input: CreateSubscriberInput): Subscriber {
    const now = Date.now()
    const subscriber: Subscriber = {
      id: randomUUID(),
      name: input.name,
      phone: input.phone ?? null,
      planName: input.planName,
      dailyQuotaMs: input.dailyQuotaMs ?? null,
      allowedCategories: input.allowedCategories ?? [],
      status: input.status ?? 'active',
      validUntil: input.validUntil ?? null,
      notes: input.notes ?? null,
      createdAt: now,
      updatedAt: now
    }
    this.run(
      `INSERT INTO subscribers (${SUBSCRIBER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        subscriber.id,
        subscriber.name,
        subscriber.phone,
        subscriber.planName,
        subscriber.dailyQuotaMs,
        JSON.stringify(subscriber.allowedCategories),
        subscriber.status,
        subscriber.validUntil,
        subscriber.notes,
        subscriber.createdAt,
        subscriber.updatedAt
      ]
    )
    this.save()
    return subscriber
  }

  updateSubscriber(input: UpdateSubscriberInput): Subscriber {
    const existing = this.getSubscriber(input.id)
    if (!existing) {
      throw new Error(`Assinante não encontrado: ${input.id}`)
    }
    const updated: Subscriber = {
      ...existing,
      name: input.name ?? existing.name,
      phone: input.phone !== undefined ? input.phone : existing.phone,
      planName: input.planName ?? existing.planName,
      dailyQuotaMs: input.dailyQuotaMs !== undefined ? input.dailyQuotaMs : existing.dailyQuotaMs,
      allowedCategories: input.allowedCategories ?? existing.allowedCategories,
      status: input.status ?? existing.status,
      validUntil: input.validUntil !== undefined ? input.validUntil : existing.validUntil,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      updatedAt: Date.now()
    }
    this.run(
      `UPDATE subscribers SET name = ?, phone = ?, plan_name = ?, daily_quota_ms = ?,
        allowed_categories_json = ?, status = ?, valid_until = ?, notes = ?, updated_at = ?
        WHERE id = ?`,
      [
        updated.name,
        updated.phone,
        updated.planName,
        updated.dailyQuotaMs,
        JSON.stringify(updated.allowedCategories),
        updated.status,
        updated.validUntil,
        updated.notes,
        updated.updatedAt,
        updated.id
      ]
    )
    this.save()
    return updated
  }

  setSubscriberStatus(id: string, status: SubscriberStatus): Subscriber {
    return this.updateSubscriber({ id, status })
  }

  deleteSubscriber(id: string): boolean {
    return this.transaction(() => {
      this.run('DELETE FROM subscriber_daily_usage WHERE subscriber_id = ?', [id])
      const changed = this.run('DELETE FROM subscribers WHERE id = ?', [id])
      return changed > 0
    })
  }

  getSubscriberDailyUsage(subscriberId: string, dateKey: string): SubscriberDailyUsage | null {
    const rows = this.query(
      `SELECT ${SUB_DAILY_USAGE_COLUMNS} FROM subscriber_daily_usage
        WHERE subscriber_id = ? AND date_key = ? LIMIT 1`,
      [subscriberId, dateKey],
      mapSubscriberDailyUsage
    )
    return rows[0] ?? null
  }

  listSubscriberDailyUsage(dateKey?: string): SubscriberDailyUsage[] {
    const sql = dateKey
      ? `SELECT ${SUB_DAILY_USAGE_COLUMNS} FROM subscriber_daily_usage WHERE date_key = ?
          ORDER BY subscriber_id ASC`
      : `SELECT ${SUB_DAILY_USAGE_COLUMNS} FROM subscriber_daily_usage
          ORDER BY date_key DESC, subscriber_id ASC`
    return this.query(sql, dateKey ? [dateKey] : null, mapSubscriberDailyUsage)
  }

  upsertSubscriberDailyUsage(usage: SubscriberDailyUsage): SubscriberDailyUsage {
    this.upsertSubscriberDailyUsageInternal(usage)
    this.save()
    return usage
  }

  private upsertSubscriberDailyUsageInternal(usage: SubscriberDailyUsage): void {
    this.run(
      `INSERT INTO subscriber_daily_usage (${SUB_DAILY_USAGE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(subscriber_id, date_key) DO UPDATE SET
          quota_ms = excluded.quota_ms,
          used_ms = excluded.used_ms,
          active_session_id = excluded.active_session_id,
          enabled_at = excluded.enabled_at,
          last_updated_at = excluded.last_updated_at`,
      [
        usage.subscriberId,
        usage.dateKey,
        usage.quotaMs,
        usage.usedMs,
        usage.activeSessionId,
        usage.enabledAt,
        usage.lastUpdatedAt
      ]
    )
  }

  // Soma o tempo consumido da sessão de assinante no uso do dia local.
  recordSubscriberSessionUsage(
    session: ClientSession,
    endedAt = Date.now()
  ): SubscriberDailyUsage | null {
    const usage = this.recordSubscriberSessionUsageInternal(session, endedAt)
    if (usage) this.save()
    return usage
  }

  private recordSubscriberSessionUsageInternal(
    session: ClientSession,
    endedAt: number
  ): SubscriberDailyUsage | null {
    if (session.mode !== 'subscriber' || !session.subscriberId) return null
    const subscriber = this.getSubscriber(session.subscriberId)
    if (!subscriber) return null

    const dateKey = localDateKey(session.startedAt)
    const existing = this.getSubscriberDailyUsage(subscriber.id, dateKey)
    const quotaMs = subscriber.dailyQuotaMs
    const rawUsedMs = (existing?.usedMs ?? 0) + consumedSessionMs(session, endedAt)
    const usage: SubscriberDailyUsage = {
      subscriberId: subscriber.id,
      dateKey,
      quotaMs,
      usedMs: quotaMs === null ? rawUsedMs : Math.min(quotaMs, rawUsedMs),
      // Encerrou a única sessão aberta do assinante: libera o dia para reabilitar.
      activeSessionId: null,
      enabledAt: null,
      lastUpdatedAt: endedAt
    }
    this.upsertSubscriberDailyUsageInternal(usage)
    return usage
  }

  // -------------------------------------------------------------------------
  // Place: configuração e dispositivos pareados (F8.1)
  // -------------------------------------------------------------------------

  // Lê 'place.config' de app_settings. Na primeira leitura (ou se o JSON
  // estiver inválido) grava a configuração normalizada com placeId estável.
  getPlaceConfig(defaults: Partial<PlaceConfig> = {}): PlaceConfig {
    const stored = this.getSetting(PLACE_CONFIG_SETTING_KEY)
    const base = defaultPlaceConfig(Date.now(), defaults)
    let config = base
    if (stored !== null) {
      try {
        config = normalizePlaceConfig(JSON.parse(stored) as unknown, base)
      } catch {
        config = base
      }
    }
    const serialized = JSON.stringify(config)
    if (stored !== serialized) {
      this.setSetting(PLACE_CONFIG_SETTING_KEY, serialized)
    }
    return config
  }

  updatePlaceConfig(patch: Partial<PlaceConfig>): PlaceConfig {
    const current = this.getPlaceConfig()
    const now = Date.now()
    const config = normalizePlaceConfig(
      { ...patch, placeId: current.placeId, createdAt: current.createdAt },
      current
    )
    config.updatedAt = now
    this.setSetting(PLACE_CONFIG_SETTING_KEY, JSON.stringify(config))
    return config
  }

  listPlaceDevices(includeRevoked = false): PlaceDeviceRecord[] {
    const sql = includeRevoked
      ? `SELECT ${PLACE_DEVICE_COLUMNS} FROM place_devices ORDER BY created_at ASC, id ASC`
      : `SELECT ${PLACE_DEVICE_COLUMNS} FROM place_devices WHERE revoked_at IS NULL
          ORDER BY created_at ASC, id ASC`
    return this.query(sql, null, mapPlaceDevice)
  }

  insertPlaceDevice(input: InsertPlaceDeviceInput): PlaceDeviceRecord {
    const device: PlaceDeviceRecord = {
      id: input.id,
      deviceName: input.deviceName,
      platform: input.platform,
      tokenHash: input.tokenHash,
      createdAt: input.createdAt ?? Date.now(),
      lastSeenAt: null,
      revokedAt: null
    }
    this.run(
      `INSERT INTO place_devices (${PLACE_DEVICE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [device.id, device.deviceName, device.platform, device.tokenHash, device.createdAt, null, null]
    )
    this.save()
    return device
  }

  findActivePlaceDeviceByTokenHash(tokenHash: string): PlaceDeviceRecord | null {
    const rows = this.query(
      `SELECT ${PLACE_DEVICE_COLUMNS} FROM place_devices
        WHERE token_hash = ? AND revoked_at IS NULL
        ORDER BY created_at ASC LIMIT 1`,
      [tokenHash],
      mapPlaceDevice
    )
    return rows[0] ?? null
  }

  touchPlaceDeviceLastSeen(id: string, at = Date.now()): boolean {
    const changed = this.run(
      'UPDATE place_devices SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL',
      [at, id]
    )
    if (changed > 0) {
      this.save()
    }
    return changed > 0
  }

  revokePlaceDevice(id: string, at = Date.now()): boolean {
    const changed = this.run(
      'UPDATE place_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
      [at, id]
    )
    if (changed > 0) {
      this.save()
    }
    return changed > 0
  }

  // -------------------------------------------------------------------------
  // Configurações
  // -------------------------------------------------------------------------

  getSetting(key: string): string | null {
    const rows = this.query(
      'SELECT value FROM app_settings WHERE key = ? LIMIT 1',
      [key],
      (row) => row[0] as string
    )
    return rows[0] ?? null
  }

  setSetting(key: string, value: string): void {
    this.run(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, value, Date.now()]
    )
    this.save()
  }

  // -------------------------------------------------------------------------
  // Ciclo de vida
  // -------------------------------------------------------------------------

  getDbPath(): string {
    return this.dbPath
  }

  close(): void {
    if (this.closed) return
    try {
      this.save()
    } finally {
      this.closed = true
      this.db.close()
    }
  }
}
