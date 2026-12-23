// Motor de timers do corujão: expira sessões vencidas e mantém a fila de alertas.
// Roda puro no Node/Vitest — nunca importa electron.
import type {
  AlertQueueItem,
  ClientSession,
  SessionsTickPayload,
  Station
} from '../shared/types'
import type { GamerXpDatabase } from './db'

export interface TimerEngineOptions {
  db: GamerXpDatabase
  now?: () => number
  tickIntervalMs?: number
  onSessionsTick: (payload: SessionsTickPayload) => void
  onAlertsChange: (alerts: AlertQueueItem[]) => void
}

const DEFAULT_TICK_INTERVAL_MS = 500
const REMOVED_STATION_NAME = 'Estação removida'

export class TimerEngine {
  private readonly db: GamerXpDatabase
  private readonly now: () => number
  private readonly tickIntervalMs: number
  private readonly onSessionsTick: (payload: SessionsTickPayload) => void
  private readonly onAlertsChange: (alerts: AlertQueueItem[]) => void

  private interval: ReturnType<typeof setInterval> | null = null
  private lastAlertIds: string[] = []
  private lastAlertSeconds: number[] = []

  constructor(options: TimerEngineOptions) {
    this.db = options.db
    this.now = options.now ?? (() => Date.now())
    this.tickIntervalMs = options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS
    this.onSessionsTick = options.onSessionsTick
    this.onAlertsChange = options.onAlertsChange
  }

  start(): void {
    if (this.interval !== null) return
    // Tick imediato garante recovery de sessões vencidas após reinício.
    this.tick()
    this.interval = setInterval(() => this.tick(), this.tickIntervalMs)
  }

  stop(): void {
    if (this.interval === null) return
    clearInterval(this.interval)
    this.interval = null
  }

  tick(): void {
    this.runCycle(false)
  }

  sync(): void {
    this.runCycle(true)
  }

  getAlerts(): AlertQueueItem[] {
    return this.buildAlerts(this.db.listSessions(false), this.now())
  }

  private runCycle(forceAlertsEmit: boolean): void {
    try {
      const currentNow = this.now()
      const openSessions = this.db.listSessions(false)
      const expiring = openSessions.filter(
        (session) => session.status === 'active' && session.expectedEndAt <= currentNow
      )

      if (expiring.length > 0) {
        // Uma única transação para todos os vencimentos simultâneos.
        this.db.transaction(() => {
          for (const session of expiring) {
            this.db.updateSession({ ...session, status: 'expired_unacked' })
          }
        })
      }

      const freshNonFinished = this.db.listSessions(false)
      const alerts = this.buildAlerts(freshNonFinished, currentNow)

      this.onSessionsTick({ sessions: freshNonFinished, serverTime: currentNow })
      this.emitAlertsIfNeeded(alerts, forceAlertsEmit)
    } catch (error) {
      console.error('[timerEngine] Erro no ciclo de verificação:', error)
    }
  }

  private buildAlerts(sessions: ClientSession[], currentNow: number): AlertQueueItem[] {
    const stations = new Map<string, Station>(
      this.db.listStations().map((station) => [station.id, station])
    )

    return sessions
      .filter((session) => session.status === 'expired_unacked')
      .map((session) => {
        const station = stations.get(session.stationId)
        return {
          sessionId: session.id,
          customerName: session.customerName,
          stationId: session.stationId,
          stationName: station?.name ?? REMOVED_STATION_NAME,
          stationCategory: station?.category ?? 'pc',
          expectedEndAt: session.expectedEndAt,
          expiredSinceMs: Math.max(0, currentNow - session.expectedEndAt)
        }
      })
      .sort((a, b) => a.expectedEndAt - b.expectedEndAt)
  }

  private emitAlertsIfNeeded(alerts: AlertQueueItem[], force: boolean): void {
    const ids = alerts.map((alert) => alert.sessionId)
    const seconds = alerts.map((alert) => Math.floor(alert.expiredSinceMs / 1000))

    const idsChanged =
      ids.length !== this.lastAlertIds.length ||
      ids.some((id, index) => id !== this.lastAlertIds[index])
    const wentEmpty = this.lastAlertIds.length > 0 && ids.length === 0
    const secondsChanged =
      ids.length > 0 &&
      (seconds.length !== this.lastAlertSeconds.length ||
        seconds.some((value, index) => value !== this.lastAlertSeconds[index]))

    this.lastAlertIds = ids
    this.lastAlertSeconds = seconds

    if (force || idsChanged || wentEmpty || secondsChanged) {
      this.onAlertsChange(alerts.map((alert) => ({ ...alert })))
    }
  }
}
