// Banco local SQLite (sql.js / WASM) — roda puro no Node/Vitest, sem Electron.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import initSqlJs, { type BindParams, type Database, type SqlValue } from 'sql.js'
import type {
  ClientSession,
  CreateSessionInput,
  CreateStationInput,
  GameTemplateId,
  HudPreset,
  HudState,
  IncidentAction,
  IncidentLog,
  SaveHudPresetInput,
  SessionStatus,
  Station,
  StationCategory,
  UpdateStationInput
} from '../shared/types'

export interface GamerXpDbOptions {
  dbPath: string
  backupPath?: string
  wasmPath?: string
}

// Formato do backup JSON gravado por writeBackup().
interface BackupSnapshot {
  stations: Station[]
  sessions: ClientSession[]
  incidents: IncidentLog[]
  hudPresets: HudPreset[]
  settings: Record<string, string>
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
  return {
    stations: record.stations as Station[],
    sessions: record.sessions as ClientSession[],
    incidents: record.incidents as IncidentLog[],
    hudPresets: record.hudPresets as HudPreset[],
    settings: record.settings as Record<string, string>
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
  group_id TEXT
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
  'id, customer_name, station_id, original_started_at, started_at, initial_duration_ms, expected_end_at, paused_remaining_ms, status, notes, group_id'
const INCIDENT_COLUMNS =
  'id, session_id, action, reason, previous_station_id, new_station_id, bonus_ms, created_at'
const HUD_PRESET_COLUMNS = 'id, name, template_id, state_json, created_at, updated_at'

function ensureSessionsGroupIdColumn(db: Database): boolean {
  const result = db.exec('PRAGMA table_info(sessions)')
  const columns = (result[0]?.values ?? []).map((row) => String(row[1]))
  let migrated = false
  if (!columns.includes('group_id')) {
    db.run('ALTER TABLE sessions ADD COLUMN group_id TEXT')
    migrated = true
  }
  db.run('CREATE INDEX IF NOT EXISTS idx_sessions_group ON sessions(group_id)')
  return migrated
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
    groupId: row[10] === null || row[10] === undefined ? null : (row[10] as string)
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
        migrated = ensureSessionsGroupIdColumn(loaded)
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
        ensureSessionsGroupIdColumn(database)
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
    return ensureSessionsGroupIdColumn(this.db)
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
      settings: this.allSettings()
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
          `INSERT OR REPLACE INTO sessions (${SESSION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
            session.groupId ?? null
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
    const session: ClientSession = {
      id: randomUUID(),
      customerName: input.customerName,
      stationId: input.stationId,
      originalStartedAt: startTs,
      startedAt: startTs,
      initialDurationMs: input.durationMs,
      expectedEndAt: startTs + input.durationMs,
      pausedRemainingMs: null,
      status: 'active',
      notes: input.notes ?? null,
      groupId: input.groupId ?? null
    }

    this.run(`INSERT INTO sessions (${SESSION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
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
      session.groupId ?? null
    ])
    this.save()
    return session
  }

  updateSession(session: ClientSession): ClientSession {
    const changed = this.run(
      `UPDATE sessions SET customer_name = ?, station_id = ?, original_started_at = ?, started_at = ?,
        initial_duration_ms = ?, expected_end_at = ?, paused_remaining_ms = ?, status = ?, notes = ?, group_id = ?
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
        session.id
      ]
    )
    if (changed === 0) {
      throw new Error(`Sessão não encontrada: ${session.id}`)
    }
    this.save()
    return session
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
