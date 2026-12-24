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
import { useModal } from '../hooks/useModal'
import type { UsePlaceActionsResult } from '../hooks/usePlaceActions'
import type { Booking, BookingStatus, PlaceSnapshot } from '../types/place'
import { CheckInModal, NewBookingModal } from './BookingModals'
import { BOOKING_STATUS_LABELS, CATEGORY_LABELS, formatDateTime } from './format'
import { Badge, EmptyState, PrimaryButton, type Tone } from './ui'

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
  const { modal, open, close } = useModal()
  const showNewModal = modal?.kind === 'new'
  const checkInTarget = modal?.kind === 'checkIn'
    ? snapshot.bookings.find((item) => item.id === modal.id)
    : null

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
  const busy = actions.busyKey !== null || !!actions.blockedReason

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <h2 className="gx-title text-xl">Agenda</h2>
          <p className="text-xs text-ink-400">
            {sorted.length} reserva{sorted.length === 1 ? '' : 's'}
          </p>
        </div>
        <PrimaryButton disabled={busy} onClick={() => {
          actions.clearError()
          open({ kind: 'new' })
        }} className="px-3 text-xs">
          <Plus className="h-4 w-4" aria-hidden />
          Nova Reserva
        </PrimaryButton>
      </div>

      <div
        className="flex gap-0.5 overflow-x-auto rounded-panel border border-ink-700/60 bg-ink-900 p-0.5"
        role="tablist"
        aria-label="Filtrar reservas"
      >
        {FILTERS.map((item) => {
          const count = sorted.filter((booking) => matchesFilter(booking.status, item.key)).length
          const active = filter === item.key
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(item.key)}
              className={`flex min-h-11 shrink-0 items-center gap-1 rounded-control px-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-brand-400/15 text-brand-300'
                  : 'text-ink-400 hover:bg-ink-800 hover:text-ink-200'
              }`}
            >
              {item.label}
              <span className={`text-xs ${active ? 'text-brand-300' : 'text-ink-500'}`}>{count}</span>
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
        <div className="gx-panel divide-y divide-ink-700/50 overflow-hidden">
          {visible.map((booking) => {
            const canConfirm =
              booking.status === 'scheduled' || booking.status === 'late_unacked'
            const canDismiss =
              booking.status === 'scheduled' ||
              booking.status === 'late_unacked' ||
              booking.status === 'expired_unacked'
            return (
              <article key={booking.id} className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink-50">{booking.customerName}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-300">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0 text-brand-400" aria-hidden />
                      {formatDateTime(booking.startsAt)} – {formatDateTime(booking.endsAt)}
                    </p>
                  </div>
                  <Badge tone={statusTone(booking.status)}>
                    {BOOKING_STATUS_LABELS[booking.status]}
                  </Badge>
                </div>

                <p className="mt-1.5 flex items-center gap-1 text-xs text-ink-400">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{bookingTargetLabel(booking, stationNames)}</span>
                </p>
                {booking.phone ? (
                  <p className="mt-0.5 text-xs text-ink-500">{booking.phone}</p>
                ) : null}
                {booking.notes ? (
                  <p className="mt-2 rounded-control bg-ink-800/60 px-2.5 py-1.5 text-xs text-ink-300">
                    {booking.notes}
                  </p>
                ) : null}

                {canDismiss ? (
                  <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
                    {canConfirm ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          actions.clearError()
                          open({ kind: 'checkIn', id: booking.id })
                        }}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-control bg-brand-400 px-3 text-xs font-bold text-ink-950 transition-colors hover:bg-brand-300 disabled:opacity-50"
                      >
                        {actions.busyKey === `checkin:${booking.id}` ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" aria-hidden />
                        )}
                        Check-in
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.noShow(booking.id)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-ink-700 px-3 text-xs font-semibold text-ink-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" aria-hidden />
                      No-Show
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void actions.cancel(booking.id)}
                      className="inline-flex min-h-11 items-center rounded-control px-3 text-xs font-semibold text-ink-400 transition-colors hover:text-rose-300 disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      )}

      {actions.error && !showNewModal && !checkInTarget ? (
        <p className="rounded-control border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {actions.error}
        </p>
      ) : null}

      {showNewModal ? (
        <NewBookingModal
          stations={snapshot.stations}
          nowMs={nowMs}
          actions={actions}
          onClose={close}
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
          actions={actions}
          onClose={close}
          onSubmit={(stationIds) => actions.checkIn({ bookingId: checkInTarget.id, stationIds })}
        />
      ) : null}
    </div>
  )
}
