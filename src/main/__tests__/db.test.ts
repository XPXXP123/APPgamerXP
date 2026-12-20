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
    const session = db.createSession({
      customerName: 'Fernanda',
      stationId: station.id,
      durationMs: 90 * 60 * 1000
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
    expect(db.getSession(session.id)?.customerName).toBe('Fernanda')
    expect(db.listIncidents(session.id).map((item) => item.id)).toEqual([incident.id])
    expect(db.listHudPresets().map((item) => item.id)).toEqual([preset.id])
    expect(db.getSetting('tema')).toBe('escuro')
  })
})
