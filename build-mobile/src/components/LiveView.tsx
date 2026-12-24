// Aba Ao Vivo: KPIs, alertas com ações rápidas, sessões em tempo real e estações.
import { useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Monitor,
  Play,
  Timer,
  UserRound,
  XCircle
} from 'lucide-react'
import { useModal } from '../hooks/useModal'
import type { UsePlaceActionsResult } from '../hooks/usePlaceActions'
import type {
  AlertQueueItem,
  ClientSession,
  PlaceSnapshot,
  Station
} from '../types/place'
import { CheckInModal } from './BookingModals'
import {
  CATEGORY_LABELS,
  formatClock,
  formatCountdown,
  formatDateTime,
  formatDurationMs,
  isUnlimitedSession,
  sessionRemainingMs
} from './format'
import { Badge, EmptyState } from './ui'

type StationState = 'free' | 'occupied' | 'reserved' | 'inactive'

interface BookingAlertRow {
  bookingId: string
  customerName: string
  status: 'late_unacked' | 'expired_unacked'
  startsAt: number
  endsAt: number
}

function mergeBookingAlerts(snapshot: PlaceSnapshot): BookingAlertRow[] {
  const rows = new Map<string, BookingAlertRow>()
  for (const alert of snapshot.bookingAlerts) {
    rows.set(alert.bookingId, {
      bookingId: alert.bookingId,
      customerName: alert.customerName,
      status: alert.status,
      startsAt: alert.startsAt,
      endsAt: alert.endsAt
    })
  }
  for (const booking of snapshot.bookings) {
    if (
      (booking.status === 'late_unacked' || booking.status === 'expired_unacked') &&
      !rows.has(booking.id)
    ) {
      rows.set(booking.id, {
        bookingId: booking.id,
        customerName: booking.customerName,
        status: booking.status,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt
      })
    }
  }
  return Array.from(rows.values()).sort((a, b) => a.startsAt - b.startsAt)
}

function stationState(
  station: Station,
  session: ClientSession | undefined,
  reservedIds: Set<string>
): StationState {
  if (!station.active) return 'inactive'
  if (session) return 'occupied'
  if (reservedIds.has(station.id)) return 'reserved'
  return 'free'
}

function stationLabel(state: StationState): string {
  switch (state) {
    case 'free':
      return 'Livre'
    case 'occupied':
      return 'Ocupada'
    case 'reserved':
      return 'Reservada'
    case 'inactive':
      return 'Inativa'
  }
}

function Metric({
  label,
  value,
  hint,
  icon,
  tone = 'text-ink-100'
}: {
  label: string
  value: string | number
  hint?: string
  icon: ReactNode
  tone?: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-ink-900 px-3 py-2.5">
      <div className="flex items-center justify-between gap-1 text-ink-400">
        <span className="truncate text-xs">{label}</span>
        {icon}
      </div>
      <p className={`gx-clock text-2xl leading-none ${tone}`}>
        {value}
        {hint ? <span className="ml-1 font-body text-xs font-medium text-ink-500">{hint}</span> : null}
      </p>
    </div>
  )
}

export function LiveView({
  cached,
  snapshot,
  nowMs,
  actions
}: {
  snapshot: PlaceSnapshot
  nowMs: number
  actions: UsePlaceActionsResult
  cached: boolean
}) {
  const { modal, open, close } = useModal()
  const checkInTarget = modal?.kind === 'checkIn'
    ? snapshot.bookings.find((item) => item.id === modal.id)
    : null
  const [highlightedStationId, setHighlightedStationId] = useState<string | null>(null)
  const stationRefs = useRef(new Map<string, HTMLDivElement>())

  const activeSessions = useMemo(
    () =>
      snapshot.sessions
        .filter((session) => session.status !== 'finished')
        .sort((a, b) => b.startedAt - a.startedAt),
    [snapshot.sessions]
  )

  const sessionByStation = useMemo(
    () => new Map(activeSessions.map((session) => [session.stationId, session])),
    [activeSessions]
  )

  const stationById = useMemo(
    () => new Map(snapshot.stations.map((station) => [station.id, station])),
    [snapshot.stations]
  )

  const reservedIds = useMemo(() => {
    const ids = new Set<string>()
    for (const booking of snapshot.bookings) {
      if (
        (booking.status === 'scheduled' || booking.status === 'active' || booking.status === 'late_unacked') &&
        booking.startsAt <= nowMs &&
        booking.endsAt > nowMs
      ) {
        for (const id of booking.stationIds) ids.add(id)
      }
    }
    return ids
  }, [snapshot.bookings, nowMs])

  const stationStates = useMemo(
    () =>
      snapshot.stations.map((station) => ({
        station,
        session: sessionByStation.get(station.id),
        state: stationState(station, sessionByStation.get(station.id), reservedIds)
      })),
    [snapshot.stations, sessionByStation, reservedIds]
  )

  const freeCount = stationStates.filter((item) => item.state === 'free').length
  const occupiedCount = stationStates.filter((item) => item.state === 'occupied').length
  const sessionAlerts: AlertQueueItem[] = snapshot.alerts
  const bookingAlerts = useMemo(() => mergeBookingAlerts(snapshot), [snapshot])
  const totalAlerts = sessionAlerts.length + bookingAlerts.length

  const jumpToStation = (stationId: string): void => {
    setHighlightedStationId(stationId)
    stationRefs.current.get(stationId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className="space-y-5">
      {/* Faixa de indicadores: um painel, quatro leituras. */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-ink-700/60 bg-ink-700/50">
        <Metric
          label="Estações livres"
          value={freeCount}
          hint={`/${snapshot.stations.length}`}
          icon={<Monitor className="h-4 w-4 text-brand-400" aria-hidden />}
          tone="text-brand-300"
        />
        <Metric
          label="Ocupadas"
          value={occupiedCount}
          hint={reservedIds.size > 0 ? `+${reservedIds.size} res.` : undefined}
          icon={<Play className="h-4 w-4 text-ink-400" aria-hidden />}
        />
        <Metric
          label="Sessões ativas"
          value={activeSessions.length}
          icon={<Timer className="h-4 w-4 text-ink-400" aria-hidden />}
        />
        <Metric
          label="Alertas"
          value={totalAlerts}
          icon={<BellRing className={`h-4 w-4 ${totalAlerts > 0 ? 'text-amber-400' : 'text-ink-500'}`} aria-hidden />}
          tone={totalAlerts > 0 ? 'text-amber-300' : 'text-ink-100'}
        />
      </section>

      {totalAlerts > 0 ? (
        <section className="gx-panel overflow-hidden border-amber-500/30">
          <header className="flex items-center gap-2 border-b border-ink-700/60 px-4 py-3">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden />
            <h2 className="gx-section-title flex-1 text-amber-200">Atenção</h2>
            <Badge tone="amber">{totalAlerts}</Badge>
          </header>

          <div className="divide-y divide-ink-700/50">
            {sessionAlerts.map((alert) => (
              <div key={alert.sessionId} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink-50">
                      {alert.customerName}
                      <span className="font-normal text-ink-400"> · {alert.stationName}</span>
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-amber-200/80">
                      Expirada há {formatDurationMs(alert.expiredSinceMs)} · previsto fim às{' '}
                      {formatClock(alert.expectedEndAt)}
                    </p>
                  </div>
                  <Badge tone="red">Expirada</Badge>
                </div>
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => jumpToStation(alert.stationId)}
                    className="inline-flex min-h-11 items-center rounded-control border border-ink-700 px-3 text-xs font-semibold text-ink-200 transition-colors hover:border-brand-400/50 hover:text-brand-300"
                  >
                    Localizar estação
                  </button>
                </div>
              </div>
            ))}

            {bookingAlerts.map((alert) => {
              const booking = snapshot.bookings.find((item) => item.id === alert.bookingId)
              const busy = actions.busyKey !== null || !!actions.blockedReason
              return (
                <div key={alert.bookingId} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink-50">{alert.customerName}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-amber-200/80">
                        Reserva {alert.status === 'late_unacked' ? 'atrasada' : 'expirada'} ·{' '}
                        {formatDateTime(alert.startsAt)}
                      </p>
                    </div>
                    <Badge tone={alert.status === 'late_unacked' ? 'amber' : 'red'}>
                      {alert.status === 'late_unacked' ? 'Atrasada' : 'Expirada'}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap justify-end gap-2">
                    {alert.status === 'late_unacked' && booking ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          actions.clearError()
                          open({ kind: 'checkIn', id: booking.id })
                        }}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-control bg-brand-400 px-3 text-xs font-bold text-ink-950 transition-colors hover:bg-brand-300 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden />
                        Check-in
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.noShow(alert.bookingId)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-ink-700 px-3 text-xs font-semibold text-ink-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" aria-hidden />
                      No-Show
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.cancel(alert.bookingId)}
                      className="inline-flex min-h-11 items-center rounded-control px-3 text-xs font-semibold text-ink-400 transition-colors hover:text-rose-300 disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      {/* Sessões: o relógio é o elemento dominante de cada linha. */}
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
          <h2 className="gx-section-title">Sessões ativas</h2>
          <span className="text-xs text-ink-400">
            {cached ? 'Tempos da última atualização' : `${activeSessions.length} em andamento`}
          </span>
        </div>

        <div className="gx-panel overflow-hidden">
          {activeSessions.length === 0 ? (
            <p className="px-4 py-5 text-xs text-ink-400">Nenhuma sessão ativa no momento.</p>
          ) : (
            <div className="divide-y divide-ink-700/50">
              {activeSessions.map((session) => {
                const unlimited = isUnlimitedSession(session)
                const remaining = sessionRemainingMs(session, nowMs)
                const elapsed = Math.max(0, nowMs - session.startedAt)
                const totalPlanned = Math.max(1, session.expectedEndAt - session.originalStartedAt)
                const progress = unlimited
                  ? 100
                  : Math.min(100, Math.max(0, ((totalPlanned - remaining) / totalPlanned) * 100))
                const isSubscriber = session.mode === 'subscriber' || session.subscriberId !== null
                const overtime = !unlimited && remaining < 0
                const clockTone = unlimited
                  ? 'text-royal-300'
                  : overtime
                    ? 'text-rose-300'
                    : 'text-brand-300'
                return (
                  <article key={session.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink-50">
                          {session.customerName}
                        </p>
                        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-ink-400">
                          <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          <span className="truncate">
                            {stationById.get(session.stationId)?.name ?? session.stationId}
                          </span>
                          <span aria-hidden>·</span>
                          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          {formatClock(session.startedAt)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`gx-clock text-[26px] leading-none ${clockTone}`}>
                          {unlimited ? formatCountdown(elapsed) : formatCountdown(remaining)}
                        </p>
                        <p className="mt-1 text-xs text-ink-500">
                          {unlimited ? 'Decorrido' : overtime ? 'Excedido' : 'Restante'}
                        </p>
                      </div>
                    </div>

                    {unlimited || isSubscriber || session.status === 'paused_incident' || session.status === 'expired_unacked' || session.notes ? (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {unlimited ? <Badge tone="violet">Ilimitado</Badge> : null}
                        {isSubscriber ? <Badge tone="green">Assinante</Badge> : null}
                        {session.status === 'paused_incident' ? <Badge tone="amber">Pausada</Badge> : null}
                        {session.status === 'expired_unacked' ? <Badge tone="red">Expirada</Badge> : null}
                        {session.notes ? (
                          <span className="min-w-0 truncate text-xs text-ink-500">{session.notes}</span>
                        ) : null}
                      </div>
                    ) : null}

                    {!unlimited ? (
                      <div
                        className="mt-2.5 h-1 overflow-hidden rounded-full bg-ink-700/70"
                        role="progressbar"
                        aria-label={`Tempo usado na sessão de ${session.customerName}`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(progress)}
                      >
                        <div
                          className={`h-full rounded-full transition-[width] duration-1000 ${
                            overtime ? 'bg-rose-400' : 'bg-brand-400'
                          }`}
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* Estações: grade densa, estado por ponto + rótulo. */}
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-2 px-1">
          <h2 className="gx-section-title">Estações</h2>
          <span className="text-xs text-ink-400">
            {freeCount} livres · {reservedIds.size} reservadas
          </span>
        </div>

        {stationStates.length === 0 ? (
          <EmptyState
            icon={<Monitor className="h-7 w-7" aria-hidden />}
            title="Nenhuma estação cadastrada"
            description="Cadastre as estações no PC da Place para acompanhar a ocupação."
          />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {stationStates.map(({ station, session, state }) => {
              const highlighted = highlightedStationId === station.id
              const dot: Record<StationState, string> = {
                free: 'bg-brand-400',
                occupied: 'bg-ink-200',
                reserved: 'bg-royal-400',
                inactive: 'bg-ink-500'
              }
              const labelTone: Record<StationState, string> = {
                free: 'text-brand-300',
                occupied: 'text-ink-300',
                reserved: 'text-royal-300',
                inactive: 'text-ink-500'
              }
              return (
                <div
                  key={station.id}
                  ref={(node) => {
                    if (node) stationRefs.current.set(station.id, node)
                    else stationRefs.current.delete(station.id)
                  }}
                  className={`rounded-panel border bg-ink-900 px-3 py-2.5 transition ${
                    highlighted ? 'border-amber-400/80' : 'border-ink-700/60'
                  } ${state === 'inactive' ? 'opacity-60' : ''}`}
                >
                  <p className="truncate text-sm font-semibold text-ink-100">{station.name}</p>
                  <span className="mt-0.5 flex items-center gap-1 text-xs">
                    <span className={`h-1.5 w-1.5 rounded-full ${dot[state]}`} aria-hidden />
                    <span className={labelTone[state]}>{stationLabel(state)}</span>
                  </span>
                  <p className="mt-0.5 text-xs text-ink-500">{CATEGORY_LABELS[station.category]}</p>
                  {session ? (
                    <p className="mt-1 flex items-center gap-1 text-xs text-ink-300">
                      <UserRound className="h-3 w-3 shrink-0" aria-hidden />
                      <span className="truncate">{session.customerName}</span>
                    </p>
                  ) : state === 'reserved' ? (
                    <p className="mt-1 flex items-center gap-1 text-xs text-royal-300">
                      <Timer className="h-3 w-3" aria-hidden />
                      Reserva vigente
                    </p>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {checkInTarget ? (
        <CheckInModal
          booking={checkInTarget}
          stations={snapshot.stations}
          sessions={snapshot.sessions}
          bookings={snapshot.bookings}
          nowMs={nowMs}
          actions={actions}
          onClose={close}
          onSubmit={(stationIds) => actions.checkIn({ bookingId: checkInTarget.id, stationIds })}
        />
      ) : null}

      {actions.error && !checkInTarget ? (
        <p className="flex items-center gap-2 rounded-control border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {actions.busyKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          {actions.error}
        </p>
      ) : null}
    </div>
  )
}
