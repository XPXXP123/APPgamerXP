// Aba Ao Vivo: KPIs, alertas com ações rápidas, sessões em tempo real e estações.
import { useMemo, useRef, useState } from 'react'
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
import type { UsePlaceActionsResult } from '../hooks/usePlaceActions'
import type {
  AlertQueueItem,
  Booking,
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
import { Badge, Card, EmptyState, SecondaryButton, type Tone } from './ui'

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

function stationTone(state: StationState): Tone {
  switch (state) {
    case 'free':
      return 'green'
    case 'occupied':
      return 'cyan'
    case 'reserved':
      return 'violet'
    case 'inactive':
      return 'slate'
  }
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

export function LiveView({
  snapshot,
  nowMs,
  actions
}: {
  snapshot: PlaceSnapshot
  nowMs: number
  actions: UsePlaceActionsResult
}) {
  const [checkInTarget, setCheckInTarget] = useState<Booking | null>(null)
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
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Card className="p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Estações livres
            </span>
            <Monitor className="h-4 w-4 text-emerald-400" aria-hidden />
          </div>
          <p className="mt-1 font-display text-2xl font-bold text-emerald-300">
            {freeCount}
            <span className="text-sm font-medium text-slate-500">/{snapshot.stations.length}</span>
          </p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Ocupadas / reservadas
            </span>
            <Monitor className="h-4 w-4 text-gx-cyan" aria-hidden />
          </div>
          <p className="mt-1 font-display text-2xl font-bold text-gx-cyan">
            {occupiedCount}
            <span className="text-sm font-medium text-violet-300"> +{reservedIds.size} res.</span>
          </p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Sessões ativas
            </span>
            <Play className="h-4 w-4 text-gx-glow" aria-hidden />
          </div>
          <p className="mt-1 font-display text-2xl font-bold text-white">{activeSessions.length}</p>
        </Card>
        <Card className="p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Alertas
            </span>
            <BellRing className={`h-4 w-4 ${totalAlerts > 0 ? 'text-amber-400' : 'text-slate-600'}`} aria-hidden />
          </div>
          <p className={`mt-1 font-display text-2xl font-bold ${totalAlerts > 0 ? 'text-amber-300' : 'text-white'}`}>
            {totalAlerts}
          </p>
        </Card>
      </div>

      {totalAlerts > 0 ? (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden />
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-amber-200">
              Atenção · {totalAlerts} alerta{totalAlerts === 1 ? '' : 's'}
            </h2>
          </div>

          <div className="mt-3 space-y-2">
            {sessionAlerts.map((alert) => (
              <div
                key={alert.sessionId}
                className="rounded-xl border border-amber-500/30 bg-gx-card p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {alert.customerName} · {alert.stationName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-200/80">
                      Sessão expirada há {formatDurationMs(alert.expiredSinceMs)} · previsto fim às{' '}
                      {formatClock(alert.expectedEndAt)}
                    </p>
                  </div>
                  <Badge tone="red">Expirada</Badge>
                </div>
                <div className="mt-2 flex justify-end">
                  <SecondaryButton
                    onClick={() => jumpToStation(alert.stationId)}
                    className="px-2.5 py-1.5 text-xs"
                  >
                    Localizar estação
                  </SecondaryButton>
                </div>
              </div>
            ))}

            {bookingAlerts.map((alert) => {
              const booking = snapshot.bookings.find((item) => item.id === alert.bookingId)
              const busy = actions.busyKey !== null
              return (
                <div
                  key={alert.bookingId}
                  className="rounded-xl border border-amber-500/30 bg-gx-card p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{alert.customerName}</p>
                      <p className="mt-0.5 text-[11px] text-amber-200/80">
                        Reserva {alert.status === 'late_unacked' ? 'atrasada' : 'expirada'} ·{' '}
                        {formatDateTime(alert.startsAt)}
                      </p>
                    </div>
                    <Badge tone={alert.status === 'late_unacked' ? 'amber' : 'red'}>
                      {alert.status === 'late_unacked' ? 'Atrasada' : 'Expirada'}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                    {alert.status === 'late_unacked' && booking ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setCheckInTarget(booking)}
                        className="inline-flex items-center gap-1 rounded-lg bg-gx-cyan px-2.5 py-1.5 text-xs font-bold text-gx-dark disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                        Check-in
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.noShow(alert.bookingId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-gx-line px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/50 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden />
                      No-Show
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.cancel(alert.bookingId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-gx-line px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold uppercase tracking-widest text-slate-200">
            Sessões ativas
          </h2>
          <Badge tone="cyan">{activeSessions.length}</Badge>
        </div>

        {activeSessions.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">Nenhuma sessão ativa no momento.</p>
        ) : (
          <div className="mt-3 space-y-2">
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
              return (
                <div
                  key={session.id}
                  className={`rounded-xl border p-3 ${
                    overtime
                      ? 'border-rose-500/50 bg-rose-500/5'
                      : 'border-gx-line bg-gx-card'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">
                        {session.customerName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                        <Monitor className="h-3.5 w-3.5" aria-hidden />
                        {stationById.get(session.stationId)?.name ?? session.stationId}
                        <span className="text-slate-600">·</span>
                        <Clock className="h-3.5 w-3.5" aria-hidden />
                        {formatClock(session.startedAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`font-mono text-lg font-bold leading-none ${
                          unlimited
                            ? 'text-violet-300'
                            : overtime
                              ? 'text-rose-300'
                              : 'text-gx-cyan'
                        }`}
                      >
                        {unlimited ? formatCountdown(elapsed) : formatCountdown(remaining)}
                      </p>
                      <p className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">
                        {unlimited ? 'Decorrido' : overtime ? 'Excedido' : 'Restante'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {unlimited ? <Badge tone="violet">Ilimitado</Badge> : null}
                    {isSubscriber ? <Badge tone="green">Assinante</Badge> : null}
                    {session.status === 'paused_incident' ? <Badge tone="amber">Pausada</Badge> : null}
                    {session.status === 'expired_unacked' ? <Badge tone="red">Expirada</Badge> : null}
                    {session.notes ? (
                      <span className="truncate text-[11px] text-slate-500">{session.notes}</span>
                    ) : null}
                  </div>

                  {!unlimited ? (
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-gx-line">
                      <div
                        className={`h-full rounded-full transition-[width] duration-1000 ${
                          overtime ? 'bg-rose-400' : 'bg-gx-cyan'
                        }`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold uppercase tracking-widest text-slate-200">
            Estações
          </h2>
          <span className="text-[11px] text-slate-500">
            {freeCount} livres · {reservedIds.size} reservadas
          </span>
        </div>

        {stationStates.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              icon={<Monitor className="h-7 w-7" aria-hidden />}
              title="Nenhuma estação cadastrada"
              description="Cadastre as estações no PC da Place para acompanhar a ocupação."
            />
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {stationStates.map(({ station, session, state }) => {
              const highlighted = highlightedStationId === station.id
              const stateClasses: Record<StationState, string> = {
                free: 'border-emerald-500/30 bg-emerald-500/5',
                occupied: 'border-gx-cyan/40 bg-gx-cyan/5',
                reserved: 'border-violet-500/40 bg-violet-500/5',
                inactive: 'border-gx-line bg-gx-card opacity-60'
              }
              return (
                <div
                  key={station.id}
                  ref={(node) => {
                    if (node) stationRefs.current.set(station.id, node)
                    else stationRefs.current.delete(station.id)
                  }}
                  className={`rounded-xl border p-2.5 transition ${stateClasses[state]} ${
                    highlighted ? 'ring-2 ring-amber-400/80' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <p className="truncate text-xs font-bold text-white">{station.name}</p>
                    <Badge tone={stationTone(state)}>{stationLabel(state)}</Badge>
                  </div>
                  <p className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">
                    {CATEGORY_LABELS[station.category]}
                  </p>
                  {session ? (
                    <p className="mt-1.5 flex items-center gap-1 truncate text-[11px] text-slate-300">
                      <UserRound className="h-3 w-3 shrink-0" aria-hidden />
                      <span className="truncate">{session.customerName}</span>
                    </p>
                  ) : state === 'reserved' ? (
                    <p className="mt-1.5 flex items-center gap-1 text-[11px] text-violet-300">
                      <Timer className="h-3 w-3" aria-hidden />
                      Reserva vigente
                    </p>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {checkInTarget ? (
        <CheckInModal
          booking={checkInTarget}
          stations={snapshot.stations}
          sessions={snapshot.sessions}
          bookings={snapshot.bookings}
          nowMs={nowMs}
          busy={actions.busyKey !== null}
          onClose={() => setCheckInTarget(null)}
          onSubmit={(stationIds) => actions.checkIn({ bookingId: checkInTarget.id, stationIds })}
        />
      ) : null}

      {actions.error ? (
        <p className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {actions.busyKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          {actions.error}
        </p>
      ) : null}
    </div>
  )
}
