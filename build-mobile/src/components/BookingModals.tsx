// Modais mobile de criação de reserva e check-in.
import { useMemo, useState } from 'react'
import { useDraft } from '../hooks/useModal'
import type { UsePlaceActionsResult } from '../hooks/usePlaceActions'
import { CalendarPlus, CheckCircle2, Loader2 } from 'lucide-react'
import {
  BOOKING_LATE_ALERT_MS,
  MIN_BOOKING_SESSION_MS,
  type Booking,
  type BookingAllocationMode,
  type ClientSession,
  type CreateBookingInput,
  type Station,
  type StationCategory
} from '../types/place'
import {
  BOOKING_STATUS_LABELS,
  CATEGORY_LABELS,
  errorMessage,
  formatDateTime,
  formatDurationMs,
  fromDateTimeLocalValue,
  toDateTimeLocalValue
} from './format'
import {
  ErrorBox,
  INPUT_CLASS,
  LABEL_CLASS,
  ModalShell,
  PrimaryButton,
  SecondaryButton
} from './ui'

function roundUpQuarterHour(ms: number): number {
  const step = 15 * 60_000
  return Math.ceil(ms / step) * step
}

export function NewBookingModal({
  stations,
  nowMs,
  actions,
  onClose,
  onSubmit
}: {
  stations: Station[]
  nowMs: number
  actions: Pick<UsePlaceActionsResult, 'busyKey' | 'blockedReason' | 'error'>
  onClose: () => void
  onSubmit: (input: CreateBookingInput) => Promise<boolean>
}) {
  const { values, update, clear } = useDraft('new', () => ({
    customerName: '',
    phone: '',
    startsAtText: toDateTimeLocalValue(roundUpQuarterHour(nowMs)),
    endsAtText: toDateTimeLocalValue(roundUpQuarterHour(nowMs) + MIN_BOOKING_SESSION_MS),
    mode: 'specific_stations' as BookingAllocationMode,
    stationIds: [] as string[],
    category: stations[0]?.category ?? 'pc',
    quantity: 1,
    notes: ''
  }))
  const { customerName, phone, startsAtText, endsAtText, mode, stationIds, category, quantity, notes } = values
  const [error, setError] = useState<string | null>(null)
  const busy = actions.busyKey !== null
  const message = actions.blockedReason ?? error ?? actions.error

  const categories = useMemo(
    () => Array.from(new Set(stations.map((station) => station.category))),
    [stations]
  )
  const categoryCount = stations.filter((station) => station.category === category && station.active).length

  const toggleStation = (id: string): void => {
    update({ stationIds: stationIds.includes(id) ? stationIds.filter((item) => item !== id) : [...stationIds, id] })
  }

  const submit = async (): Promise<void> => {
    setError(null)
    const startsAt = fromDateTimeLocalValue(startsAtText)
    const endsAt = fromDateTimeLocalValue(endsAtText)
    if (customerName.trim() === '') {
      setError('Informe o nome do cliente.')
      return
    }
    if (startsAt === null || endsAt === null) {
      setError('Informe data e hora de início e fim.')
      return
    }
    if (endsAt - startsAt < MIN_BOOKING_SESSION_MS) {
      setError('A reserva mínima é de 1 hora.')
      return
    }
    const input: CreateBookingInput = {
      customerName: customerName.trim(),
      phone: phone.trim() || null,
      startsAt,
      endsAt,
      mode,
      notes: notes.trim() || null,
      ...(mode === 'specific_stations'
        ? { stationIds, category: null, quantity: 1 }
        : { stationIds: [], category, quantity })
    }
    if (mode === 'specific_stations' && stationIds.length === 0) {
      setError('Selecione ao menos uma estação.')
      return
    }
    if (mode === 'category_pool' && (quantity < 1 || quantity > categoryCount)) {
      setError(`Quantidade inválida para ${CATEGORY_LABELS[category]} (máx. ${categoryCount}).`)
      return
    }
    try {
      const ok = await onSubmit(input)
      if (ok) {
        clear()
        onClose()
      }
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  return (
    <ModalShell title="Nova Reserva" subtitle="Agende estações ou uma categoria inteira" onClose={onClose}>
      <div className="space-y-3.5">
        <div>
          <label className={LABEL_CLASS} htmlFor="booking-customer">
            Cliente
          </label>
          <input
            id="booking-customer"
            type="text"
            value={customerName}
            onChange={(event) => update({ customerName: event.target.value })}
            placeholder="Nome do cliente"
            className={INPUT_CLASS}
          />
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor="booking-phone">
            Telefone (opcional)
          </label>
          <input
            id="booking-phone"
            type="tel"
            value={phone}
            onChange={(event) => update({ phone: event.target.value })}
            placeholder="(11) 99999-9999"
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={LABEL_CLASS} htmlFor="booking-start">
              Início
            </label>
            <input
              id="booking-start"
              type="datetime-local"
              value={startsAtText}
              onChange={(event) => update({ startsAtText: event.target.value })}
              className={`${INPUT_CLASS} px-2 text-xs`}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="booking-end">
              Fim
            </label>
            <input
              id="booking-end"
              type="datetime-local"
              value={endsAtText}
              onChange={(event) => update({ endsAtText: event.target.value })}
              className={`${INPUT_CLASS} px-2 text-xs`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-control border border-ink-700 bg-ink-950/60 p-1">
          <button
            type="button"
            onClick={() => update({ mode: 'specific_stations' })}
            className={`min-h-11 rounded-control px-1 text-xs font-semibold transition-colors ${
              mode === 'specific_stations' ? 'bg-brand-400/15 text-brand-300' : 'text-ink-400'
            }`}
          >
            Estações específicas
          </button>
          <button
            type="button"
            onClick={() => update({ mode: 'category_pool' })}
            className={`min-h-11 rounded-control px-1 text-xs font-semibold transition-colors ${
              mode === 'category_pool' ? 'bg-brand-400/15 text-brand-300' : 'text-ink-400'
            }`}
          >
            Pool por categoria
          </button>
        </div>

        {mode === 'specific_stations' ? (
          <div>
            <span className={LABEL_CLASS}>Estações ({stationIds.length} selecionadas)</span>
            <div className="grid grid-cols-2 gap-1.5">
              {stations
                .filter((station) => station.active)
                .map((station) => {
                  const selected = stationIds.includes(station.id)
                  return (
                    <button
                      key={station.id}
                      type="button"
                      onClick={() => toggleStation(station.id)}
                      className={`flex min-h-11 items-center gap-2 rounded-control border px-2.5 py-2 text-left text-xs transition-colors ${
                        selected
                          ? 'border-brand-400/60 bg-brand-400/10 text-brand-300'
                          : 'border-ink-700 bg-ink-800/40 text-ink-300'
                      }`}
                    >
                      <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${selected ? 'opacity-100' : 'opacity-30'}`} aria-hidden />
                      <span className="min-w-0 truncate">
                        <span className="block truncate font-semibold">{station.name}</span>
                        <span className="block text-xs text-ink-500">
                          {CATEGORY_LABELS[station.category]}
                        </span>
                      </span>
                    </button>
                  )
                })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL_CLASS} htmlFor="booking-category">
                Categoria
              </label>
              <select
                id="booking-category"
                value={category}
                onChange={(event) => update({ category: event.target.value as StationCategory })}
                className={INPUT_CLASS}
              >
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {CATEGORY_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="booking-quantity">
                Quantidade (máx. {categoryCount})
              </label>
              <input
                id="booking-quantity"
                type="number"
                min={1}
                max={Math.max(1, categoryCount)}
                value={quantity}
                onChange={(event) => update({ quantity: Number(event.target.value) })}
                className={INPUT_CLASS}
              />
            </div>
          </div>
        )}

        <div>
          <label className={LABEL_CLASS} htmlFor="booking-notes">
            Notas (opcional)
          </label>
          <textarea
            id="booking-notes"
            rows={2}
            value={notes}
            onChange={(event) => update({ notes: event.target.value })}
            placeholder="Observações para o atendimento"
            className={`${INPUT_CLASS} py-2`}
          />
        </div>

        {message ? <ErrorBox message={message} /> : null}

        <div className="flex gap-2">
          <SecondaryButton onClick={onClose} className="flex-1">
            Cancelar
          </SecondaryButton>
          <PrimaryButton onClick={() => void submit()} disabled={busy || !!actions.blockedReason} className="flex-[2]">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CalendarPlus className="h-4 w-4" aria-hidden />}
            Criar reserva
          </PrimaryButton>
        </div>
      </div>
    </ModalShell>
  )
}

export function CheckInModal({
  booking,
  stations,
  sessions,
  bookings,
  nowMs,
  actions,
  onClose,
  onSubmit
}: {
  booking: Booking
  stations: Station[]
  sessions: ClientSession[]
  bookings: Booking[]
  nowMs: number
  actions: Pick<UsePlaceActionsResult, 'busyKey' | 'blockedReason' | 'error'>
  onClose: () => void
  onSubmit: (stationIds: string[]) => Promise<boolean>
}) {
  const { values: draft, update, clear } = useDraft(`checkIn:${booking.id}`, () => ({
    selected: booking.mode === 'specific_stations' ? booking.stationIds : []
  }))
  const [error, setError] = useState<string | null>(null)
  const busy = actions.busyKey !== null
  const message = actions.blockedReason ?? error ?? actions.error

  const stationById = useMemo(
    () => new Map(stations.map((station) => [station.id, station])),
    [stations]
  )
  const occupiedIds = useMemo(
    () => new Set(sessions.filter((item) => item.status !== 'finished').map((item) => item.stationId)),
    [sessions]
  )
  const reservedIds = useMemo(() => {
    const ids = new Set<string>()
    for (const item of bookings) {
      if (
        item.id !== booking.id &&
        (item.status === 'scheduled' || item.status === 'active' || item.status === 'late_unacked') &&
        item.startsAt <= nowMs &&
        item.endsAt > nowMs
      ) {
        for (const id of item.stationIds) ids.add(id)
      }
    }
    return ids
  }, [bookings, booking.id, nowMs])

  const candidateStations = stations.filter(
    (station) => station.active && (booking.mode === 'specific_stations' || station.category === booking.category)
  )
  // Uma estação do rascunho pode ter sido ocupada enquanto o formulário estava fechado.
  const selected = booking.mode === 'specific_stations'
    ? draft.selected
    : draft.selected.filter(
        (id) =>
          candidateStations.some((station) => station.id === id) && !occupiedIds.has(id) && !reservedIds.has(id)
      )

  const toggle = (id: string): void => {
    update({ selected: selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id] })
  }

  const submit = async (): Promise<void> => {
    setError(null)
    if (selected.length === 0) {
      setError('Selecione as estações para o check-in.')
      return
    }
    if (booking.mode === 'category_pool' && selected.length !== booking.quantity) {
      setError(`Selecione exatamente ${booking.quantity} estação(ões).`)
      return
    }
    try {
      const ok = await onSubmit(selected)
      if (ok) {
        clear()
        onClose()
      }
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  return (
    <ModalShell
      title="Confirmar Check-in"
      subtitle={`${booking.customerName} · ${formatDateTime(booking.startsAt)} – ${formatDateTime(booking.endsAt)}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="rounded-control border border-ink-700 bg-ink-800/40 p-3 text-xs text-ink-300">
          <p>
            Duração prevista:{' '}
            <span className="gx-clock text-sm text-brand-300">{formatDurationMs(booking.endsAt - nowMs)}</span>
          </p>
          {nowMs - booking.startsAt > BOOKING_LATE_ALERT_MS ? (
            <p className="mt-1 text-amber-300">Check-in tardio: a sessão usa o tempo restante da reserva.</p>
          ) : null}
        </div>

        {booking.mode === 'specific_stations' ? (
          <div className="space-y-2">
            <span className={LABEL_CLASS}>Estações reservadas</span>
            <div className="flex flex-wrap gap-1.5">
              {booking.stationIds.map((id) => (
                <span
                  key={id}
                  className="rounded-control border border-brand-400/40 bg-brand-400/10 px-2.5 py-1.5 text-xs font-semibold text-brand-300"
                >
                  {stationById.get(id)?.name ?? id}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <span className={LABEL_CLASS}>
              Selecione {booking.quantity} estação(ões) de {CATEGORY_LABELS[booking.category ?? 'pc']} ({selected.length}/{booking.quantity})
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {candidateStations.map((station) => {
                const blocked = occupiedIds.has(station.id) || reservedIds.has(station.id)
                const isSelected = selected.includes(station.id)
                return (
                  <button
                    key={station.id}
                    type="button"
                    disabled={blocked}
                    onClick={() => toggle(station.id)}
                    className={`min-h-11 rounded-control border px-2.5 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      isSelected
                        ? 'border-brand-400/60 bg-brand-400/10 text-brand-300'
                        : 'border-ink-700 bg-ink-800/40 text-ink-300'
                    }`}
                  >
                    <span className="block truncate font-semibold">{station.name}</span>
                    <span className="block text-xs text-ink-500">
                      {blocked ? 'Ocupada / reservada' : 'Livre'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <p className="text-xs text-ink-500">
          Status atual: {BOOKING_STATUS_LABELS[booking.status]}
        </p>
        {message ? <ErrorBox message={message} /> : null}

        <div className="flex gap-2">
          <SecondaryButton onClick={onClose} className="flex-1">
            Voltar
          </SecondaryButton>
          <PrimaryButton onClick={() => void submit()} disabled={busy || !!actions.blockedReason} className="flex-[2]">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
            Check-in
          </PrimaryButton>
        </div>
      </div>
    </ModalShell>
  )
}
