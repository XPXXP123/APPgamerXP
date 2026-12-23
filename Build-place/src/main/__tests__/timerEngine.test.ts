import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AlertQueueItem,
  ClientSession,
  SessionsTickPayload,
  SessionMode,
  SessionStatus
} from '../../shared/types'
import { GamerXpDatabase, getEndOfLocalDayMs } from '../db'
import { TimerEngine } from '../timerEngine'

const MINUTE = 60 * 1000
const BASE_NOW = 1_700_000_000_000

let tmpDir: string
let db: GamerXpDatabase | null
let engine: TimerEngine | null
let nowValue: number
let sessionsTicks: SessionsTickPayload[]
let alertsEvents: AlertQueueItem[][]

function clock(): number {
  return nowValue
}

function lastAlerts(): AlertQueueItem[] {
  return alertsEvents[alertsEvents.length - 1] ?? []
}

async function openDb(dbPath?: string): Promise<GamerXpDatabase> {
  db = await GamerXpDatabase.open({ dbPath: dbPath ?? path.join(tmpDir, 'gamerxp.sqlite') })
  return db
}

function seedSession(input: {
  customerName?: string
  stationId?: string
  expectedEndAt: number
  status?: SessionStatus
  pausedRemainingMs?: number | null
  mode?: SessionMode
  durationMs?: number
}): ClientSession {
  const station = db!.listStations()[0]
  const created = db!.createSession({
    customerName: input.customerName ?? 'Cliente',
    stationId: input.stationId ?? station.id,
    durationMs: input.durationMs ?? MINUTE,
    mode: input.mode
  })
  return db!.updateSession({
    ...created,
    expectedEndAt: input.expectedEndAt,
    status: input.status ?? 'active',
    pausedRemainingMs: input.pausedRemainingMs ?? null
  })
}

function createEngine(
  targetDb: GamerXpDatabase,
  onDayRolloverCheck?: (nowMs: number) => void
): TimerEngine {
  engine = new TimerEngine({
    db: targetDb,
    now: clock,
    // Intervalo longo: os testes controlam o relógio e chamam tick()/sync() manualmente.
    tickIntervalMs: 60 * MINUTE,
    onSessionsTick: (payload) => sessionsTicks.push(payload),
    onAlertsChange: (alerts) => alertsEvents.push(alerts),
    onDayRolloverCheck
  })
  return engine
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-timer-'))
  db = null
  engine = null
  nowValue = BASE_NOW
  sessionsTicks = []
  alertsEvents = []
})

afterEach(() => {
  engine?.stop()
  engine = null
  if (db) {
    db.close()
    db = null
  }
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('TimerEngine', () => {
  it('não expira sessão ativa antes de expectedEndAt', async () => {
    const database = await openDb()
    const session = seedSession({ expectedEndAt: BASE_NOW + 5 * MINUTE })
    const timer = createEngine(database)

    nowValue = BASE_NOW + 5 * MINUTE - 1
    timer.tick()

    expect(database.getSession(session.id)?.status).toBe('active')
    expect(timer.getAlerts()).toEqual([])
    expect(alertsEvents).toEqual([])
    expect(sessionsTicks).toHaveLength(1)
    expect(sessionsTicks[0].serverTime).toBe(nowValue)
    expect(sessionsTicks[0].sessions.map((item) => item.id)).toEqual([session.id])
  })

  it('transiciona no instante exato de expectedEndAt, dispara alerta enriquecido e ordena por expectedEndAt', async () => {
    const database = await openDb()
    const stationA = database.listStations().find((station) => station.name === 'PC-01')!
    const stationB = database.listStations().find((station) => station.name === 'Console-01')!
    const later = seedSession({
      customerName: 'Depois',
      stationId: stationA.id,
      expectedEndAt: BASE_NOW + 2 * MINUTE
    })
    const sooner = seedSession({
      customerName: 'Antes',
      stationId: stationB.id,
      expectedEndAt: BASE_NOW + MINUTE
    })
    const timer = createEngine(database)

    nowValue = BASE_NOW + MINUTE // exatamente expectedEndAt do "sooner"
    timer.tick()

    expect(database.getSession(sooner.id)?.status).toBe('expired_unacked')
    expect(database.getSession(later.id)?.status).toBe('active')
    expect(lastAlerts()).toHaveLength(1)
    expect(lastAlerts()[0]).toMatchObject({
      sessionId: sooner.id,
      customerName: 'Antes',
      stationId: stationB.id,
      stationName: 'Console-01',
      stationCategory: 'console',
      expectedEndAt: BASE_NOW + MINUTE,
      expiredSinceMs: 0
    })

    nowValue = BASE_NOW + 2 * MINUTE
    timer.tick()

    expect(database.getSession(later.id)?.status).toBe('expired_unacked')
    const alerts = lastAlerts()
    expect(alerts.map((alert) => alert.sessionId)).toEqual([sooner.id, later.id])
    expect(alerts.map((alert) => alert.expiredSinceMs)).toEqual([MINUTE, 0])
    expect(alerts[0].stationName).toBe('Console-01')
    expect(alerts[1].stationName).toBe('PC-01')
  })

  it('recupera sessão já vencida após reinício: start() dispara alerta imediatamente', async () => {
    const dbPath = path.join(tmpDir, 'gamerxp.sqlite')
    const first = await openDb(dbPath)
    const session = seedSession({ expectedEndAt: BASE_NOW + MINUTE })
    first.close()
    db = null

    nowValue = BASE_NOW + 10 * MINUTE
    const reopened = await openDb(dbPath)
    const timer = createEngine(reopened)
    timer.start()
    timer.stop()

    expect(reopened.getSession(session.id)?.status).toBe('expired_unacked')
    expect(lastAlerts()).toHaveLength(1)
    expect(lastAlerts()[0]).toMatchObject({
      sessionId: session.id,
      expiredSinceMs: 9 * MINUTE
    })
  })

  it('não expira sessão paused_incident mesmo com now muito acima de expectedEndAt', async () => {
    const database = await openDb()
    const session = seedSession({
      expectedEndAt: BASE_NOW + MINUTE,
      status: 'paused_incident',
      pausedRemainingMs: MINUTE
    })
    const timer = createEngine(database)

    nowValue = BASE_NOW + 60 * MINUTE
    timer.tick()

    expect(database.getSession(session.id)?.status).toBe('paused_incident')
    expect(timer.getAlerts()).toEqual([])
  })

  it('sync() remove alerta após reset_initial_time ou finish e emite []', async () => {
    const database = await openDb()
    const resetSession = seedSession({
      customerName: 'Reset',
      expectedEndAt: BASE_NOW + MINUTE
    })
    const finishedSession = seedSession({
      customerName: 'Finish',
      expectedEndAt: BASE_NOW + MINUTE
    })
    const timer = createEngine(database)

    nowValue = BASE_NOW + 2 * MINUTE
    timer.tick()
    expect(lastAlerts().map((alert) => alert.sessionId).sort()).toEqual(
      [resetSession.id, finishedSession.id].sort()
    )

    // reset_initial_time: volta para active com novo expectedEndAt.
    database.updateSession({
      ...database.getSession(resetSession.id)!,
      status: 'active',
      expectedEndAt: nowValue + 30 * MINUTE
    })
    // finish: sai da lista de não-encerradas.
    database.updateSession({
      ...database.getSession(finishedSession.id)!,
      status: 'finished'
    })

    timer.sync()

    expect(lastAlerts()).toEqual([])
    expect(timer.getAlerts()).toEqual([])
  })

  it('expira múltiplos clientes simultâneos em uma única transação', async () => {
    const database = await openDb()
    const sessions = [0, 1, 2].map((index) =>
      seedSession({
        customerName: `Cliente ${index}`,
        expectedEndAt: BASE_NOW + (index + 1) * MINUTE
      })
    )
    const transactionSpy = vi.spyOn(database, 'transaction')
    const timer = createEngine(database)

    nowValue = BASE_NOW + 10 * MINUTE
    timer.tick()

    expect(transactionSpy).toHaveBeenCalledTimes(1)
    for (const session of sessions) {
      expect(database.getSession(session.id)?.status).toBe('expired_unacked')
    }
    expect(lastAlerts().map((alert) => alert.sessionId)).toEqual(
      sessions.map((session) => session.id)
    )

    transactionSpy.mockRestore()
  })

  it('chama onDayRolloverCheck antes da expiração e não expira sessão Ilimitado', async () => {
    const database = await openDb()
    const stations = database.listStations()
    const timed = seedSession({
      customerName: 'Com contagem',
      stationId: stations[0].id,
      expectedEndAt: BASE_NOW + MINUTE
    })
    const unlimited = seedSession({
      customerName: 'Ilimitado',
      stationId: stations[1].id,
      mode: 'unlimited',
      durationMs: 0,
      expectedEndAt: BASE_NOW + 60 * MINUTE
    })

    const hookCalls: Array<{ now: number; timedStatus: SessionStatus | undefined }> = []
    const timer = createEngine(database, (nowMs) => {
      hookCalls.push({ now: nowMs, timedStatus: database.getSession(timed.id)?.status })
    })

    nowValue = BASE_NOW + 2 * MINUTE
    timer.tick()

    // Hook rodou antes da varredura: a sessão com contagem ainda estava ativa.
    expect(hookCalls).toEqual([{ now: nowValue, timedStatus: 'active' }])
    expect(database.getSession(timed.id)?.status).toBe('expired_unacked')
    expect(database.getSession(unlimited.id)?.status).toBe('active')
    expect(lastAlerts().map((alert) => alert.sessionId)).toEqual([timed.id])
  })

  it('encerra sessões sem contagem na virada do dia com day_rollover (sem alerta)', async () => {
    const database = await openDb()
    const stations = database.listStations()
    const endOfDay = getEndOfLocalDayMs(BASE_NOW)
    const unlimited = seedSession({
      customerName: 'Ilimitado',
      stationId: stations[0].id,
      mode: 'unlimited',
      durationMs: 0,
      expectedEndAt: endOfDay
    })
    const subscriberFree = seedSession({
      customerName: 'Assinante Livre',
      stationId: stations[1].id,
      mode: 'subscriber',
      durationMs: 0,
      expectedEndAt: endOfDay
    })
    const timed = seedSession({
      customerName: 'Com contagem',
      stationId: stations[2].id,
      expectedEndAt: BASE_NOW + MINUTE
    })

    const timer = createEngine(database)
    nowValue = endOfDay
    timer.tick()

    expect(database.getSession(unlimited.id)).toMatchObject({
      status: 'finished',
      finishReason: 'day_rollover'
    })
    expect(database.getSession(subscriberFree.id)).toMatchObject({
      status: 'finished',
      finishReason: 'day_rollover'
    })
    expect(database.getSession(timed.id)?.status).toBe('expired_unacked')
    expect(lastAlerts().map((alert) => alert.sessionId)).toEqual([timed.id])
  })
})
