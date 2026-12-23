import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type {
  AlertQueueItem,
  ClientSession,
  SessionsTickPayload,
  SessionStatus
} from '../../shared/types'
import type { Booking, BookingAlertItem } from '../../shared/place'
import { GamerXpDatabase, getEndOfLocalDayMs } from '../db'
import { BookingEngine } from '../bookingEngine'
import { DomainError, PlaceDomainService } from '../domainService'
import { HudStore } from '../hudStore'
import { TeamLogoStore } from '../teamLogos'
import { TimerEngine } from '../timerEngine'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const BASE_NOW = 1_700_000_000_000
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
)

let tmpDir: string
let db: GamerXpDatabase | null
let engine: TimerEngine | null
let domain: PlaceDomainService | null
let nowValue: number
let sessionsTicks: SessionsTickPayload[]
let alertsEvents: AlertQueueItem[][]
let bookingsEvents: Booking[][]
let bookingAlertsEvents: BookingAlertItem[][]

function clock(): number {
  return nowValue
}

function lastAlerts(): AlertQueueItem[] {
  return alertsEvents[alertsEvents.length - 1] ?? []
}

function createEngine(database: GamerXpDatabase): TimerEngine {
  engine = new TimerEngine({
    db: database,
    now: clock,
    // Intervalo longo: os testes controlam o relógio e acionam tick()/sync()/start() manualmente.
    tickIntervalMs: 60 * MINUTE,
    onSessionsTick: (payload) => sessionsTicks.push(payload),
    onAlertsChange: (alerts) => alertsEvents.push(alerts)
  })
  return engine
}

// Stack completa de domínio (DB + BookingEngine + TimerEngine + PlaceDomainService)
// sem nenhum import de electron.
function createDomainStack(database: GamerXpDatabase): {
  timer: TimerEngine
  bookings: BookingEngine
  domain: PlaceDomainService
} {
  const bookings = new BookingEngine({ db: database, now: clock })
  const timer = new TimerEngine({
    db: database,
    bookings,
    now: clock,
    tickIntervalMs: 60 * MINUTE,
    onSessionsTick: (payload) => sessionsTicks.push(payload),
    onAlertsChange: (alerts) => alertsEvents.push(alerts),
    onBookingsChange: (items) => bookingsEvents.push(items),
    onBookingAlertsChange: (items) => bookingAlertsEvents.push(items)
  })
  engine = timer

  const service = new PlaceDomainService({
    db: database,
    timer,
    bookings,
    now: clock,
    onBookingsUpdate: (items) => bookingsEvents.push(items),
    onBookingAlertsUpdate: (items) => bookingAlertsEvents.push(items)
  })
  domain = service

  return { timer, bookings, domain: service }
}

function createSessionAt(
  database: GamerXpDatabase,
  input: {
    customerName: string
    stationId: string
    durationMs: number
    startedAt: number
    status?: SessionStatus
    pausedRemainingMs?: number | null
    notes?: string | null
  }
): ClientSession {
  const created = database.createSession({
    customerName: input.customerName,
    stationId: input.stationId,
    durationMs: input.durationMs,
    notes: input.notes ?? null
  })
  return database.updateSession({
    ...created,
    originalStartedAt: input.startedAt,
    startedAt: input.startedAt,
    initialDurationMs: input.durationMs,
    expectedEndAt: input.startedAt + input.durationMs,
    status: input.status ?? 'active',
    pausedRemainingMs: input.pausedRemainingMs ?? null
  })
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-integration-'))
  db = null
  engine = null
  domain = null
  nowValue = BASE_NOW
  sessionsTicks = []
  alertsEvents = []
  bookingsEvents = []
  bookingAlertsEvents = []
})

afterEach(() => {
  engine?.stop()
  engine = null
  domain = null
  if (db) {
    db.close()
    db = null
  }
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('Integração GamerXP (DB + TimerEngine + HudStore + TeamLogoStore)', () => {
  it('gerencia fila de múltiplos alertas e resolve com finish, extend e reset_initial_time', async () => {
    const dbPath = path.join(tmpDir, 'gamerxp.sqlite')
    db = await GamerXpDatabase.open({ dbPath })

    const stations = db.listStations()
    const pcStation = stations.find((station) => station.category === 'pc')!
    const consoleStation = stations.find((station) => station.category === 'console')!
    const vrStation = stations.find((station) => station.category === 'vr')!

    // Inseridos fora da ordem de expiração para validar ordenação por atraso.
    const vrSession = createSessionAt(db, {
      customerName: 'Cliente VR',
      stationId: vrStation.id,
      durationMs: 180 * SECOND,
      startedAt: BASE_NOW
    })
    const pcSession = createSessionAt(db, {
      customerName: 'Cliente PC',
      stationId: pcStation.id,
      durationMs: 60 * SECOND,
      startedAt: BASE_NOW
    })
    const consoleSession = createSessionAt(db, {
      customerName: 'Cliente Console',
      stationId: consoleStation.id,
      durationMs: 120 * SECOND,
      startedAt: BASE_NOW
    })

    const timer = createEngine(db)

    nowValue = BASE_NOW + 240 * SECOND
    timer.tick()

    const initialAlerts = timer.getAlerts()
    expect(initialAlerts).toHaveLength(3)
    expect(initialAlerts.map((alert) => alert.sessionId)).toEqual([
      pcSession.id,
      consoleSession.id,
      vrSession.id
    ])
    expect(initialAlerts.map((alert) => alert.stationCategory)).toEqual(['pc', 'console', 'vr'])
    expect(initialAlerts.map((alert) => alert.expiredSinceMs)).toEqual([
      180 * SECOND,
      120 * SECOND,
      60 * SECOND
    ])
    expect(lastAlerts()).toEqual(initialAlerts)
    expect(db.getSession(pcSession.id)?.status).toBe('expired_unacked')
    expect(db.getSession(consoleSession.id)?.status).toBe('expired_unacked')
    expect(db.getSession(vrSession.id)?.status).toBe('expired_unacked')

    // Resolução #1: encerrar (finish) a sessão mais atrasada (PC).
    db.updateSession({
      ...db.getSession(pcSession.id)!,
      status: 'finished',
      pausedRemainingMs: null
    })
    timer.sync()

    expect(timer.getAlerts().map((alert) => alert.sessionId)).toEqual([
      consoleSession.id,
      vrSession.id
    ])
    expect(lastAlerts().map((alert) => alert.sessionId)).toEqual([
      consoleSession.id,
      vrSession.id
    ])
    expect(db.getSession(pcSession.id)?.status).toBe('finished')

    // Resolução #2: estender (+15m a partir de nowValue) a sessão do Console.
    db.updateSession({
      ...db.getSession(consoleSession.id)!,
      status: 'active',
      expectedEndAt: nowValue + 15 * MINUTE
    })
    timer.sync()

    expect(timer.getAlerts().map((alert) => alert.sessionId)).toEqual([vrSession.id])
    expect(lastAlerts().map((alert) => alert.sessionId)).toEqual([vrSession.id])
    expect(db.getSession(consoleSession.id)?.status).toBe('active')
    expect(db.getSession(consoleSession.id)?.expectedEndAt).toBe(nowValue + 15 * MINUTE)

    // Resolução #3: incidente reset_initial_time na sessão VR preservando originalStartedAt.
    const recordedIncident = db.transaction(() => {
      const current = db!.getSession(vrSession.id)!
      const updated = db!.updateSession({
        ...current,
        startedAt: nowValue,
        expectedEndAt: nowValue + current.initialDurationMs,
        pausedRemainingMs: null,
        status: 'active'
      })
      return db!.createIncident({
        sessionId: updated.id,
        action: 'reset_initial_time',
        reason: 'Reinício por queda de energia no VR',
        previousStationId: vrStation.id,
        newStationId: null,
        bonusMs: null,
        createdAt: nowValue
      })
    })
    timer.sync()

    expect(timer.getAlerts()).toEqual([])
    expect(lastAlerts()).toEqual([])

    const vrAfterReset = db.getSession(vrSession.id)!
    expect(vrAfterReset.status).toBe('active')
    expect(vrAfterReset.originalStartedAt).toBe(BASE_NOW)
    expect(vrAfterReset.startedAt).toBe(nowValue)
    expect(vrAfterReset.expectedEndAt).toBe(nowValue + 180 * SECOND)
    expect(vrAfterReset.pausedRemainingMs).toBeNull()

    const vrIncidents = db.listIncidents(vrSession.id)
    expect(vrIncidents).toHaveLength(1)
    expect(vrIncidents[0]).toEqual({
      id: recordedIncident.id,
      sessionId: vrSession.id,
      action: 'reset_initial_time',
      reason: 'Reinício por queda de energia no VR',
      previousStationId: vrStation.id,
      newStationId: null,
      bonusMs: null,
      createdAt: nowValue
    })
  })

  it('executa incidente station_swap preservando integridade de ocupação entre estações', async () => {
    const dbPath = path.join(tmpDir, 'gamerxp.sqlite')
    db = await GamerXpDatabase.open({ dbPath })

    const stations = db.listStations()
    const stationA = stations.find((station) => station.name === 'PC-01')!
    const stationB = stations.find((station) => station.name === 'PC-02')!

    const sessionA = createSessionAt(db, {
      customerName: 'Jogador A',
      stationId: stationA.id,
      durationMs: 60 * MINUTE,
      startedAt: BASE_NOW
    })

    expect(db.listSessions(false).some((session) => session.stationId === stationA.id)).toBe(true)
    expect(db.listSessions(false).some((session) => session.stationId === stationB.id)).toBe(false)

    const swapTime = BASE_NOW + 5 * MINUTE
    const swapIncident = db.transaction(() => {
      const targetOccupied = db!
        .listSessions(false)
        .some((session) => session.id !== sessionA.id && session.stationId === stationB.id)
      expect(targetOccupied).toBe(false)

      db!.updateSession({
        ...db!.getSession(sessionA.id)!,
        stationId: stationB.id
      })
      return db!.createIncident({
        sessionId: sessionA.id,
        action: 'station_swap',
        reason: 'Periférico com defeito na estação A',
        previousStationId: stationA.id,
        newStationId: stationB.id,
        bonusMs: null,
        createdAt: swapTime
      })
    })

    const openAfterSwap = db.listSessions(false)
    expect(openAfterSwap).toHaveLength(1)
    expect(openAfterSwap[0].id).toBe(sessionA.id)
    expect(openAfterSwap[0].stationId).toBe(stationB.id)

    const incidents = db.listIncidents(sessionA.id)
    expect(incidents).toHaveLength(1)
    expect(incidents[0]).toEqual({
      id: swapIncident.id,
      sessionId: sessionA.id,
      action: 'station_swap',
      reason: 'Periférico com defeito na estação A',
      previousStationId: stationA.id,
      newStationId: stationB.id,
      bonusMs: null,
      createdAt: swapTime
    })

    expect(db.listSessions(false).some((session) => session.stationId === stationA.id)).toBe(false)
    expect(db.listSessions(false).some((session) => session.stationId === stationB.id)).toBe(true)

    const sessionNewOnA = createSessionAt(db, {
      customerName: 'Jogador Novo A',
      stationId: stationA.id,
      durationMs: 30 * MINUTE,
      startedAt: BASE_NOW + 6 * MINUTE
    })

    const openFinal = db.listSessions(false)
    expect(openFinal).toHaveLength(2)
    expect(openFinal.find((session) => session.stationId === stationA.id)?.id).toBe(
      sessionNewOnA.id
    )
    expect(openFinal.find((session) => session.stationId === stationB.id)?.id).toBe(sessionA.id)
  })

  it('recupera sessões ativas, pausadas e estado do HUD Valorant após reinício', async () => {
    const dbPath = path.join(tmpDir, 'gamerxp.sqlite')
    const backupPath = path.join(tmpDir, 'gamerxp-backup.json')
    db = await GamerXpDatabase.open({ dbPath, backupPath })

    const stations = db.listStations()
    const station1 = stations.find((station) => station.name === 'PC-01')!
    const station2 = stations.find((station) => station.name === 'PC-02')!

    const session1 = createSessionAt(db, {
      customerName: 'Sessão Ativa',
      stationId: station1.id,
      durationMs: 10 * MINUTE,
      startedAt: BASE_NOW
    })
    const session2 = createSessionAt(db, {
      customerName: 'Sessão Pausada',
      stationId: station2.id,
      durationMs: 25 * MINUTE,
      startedAt: BASE_NOW,
      status: 'paused_incident',
      pausedRemainingMs: 25 * MINUTE
    })

    const hudBefore = new HudStore({ db, now: clock })
    hudBefore.dispatch({ type: 'SET_TEMPLATE', templateId: 'valorant' })
    for (let round = 1; round <= 13; round += 1) {
      hudBefore.dispatch({
        type: 'ADD_ROUND',
        winner: round % 2 === 1 ? 'A' : 'B',
        winType: 'elimination'
      })
    }

    expect(hudBefore.getState().rounds).toHaveLength(13)
    expect(hudBefore.getState().currentRound).toBe(14)
    expect(hudBefore.getState().teamA.side).toBe('DEF')
    expect(hudBefore.getState().teamB.side).toBe('ATK')

    db.close()
    db = null

    // Simula reinício 30 minutos depois.
    nowValue = BASE_NOW + 30 * MINUTE
    db = await GamerXpDatabase.open({ dbPath, backupPath })
    const timer = createEngine(db)
    const hudAfter = new HudStore({ db, now: clock })

    timer.start()

    expect(db.getSession(session1.id)?.status).toBe('expired_unacked')
    const alerts = timer.getAlerts()
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      sessionId: session1.id,
      stationId: station1.id,
      expectedEndAt: BASE_NOW + 10 * MINUTE,
      expiredSinceMs: 20 * MINUTE
    })
    expect(lastAlerts()).toEqual(alerts)

    const session2After = db.getSession(session2.id)!
    expect(session2After.status).toBe('paused_incident')
    expect(session2After.pausedRemainingMs).toBe(25 * MINUTE)

    const hudState = hudAfter.getState()
    expect(hudState.templateId).toBe('valorant')
    expect(hudState.rounds).toHaveLength(13)
    expect(hudState.currentRound).toBe(14)
    expect(hudState.teamA.side).toBe('DEF')
    expect(hudState.teamB.side).toBe('ATK')
    expect(hudState.teamA.score).toBe(7)
    expect(hudState.teamB.score).toBe(6)
    expect(hudState.rounds[12]).toEqual({
      roundNumber: 13,
      winner: 'A',
      winnerSide: 'DEF',
      winType: 'elimination'
    })

    timer.stop()
  })

  it('recupera stack completa após corrupção do .sqlite e valida ciclo do TeamLogoStore', async () => {
    const dbPath = path.join(tmpDir, 'gamerxp.sqlite')
    const backupPath = path.join(tmpDir, 'gamerxp-backup.json')
    db = await GamerXpDatabase.open({ dbPath, backupPath })

    const vipStation = db.createStation({ name: 'PC-VIP-01', category: 'pc' })
    const session = createSessionAt(db, {
      customerName: 'Lucas',
      stationId: vipStation.id,
      durationMs: 45 * MINUTE,
      startedAt: BASE_NOW,
      notes: 'Corujão'
    })
    const incident = db.createIncident({
      sessionId: session.id,
      action: 'bonus_time',
      reason: 'Compensação de rede',
      previousStationId: vipStation.id,
      newStationId: null,
      bonusMs: 10 * MINUTE,
      createdAt: BASE_NOW + 5 * MINUTE
    })

    const hudBefore = new HudStore({ db, now: clock })
    hudBefore.dispatch({ type: 'SET_TEMPLATE', templateId: 'lol' })
    hudBefore.dispatch({
      type: 'UPDATE_TEAMS',
      teamA: { name: 'GamerXP Esports', tag: 'GXP' }
    })
    hudBefore.dispatch({
      type: 'UPDATE_MATCH',
      tournamentName: 'Copa Corujão',
      extra: {
        lolDragonsA: ['infernal', 'ocean'],
        lolBaronTeam: 'A',
        sponsor: 'GamerXP'
      }
    })
    const expectedHudState = hudBefore.getState()

    db.close()
    db = null

    expect(fs.existsSync(backupPath)).toBe(true)
    fs.writeFileSync(dbPath, Buffer.from('CORRUPTED_BYTES_GAMERXP'))

    db = await GamerXpDatabase.open({ dbPath, backupPath })

    const corruptFiles = fs
      .readdirSync(tmpDir)
      .filter((name) => name.startsWith('gamerxp.sqlite.corrupt-'))
    expect(corruptFiles).toHaveLength(1)
    expect(fs.readFileSync(dbPath).subarray(0, 15).toString('utf8')).toBe('SQLite format 3')

    expect(db.listStations()).toHaveLength(12)
    expect(db.getStation(vipStation.id)).toEqual(vipStation)
    expect(db.getSession(session.id)).toEqual(session)
    expect(db.listIncidents(session.id)).toEqual([incident])

    const hudAfter = new HudStore({ db, now: clock })
    expect(hudAfter.getState()).toEqual(expectedHudState)
    expect(hudAfter.getState().teamA.name).toBe('GamerXP Esports')
    expect(hudAfter.getState().extra).toEqual({
      lolDragonsA: ['infernal', 'ocean'],
      lolBaronTeam: 'A',
      sponsor: 'GamerXP'
    })

    // Verifica gravação, listagem e remoção de PNG mínimo no TeamLogoStore sem Electron.
    const logosDir = path.join(tmpDir, 'team-logos')
    const sourcePath = path.join(tmpDir, 'logo-source.png')
    fs.writeFileSync(sourcePath, ONE_PIXEL_PNG)

    const logoStore = new TeamLogoStore(logosDir)
    const imported = logoStore.importFromPath(sourcePath, 'GamerXP Esports')
    expect(imported.name).toBe('GamerXP Esports')
    expect(imported.bytes).toBe(ONE_PIXEL_PNG.length)
    expect(imported.dataUrl).toBe(`data:image/png;base64,${ONE_PIXEL_PNG.toString('base64')}`)
    expect(fs.existsSync(path.join(logosDir, imported.fileName))).toBe(true)
    expect(logoStore.listLogos()).toEqual([imported])

    expect(logoStore.deleteLogo(imported.id)).toBe(true)
    expect(logoStore.listLogos()).toEqual([])
    expect(fs.existsSync(path.join(logosDir, imported.fileName))).toBe(false)
  })

  it('executa fluxo ponta a ponta de Corujão multi-PC (criar, estender, trocar estação sem incidente e finalizar)', async () => {
    const dbPath = path.join(tmpDir, 'gamerxp.sqlite')
    db = await GamerXpDatabase.open({ dbPath })
    const timer = createEngine(db)

    const stations = db.listStations()
    const pc1 = stations.find((station) => station.name === 'PC-01')!
    const pc2 = stations.find((station) => station.name === 'PC-02')!
    const pc3 = stations.find((station) => station.name === 'PC-03')!
    const pc4 = stations.find((station) => station.name === 'PC-04')!

    const HOUR = 60 * MINUTE
    const retroactiveStart = BASE_NOW - 30 * MINUTE
    const durationMs = 8 * HOUR
    const groupId = 'corujao-multi-pc-1'

    const createdSessions = db.transaction(() =>
      [pc1, pc2, pc3].map((station) =>
        db!.createSession({
          customerName: 'Squad Corujão',
          stationId: station.id,
          durationMs,
          startedAt: retroactiveStart,
          groupId
        })
      )
    )
    timer.sync()

    const initialGroup = db.listSessionsByGroup(groupId)
    expect(initialGroup).toHaveLength(3)
    for (const session of initialGroup) {
      expect(session.originalStartedAt).toBe(retroactiveStart)
      expect(session.startedAt).toBe(retroactiveStart)
      expect(session.expectedEndAt).toBe(retroactiveStart + durationMs)
      expect(session.status).toBe('active')
      expect(session.groupId).toBe(groupId)
    }
    expect(timer.getAlerts()).toEqual([])

    // Estende todo o grupo em +30 min dentro de uma transação atômica.
    const extendedEndAt = retroactiveStart + durationMs + 30 * MINUTE
    db.transaction(() => {
      for (const session of db!.listSessionsByGroup(groupId)) {
        db!.updateSession({
          ...session,
          expectedEndAt: session.expectedEndAt + 30 * MINUTE
        })
      }
    })
    timer.sync()

    const extendedGroup = db.listSessionsByGroup(groupId)
    expect(extendedGroup).toHaveLength(3)
    for (const session of extendedGroup) {
      expect(session.expectedEndAt).toBe(extendedEndAt)
      expect(session.startedAt).toBe(retroactiveStart)
      expect(session.status).toBe('active')
      expect(session.groupId).toBe(groupId)
    }

    // Troca direta de estação (PC-01 -> PC-04) sem gerar incidente.
    const targetBeforeChange = db.getSession(createdSessions[0].id)!
    const targetAfterChange = db.updateSession({
      ...targetBeforeChange,
      stationId: pc4.id
    })
    timer.sync()

    expect(targetAfterChange.stationId).toBe(pc4.id)
    expect(targetAfterChange.originalStartedAt).toBe(targetBeforeChange.originalStartedAt)
    expect(targetAfterChange.startedAt).toBe(targetBeforeChange.startedAt)
    expect(targetAfterChange.expectedEndAt).toBe(targetBeforeChange.expectedEndAt)
    expect(targetAfterChange.status).toBe(targetBeforeChange.status)
    expect(targetAfterChange.groupId).toBe(targetBeforeChange.groupId)

    const openAfterSwap = db.listSessions(false)
    expect(openAfterSwap.some((session) => session.stationId === pc1.id)).toBe(false)
    expect(openAfterSwap.some((session) => session.stationId === pc4.id)).toBe(true)
    expect(db.listIncidents()).toEqual([])

    // Finaliza todas as 3 sessões do grupo e valida liberação de todas as estações.
    db.transaction(() => {
      for (const session of db!.listSessionsByGroup(groupId)) {
        db!.updateSession({
          ...session,
          status: 'finished',
          pausedRemainingMs: null
        })
      }
    })
    timer.sync()

    expect(db.listSessions(false)).toEqual([])
    const allSessions = db.listSessions(true)
    expect(allSessions).toHaveLength(3)
    expect(allSessions.every((session) => session.status === 'finished')).toBe(true)
    expect(timer.getAlerts()).toEqual([])
    expect(sessionsTicks[sessionsTicks.length - 1]?.sessions).toEqual([])
    const occupiedIds = new Set(db.listSessions(false).map((session) => session.stationId))
    expect(stations.every((station) => !occupiedIds.has(station.id))).toBe(true)
    expect(db.listIncidents()).toEqual([])
  })
})

describe('Integração PlaceDomainService + BookingEngine + TimerEngine', () => {
  it('bloqueia início de sessão quando reserva futura limita a estação', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { bookings, domain: service } = createDomainStack(db)
    const pc1 = db.listStations().find((station) => station.name === 'PC-01')!

    bookings.createBooking({
      customerName: 'Reserva Futura',
      startsAt: BASE_NOW + 2 * HOUR,
      endsAt: BASE_NOW + 3 * HOUR,
      mode: 'specific_stations',
      stationIds: [pc1.id]
    })

    let blocked: unknown = null
    try {
      service.createSession({ customerName: 'Cliente', stationId: pc1.id, durationMs: 3 * HOUR })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('rule_violation')
    expect((blocked as DomainError).details).toMatchObject({
      nextReservationAt: BASE_NOW + 2 * HOUR,
      maxAllocatableMs: 2 * HOUR
    })
    expect(db.listSessions(false)).toEqual([])

    // 1h cabe na janela livre antes da reserva.
    const created = service.createSession({
      customerName: 'Cliente',
      stationId: pc1.id,
      durationMs: HOUR
    })
    expect(created.status).toBe('active')
    expect(created.expectedEndAt).toBe(BASE_NOW + HOUR)
  })

  it('bloqueia extensão que invadiria reserva futura e preserva a sessão', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { bookings, domain: service } = createDomainStack(db)
    const pc2 = db.listStations().find((station) => station.name === 'PC-02')!

    bookings.createBooking({
      customerName: 'Reserva Futura',
      startsAt: BASE_NOW + 2 * HOUR,
      endsAt: BASE_NOW + 3 * HOUR,
      mode: 'specific_stations',
      stationIds: [pc2.id]
    })

    const session = service.createSession({
      customerName: 'Cliente',
      stationId: pc2.id,
      durationMs: HOUR
    })

    const extended = service.extendSession({ sessionId: session.id, addMs: 30 * MINUTE })
    expect(extended.expectedEndAt).toBe(BASE_NOW + 90 * MINUTE)

    let blocked: unknown = null
    try {
      service.extendSession({ sessionId: session.id, addMs: 30 * MINUTE })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('rule_violation')
    expect(db.getSession(session.id)?.expectedEndAt).toBe(BASE_NOW + 90 * MINUTE)
  })

  it('dispara alerta de atraso no tick, marca no-show e cancela reserva', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { timer, domain: service } = createDomainStack(db)
    const pc3 = db.listStations().find((station) => station.name === 'PC-03')!

    const booking = service.createBooking({
      customerName: 'Maria Agendada',
      startsAt: BASE_NOW + 30 * MINUTE,
      endsAt: BASE_NOW + 2 * HOUR + 30 * MINUTE,
      mode: 'specific_stations',
      stationIds: [pc3.id]
    })
    expect(booking.status).toBe('scheduled')

    // 10 min após o início: ainda scheduled.
    nowValue = booking.startsAt + 10 * MINUTE
    timer.tick()
    expect(db.getBookingById(booking.id)?.status).toBe('scheduled')

    // 15 min após o início: late_unacked + alerta emitido para a UI/AlertWindow.
    nowValue = booking.startsAt + 15 * MINUTE
    timer.tick()
    expect(db.getBookingById(booking.id)?.status).toBe('late_unacked')
    const lateAlerts = bookingAlertsEvents[bookingAlertsEvents.length - 1] ?? []
    expect(lateAlerts).toHaveLength(1)
    expect(lateAlerts[0]).toMatchObject({
      bookingId: booking.id,
      customerName: 'Maria Agendada',
      status: 'late_unacked'
    })

    // No-show resolve o alerta.
    const noShow = service.markBookingNoShow(booking.id, 'Cliente não compareceu')
    expect(noShow.status).toBe('no_show')
    expect(bookingAlertsEvents[bookingAlertsEvents.length - 1]).toEqual([])

    // Cancelamento manual de reserva futura.
    const future = service.createBooking({
      customerName: 'Futuro',
      startsAt: BASE_NOW + 4 * HOUR,
      endsAt: BASE_NOW + 5 * HOUR,
      mode: 'specific_stations',
      stationIds: [pc3.id]
    })
    expect(service.cancelBooking(future.id, 'Desistiu')).toMatchObject({ status: 'canceled' })
    expect(service.listBookingAlerts()).toEqual([])
  })

  it('faz check-in atômico, conclui reserva ao encerrar e exige decisão para reserva expirada', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { timer, domain: service } = createDomainStack(db)
    const pc4 = db.listStations().find((station) => station.name === 'PC-04')!

    const booking = service.createBooking({
      customerName: 'João Check-in',
      startsAt: BASE_NOW,
      endsAt: BASE_NOW + 2 * HOUR,
      mode: 'specific_stations',
      stationIds: [pc4.id]
    })

    const checkedIn = service.checkInBooking({ bookingId: booking.id, stationIds: [pc4.id] })
    expect(checkedIn.booking.status).toBe('active')
    expect(checkedIn.sessions).toHaveLength(1)
    const session = checkedIn.sessions[0]
    expect(session.customerName).toBe('João Check-in')
    expect(session.expectedEndAt).toBe(BASE_NOW + 2 * HOUR)

    const finished = service.finishSession(session.id)
    expect(finished.status).toBe('finished')
    expect(db.getBookingById(booking.id)?.status).toBe('completed')
    expect(db.listBookingSessions(booking.id)[0]?.releasedAt).toBe(BASE_NOW)

    const expired = service.createBooking({
      customerName: 'Atrasado',
      startsAt: BASE_NOW + 3 * HOUR,
      endsAt: BASE_NOW + 4 * HOUR,
      mode: 'specific_stations',
      stationIds: [pc4.id]
    })
    nowValue = BASE_NOW + 5 * HOUR
    timer.tick()
    expect(db.getBookingById(expired.id)?.status).toBe('expired_unacked')
    expect(
      bookingsEvents[bookingsEvents.length - 1]?.find((item) => item.id === expired.id)?.status
    ).toBe('expired_unacked')

    let blocked: unknown = null
    try {
      service.checkInBooking({ bookingId: expired.id, stationIds: [pc4.id] })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('conflict')

    expect(service.cancelBooking(expired.id, 'Cliente não veio').status).toBe('canceled')
  })

  it('Ilimitado: aceita durationMs 0, bloqueia contagem, permite station_swap e finish', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { domain: service } = createDomainStack(db)
    const stations = db.listStations()
    const pc1 = stations.find((station) => station.name === 'PC-01')!
    const pc2 = stations.find((station) => station.name === 'PC-02')!

    const session = service.createSession({
      customerName: 'Ilimitado',
      stationId: pc1.id,
      durationMs: 0,
      mode: 'unlimited'
    })
    expect(session).toMatchObject({
      mode: 'unlimited',
      subscriberId: null,
      finishReason: null,
      initialDurationMs: 0,
      expectedEndAt: getEndOfLocalDayMs(BASE_NOW)
    })

    let blocked: unknown = null
    try {
      service.extendSession({ sessionId: session.id, addMs: 15 * MINUTE })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('rule_violation')
    expect((blocked as DomainError).message).toMatch(/sem contagem regressiva/)

    for (const action of ['pause', 'resume', 'reset_initial_time', 'bonus_time'] as const) {
      let incidentError: unknown = null
      try {
        service.applyIncident({
          sessionId: session.id,
          action,
          reason: 'Teste de bloqueio',
          bonusMs: action === 'bonus_time' ? 5 * MINUTE : null
        })
      } catch (error) {
        incidentError = error
      }
      expect(incidentError).toBeInstanceOf(DomainError)
      expect((incidentError as DomainError).code).toBe('rule_violation')
    }

    // Apenas station_swap é permitido em sessão sem contagem regressiva.
    const swapped = service.applyIncident({
      sessionId: session.id,
      action: 'station_swap',
      reason: 'Periférico com defeito',
      newStationId: pc2.id
    })
    expect(swapped.session.stationId).toBe(pc2.id)
    expect(swapped.incident.action).toBe('station_swap')

    const finished = service.finishSession(session.id)
    expect(finished.status).toBe('finished')
    expect(finished.finishReason).toBe('manual')

    // Grupo Ilimitado: extensão do grupo bloqueada, encerramento do grupo permitido.
    const batch = service.createBatchSession({
      customerName: 'Grupo Ilimitado',
      stationIds: [pc1.id, pc2.id],
      durationMs: 0,
      mode: 'unlimited'
    })
    expect(batch.every((item) => item.mode === 'unlimited' && item.initialDurationMs === 0)).toBe(
      true
    )
    const groupId = batch[0].groupId
    expect(groupId).toBeTruthy()
    expect(() => service.extendSessionGroup({ groupId: groupId!, addMs: MINUTE })).toThrow(
      /sem contagem regressiva/
    )
    const finishedGroup = service.finishSessionGroup(groupId!)
    expect(finishedGroup.every((item) => item.status === 'finished')).toBe(true)
    expect(finishedGroup.every((item) => item.finishReason === 'manual')).toBe(true)

    // Assinante sem cota fixa (durationMs 0) segue exatamente as mesmas travas.
    const subscriber = service.createSession({
      customerName: 'Assinante Livre',
      stationId: pc1.id,
      durationMs: 0,
      mode: 'subscriber',
      subscriberId: 'sub-1'
    })
    expect(subscriber).toMatchObject({
      mode: 'subscriber',
      subscriberId: 'sub-1',
      initialDurationMs: 0,
      expectedEndAt: getEndOfLocalDayMs(BASE_NOW)
    })
    expect(() => service.extendSession({ sessionId: subscriber.id, addMs: MINUTE })).toThrow(
      /sem contagem regressiva/
    )
    service.finishSession(subscriber.id)
  })

  it('Ilimitado: bloqueia início quando há reserva futura no mesmo dia', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { bookings, domain: service } = createDomainStack(db)
    const pc5 = db.listStations().find((station) => station.name === 'PC-05')!

    bookings.createBooking({
      customerName: 'Reserva do dia',
      startsAt: BASE_NOW + HOUR,
      endsAt: BASE_NOW + 2 * HOUR,
      mode: 'specific_stations',
      stationIds: [pc5.id]
    })

    let blocked: unknown = null
    try {
      service.createSession({
        customerName: 'Ilimitado',
        stationId: pc5.id,
        durationMs: 0,
        mode: 'unlimited'
      })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('rule_violation')
    expect((blocked as DomainError).details).toMatchObject({
      nextReservationAt: BASE_NOW + HOUR,
      maxAllocatableMs: HOUR
    })
    expect(db.listSessions(false)).toEqual([])
  })

  it('Ilimitado: pool de categoria esgotado bloqueia estação específica', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { domain: service } = createDomainStack(db)
    for (let i = 0; i < 4; i++) db.createStation({ name: `PC-EXTRA-${i + 1}`, category: 'pc' })
    const pc1 = db.listStations().find((station) => station.name === 'PC-01')!

    service.createBooking({
      customerName: 'Pool cheio',
      startsAt: BASE_NOW,
      endsAt: BASE_NOW + 2 * HOUR,
      mode: 'category_pool',
      category: 'pc',
      quantity: 10
    })

    let blocked: unknown = null
    try {
      service.createSession({
        customerName: 'Ilimitado',
        stationId: pc1.id,
        durationMs: 0,
        mode: 'unlimited'
      })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('rule_violation')
    expect(db.listSessions(false)).toEqual([])
  })

  it('Ilimitado: pool com 1 vaga permite a 1ª estação e bloqueia a 2ª', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { domain: service } = createDomainStack(db)
    for (let i = 0; i < 4; i++) db.createStation({ name: `PC-EXTRA-${i + 1}`, category: 'pc' })
    const pc1 = db.listStations().find((station) => station.name === 'PC-01')!
    const pc2 = db.listStations().find((station) => station.name === 'PC-02')!

    service.createBooking({
      customerName: 'Pool quase cheio',
      startsAt: BASE_NOW,
      endsAt: BASE_NOW + 2 * HOUR,
      mode: 'category_pool',
      category: 'pc',
      quantity: 9
    })

    const first = service.createSession({
      customerName: 'Ilimitado 1',
      stationId: pc1.id,
      durationMs: 0,
      mode: 'unlimited'
    })
    expect(first.stationId).toBe(pc1.id)

    let blocked: unknown = null
    try {
      service.createSession({
        customerName: 'Ilimitado 2',
        stationId: pc2.id,
        durationMs: 0,
        mode: 'unlimited'
      })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('rule_violation')
    expect(db.listSessions(false)).toHaveLength(1)
  })

  it('rejeita reserva nominal que estouraria o pool da categoria', async () => {
    db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
    const { domain: service } = createDomainStack(db)
    for (let i = 0; i < 4; i++) db.createStation({ name: `PC-EXTRA-${i + 1}`, category: 'pc' })
    const pc1 = db.listStations().find((station) => station.name === 'PC-01')!

    service.createBooking({
      customerName: 'Pool cheio',
      startsAt: BASE_NOW,
      endsAt: BASE_NOW + 2 * HOUR,
      mode: 'category_pool',
      category: 'pc',
      quantity: 10
    })

    let blocked: unknown = null
    try {
      service.createBooking({
        customerName: 'Nominal',
        startsAt: BASE_NOW,
        endsAt: BASE_NOW + HOUR,
        mode: 'specific_stations',
        stationIds: [pc1.id]
      })
    } catch (error) {
      blocked = error
    }
    expect(blocked).toBeInstanceOf(DomainError)
    expect((blocked as DomainError).code).toBe('conflict')
    expect(db.listBookings()).toHaveLength(1)
  })
})
