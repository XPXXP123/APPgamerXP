import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Activity,
  CalendarClock,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Plus,
  Search,
  StickyNote,
  Timer,
  TriangleAlert,
  UserX,
  X,
  Zap
} from 'lucide-react'
import { MIN_BOOKING_SESSION_MS, type Booking, type BookingAllocationMode, type BookingStatus } from '@shared/place'
import type { Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'

const MINUTE_MS = 60_000
const SOON_WINDOW_MS = 30 * MINUTE_MS
const CATEGORY_LABELS: Record<StationCategory, string> = {
  pc: 'PC',
  console: 'Console',
  vr: 'VR',
  vr_console: 'VR/Console',
  kart_kard: 'Kart / Kard'
}

const CATEGORY_GROUPS: ReadonlyArray<{ key: StationCategory; label: string }> = [
  { key: 'pc', label: 'PCs' },
  { key: 'console', label: 'Consoles' },
  { key: 'vr', label: 'VRs' },
  { key: 'vr_console', label: 'VR/Console' },
  { key: 'kart_kard', label: 'Kart / Kard' }
]

const STATUS_META: Record<BookingStatus, { label: string; className: string }> = {
  scheduled: {
    label: 'Agendada',
    className: 'border-tide-500/35 bg-tide-500/10 text-tide-200'
  },
  late_unacked: {
    label: 'Atrasada · sem check-in',
    className: 'border-amber-500/40 bg-amber-500/15 text-amber-200'
  },
  expired_unacked: {
    label: 'Expirada · decisão pendente',
    className: 'border-rose-500/45 bg-rose-500/15 text-rose-200'
  },
  active: {
    label: 'Ativa',
    className: 'border-brand-500/35 bg-brand-500/10 text-brand-200'
  },
  completed: {
    label: 'Concluída',
    className: 'border-ink-700 bg-ink-800/70 text-ink-300'
  },
  canceled: {
    label: 'Cancelada',
    className: 'border-ink-700 bg-ink-800/70 text-ink-400'
  },
  no_show: {
    label: 'No-Show',
    className: 'border-rose-500/30 bg-ink-800/70 text-rose-300/80'
  }
}

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'scheduled', label: 'Agendadas' },
  { id: 'late', label: 'Atrasadas' },
  { id: 'active', label: 'Ativas' },
  { id: 'closed', label: 'Concluídas/Canceladas' }
] as const

type FilterId = (typeof FILTERS)[number]['id']

const DURATION_PRESETS: ReadonlyArray<{ label: string; ms: number }> = [
  { label: '1h', ms: 60 * MINUTE_MS },
  { label: '2h', ms: 120 * MINUTE_MS },
  { label: '3h', ms: 180 * MINUTE_MS },
  { label: '4h', ms: 240 * MINUTE_MS }
]

const timeFormatter = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit'
})
const weekdayFormatter = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })
const dayMonthFormatter = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })

function formatTime(ts: number): string {
  return timeFormatter.format(new Date(ts))
}

function formatDateTime(ts: number): string {
  return dateTimeFormatter.format(new Date(ts))
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toDateTimeLocal(ts: number): string {
  const date = new Date(ts)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function parseLocalDateTime(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const parsed = new Date(value).getTime()
  return Number.isFinite(parsed) ? parsed : null
}

function defaultStartAt(): number {
  const now = Date.now()
  return Math.ceil((now + 30 * MINUTE_MS) / (30 * MINUTE_MS)) * (30 * MINUTE_MS)
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '')
  }
  return fallback
}

function statusRank(status: BookingStatus): number {
  if (status === 'expired_unacked') return 0
  if (status === 'late_unacked') return 1
  if (status === 'scheduled') return 2
  if (status === 'active') return 3
  return 4
}

function isDecisionPending(status: BookingStatus): boolean {
  return status === 'late_unacked' || status === 'expired_unacked'
}

function dateKey(ts: number): string {
  const date = new Date(ts)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function describeDay(ts: number): { label: string; date: string } {
  const target = new Date(ts)
  const today = new Date()
  const tomorrow = new Date()
  tomorrow.setDate(today.getDate() + 1)
  const sameDay = (a: Date, b: Date): boolean =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  const date = dayMonthFormatter.format(target)
  if (sameDay(target, today)) return { label: 'Hoje', date }
  if (sameDay(target, tomorrow)) return { label: 'Amanhã', date }
  return { label: weekdayFormatter.format(target), date: '' }
}

function StatCell({
  icon: Icon,
  label,
  value,
  tone
}: {
  icon: typeof Activity
  label: string
  value: number
  tone: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-4 py-3">
      <Icon size={16} className={cn('shrink-0', tone)} aria-hidden />
      <div className="min-w-0">
        <p className={cn('gx-clock text-xl', tone)}>{value}</p>
        <p className="truncate text-xs text-ink-400">{label}</p>
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: BookingStatus }) {
  const meta = STATUS_META[status]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-control border px-2 py-0.5 text-xs font-medium',
        meta.className
      )}
    >
      {(status === 'late_unacked' || status === 'expired_unacked') && <TriangleAlert size={12} />}
      {meta.label}
    </span>
  )
}

function FormGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <h3 className="font-display text-sm font-semibold text-ink-200">{title}</h3>
        <span className="h-px flex-1 bg-ink-800" />
      </div>
      {children}
    </section>
  )
}

function BookingTime({
  startsAt,
  endsAt,
  withDate
}: {
  startsAt: number
  endsAt: number
  withDate: boolean
}) {
  return (
    <div className="flex shrink-0 items-baseline gap-2 lg:w-28 lg:flex-col lg:items-start lg:gap-0">
      {withDate && <span className="text-xs text-ink-500 tabular-nums">{dayMonthFormatter.format(startsAt)}</span>}
      <span className="gx-clock text-base text-ink-100">{formatTime(startsAt)}</span>
      <span className="text-xs text-ink-500 tabular-nums">→ {formatTime(endsAt)}</span>
    </div>
  )
}

export interface BookingsTabProps {
  onDataChanged?: () => void
}

export default function BookingsTab({ onDataChanged }: BookingsTabProps) {
  const [bookings, setBookings] = useState<Booking[]>([])
  const [stations, setStations] = useState<Station[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const [filter, setFilter] = useState<FilterId>('all')
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)

  // Formulário de nova reserva.
  const [customerName, setCustomerName] = useState('')
  const [phone, setPhone] = useState('')
  const [startsAtStr, setStartsAtStr] = useState(() => toDateTimeLocal(defaultStartAt()))
  const [endsAtStr, setEndsAtStr] = useState(() => toDateTimeLocal(defaultStartAt() + 2 * 60 * MINUTE_MS))
  const [mode, setMode] = useState<BookingAllocationMode>('category_pool')
  const [selectedStationIds, setSelectedStationIds] = useState<string[]>([])
  const [category, setCategory] = useState<StationCategory>('pc')
  const [quantity, setQuantity] = useState('1')
  const [notes, setNotes] = useState('')
  const [formBusy, setFormBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Ações por reserva.
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({})
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({})
  const [checkInBooking, setCheckInBooking] = useState<Booking | null>(null)
  const [checkInStationIds, setCheckInStationIds] = useState<string[]>([])

  const refresh = useCallback(async () => {
    const api = window.gamerxp
    if (!api) {
      setLoadError('API local indisponível — abra o app pelo Electron.')
      setLoading(false)
      return
    }

    const [bookingsRes, stationsRes] = await Promise.allSettled([api.listBookings(), api.listStations()])
    if (bookingsRes.status === 'fulfilled') {
      setBookings(Array.isArray(bookingsRes.value) ? bookingsRes.value : [])
      setLoadError(null)
    } else {
      setLoadError('Não foi possível carregar os agendamentos.')
    }
    if (stationsRes.status === 'fulfilled') {
      setStations(Array.isArray(stationsRes.value) ? stationsRes.value : [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const api = window.gamerxp
    if (!api) return

    const unsubscribeBookings = api.onBookingsUpdate((items) => {
      if (Array.isArray(items)) setBookings(items)
    })

    return () => {
      if (typeof unsubscribeBookings === 'function') unsubscribeBookings()
    }
  }, [refresh])

  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const stationMap = useMemo(
    () => new Map(stations.map((station) => [station.id, station])),
    [stations]
  )

  const summary = useMemo(() => {
    let scheduled = 0
    let alerts = 0
    let active = 0
    for (const booking of bookings) {
      if (booking.status === 'scheduled') {
        scheduled += 1
      } else if (booking.status === 'late_unacked' || booking.status === 'expired_unacked') {
        alerts += 1
      } else if (booking.status === 'active') {
        active += 1
      }
    }
    return { scheduled, alerts, active }
  }, [bookings])

  const visibleBookings = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR')
    return bookings
      .filter((booking) => {
        if (filter === 'scheduled' && booking.status !== 'scheduled') return false
        if (filter === 'late' && booking.status !== 'late_unacked' && booking.status !== 'expired_unacked') {
          return false
        }
        if (filter === 'active' && booking.status !== 'active') return false
        if (
          filter === 'closed' &&
          booking.status !== 'completed' &&
          booking.status !== 'canceled' &&
          booking.status !== 'no_show'
        ) {
          return false
        }
        if (query) {
          const stationNames = booking.stationIds
            .map((id) => stationMap.get(id)?.name ?? '')
            .join(' ')
            .toLocaleLowerCase('pt-BR')
          const haystack = [
            booking.customerName,
            booking.phone ?? '',
            booking.notes ?? '',
            stationNames,
            booking.category ? CATEGORY_LABELS[booking.category] : ''
          ]
            .join(' ')
            .toLocaleLowerCase('pt-BR')
          if (!haystack.includes(query)) return false
        }
        return true
      })
      .sort((a, b) => {
        const rank = statusRank(a.status) - statusRank(b.status)
        if (rank !== 0) return rank
        return a.startsAt - b.startsAt
      })
  }, [bookings, filter, search, stationMap])

  // Agrupamento visual: decisão pendente primeiro, depois a linha do dia por horário.
  const groupedBookings = useMemo(() => {
    const pending: Booking[] = []
    const days = new Map<string, Booking[]>()
    for (const booking of visibleBookings) {
      if (isDecisionPending(booking.status)) {
        pending.push(booking)
        continue
      }
      const key = dateKey(booking.startsAt)
      const list = days.get(key)
      if (list) list.push(booking)
      else days.set(key, [booking])
    }
    const dayGroups = [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, items]) => {
        const meta = describeDay(items[0].startsAt)
        return { key, label: meta.label, date: meta.date, items: [...items].sort((a, b) => a.startsAt - b.startsAt) }
      })
    return { pending, dayGroups }
  }, [visibleBookings])

  const startsAtMs = parseLocalDateTime(startsAtStr)
  const endsAtMs = parseLocalDateTime(endsAtStr)
  const durationMs = startsAtMs !== null && endsAtMs !== null ? endsAtMs - startsAtMs : 0

  function applyDurationPreset(ms: number): void {
    if (startsAtMs === null) return
    setEndsAtStr(toDateTimeLocal(startsAtMs + ms))
    setFormError(null)
  }

  function toggleFormStation(id: string): void {
    setSelectedStationIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
    setFormError(null)
  }

  async function handleCreateBooking(): Promise<void> {
    const api = window.gamerxp
    if (!api) {
      setFormError('API local indisponível — abra o app pelo Electron.')
      return
    }

    const name = customerName.trim()
    if (!name) {
      setFormError('Informe o nome do cliente.')
      return
    }
    if (startsAtMs === null || endsAtMs === null) {
      setFormError('Informe data e hora de início e fim.')
      return
    }
    if (durationMs < MIN_BOOKING_SESSION_MS) {
      setFormError('A reserva deve ter duração mínima de 1 hora.')
      return
    }
    if (mode === 'specific_stations' && selectedStationIds.length === 0) {
      setFormError('Selecione ao menos uma estação.')
      return
    }
    if (mode === 'category_pool') {
      const parsedQuantity = Number(quantity)
      if (!Number.isInteger(parsedQuantity) || parsedQuantity < 1) {
        setFormError('Informe uma quantidade válida de estações.')
        return
      }
    }

    setFormBusy(true)
    setFormError(null)
    try {
      const input = {
        customerName: name,
        phone: phone.trim() || null,
        startsAt: startsAtMs,
        endsAt: endsAtMs,
        mode,
        notes: notes.trim() || null,
        ...(mode === 'specific_stations'
          ? { stationIds: selectedStationIds, category: null, quantity: 0 }
          : { stationIds: [], category, quantity: Number(quantity) })
      }
      await api.createBooking(input)
      setCustomerName('')
      setPhone('')
      setNotes('')
      setSelectedStationIds([])
      setQuantity('1')
      setShowForm(false)
      await refresh()
      onDataChanged?.()
    } catch (err) {
      const message = describeError(err, 'Não foi possível criar a reserva.')
      setFormError(
        `${message} Verifique sobreposição com outras reservas, estações inativas ou duração mínima de 1 hora.`
      )
    } finally {
      setFormBusy(false)
    }
  }

  async function runBookingAction(
    booking: Booking,
    action: 'checkin' | 'no_show' | 'cancel',
    fn: () => Promise<unknown>
  ): Promise<void> {
    const api = window.gamerxp
    if (!api) return

    const key = `${booking.id}:${action}`
    setBusyKeys((prev) => ({ ...prev, [key]: true }))
    setItemErrors((prev) => {
      const next = { ...prev }
      delete next[booking.id]
      return next
    })

    try {
      await fn()
      setCheckInBooking(null)
      setCheckInStationIds([])
      await refresh()
      onDataChanged?.()
    } catch (err) {
      setItemErrors((prev) => ({
        ...prev,
        [booking.id]: describeError(err, 'Não foi possível concluir a ação sobre a reserva.')
      }))
    } finally {
      setBusyKeys((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }

  function openCheckIn(booking: Booking): void {
    setCheckInBooking(booking)
    setCheckInStationIds([])
    setItemErrors((prev) => {
      const next = { ...prev }
      delete next[booking.id]
      return next
    })
  }

  const checkInCandidates = useMemo(() => {
    if (!checkInBooking || checkInBooking.mode !== 'category_pool' || !checkInBooking.category) return []
    return stations.filter((station) => station.active && station.category === checkInBooking.category)
  }, [checkInBooking, stations])

  function toggleCheckInStation(id: string): void {
    const quantity = checkInBooking?.quantity ?? 1
    setCheckInStationIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id)
      if (prev.length >= quantity) return prev
      return [...prev, id]
    })
  }

  return (
    <section className="space-y-4">
      <div className="gx-panel gx-cut grid grid-cols-2 divide-ink-800 sm:grid-cols-4 sm:divide-x">
        <StatCell icon={CalendarClock} label="Agendadas" value={summary.scheduled} tone="text-tide-300" />
        <StatCell icon={TriangleAlert} label="Aguardando Decisão" value={summary.alerts} tone={summary.alerts > 0 ? 'text-amber-300' : 'text-ink-300'} />
        <StatCell icon={Activity} label="Ativas" value={summary.active} tone="text-brand-300" />
        <StatCell icon={Clock} label="Total de Reservas" value={bookings.length} tone="text-ink-200" />
      </div>

      <div className="gx-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-800 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-ink-700 bg-ink-950 text-brand-300">
              <CalendarClock size={16} />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-ink-50">Nova Reserva</h2>
              <p className="truncate text-xs text-ink-500">
                Estações específicas ou pool por categoria · mínimo 1h
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowForm((value) => !value)
              setFormError(null)
            }}
            className={cn('gx-btn px-3 text-xs', showForm ? 'gx-btn-ghost' : 'gx-btn-primary')}
          >
            {showForm ? <X size={14} /> : <Plus size={14} />}
            {showForm ? 'Ocultar formulário' : 'Nova reserva'}
          </button>
        </div>

        {showForm && (
          <div className="space-y-5 p-4 sm:p-5">
            <FormGroup title="Cliente">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="gx-section-title">Nome do cliente *</span>
                  <input
                    value={customerName}
                    onChange={(event) => {
                      setCustomerName(event.target.value)
                      setFormError(null)
                    }}
                    placeholder="Ex.: Equipe Alpha"
                    className="gx-field mt-1.5"
                  />
                </label>

                <label className="block">
                  <span className="gx-section-title">Telefone (opcional)</span>
                  <input
                    value={phone}
                    onChange={(event) => {
                      setPhone(event.target.value)
                      setFormError(null)
                    }}
                    placeholder="Ex.: (11) 99999-0000"
                    className="gx-field mt-1.5"
                  />
                </label>
              </div>
            </FormGroup>

            <FormGroup title="Reserva">
              <div>
                <span className="gx-section-title">Tipo de reserva *</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'category_pool', label: 'Pool por categoria' },
                      { id: 'specific_stations', label: 'Estações específicas' }
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={mode === option.id}
                      onClick={() => {
                        setMode(option.id)
                        setFormError(null)
                      }}
                      className={cn(
                        'inline-flex min-h-9 items-center gap-1.5 rounded-control border px-3 text-xs font-semibold transition',
                        mode === option.id
                          ? 'border-brand-400/60 bg-brand-500/15 text-brand-100'
                          : 'border-ink-700 bg-ink-900 text-ink-300 hover:border-ink-500 hover:text-ink-100'
                      )}
                    >
                      {mode === option.id && <Check size={12} className="text-brand-300" />}
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'category_pool' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="gx-section-title">Categoria *</span>
                    <select
                      value={category}
                      onChange={(event) => {
                        setCategory(event.target.value as StationCategory)
                        setFormError(null)
                      }}
                      className="gx-field mt-1.5"
                    >
                      {CATEGORY_GROUPS.map((group) => (
                        <option key={group.key} value={group.key}>
                          {group.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="gx-section-title">Quantidade *</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, stations.filter((s) => s.category === category && s.active).length)}
                      value={quantity}
                      onChange={(event) => {
                        setQuantity(event.target.value)
                        setFormError(null)
                      }}
                      className="gx-field mt-1.5 tabular-nums"
                    />
                  </label>
                </div>
              ) : (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="gx-section-title">Estações reservadas *</span>
                    <span className="text-xs text-ink-500 tabular-nums">
                      {selectedStationIds.length} selecionada(s)
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {stations.filter((station) => station.active).length === 0 && (
                      <p className="text-xs text-amber-300/80">Nenhuma estação ativa cadastrada.</p>
                    )}
                    {CATEGORY_GROUPS.map((group) => {
                      const groupStations = stations.filter(
                        (station) => station.active && station.category === group.key
                      )
                      if (groupStations.length === 0) return null
                      return (
                        <div key={group.key} className="w-full">
                          <p className="mb-1 text-xs font-medium text-ink-500">{group.label}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {groupStations.map((station) => {
                              const selected = selectedStationIds.includes(station.id)
                              return (
                                <button
                                  key={station.id}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => toggleFormStation(station.id)}
                                  className={cn(
                                    'inline-flex min-h-9 items-center gap-1.5 rounded-control border px-3 text-xs font-medium transition',
                                    selected
                                      ? 'border-brand-400/60 bg-brand-500/20 text-brand-100'
                                      : 'border-ink-700 bg-ink-900 text-ink-300 hover:border-ink-500 hover:text-ink-100'
                                  )}
                                >
                                  {selected && <Check size={12} className="text-brand-300" />}
                                  {station.name}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </FormGroup>

            <FormGroup title="Janela de horário">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="gx-section-title">Início *</span>
                    <input
                      type="datetime-local"
                      value={startsAtStr}
                      onChange={(event) => {
                        setStartsAtStr(event.target.value)
                        setFormError(null)
                      }}
                      className="gx-field mt-1.5 tabular-nums"
                    />
                  </label>

                  <label className="block">
                    <span className="gx-section-title">Fim *</span>
                    <input
                      type="datetime-local"
                      value={endsAtStr}
                      onChange={(event) => {
                        setEndsAtStr(event.target.value)
                        setFormError(null)
                      }}
                      className="gx-field mt-1.5 tabular-nums"
                    />
                  </label>
                </div>

                <div className="lg:w-56">
                  <span className="gx-section-title mb-1.5 block">Duração rápida</span>
                  <div className="flex flex-wrap gap-1.5">
                    {DURATION_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={startsAtMs === null}
                        onClick={() => applyDurationPreset(preset.ms)}
                        className={cn(
                          'inline-flex min-h-9 items-center rounded-control border px-3 text-xs font-medium transition',
                          durationMs === preset.ms
                            ? 'border-brand-400/50 bg-brand-500/10 text-brand-200'
                            : 'border-ink-700 bg-ink-900 text-ink-300 hover:border-ink-500',
                          startsAtMs === null && 'cursor-not-allowed opacity-50'
                        )}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {startsAtMs !== null && endsAtMs !== null && (
                <p
                  className={cn(
                    'flex flex-wrap items-center gap-x-2 gap-y-1 rounded-control border px-3 py-2 text-xs tabular-nums',
                    durationMs < MIN_BOOKING_SESSION_MS
                      ? 'border-amber-500/30 bg-amber-500/5 text-amber-200'
                      : 'border-ink-800 bg-ink-950/60 text-ink-300'
                  )}
                >
                  <Clock size={13} className="shrink-0 text-brand-400" />
                  {formatDateTime(startsAtMs)} → {formatDateTime(endsAtMs)}
                  <span className="text-ink-500">·</span>
                  <span>{Math.max(0, Math.round(durationMs / MINUTE_MS))} min</span>
                  {durationMs < MIN_BOOKING_SESSION_MS && (
                    <span className="font-medium text-amber-300">(mínimo 1 hora)</span>
                  )}
                </p>
              )}
            </FormGroup>

            <FormGroup title="Observações">
              <label className="block">
                <span className="gx-section-title">Notas da reserva (opcional)</span>
                <input
                  value={notes}
                  onChange={(event) => {
                    setNotes(event.target.value)
                    setFormError(null)
                  }}
                  placeholder="Ex.: torneio agendado, cliente prefere PCs próximos"
                  className="gx-field mt-1.5"
                />
              </label>
            </FormGroup>

            {formError && (
              <p className="flex items-start gap-1.5 rounded-control border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <CircleAlert size={13} className="mt-0.5 shrink-0" /> {formError}
              </p>
            )}

            <div className="flex justify-end border-t border-ink-800 pt-4">
              <button
                type="button"
                disabled={formBusy}
                onClick={() => void handleCreateBooking()}
                className="gx-btn gx-btn-primary"
              >
                {formBusy ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} fill="currentColor" />}
                {formBusy ? 'Salvando...' : 'Criar Reserva'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="gx-panel">
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-800 px-4 py-3">
          <div className="inline-flex flex-wrap gap-0.5 rounded-control border border-ink-800 bg-ink-950 p-0.5">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
                className={cn(
                  'inline-flex min-h-9 items-center rounded-[3px] px-2.5 text-xs font-medium transition',
                  filter === item.id
                    ? 'bg-ink-800 text-ink-100'
                    : 'text-ink-400 hover:bg-ink-900 hover:text-ink-200'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <label className="relative ml-auto flex min-w-[180px] flex-1 items-center sm:max-w-xs">
            <Search size={13} className="pointer-events-none absolute left-2.5 text-ink-500" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar cliente, telefone ou máquina"
              className="gx-field h-9 pl-8 pr-8 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-0 flex h-9 w-9 items-center justify-center rounded-control text-ink-500 transition hover:bg-ink-800 hover:text-ink-200"
              >
                <X size={13} />
              </button>
            )}
          </label>
        </div>

        <div>
          {loadError && (
            <div className="m-4 flex items-center gap-2 rounded-control border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
              <CircleAlert size={13} className="shrink-0" /> {loadError}
            </div>
          )}

          {loading ? (
            <p className="py-12 text-center text-sm text-ink-400">Carregando agendamentos...</p>
          ) : visibleBookings.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-14 text-center">
              <CalendarClock size={28} className="text-ink-500" />
              <p className="text-sm font-medium text-ink-300">Nenhuma reserva encontrada</p>
              <p className="max-w-sm text-xs leading-relaxed text-ink-500">
                Crie uma reserva no formulário acima ou ajuste os filtros e a busca.
              </p>
            </div>
          ) : (
            <div>
              {groupedBookings.pending.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/[0.07] px-4 py-2">
                    <TriangleAlert size={14} className="shrink-0 text-amber-300" />
                    <span className="font-display text-sm font-semibold text-amber-200">
                      Aguardando decisão
                    </span>
                    <span className="text-xs text-amber-200/60">check-in, no-show ou cancelar</span>
                    <span className="ml-auto text-xs text-amber-200/60 tabular-nums">
                      {groupedBookings.pending.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-ink-800">
                    {groupedBookings.pending.map((booking) => {
                      const canCheckIn =
                        booking.status === 'scheduled' || booking.status === 'late_unacked'
                      const soon =
                        booking.status === 'scheduled' &&
                        booking.startsAt - now > 0 &&
                        booking.startsAt - now <= SOON_WINDOW_MS
                      const reservedNow = booking.startsAt <= now && booking.endsAt > now
                      const itemError = itemErrors[booking.id]
                      const busyCheckIn = Boolean(busyKeys[`${booking.id}:checkin`])
                      const busyNoShow = Boolean(busyKeys[`${booking.id}:no_show`])
                      const busyCancel = Boolean(busyKeys[`${booking.id}:cancel`])
                      const busyAny = busyCheckIn || busyNoShow || busyCancel
                      const scopeLabel =
                        booking.mode === 'specific_stations'
                          ? booking.stationIds.map((id) => stationMap.get(id)?.name ?? id).join(', ') || '—'
                          : `${booking.quantity} × ${booking.category ? CATEGORY_LABELS[booking.category] : 'Estação'}`

                      return (
                        <li key={booking.id} className="bg-amber-500/[0.05] px-4 py-3 transition-colors hover:bg-amber-500/[0.08]">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
                            <BookingTime startsAt={booking.startsAt} endsAt={booking.endsAt} withDate />
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-semibold text-ink-100">{booking.customerName}</p>
                                <StatusBadge status={booking.status} />
                                {soon && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-tide-500/35 bg-tide-500/10 px-2 py-0.5 text-xs font-medium text-tide-200">
                                    <Timer size={12} /> Reserva em 30 min
                                  </span>
                                )}
                                {reservedNow && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-royal-500/35 bg-royal-500/10 px-2 py-0.5 text-xs font-medium text-royal-200">
                                    <MapPin size={12} /> Reservado agora
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-400">
                                <span className="inline-flex min-w-0 items-center gap-1.5">
                                  <MapPin size={12} className="shrink-0 text-tide-300" />
                                  <span className="truncate">{scopeLabel}</span>
                                </span>
                                {booking.phone && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <Phone size={12} className="text-ink-500" />
                                    {booking.phone}
                                  </span>
                                )}
                              </div>
                              {booking.notes && (
                                <p className="flex items-start gap-1.5 text-xs italic text-ink-500">
                                  <StickyNote size={12} className="mt-0.5 shrink-0" />“{booking.notes}”
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1.5 lg:w-60 lg:justify-end">
                              {canCheckIn && (
                                <button
                                  type="button"
                                  disabled={busyAny}
                                  onClick={() => openCheckIn(booking)}
                                  className="gx-btn gx-btn-primary px-3 text-xs"
                                >
                                  {busyCheckIn ? (
                                    <Loader2 size={13} className="animate-spin" />
                                  ) : (
                                    <CheckCircle2 size={13} />
                                  )}
                                  Check-in
                                </button>
                              )}
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busyAny}
                                  onClick={() =>
                                    void runBookingAction(booking, 'no_show', () =>
                                      window.gamerxp.markBookingNoShow(booking.id)
                                    )
                                  }
                                  className="gx-btn border-amber-500/40 bg-amber-500/10 px-3 text-xs text-amber-200 hover:border-amber-400/60 hover:bg-amber-500/20"
                                >
                                  {busyNoShow ? <Loader2 size={13} className="animate-spin" /> : <UserX size={13} />}
                                  No-Show
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAny}
                                  onClick={() =>
                                    void runBookingAction(booking, 'cancel', () =>
                                      window.gamerxp.cancelBooking(booking.id)
                                    )
                                  }
                                  className="gx-btn gx-btn-ghost px-2.5 text-xs text-rose-300/80 hover:bg-rose-500/10 hover:text-rose-200"
                                >
                                  {busyCancel ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          </div>

                          {itemError && (
                            <p className="mt-2 flex items-start gap-1.5 border-t border-rose-500/10 pt-2 text-xs text-rose-300">
                              <CircleAlert size={12} className="mt-0.5 shrink-0" /> {itemError}
                            </p>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}

              {groupedBookings.dayGroups.map((group) => (
                <div key={group.key}>
                  <div className="flex items-baseline gap-2 border-b border-ink-800 bg-ink-950/40 px-4 py-2">
                    <span className="font-display text-sm font-semibold text-ink-200">{group.label}</span>
                    {group.date && <span className="text-xs text-ink-500 tabular-nums">{group.date}</span>}
                    <span className="ml-auto text-xs text-ink-500 tabular-nums">
                      {group.items.length} {group.items.length === 1 ? 'reserva' : 'reservas'}
                    </span>
                  </div>
                  <ul className="divide-y divide-ink-800">
                    {group.items.map((booking) => {
                      const pending = booking.status === 'scheduled' || booking.status === 'late_unacked'
                      const decidable =
                        booking.status === 'scheduled' ||
                        booking.status === 'late_unacked' ||
                        booking.status === 'expired_unacked'
                      const soon =
                        booking.status === 'scheduled' &&
                        booking.startsAt - now > 0 &&
                        booking.startsAt - now <= SOON_WINDOW_MS
                      const reservedNow = booking.startsAt <= now && booking.endsAt > now
                      const itemError = itemErrors[booking.id]
                      const busyCheckIn = Boolean(busyKeys[`${booking.id}:checkin`])
                      const busyNoShow = Boolean(busyKeys[`${booking.id}:no_show`])
                      const busyCancel = Boolean(busyKeys[`${booking.id}:cancel`])
                      const busyAny = busyCheckIn || busyNoShow || busyCancel
                      const scopeLabel =
                        booking.mode === 'specific_stations'
                          ? booking.stationIds.map((id) => stationMap.get(id)?.name ?? id).join(', ') || '—'
                          : `${booking.quantity} × ${booking.category ? CATEGORY_LABELS[booking.category] : 'Estação'}`

                      return (
                        <li key={booking.id} className="px-4 py-3 transition-colors hover:bg-ink-800/25">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
                            <BookingTime startsAt={booking.startsAt} endsAt={booking.endsAt} withDate={false} />
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-semibold text-ink-100">{booking.customerName}</p>
                                <StatusBadge status={booking.status} />
                                {soon && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-tide-500/35 bg-tide-500/10 px-2 py-0.5 text-xs font-medium text-tide-200">
                                    <Timer size={12} /> Reserva em 30 min
                                  </span>
                                )}
                                {reservedNow && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-royal-500/35 bg-royal-500/10 px-2 py-0.5 text-xs font-medium text-royal-200">
                                    <MapPin size={12} /> Reservado agora
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-400">
                                <span className="inline-flex min-w-0 items-center gap-1.5">
                                  <MapPin size={12} className="shrink-0 text-tide-300" />
                                  <span className="truncate">{scopeLabel}</span>
                                </span>
                                {booking.phone && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <Phone size={12} className="text-ink-500" />
                                    {booking.phone}
                                  </span>
                                )}
                              </div>
                              {booking.notes && (
                                <p className="flex items-start gap-1.5 text-xs italic text-ink-500">
                                  <StickyNote size={12} className="mt-0.5 shrink-0" />“{booking.notes}”
                                </p>
                              )}
                            </div>

                            {(pending || decidable) && (
                              <div className="flex shrink-0 flex-wrap items-center gap-1.5 lg:w-60 lg:justify-end">
                                {pending && (
                                  <button
                                    type="button"
                                    disabled={busyAny}
                                    onClick={() => openCheckIn(booking)}
                                    className="gx-btn border-brand-500/40 bg-brand-500/10 px-3 text-xs text-brand-200 hover:border-brand-400/60 hover:bg-brand-500/20"
                                  >
                                    {busyCheckIn ? (
                                      <Loader2 size={13} className="animate-spin" />
                                    ) : (
                                      <CheckCircle2 size={13} />
                                    )}
                                    Check-in
                                  </button>
                                )}
                                {decidable && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busyAny}
                                      onClick={() =>
                                        void runBookingAction(booking, 'no_show', () =>
                                          window.gamerxp.markBookingNoShow(booking.id)
                                        )
                                      }
                                      className="gx-btn gx-btn-ghost px-2.5 text-xs text-amber-200/90 hover:bg-amber-500/10 hover:text-amber-100"
                                    >
                                      {busyNoShow ? (
                                        <Loader2 size={13} className="animate-spin" />
                                      ) : (
                                        <UserX size={13} />
                                      )}
                                      No-Show
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyAny}
                                      onClick={() =>
                                        void runBookingAction(booking, 'cancel', () =>
                                          window.gamerxp.cancelBooking(booking.id)
                                        )
                                      }
                                      className="gx-btn gx-btn-ghost px-2.5 text-xs text-rose-300/80 hover:bg-rose-500/10 hover:text-rose-200"
                                    >
                                      {busyCancel ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                                      Cancelar
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {itemError && (
                            <p className="mt-2 flex items-start gap-1.5 border-t border-rose-500/10 pt-2 text-xs text-rose-300">
                              <CircleAlert size={12} className="mt-0.5 shrink-0" /> {itemError}
                            </p>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {checkInBooking && (() => {
        const modalBusyCheckIn = Boolean(busyKeys[`${checkInBooking.id}:checkin`])
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/80 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkin-title"
            className="gx-panel gx-cut w-full max-w-lg p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 id="checkin-title" className="truncate font-display text-base font-semibold text-ink-50">
                  Check-in · {checkInBooking.customerName}
                </h3>
                <p className="mt-0.5 text-xs text-ink-400 tabular-nums">
                  {formatDateTime(checkInBooking.startsAt)} → {formatTime(checkInBooking.endsAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCheckInBooking(null)
                  setCheckInStationIds([])
                }}
                aria-label="Fechar"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-400 transition hover:bg-ink-800 hover:text-ink-100"
              >
                <X size={16} />
              </button>
            </div>

            {checkInBooking.mode === 'specific_stations' ? (
              <div className="mt-4 space-y-2 border-t border-ink-800 pt-3">
                <p className="gx-section-title">Estações desta reserva</p>
                <div className="flex flex-wrap gap-1.5">
                  {checkInBooking.stationIds.map((id) => (
                    <span key={id} className="gx-badge border-tide-500/30 text-tide-200">
                      {stationMap.get(id)?.name ?? id}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-2 border-t border-ink-800 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="gx-section-title">
                    Estações para check-in ({checkInStationIds.length}/{checkInBooking.quantity})
                  </p>
                  <button
                    type="button"
                    onClick={() => setCheckInStationIds([])}
                    className="inline-flex min-h-9 items-center px-1 text-xs font-medium text-brand-300 transition hover:text-brand-200"
                  >
                    Escolha automática
                  </button>
                </div>
                <p className="text-xs text-ink-500">
                  Selecione exatamente {checkInBooking.quantity} estação(ões) ou deixe em branco para o motor escolher.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {checkInCandidates.length === 0 && (
                    <p className="text-xs text-amber-300/80">Nenhuma estação ativa nesta categoria.</p>
                  )}
                  {checkInCandidates.map((station) => {
                    const selected = checkInStationIds.includes(station.id)
                    return (
                      <button
                        key={station.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleCheckInStation(station.id)}
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1.5 rounded-control border px-3 text-xs font-medium transition',
                          selected
                            ? 'border-brand-400/60 bg-brand-500/20 text-brand-100'
                            : 'border-ink-700 bg-ink-900 text-ink-300 hover:border-ink-500'
                        )}
                      >
                        {selected && <Check size={12} className="text-brand-300" />}
                        {station.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {itemErrors[checkInBooking.id] && (
              <p className="mt-3 flex items-start gap-1.5 text-xs text-rose-300">
                <CircleAlert size={13} className="mt-0.5 shrink-0" /> {itemErrors[checkInBooking.id]}
              </p>
            )}

            <div className="mt-4 flex justify-end gap-2 border-t border-ink-800 pt-3">
              <button
                type="button"
                onClick={() => {
                  setCheckInBooking(null)
                  setCheckInStationIds([])
                }}
                className="gx-btn gx-btn-ghost"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={modalBusyCheckIn}
                onClick={() =>
                  void runBookingAction(checkInBooking, 'checkin', () =>
                    window.gamerxp.checkInBooking({
                      bookingId: checkInBooking.id,
                      stationIds:
                        checkInBooking.mode === 'specific_stations'
                          ? checkInBooking.stationIds
                          : checkInStationIds.length === checkInBooking.quantity
                            ? checkInStationIds
                            : []
                    })
                  )
                }
                className="gx-btn gx-btn-primary"
              >
                {modalBusyCheckIn ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                Confirmar Check-in
              </button>
            </div>
          </div>
        </div>
        )
      })()}
    </section>
  )
}
