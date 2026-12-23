// Aba Agenda: filtros, criação de reservas e ações diretas (check-in/no-show/cancelar).
import { useMemo, useState } from 'react'
import {
  CalendarClock,
  CheckCircle2,
  Loader2,
  MapPin,
  Plus,
  XCircle
} from 'lucide-react'
import type { UsePlaceActionsResult } from '../hooks/usePlaceActions'
import type { Booking, BookingStatus, PlaceSnapshot } from '../types/place'
import { CheckInModal, NewBookingModal } from './BookingModals'
import { BOOKING_STATUS_LABELS, CATEGORY_LABELS, formatDateTime } from './format'
import { Badge, Card, EmptyState, PrimaryButton, type Tone } from './ui'

type FilterKey = 'all' | 'scheduled' | 'late' | 'active' | 'history'

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: 'Todas' },
  { key: 'scheduled', label: 'Agendadas' },
  { key: 'late', label: 'Atrasadas' },
  { key: 'active', label: 'Ativas' },
  { key: 'history', label: 'Histórico' }
]

function matchesFilter(status: BookingStatus, filter: FilterKey): boolean {
  switch (filter) {
    case 'all':
      return true
    case 'scheduled':
      return status === 'scheduled'
    case 'late':
      return status === 'late_unacked' || status === 'expired_unacked'
    case 'active':
      return status === 'active'
    case 'history':
      return status === 'completed' || status === 'canceled' || status === 'no_show'
  }
}

function statusTone(status: BookingStatus): Tone {
  switch (status) {
    case 'scheduled':
      return 'cyan'
    case 'active':
      return 'green'
    case 'late_unacked':
      return 'amber'
    case 'expired_unacked':
      return 'red'
    case 'completed':
      return 'slate'
    case 'canceled':
    case 'no_show':
      return 'red'
  }
}

function bookingTargetLabel(booking: Booking, stationNames: Map<string, string>): string {
  if (booking.mode === 'specific_stations') {
    return booking.stationIds.map((id) => stationNames.get(id) ?? id).join(', ') || 'Estações'
  }
  return `${booking.quantity}× ${CATEGORY_LABELS[booking.category ?? 'pc']} (pool)`
}

export function BookingsView({
  snapshot,
  nowMs,
  actions
}: {
  snapshot: PlaceSnapshot
  nowMs: number
  actions: UsePlaceActionsResult
}) {
  const [filter, setFilter] = useState<FilterKey>('all')
  const [showNewModal, setShowNewModal] = useState(false)
  const [checkInTarget, setCheckInTarget] = useState<Booking | null>(null)

  const stationNames = useMemo(
    () => new Map(snapshot.stations.map((station) => [station.id, station.name])),
    [snapshot.stations]
  )

  const sorted = useMemo(
    () => [...snapshot.bookings].sort((a, b) => b.startsAt - a.startsAt),
    [snapshot.bookings]
  )
  const visible = useMemo(
    () => sorted.filter((booking) => matchesFilter(booking.status, filter)),
    [sorted, filter]
  )
  const busy = actions.busyKey !== null

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold uppercase tracking-wider text-white">
            Agendamentos
          </h2>
          <p className="text-xs text-slate-400">{sorted.length} reserva{sorted.length === 1 ? '' : 's'}</p>
        </div>
        <PrimaryButton
          onClick={() => setShowNewModal(true)}
          className="w-auto px-3 py-2 text-xs"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Nova Reserva
        </PrimaryButton>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((item) => {
          const count = sorted.filter((booking) => matchesFilter(booking.status, item.key)).length
          const active = filter === item.key
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'border-gx-cyan/60 bg-gx-cyan/15 text-gx-cyan'
                  : 'border-gx-line bg-gx-panel text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
              <span className={`text-[10px] ${active ? 'text-gx-cyan' : 'text-slate-500'}`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-7 w-7" aria-hidden />}
          title="Nenhuma reserva neste filtro"
          description="Crie uma nova reserva ou selecione outro status para visualizar os agendamentos."
        />
      ) : (
        <div className="space-y-2">
          {visible.map((booking) => {
            const canConfirm =
              booking.status === 'scheduled' || booking.status === 'late_unacked'
            const canDismiss =
              booking.status === 'scheduled' ||
              booking.status === 'late_unacked' ||
              booking.status === 'expired_unacked'
            return (
              <Card key={booking.id} className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">{booking.customerName}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-gx-cyan/90">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {formatDateTime(booking.startsAt)} – {formatDateTime(booking.endsAt)}
                    </p>
                  </div>
                  <Badge tone={statusTone(booking.status)}>
                    {BOOKING_STATUS_LABELS[booking.status]}
                  </Badge>
                </div>

                <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{bookingTargetLabel(booking, stationNames)}</span>
                </p>
                {booking.phone ? (
                  <p className="mt-0.5 text-[11px] text-slate-500">{booking.phone}</p>
                ) : null}
                {booking.notes ? (
                  <p className="mt-1.5 rounded-lg bg-gx-card px-2.5 py-1.5 text-[11px] text-slate-300">
                    {booking.notes}
                  </p>
                ) : null}

                {canDismiss ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {canConfirm ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setCheckInTarget(booking)}
                        className="inline-flex items-center gap-1 rounded-lg bg-gx-cyan px-3 py-1.5 text-xs font-bold text-gx-dark disabled:opacity-50"
                      >
                        {actions.busyKey === `checkin:${booking.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                        )}
                        Check-in
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.noShow(booking.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-gx-line px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/50 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden />
                      No-Show
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.cancel(booking.id)}
                      className="rounded-lg border border-gx-line px-3 py-1.5 text-xs font-semibold text-slate-400 hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}

      {actions.error ? (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {actions.error}
        </p>
      ) : null}

      {showNewModal ? (
        <NewBookingModal
          stations={snapshot.stations}
          nowMs={nowMs}
          busy={actions.busyKey === 'create-booking'}
          onClose={() => setShowNewModal(false)}
          onSubmit={async (input) => (await actions.create(input)) !== null}
        />
      ) : null}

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
    </div>
  )
}
