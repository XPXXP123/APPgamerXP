// Motor de timers e alertas de sessões: expira sessões vencidas, encerra na
// virada do dia e mantém a fila de alertas.
// Roda puro no Node/Vitest — nunca importa electron.
import type {
  AlertQueueItem,
  ClientSession,
  SessionsTickPayload,
  Station
} from '../shared/types'
import { BOOKING_LATE_ALERT_MS } from '../shared/place'
import type { Booking, BookingAlertItem } from '../shared/place'
import type { BookingEngine } from './bookingEngine'
import { getEndOfLocalDayMs, type GamerXpDatabase } from './db'

export interface TimerEngineOptions {
  db: GamerXpDatabase
  bookings?: BookingEngine
  now?: () => number
  tickIntervalMs?: number
  onSessionsTick: (payload: SessionsTickPayload) => void
  onAlertsChange: (alerts: AlertQueueItem[]) => void
  onBookingsChange?: (bookings: Booking[]) => void
  onBookingAlertsChange?: (alerts: BookingAlertItem[]) => void
  // Preparando F7.7: arquivamento diário antes da varredura de expiração.
  onDayRolloverCheck?: (nowMs: number) => void
}

const DEFAULT_TICK_INTERVAL_MS = 500
const REMOVED_STATION_NAME = 'Estação removida'

// Sessões sem contagem regressiva (Ilimitado ou assinante sem cota fixa):
// nunca entram em expired_unacked; encerram manualmente ou na virada do dia.
function isCountdownless(session: ClientSession): boolean {
  return (
    session.mode === 'unlimited' ||
    (session.mode === 'subscriber' && session.initialDurationMs === 0)
  )
}

export class TimerEngine {
  private readonly db: GamerXpDatabase
  private readonly bookings: BookingEngine | null
  private readonly now: () => number
  private readonly tickIntervalMs: number
  private readonly onSessionsTick: (payload: SessionsTickPayload) => void
  private readonly onAlertsChange: (alerts: AlertQueueItem[]) => void
  private readonly onBookingsChange: ((bookings: Booking[]) => void) | undefined
  private readonly onBookingAlertsChange: ((alerts: BookingAlertItem[]) => void) | undefined
  private readonly onDayRolloverCheck: ((nowMs: number) => void) | undefined

  private interval: ReturnType<typeof setInterval> | null = null
  private lastAlertIds: string[] = []
  private lastAlertSeconds: number[] = []

  constructor(options: TimerEngineOptions) {
    this.db = options.db
    this.bookings = options.bookings ?? null
    this.now = options.now ?? (() => Date.now())
    this.tickIntervalMs = options.tickIntervalMs ?? DEFAULT_TICK_INTERVAL_MS
    this.onSessionsTick = options.onSessionsTick
    this.onAlertsChange = options.onAlertsChange
    this.onBookingsChange = options.onBookingsChange
    this.onBookingAlertsChange = options.onBookingAlertsChange
    this.onDayRolloverCheck = options.onDayRolloverCheck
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
      // Rollover ANTES da expiração: F7.7 arquiva o dia e encerra sessões sem
      // contagem regressiva que passaram da virada local.
      this.onDayRolloverCheck?.(currentNow)

      const openSessions = this.db.listSessions(false)
      const rollover = openSessions.filter(
        (session) =>
          session.status !== 'finished' &&
          isCountdownless(session) &&
          session.expectedEndAt <= currentNow
      )
      const expiring = openSessions.filter(
        (session) =>
          session.status === 'active' &&
          !isCountdownless(session) &&
          session.expectedEndAt <= currentNow
      )

      if (rollover.length > 0 || expiring.length > 0) {
        // Uma única transação para todos os vencimentos simultâneos.
        this.db.transaction(() => {
          for (const session of rollover) {
            this.db.finishSession(session.id, 'day_rollover', getEndOfLocalDayMs(session.startedAt))
          }
          for (const session of expiring) {
            this.db.updateSession({ ...session, status: 'expired_unacked' })
          }
        })
      }

      const freshNonFinished = this.db.listSessions(false)
      const alerts = this.buildAlerts(freshNonFinished, currentNow)

      this.evaluateBookingCycle(currentNow)

      this.onSessionsTick({ sessions: freshNonFinished, serverTime: currentNow })
      this.emitAlertsIfNeeded(alerts, forceAlertsEmit)
    } catch (error) {
      console.error('[timerEngine] Erro no ciclo de verificação:', error)
    }
  }

  // Avalia o ciclo de vida das reservas (late/expired) e notifica apenas em transição.
  // A checagem prévia evita abrir transação (e gravar backup) a cada tick de 500 ms.
  private evaluateBookingCycle(currentNow: number): void {
    const bookings = this.bookings
    if (!bookings) return

    const open = this.db.listBookings({ status: ['scheduled', 'late_unacked'] })
    const due = open.some(
      (booking) =>
        currentNow >= booking.endsAt ||
        (booking.status === 'scheduled' && currentNow >= booking.startsAt + BOOKING_LATE_ALERT_MS)
    )
    if (!due) return

    const changes = bookings.evaluateBookings(currentNow)
    if (changes.late.length === 0 && changes.expired.length === 0) return

    this.onBookingsChange?.(bookings.list())
    this.onBookingAlertsChange?.(bookings.listAlerts(currentNow))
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
