import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import initSqlJs from 'sql.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GamerXpDatabase } from '../db'
import type { ClientSession, HudState, Station } from '../../shared/types'

let tmpDir: string
let db: GamerXpDatabase | null

function makeDbPath(): string {
  return path.join(tmpDir, 'gamerxp.sqlite')
}

function makeHudState(overrides: Partial<HudState> = {}): HudState {
  return {
    templateId: 'valorant',
    tournamentName: 'Copinha GamerXP',
    seriesFormat: 'BO3',
    currentMap: 'Ascent',
    teamA: {
      name: 'Time A',
      tag: 'TMA',
      color: '#ff4655',
      logoUrl: null,
      score: 0,
      seriesScore: 0
    },
    teamB: {
      name: 'Time B',
      tag: 'TMB',
      color: '#00ffcc',
      logoUrl: null,
      score: 0,
      seriesScore: 0
    },
    rounds: [],
    currentRound: 1,
    isOvertime: false,
    clockSeconds: 0,
    clockRunning: false,
    extra: {},
    updatedAt: 1000,
    ...overrides
  }
}

async function readTableNames(filePath: string): Promise<string[]> {
  const wasmPath = path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
  const wasmBuffer = fs.readFileSync(wasmPath)
  const wasmBinary = wasmBuffer.buffer.slice(
    wasmBuffer.byteOffset,
    wasmBuffer.byteOffset + wasmBuffer.byteLength
  ) as ArrayBuffer
  const SQL = await initSqlJs({ wasmBinary })
  const raw = new SQL.Database(new Uint8Array(fs.readFileSync(filePath)))
  try {
    const result = raw.exec(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
    )
    return (result[0]?.values ?? []).map((row) => row[0] as string)
  } finally {
    raw.close()
  }
}

async function createLegacyV010DbFile(filePath: string): Promise<void> {
  const wasmPath = path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
  const wasmBuffer = fs.readFileSync(wasmPath)
  const wasmBinary = wasmBuffer.buffer.slice(
    wasmBuffer.byteOffset,
    wasmBuffer.byteOffset + wasmBuffer.byteLength
  ) as ArrayBuffer
  const SQL = await initSqlJs({ wasmBinary })
  const raw = new SQL.Database()
  try {
    raw.exec(`
      CREATE TABLE stations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        customer_name TEXT NOT NULL,
        station_id TEXT NOT NULL,
        original_started_at INTEGER NOT NULL,
        started_at INTEGER NOT NULL,
        initial_duration_ms INTEGER NOT NULL,
        expected_end_at INTEGER NOT NULL,
        paused_remaining_ms INTEGER,
        status TEXT NOT NULL,
        notes TEXT
      );

      CREATE TABLE incidents (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        action TEXT NOT NULL,
        reason TEXT NOT NULL,
        previous_station_id TEXT,
        new_station_id TEXT,
        bonus_ms INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE hud_presets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        template_id TEXT NOT NULL,
        state_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE hud_match_history (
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

      CREATE TABLE app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
    raw.run(
      'INSERT INTO stations (id, name, category, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      ['legacy-station-1', 'PC-Legacy-01', 'pc', 1, 1_700_000_000_000, 1_700_000_000_000]
    )
    raw.run(
      `INSERT INTO sessions (
        id, customer_name, station_id, original_started_at, started_at,
        initial_duration_ms, expected_end_at, paused_remaining_ms, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'legacy-session-1',
        'Cliente Legado',
        'legacy-station-1',
        1_700_000_000_000,
        1_700_000_000_000,
        3_600_000,
        1_700_003_600_000,
        null,
        'active',
        'Sessão legada'
      ]
    )
    fs.writeFileSync(filePath, Buffer.from(raw.export()))
  } finally {
    raw.close()
  }
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-db-'))
  db = null
})

afterEach(() => {
  if (db) {
    db.close()
    db = null
  }
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('GamerXpDatabase', () => {
  it('cria as 6 tabelas e faz o seed inicial de 11 estações', async () => {
    const dbPath = makeDbPath()
    db = await GamerXpDatabase.open({ dbPath })

    const stations = db.listStations()
    expect(stations).toHaveLength(11)
    expect(stations.map((station) => station.name)).toEqual(
      expect.arrayContaining([
        'PC-01',
        'PC-02',
        'PC-03',
        'PC-04',
        'PC-05',
        'PC-06',
        'Console-01',
        'Console-02',
        'VR-01',
        'VR/Console-01',
        'Kart/Kard-01'
      ])
    )
    expect(stations.filter((station) => station.category === 'pc')).toHaveLength(6)
    expect(stations.filter((station) => station.category === 'console')).toHaveLength(2)
    expect(stations.filter((station) => station.category === 'vr')).toHaveLength(1)
    expect(stations.filter((station) => station.category === 'vr_console')).toHaveLength(1)
    expect(stations.filter((station) => station.category === 'kart_kard')).toHaveLength(1)
    expect(stations.every((station) => station.active)).toBe(true)
    expect(stations.every((station) => station.createdAt > 0)).toBe(true)
    expect(db.getDbPath()).toBe(path.resolve(dbPath))

    db.close()
    db = null

    expect(fs.existsSync(dbPath)).toBe(true)
    const tables = await readTableNames(dbPath)
    expect(tables).toEqual(
      expect.arrayContaining([
        'app_settings',
        'hud_match_history',
        'hud_presets',
        'incidents',
        'sessions',
        'stations'
      ])
    )
  })

  it('faz CRUD completo de stations', async () => {
    db = await GamerXpDatabase.open({ dbPath: makeDbPath() })

    const created = db.createStation({ name: 'PC-07', category: 'pc' })
    expect(created.id).toBeTruthy()
    expect(created.active).toBe(true)
    expect(created.createdAt).toBe(created.updatedAt)

    const fetched = db.getStation(created.id)
    expect(fetched).toEqual(created)

    const updated = db.updateStation({
      id: created.id,
      name: 'PC-07 Pro',
      category: 'console',
      active: false
    })
    expect(updated.id).toBe(created.id)
    expect(updated.name).toBe('PC-07 Pro')
    expect(updated.category).toBe('console')
    expect(updated.active).toBe(false)
    expect(updated.createdAt).toBe(created.createdAt)
    expect(updated.updatedAt).toBeGreaterThanOrEqual(created.updatedAt)
    expect(db.getStation(created.id)).toEqual(updated)

    expect(() => db!.updateStation({ id: 'inexistente', name: 'X' })).toThrow(
      /Estação não encontrada/
    )

    expect(db.deleteStation(created.id)).toBe(true)
    expect(db.getStation(created.id)).toBeNull()
    expect(db.deleteStation(created.id)).toBe(false)

    const vrConsole = db.createStation({ name: 'VR/Console-02', category: 'vr_console' })
    expect(vrConsole.category).toBe('vr_console')
    const updatedVrConsole = db.updateStation({
      id: vrConsole.id,
      name: 'VR/Console-02 VIP',
      category: 'vr_console'
    })
    expect(updatedVrConsole.category).toBe('vr_console')
    expect(db.deleteStation(vrConsole.id)).toBe(true)
  })

  it('cria, atualiza e filtra sessions por includeFinished', async () => {
    db = await GamerXpDatabase.open({ dbPath: makeDbPath() })

    const first = db.createSession({
      customerName: 'Ana',
      stationId: 'PC-01',
      durationMs: 60 * 60 * 1000
    })
    expect(first.status).toBe('active')
    expect(first.originalStartedAt).toBe(first.startedAt)
    expect(first.initialDurationMs).toBe(60 * 60 * 1000)
    expect(first.expectedEndAt).toBe(first.startedAt + 60 * 60 * 1000)
    expect(first.pausedRemainingMs).toBeNull()
    expect(first.notes).toBeNull()

    const second = db.createSession({
      customerName: 'Beto',
      stationId: 'Console-01',
      durationMs: 30 * 60 * 1000,
      notes: 'Cliente VIP'
    })
    expect(second.notes).toBe('Cliente VIP')

    expect(db.listSessions()).toHaveLength(2)
    expect(db.getSession(first.id)).toEqual(first)

    const paused: ClientSession = { ...first, status: 'paused_incident', pausedRemainingMs: 5000 }
    expect(db.updateSession(paused)).toEqual(paused)
    expect(db.getSession(first.id)?.status).toBe('paused_incident')
    expect(db.listSessions()).toHaveLength(2)

    const finished: ClientSession = { ...second, status: 'finished' }
    expect(db.updateSession(finished)).toEqual(finished)
    expect(db.listSessions()).toHaveLength(1)
    expect(db.listSessions().map((session) => session.id)).toEqual([first.id])
    expect(db.listSessions(true)).toHaveLength(2)

    expect(() =>
      db!.updateSession({ ...first, id: 'sessao-inexistente' })
    ).toThrow(/Sessão não encontrada/)
  })

  it('cria e lista incidents ordenados por created_at DESC', async () => {
    db = await GamerXpDatabase.open({ dbPath: makeDbPath() })
    const session = db.createSession({
      customerName: 'Carla',
      stationId: 'PC-02',
      durationMs: 45 * 60 * 1000
    })

    const older = db.createIncident({
      sessionId: session.id,
      action: 'pause',
      reason: 'Pausa para lanche',
      previousStationId: null,
      newStationId: null,
      bonusMs: null,
      createdAt: 1000
    })
    const newer = db.createIncident({
      sessionId: session.id,
      action: 'bonus_time',
      reason: 'Cortesia da casa',
      previousStationId: session.stationId,
      newStationId: 'PC-03',
      bonusMs: 10 * 60 * 1000
    })

    expect(older.id).toBeTruthy()
    expect(older.createdAt).toBe(1000)
    expect(newer.createdAt).toBeGreaterThan(0)
    expect(newer.bonusMs).toBe(10 * 60 * 1000)

    const incidents = db.listIncidents(session.id)
    expect(incidents).toHaveLength(2)
    expect(incidents[0].id).toBe(newer.id)
    expect(incidents[1].id).toBe(older.id)
    expect(db.listIncidents()).toHaveLength(2)
    expect(db.listIncidents('outra-sessao')).toHaveLength(0)
  })

  it('faz upsert e delete de hud_presets', async () => {
    db = await GamerXpDatabase.open({ dbPath: makeDbPath() })

    const created = db.saveHudPreset({
      name: 'Final Valorant',
      templateId: 'valorant',
      state: makeHudState()
    })
    expect(created.id).toBeTruthy()
    expect(created.createdAt).toBe(created.updatedAt)
    expect(db.listHudPresets()).toHaveLength(1)

    const updatedState = makeHudState({ tournamentName: 'Grande Final', currentRound: 5 })
    const updated = db.saveHudPreset({
      id: created.id,
      name: 'Final Valorant BO5',
      templateId: 'valorant',
      state: updatedState
    })
    expect(updated.id).toBe(created.id)
    expect(updated.name).toBe('Final Valorant BO5')
    expect(updated.createdAt).toBe(created.createdAt)
    expect(updated.updatedAt).toBeGreaterThanOrEqual(created.updatedAt)
    expect(updated.state).toEqual(updatedState)

    const presets = db.listHudPresets()
    expect(presets).toHaveLength(1)
    expect(presets[0].state.tournamentName).toBe('Grande Final')

    expect(db.deleteHudPreset(created.id)).toBe(true)
    expect(db.listHudPresets()).toHaveLength(0)
    expect(db.deleteHudPreset(created.id)).toBe(false)
  })

  it('lê e grava settings', async () => {
    db = await GamerXpDatabase.open({ dbPath: makeDbPath() })

    expect(db.getSetting('tema')).toBeNull()
    db.setSetting('tema', 'escuro')
    expect(db.getSetting('tema')).toBe('escuro')
    db.setSetting('tema', 'claro')
    expect(db.getSetting('tema')).toBe('claro')
    expect(db.getSetting('inexistente')).toBeNull()
  })

  it('persiste o arquivo .sqlite ao reabrir e gera backup JSON', async () => {
    const dbPath = makeDbPath()
    const backupPath = path.join(tmpDir, 'backups', 'gamerxp-backup.json')

    db = await GamerXpDatabase.open({ dbPath, backupPath })

    const station = db.createStation({ name: 'PC-Extra', category: 'pc' })
    const session = db.createSession({
      customerName: 'Duda',
      stationId: station.id,
      durationMs: 2 * 60 * 60 * 1000
    })
    db.createIncident({
      sessionId: session.id,
      action: 'reset_initial_time',
      reason: 'Reinício de contagem',
      previousStationId: null,
      newStationId: null,
      bonusMs: null
    })
    const preset = db.saveHudPreset({
      name: 'Preset Persistido',
      templateId: 'cs2',
      state: makeHudState({ templateId: 'cs2' })
    })
    db.setSetting('ultimoBackup', 'manual')

    expect(fs.existsSync(backupPath)).toBe(true)
    const backupBeforeClose = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as {
      exportedAt: number
      stations: Station[]
      sessions: ClientSession[]
      incidents: unknown[]
      hudPresets: unknown[]
      settings: Record<string, string>
    }
    expect(backupBeforeClose.exportedAt).toBeGreaterThan(0)
    expect(backupBeforeClose.stations).toHaveLength(12)
    expect(backupBeforeClose.sessions).toHaveLength(1)
    expect(backupBeforeClose.incidents).toHaveLength(1)
    expect(backupBeforeClose.hudPresets).toHaveLength(1)
    expect(backupBeforeClose.settings.ultimoBackup).toBe('manual')

    db.close()
    db = null

    db = await GamerXpDatabase.open({ dbPath, backupPath })

    const stations = db.listStations()
    expect(stations).toHaveLength(12)
    expect(stations.some((item) => item.id === station.id && item.name === 'PC-Extra')).toBe(true)
    expect(db.getSession(session.id)?.customerName).toBe('Duda')
    expect(db.listIncidents(session.id)).toHaveLength(1)
    expect(db.listHudPresets().map((item) => item.id)).toEqual([preset.id])
    expect(db.getSetting('ultimoBackup')).toBe('manual')
  })

  it('faz rollback atômico em transaction() quando ocorre erro', async () => {
    const dbPath = makeDbPath()
    db = await GamerXpDatabase.open({ dbPath })

    const session = db.createSession({
      customerName: 'Eduardo',
      stationId: 'PC-01',
      durationMs: 60 * 60 * 1000
    })

    expect(() =>
      db!.transaction(() => {
        db!.updateSession({ ...session, customerName: 'Alterado Antes do Erro' })
        throw new Error('Falha simulada após escrita')
      })
    ).toThrow(/Falha simulada/)

    expect(db.getSession(session.id)?.customerName).toBe('Eduardo')

    db.close()
    db = null
    db = await GamerXpDatabase.open({ dbPath })
    expect(db.getSession(session.id)?.customerName).toBe('Eduardo')
  })

  it('recupera banco corrompido a partir do backup JSON', async () => {
    const dbPath = makeDbPath()
    const backupPath = path.join(tmpDir, 'backups', 'gamerxp-backup.json')

    db = await GamerXpDatabase.open({ dbPath, backupPath })

    const station = db.createStation({ name: 'PC-Recuperada', category: 'console' })
    const customStartedAt = 1_700_000_000_000 - 25 * 60 * 1000
    const session = db.createSession({
      customerName: 'Fernanda',
      stationId: station.id,
      durationMs: 90 * 60 * 1000,
      startedAt: customStartedAt,
      groupId: 'grupo-recuperado-1'
    })
    const incident = db.createIncident({
      sessionId: session.id,
      action: 'bonus_time',
      reason: 'Cortesia antes da queda',
      previousStationId: null,
      newStationId: station.id,
      bonusMs: 5 * 60 * 1000
    })
    const preset = db.saveHudPreset({
      name: 'Preset Recuperado',
      templateId: 'valorant',
      state: makeHudState({ tournamentName: 'Recuperado' })
    })
    db.setSetting('tema', 'escuro')

    db.close()
    db = null

    expect(fs.existsSync(backupPath)).toBe(true)
    // Corrompe o .sqlite com lixo binário.
    fs.writeFileSync(dbPath, Buffer.from('nao-e-sqlite-corrompido'))

    db = await GamerXpDatabase.open({ dbPath, backupPath })

    const corruptFiles = fs
      .readdirSync(tmpDir)
      .filter((name) => name.startsWith('gamerxp.sqlite.corrupt-'))
    expect(corruptFiles).toHaveLength(1)
    expect(fs.readFileSync(dbPath).subarray(0, 15).toString('utf8')).toBe('SQLite format 3')

    const stations = db.listStations()
    expect(stations).toHaveLength(12)
    expect(stations.some((item) => item.id === station.id && item.name === 'PC-Recuperada')).toBe(
      true
    )
    const recoveredSession = db.getSession(session.id)
    expect(recoveredSession?.customerName).toBe('Fernanda')
    expect(recoveredSession?.startedAt).toBe(customStartedAt)
    expect(recoveredSession?.originalStartedAt).toBe(customStartedAt)
    expect(recoveredSession?.groupId).toBe('grupo-recuperado-1')
    expect(db.listIncidents(session.id).map((item) => item.id)).toEqual([incident.id])
    expect(db.listHudPresets().map((item) => item.id)).toEqual([preset.id])
    expect(db.getSetting('tema')).toBe('escuro')
  })

  it('persiste startedAt retroativo e groupId ao fechar e reabrir o banco', async () => {
    const dbPath = makeDbPath()
    const durationMs = 8 * 60 * 60 * 1000
    const customTs = 1_700_000_000_000 - 30 * 60 * 1000

    db = await GamerXpDatabase.open({ dbPath })
    const created = db.createSession({
      customerName: 'Equipe Corujão',
      stationId: 'PC-01',
      durationMs,
      startedAt: customTs,
      groupId: 'corujao-group-1'
    })

    expect(created.originalStartedAt).toBe(customTs)
    expect(created.startedAt).toBe(customTs)
    expect(created.expectedEndAt).toBe(customTs + durationMs)
    expect(created.groupId).toBe('corujao-group-1')

    db.close()
    db = null

    db = await GamerXpDatabase.open({ dbPath })
    const reopened = db.getSession(created.id)
    expect(reopened).toMatchObject({
      id: created.id,
      originalStartedAt: customTs,
      startedAt: customTs,
      expectedEndAt: customTs + durationMs,
      groupId: 'corujao-group-1'
    })
  })

  it('listSessionsByGroup filtra por groupId e ordena por startedAt ASC', async () => {
    db = await GamerXpDatabase.open({ dbPath: makeDbPath() })

    const s3 = db.createSession({
      customerName: 'Grupo A - 3',
      stationId: 'PC-03',
      durationMs: 60 * 60 * 1000,
      startedAt: 3000,
      groupId: 'grupo-a'
    })
    const s1 = db.createSession({
      customerName: 'Grupo A - 1',
      stationId: 'PC-01',
      durationMs: 60 * 60 * 1000,
      startedAt: 1000,
      groupId: 'grupo-a'
    })
    const s2 = db.createSession({
      customerName: 'Grupo A - 2',
      stationId: 'PC-02',
      durationMs: 60 * 60 * 1000,
      startedAt: 2000,
      groupId: 'grupo-a'
    })
    const otherGroup = db.createSession({
      customerName: 'Grupo B',
      stationId: 'PC-04',
      durationMs: 60 * 60 * 1000,
      startedAt: 1500,
      groupId: 'grupo-b'
    })
    db.createSession({
      customerName: 'Sem Grupo',
      stationId: 'PC-05',
      durationMs: 60 * 60 * 1000,
      startedAt: 1200
    })

    const groupA = db.listSessionsByGroup('grupo-a')
    expect(groupA.map((s) => s.id)).toEqual([s1.id, s2.id, s3.id])
    expect(groupA.map((s) => s.startedAt)).toEqual([1000, 2000, 3000])
    expect(groupA.every((s) => s.groupId === 'grupo-a')).toBe(true)

    const groupB = db.listSessionsByGroup('grupo-b')
    expect(groupB.map((s) => s.id)).toEqual([otherGroup.id])

    expect(db.listSessionsByGroup('inexistente')).toEqual([])
  })

  it('migra banco SQLite legado v0.1.0 sem coluna group_id sem gerar .corrupt-*', async () => {
    const dbPath = makeDbPath()
    await createLegacyV010DbFile(dbPath)

    db = await GamerXpDatabase.open({ dbPath })

    expect(fs.readdirSync(tmpDir).filter((name) => name.includes('.corrupt-'))).toHaveLength(0)
    expect(db.listStations()).toHaveLength(1)
    expect(db.listStations()[0].id).toBe('legacy-station-1')

    expect(db.getSession('legacy-session-1')).toEqual({
      id: 'legacy-session-1',
      customerName: 'Cliente Legado',
      stationId: 'legacy-station-1',
      originalStartedAt: 1_700_000_000_000,
      startedAt: 1_700_000_000_000,
      initialDurationMs: 3_600_000,
      expectedEndAt: 1_700_003_600_000,
      pausedRemainingMs: null,
      status: 'active',
      notes: 'Sessão legada',
      groupId: null
    })

    const postMigration = db.createSession({
      customerName: 'Novo Grupo',
      stationId: 'legacy-station-1',
      durationMs: 2 * 60 * 60 * 1000,
      startedAt: 1_700_000_010_000,
      groupId: 'corujao-pos-migracao'
    })
    expect(postMigration.groupId).toBe('corujao-pos-migracao')
    expect(db.listSessionsByGroup('corujao-pos-migracao').map((s) => s.id)).toEqual([
      postMigration.id
    ])

    db.close()
    db = null

    db = await GamerXpDatabase.open({ dbPath })
    expect(fs.readdirSync(tmpDir).filter((name) => name.includes('.corrupt-'))).toHaveLength(0)
    expect(db.getSession('legacy-session-1')?.groupId).toBeNull()
    expect(db.getSession(postMigration.id)?.groupId).toBe('corujao-pos-migracao')
    expect(db.listSessionsByGroup('corujao-pos-migracao').map((s) => s.id)).toEqual([
      postMigration.id
    ])
  })
})
