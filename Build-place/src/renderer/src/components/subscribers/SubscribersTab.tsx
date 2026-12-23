import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  CalendarClock,
  Check,
  CircleAlert,
  Clock,
  Crown,
  Edit3,
  Infinity as InfinityIcon,
  Monitor,
  Pause,
  Phone,
  Play,
  Plus,
  Search,
  Square,
  StickyNote,
  UserX,
  X,
  type LucideIcon
} from 'lucide-react'
import type {
  ClientSession,
  Station,
  StationCategory,
  Subscriber,
  SubscriberStatus,
  SubscriberWithTodayUsage
} from '@shared/types'
import { cn } from '../../lib/cn'

const MINUTE_MS = 60_000
const MIN_DAILY_BALANCE_MS = 60_000
const REFRESH_INTERVAL_MS = 30_000

const CATEGORY_META: Record<StationCategory, { label: string; icon: LucideIcon }> = {
  pc: { label: 'PC', icon: Monitor },
  console: { label: 'Console', icon: Play },
  vr: { label: 'VR', icon: Monitor },
  vr_console: { label: 'VR/Console', icon: Monitor },
  kart_kard: { label: 'Kart / Kard', icon: Monitor }
}

const CATEGORY_LIST: ReadonlyArray<{ key: StationCategory; label: string }> = [
  { key: 'pc', label: 'PCs' },
  { key: 'console', label: 'Consoles' },
  { key: 'vr', label: 'VRs' },
  { key: 'vr_console', label: 'VR/Console' },
  { key: 'kart_kard', label: 'Kart / Kard' }
]

const STATUS_META: Record<SubscriberStatus, { label: string; text: string; dot: string }> = {
  active: {
    label: 'Ativo',
    text: 'text-brand-200',
    dot: 'bg-brand-400'
  },
  paused: {
    label: 'Pausado',
    text: 'text-amber-200',
    dot: 'bg-amber-400'
  },
  expired: {
    label: 'Vencido',
    text: 'text-rose-200',
    dot: 'bg-rose-400'
  }
}

const FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'active', label: 'Ativos' },
  { id: 'paused', label: 'Pausados' },
  { id: 'expired', label: 'Vencidos' }
] as const

type FilterId = (typeof FILTERS)[number]['id']

const QUOTA_PRESETS: ReadonlyArray<{ label: string; minutes: number }> = [
  { label: '1h', minutes: 60 },
  { label: '2h', minutes: 120 },
  { label: '3h', minutes: 180 },
  { label: '4h', minutes: 240 },
  { label: '6h', minutes: 360 }
]

const timeFormatter = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / MINUTE_MS))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return minutes > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${hours}h`
  return `${minutes}min`
}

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

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '')
  }
  return fallback
}

function effectiveStatus(item: SubscriberWithTodayUsage, now: number): SubscriberStatus {
  if (item.subscriber.status === 'expired') return 'expired'
  if (item.subscriber.validUntil !== null && item.subscriber.validUntil < now) return 'expired'
  return item.subscriber.status
}

interface FormState {
  name: string
  phone: string
  planName: string
  unlimitedQuota: boolean
  quotaHours: string
  quotaMinutes: string
  allowedCategories: StationCategory[]
  validUntil: string
  notes: string
}

function emptyForm(): FormState {
  return {
    name: '',
    phone: '',
    planName: '',
    unlimitedQuota: false,
    quotaHours: '2',
    quotaMinutes: '0',
    allowedCategories: [],
    validUntil: '',
    notes: ''
  }
}

function formFromSubscriber(subscriber: Subscriber): FormState {
  const quotaMs = subscriber.dailyQuotaMs
  const totalMinutes = quotaMs === null ? 120 : Math.floor(quotaMs / MINUTE_MS)
  return {
    name: subscriber.name,
    phone: subscriber.phone ?? '',
    planName: subscriber.planName,
    unlimitedQuota: quotaMs === null,
    quotaHours: String(Math.floor(totalMinutes / 60)),
    quotaMinutes: String(totalMinutes % 60),
    allowedCategories: [...subscriber.allowedCategories],
    validUntil: subscriber.validUntil === null ? '' : toDateTimeLocal(subscriber.validUntil),
    notes: subscriber.notes ?? ''
  }
}

interface SubscriberFormInput {
  id?: string
  name: string
  phone: string | null
  planName: string
  dailyQuotaMs: number | null
  allowedCategories: StationCategory[]
  validUntil: number | null
  notes: string | null
}

function formToInput(form: FormState, id?: string): SubscriberFormInput {
  const hours = Math.max(0, Math.floor(Number(form.quotaHours) || 0))
  const minutes = Math.max(0, Math.floor(Number(form.quotaMinutes) || 0))
  const dailyQuotaMs = form.unlimitedQuota ? null : (hours * 60 + minutes) * MINUTE_MS
  return {
    ...(id !== undefined ? { id } : {}),
    name: form.name.trim(),
    phone: form.phone.trim() || null,
    planName: form.planName.trim(),
    dailyQuotaMs,
    allowedCategories: [...form.allowedCategories],
    validUntil: parseLocalDateTime(form.validUntil),
    notes: form.notes.trim() || null
  }
}

function StatCell({
  icon: Icon,
  label,
  value,
  tone
}: {
  icon: LucideIcon
  label: string
  value: number
  tone: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-4 py-3">
      <Icon size={16} className={cn('shrink-0', tone)} aria-hidden />
      <div className="min-w-0">
        <p className={cn('gx-clock text-xl', tone)}>{value}</p>
        <p className="text-xs leading-tight text-ink-400">{label.replace('/', ' / ')}</p>
      </div>
    </div>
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

function SubscriberFormModal({
  editing,
  busy,
  error,
  onClose,
  onSubmit
}: {
  editing: Subscriber | null
  busy: boolean
  error: string | null
  onClose: () => void
  onSubmit: (form: FormState) => void
}) {
  const [form, setForm] = useState<FormState>(() =>
    editing ? formFromSubscriber(editing) : emptyForm()
  )
  const [localError, setLocalError] = useState<string | null>(null)

  function update<K extends keyof FormState>(key: K, value: FormState[K]): void {
    setForm((current) => ({ ...current, [key]: value }))
    setLocalError(null)
  }

  function toggleCategory(category: StationCategory): void {
    setForm((current) => ({
      ...current,
      allowedCategories: current.allowedCategories.includes(category)
        ? current.allowedCategories.filter((item) => item !== category)
        : [...current.allowedCategories, category]
    }))
  }

  function applyPreset(minutes: number): void {
    setForm((current) => ({
      ...current,
      unlimitedQuota: false,
      quotaHours: String(Math.floor(minutes / 60)),
      quotaMinutes: String(minutes % 60)
    }))
    setLocalError(null)
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault()
    if (form.name.trim().length === 0) {
      setLocalError('Informe o nome do assinante.')
      return
    }
    if (form.planName.trim().length === 0) {
      setLocalError('Informe o nome do plano.')
      return
    }
    if (!form.unlimitedQuota) {
      const quota = formToInput(form).dailyQuotaMs
      if (quota === null || quota < MIN_DAILY_BALANCE_MS) {
        setLocalError('Defina uma cota diária de pelo menos 1 minuto ou marque "Sem cota fixa".')
        return
      }
    }
    if (form.validUntil && parseLocalDateTime(form.validUntil) === null) {
      setLocalError('Validade inválida.')
      return
    }
    onSubmit(form)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/80 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editing ? 'Editar assinante' : 'Novo assinante'}
        className="gx-panel gx-cut max-h-[90vh] w-full max-w-2xl overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3 border-b border-ink-800 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Crown size={18} className="shrink-0 text-royal-300" />
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-semibold text-ink-50">
                {editing ? 'Editar assinante' : 'Novo assinante'}
              </h2>
              <p className="truncate text-xs text-ink-500">Plano, cota diária e categorias permitidas</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-400 transition hover:bg-ink-800 hover:text-ink-100 disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-5 px-4 py-4 sm:px-5">
          <FormGroup title="Assinante">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="gx-section-title">Nome *</span>
                <input
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  placeholder="Ex.: Ana Paula"
                  className="gx-field mt-1.5"
                />
              </label>
              <label className="block">
                <span className="gx-section-title">Telefone</span>
                <input
                  value={form.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  placeholder="(11) 99999-9999"
                  className="gx-field mt-1.5"
                />
              </label>
            </div>

            <label className="block">
              <span className="gx-section-title">Plano *</span>
              <input
                value={form.planName}
                onChange={(event) => update('planName', event.target.value)}
                placeholder="Ex.: Plano Ouro"
                className="gx-field mt-1.5"
              />
            </label>
          </FormGroup>

          <FormGroup title="Cota diária">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-ink-400">Tempo máximo por dia, renovado à meia-noite.</span>
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs text-ink-300">
                <input
                  type="checkbox"
                  checked={form.unlimitedQuota}
                  onChange={(event) => update('unlimitedQuota', event.target.checked)}
                  className="h-4 w-4 rounded border-ink-600 bg-ink-900 accent-brand-500"
                />
                <span className="inline-flex items-center gap-1">
                  <InfinityIcon size={13} className="text-royal-300" />
                  Sem cota fixa / Ilimitado
                </span>
              </label>
            </div>

            {form.unlimitedQuota ? (
              <p className="rounded-control bg-royal-500/[0.06] px-3 py-2 text-xs text-royal-200/80">
                Livre até a virada do dia (00:00), sem contagem regressiva. Reservas futuras continuam
                bloqueando a alocação.
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {QUOTA_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyPreset(preset.minutes)}
                      className="inline-flex min-h-9 items-center rounded-control border border-ink-700 bg-ink-900 px-3 text-xs font-medium text-ink-300 transition hover:border-brand-400/50 hover:text-brand-200"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="block w-28">
                    <span className="gx-section-title">Horas</span>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={form.quotaHours}
                      onChange={(event) => update('quotaHours', event.target.value)}
                      className="gx-field mt-1.5 tabular-nums"
                    />
                  </label>
                  <label className="block w-28">
                    <span className="gx-section-title">Minutos</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={form.quotaMinutes}
                      onChange={(event) => update('quotaMinutes', event.target.value)}
                      className="gx-field mt-1.5 tabular-nums"
                    />
                  </label>
                  <span className="pb-2 text-xs text-ink-500 tabular-nums">
                    = {formatDuration(formToInput(form).dailyQuotaMs ?? 0)} por dia
                  </span>
                </div>
              </div>
            )}
          </FormGroup>

          <FormGroup title="Acesso">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="gx-section-title">Categorias permitidas</span>
              <span className="text-xs text-ink-500">Vazio = todas as estações</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_LIST.map(({ key, label }) => {
                const selected = form.allowedCategories.includes(key)
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleCategory(key)}
                    className={cn(
                      'inline-flex min-h-9 items-center gap-1.5 rounded-control border px-3 text-xs font-medium transition',
                      selected
                        ? 'border-brand-400/60 bg-brand-500/15 text-brand-100'
                        : 'border-ink-700 bg-ink-900 text-ink-400 hover:border-ink-500 hover:text-ink-200'
                    )}
                  >
                    {selected && <Check size={12} className="text-brand-300" />}
                    {label}
                  </button>
                )
              })}
            </div>
          </FormGroup>

          <FormGroup title="Validade e notas">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="gx-section-title">Validade (opcional)</span>
                <input
                  type="datetime-local"
                  value={form.validUntil}
                  onChange={(event) => update('validUntil', event.target.value)}
                  className="gx-field mt-1.5 tabular-nums"
                />
              </label>
              <label className="block">
                <span className="gx-section-title">Notas</span>
                <input
                  value={form.notes}
                  onChange={(event) => update('notes', event.target.value)}
                  placeholder="Observações do plano"
                  className="gx-field mt-1.5"
                />
              </label>
            </div>
          </FormGroup>

          {(localError || error) && (
            <p className="flex items-center gap-1.5 rounded-control border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <CircleAlert size={13} className="shrink-0" />
              {localError ?? error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-ink-800 pt-4">
            <button type="button" disabled={busy} onClick={onClose} className="gx-btn gx-btn-ghost">
              Cancelar
            </button>
            <button type="submit" disabled={busy} className="gx-btn gx-btn-primary">
              {busy ? 'Salvando...' : editing ? 'Salvar alterações' : 'Cadastrar assinante'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export interface SubscribersTabProps {
  onDataChanged?: () => void
}

export default function SubscribersTab({ onDataChanged }: SubscribersTabProps) {
  const [items, setItems] = useState<SubscriberWithTodayUsage[]>([])
  const [stations, setStations] = useState<Station[]>([])
  const [sessions, setSessions] = useState<ClientSession[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [filter, setFilter] = useState<FilterId>('all')
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState<{ editing: Subscriber | null } | null>(null)
  const [modalBusy, setModalBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [enableForId, setEnableForId] = useState<string | null>(null)
  const [enableStationId, setEnableStationId] = useState('')
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const refresh = useCallback(async (silent = false) => {
    const api = window.gamerxp
    if (!api) {
      setError('API local indisponível — abra o app pelo Electron.')
      setLoading(false)
      return
    }
    if (!silent) setLoading(true)
    const [subscribersRes, stationsRes, sessionsRes] = await Promise.allSettled([
      api.listSubscribers(),
      api.listStations(),
      api.listSessions(false)
    ])
    if (subscribersRes.status === 'fulfilled') setItems(subscribersRes.value)
    else setError(describeError(subscribersRes.reason, 'Falha ao carregar assinantes.'))
    if (stationsRes.status === 'fulfilled') setStations(stationsRes.value)
    if (sessionsRes.status === 'fulfilled') setSessions(sessionsRes.value)
    setNow(Date.now())
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const api = window.gamerxp
    if (!api) return
    const unsubscribeSubscribers = api.onSubscribersUpdate((next) => {
      setItems(next)
      setNow(Date.now())
      setLoading(false)
    })
    const unsubscribeSessions = api.onSessionsTick((payload) => {
      setSessions(payload.sessions.filter((session) => session.status !== 'finished'))
      setNow(payload.serverTime)
    })
    const interval = window.setInterval(() => {
      void refresh(true)
    }, REFRESH_INTERVAL_MS)
    return () => {
      unsubscribeSubscribers()
      unsubscribeSessions()
      window.clearInterval(interval)
    }
  }, [refresh])

  const occupiedStationIds = useMemo(
    () => new Set(sessions.filter((session) => session.status !== 'finished').map((session) => session.stationId)),
    [sessions]
  )

  const freeStations = useMemo(
    () => stations.filter((station) => station.active && !occupiedStationIds.has(station.id)),
    [stations, occupiedStationIds]
  )

  const kpis = useMemo(() => {
    let active = 0
    let enabledNow = 0
    let exhausted = 0
    let inactive = 0
    for (const item of items) {
      const status = effectiveStatus(item, now)
      if (status === 'active') active += 1
      else inactive += 1
      if (item.isEnabledNow) enabledNow += 1
      if (
        status === 'active' &&
        item.subscriber.dailyQuotaMs !== null &&
        (item.remainingMs ?? 0) < MIN_DAILY_BALANCE_MS
      ) {
        exhausted += 1
      }
    }
    return { active, enabledNow, exhausted, inactive }
  }, [items, now])

  const filtered = useMemo(() => {
    const needle = normalizeText(query)
    return items.filter((item) => {
      if (filter !== 'all' && effectiveStatus(item, now) !== filter) return false
      if (!needle) return true
      const haystack = normalizeText(
        `${item.subscriber.name} ${item.subscriber.phone ?? ''} ${item.subscriber.planName}`
      )
      return haystack.includes(needle)
    })
  }, [items, filter, query, now])

  function stationsFor(item: SubscriberWithTodayUsage): Station[] {
    const allowed = item.subscriber.allowedCategories
    return freeStations.filter(
      (station) => allowed.length === 0 || allowed.includes(station.category)
    )
  }

  function openCreate(): void {
    setError(null)
    setModalError(null)
    setModal({ editing: null })
  }

  function openEdit(item: SubscriberWithTodayUsage): void {
    setError(null)
    setModalError(null)
    setModal({ editing: item.subscriber })
  }

  async function handleFormSubmit(form: FormState): Promise<void> {
    const api = window.gamerxp
    if (!api) return
    const input = formToInput(form, modal?.editing?.id)
    if (input.name.length === 0 || input.planName.length === 0) {
      setModalError('Nome e plano são obrigatórios.')
      return
    }
    if (!form.unlimitedQuota && (input.dailyQuotaMs === null || input.dailyQuotaMs <= 0)) {
      setModalError('Informe uma cota diária válida.')
      return
    }
    if (form.validUntil && input.validUntil === null) {
      setModalError('Data de validade inválida.')
      return
    }
    setModalBusy(true)
    setModalError(null)
    setError(null)
    try {
      if (modal?.editing) {
        await api.updateSubscriber({ ...input, id: modal.editing.id })
      } else {
        await api.createSubscriber(input)
      }
      setModal(null)
      await refresh(true)
      onDataChanged?.()
    } catch (err) {
      setModalError(describeError(err, 'Não foi possível salvar o assinante.'))
    } finally {
      setModalBusy(false)
    }
  }

  async function handleStatus(id: string, status: SubscriberStatus): Promise<void> {
    const api = window.gamerxp
    if (!api) return
    setActionBusy(`status:${id}`)
    setError(null)
    try {
      await api.setSubscriberStatus(id, status)
      await refresh(true)
      onDataChanged?.()
    } catch (err) {
      setError(describeError(err, 'Não foi possível alterar o status do assinante.'))
    } finally {
      setActionBusy(null)
    }
  }

  async function handleEnable(item: SubscriberWithTodayUsage, stationId: string): Promise<void> {
    const api = window.gamerxp
    if (!api) return
    const key = `enable:${item.subscriber.id}`
    setActionBusy(key)
    setError(null)
    setNotice(null)
    try {
      const result = await api.enableSubscriberDailyTime({
        subscriberId: item.subscriber.id,
        stationId
      })
      setEnableForId(null)
      setEnableStationId('')
      if (result.limitedByBooking) {
        const stationName = stations.find((station) => station.id === stationId)?.name ?? stationId
        setNotice(
          `O tempo de ${item.subscriber.name} na estação ${stationName} foi limitado por uma reserva futura ` +
            `(${formatDuration(result.durationMs)} concedidos). O saldo restante continua disponível hoje.`
        )
      }
      await refresh(true)
      onDataChanged?.()
    } catch (err) {
      setError(describeError(err, 'Não foi possível habilitar o tempo diário.'))
    } finally {
      setActionBusy(null)
    }
  }

  async function handleEndDay(item: SubscriberWithTodayUsage): Promise<void> {
    const api = window.gamerxp
    if (!api) return
    const sessionId =
      item.today.activeSessionId ??
      sessions.find((session) => session.subscriberId === item.subscriber.id)?.id
    if (!sessionId) {
      setError('Sessão ativa do assinante não encontrada. Atualize os dados e tente novamente.')
      return
    }
    setActionBusy(`end:${item.subscriber.id}`)
    setError(null)
    setNotice(null)
    try {
      await api.finishSession(sessionId)
      setConfirmEndId(null)
      await refresh(true)
      onDataChanged?.()
    } catch (err) {
      setError(describeError(err, 'Não foi possível encerrar o dia do assinante.'))
    } finally {
      setActionBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="gx-panel gx-cut grid grid-cols-2 divide-ink-800 sm:grid-cols-4 sm:divide-x">
        <StatCell icon={Crown} label="Ativos" value={kpis.active} tone="text-royal-300" />
        <StatCell icon={Play} label="Habilitados agora" value={kpis.enabledNow} tone="text-brand-300" />
        <StatCell icon={CircleAlert} label="Esgotados" value={kpis.exhausted} tone={kpis.exhausted > 0 ? 'text-rose-300' : 'text-ink-300'} />
        <StatCell icon={Pause} label="Pausados/Vencidos" value={kpis.inactive} tone="text-ink-300" />
      </div>

      <div className="gx-panel flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="inline-flex flex-wrap gap-0.5 rounded-control border border-ink-800 bg-ink-950 p-0.5">
          {FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={cn(
                'inline-flex min-h-9 items-center rounded-[3px] px-2.5 text-xs font-medium transition',
                filter === option.id
                  ? 'bg-ink-800 text-ink-100'
                  : 'text-ink-400 hover:bg-ink-900 hover:text-ink-200'
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <label className="relative flex min-w-[200px] flex-1 items-center sm:max-w-xs">
          <Search size={13} className="pointer-events-none absolute left-2.5 text-ink-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nome, telefone ou plano..."
            className="gx-field h-9 pl-8 text-xs"
          />
        </label>
        <button type="button" onClick={openCreate} className="gx-btn gx-btn-primary ml-auto">
          <Plus size={14} /> Novo Assinante
        </button>
      </div>

      {notice && (
        <div className="flex items-start gap-2 rounded-panel border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <CalendarClock size={15} className="mt-0.5 shrink-0 text-amber-300" />
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Fechar aviso"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-amber-300/80 hover:bg-amber-500/10 hover:text-amber-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-panel border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <CircleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Fechar erro"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-rose-300/80 hover:bg-rose-500/10 hover:text-rose-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="gx-panel px-6 py-10 text-center text-sm text-ink-400">Carregando assinantes...</div>
      ) : filtered.length === 0 ? (
        <div className="gx-panel flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
          <Crown size={28} className="text-ink-500" />
          <p className="text-sm font-medium text-ink-300">
            {items.length === 0 ? 'Nenhum assinante cadastrado.' : 'Nenhum assinante encontrado.'}
          </p>
          <p className="max-w-sm text-xs leading-relaxed text-ink-500">
            {items.length === 0
              ? 'Cadastre o primeiro plano para habilitar o tempo diário em 1 clique.'
              : 'Ajuste os filtros ou a busca.'}
          </p>
        </div>
      ) : (
        <div className="gx-panel overflow-hidden">
          <div className="hidden grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,1.1fr)] gap-x-6 border-b border-ink-800 bg-ink-950/40 px-4 py-2 text-xs font-medium text-ink-500 lg:grid">
            <span>Assinante</span>
            <span>Plano · validade</span>
            <span>Uso de hoje</span>
          </div>
          <ul className="divide-y divide-ink-800">
            {filtered.map((item) => {
              const sub = item.subscriber
              const status = effectiveStatus(item, now)
              const statusMeta = STATUS_META[status]
              const unlimitedQuota = sub.dailyQuotaMs === null
              const remainingMs = item.remainingMs
              const hasBalance = unlimitedQuota || (remainingMs !== null && remainingMs >= MIN_DAILY_BALANCE_MS)
              const canEnable = status === 'active' && !item.isEnabledNow && hasBalance
              const eligibleStations = stationsFor(item)
              const pickerOpen = enableForId === sub.id
              const effectiveStationId = eligibleStations.some((station) => station.id === enableStationId)
                ? enableStationId
                : ''
              const pct =
                sub.dailyQuotaMs === null || sub.dailyQuotaMs <= 0
                  ? 0
                  : Math.min(100, (item.liveUsedMs / sub.dailyQuotaMs) * 100)
              const busyKey = `enable:${sub.id}`

              return (
                <li key={sub.id} className={cn('px-4 py-3', item.isEnabledNow && 'bg-brand-500/[0.04]')}>
                  <div className="grid gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-ink-100">{sub.name}</p>
                        <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-xs', statusMeta.text)}>
                          <span className={cn('h-1.5 w-1.5 rounded-full', statusMeta.dot)} />
                          {statusMeta.label}
                        </span>
                        {item.isEnabledNow && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand-500/40 bg-brand-500/15 px-2 py-0.5 text-xs font-semibold text-brand-200">
                            <Play size={11} /> Jogando agora
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-500">
                        {sub.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone size={11} /> {sub.phone}
                          </span>
                        )}
                        {sub.allowedCategories.length > 0 && (
                          <span className="truncate">
                            Categorias: {sub.allowedCategories.map((c) => CATEGORY_META[c].label).join(', ')}
                          </span>
                        )}
                      </p>
                      {sub.notes && (
                        <p className="mt-1 line-clamp-2 flex items-start gap-1.5 text-xs italic text-ink-500">
                          <StickyNote size={12} className="mt-0.5 shrink-0" />“{sub.notes}”
                        </p>
                      )}
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-royal-200">{sub.planName}</p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-500">
                        <CalendarClock size={11} className="shrink-0" />
                        {sub.validUntil !== null ? `até ${formatDateTime(sub.validUntil)}` : 'Sem validade'}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs">
                        <span className="font-semibold text-ink-100 tabular-nums">
                          {unlimitedQuota ? (
                            <span className="inline-flex items-center gap-1 text-royal-200">
                              <InfinityIcon size={13} /> Ilimitado
                            </span>
                          ) : (
                            <>
                              <span className="text-brand-300">{formatDuration(remainingMs ?? 0)}</span>
                              <span className="font-normal text-ink-500">
                                {' '}
                                restantes de {formatDuration(sub.dailyQuotaMs ?? 0)}
                              </span>
                            </>
                          )}
                        </span>
                        <span className="text-ink-500 tabular-nums">usado {formatDuration(item.liveUsedMs)}</span>
                      </div>

                      {!unlimitedQuota && (
                        <div
                          className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-ink-800"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(pct)}
                          aria-label="Uso da cota diária"
                        >
                          <div
                            className={cn(
                              'h-full rounded-full transition-all',
                              remainingMs !== null && remainingMs < MIN_DAILY_BALANCE_MS
                                ? 'bg-rose-500'
                                : pct > 75
                                  ? 'bg-amber-400'
                                  : 'bg-brand-400'
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}

                      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-500 tabular-nums">
                        {item.isEnabledNow ? (
                          <>
                            <Monitor size={11} className="shrink-0 text-brand-300" />
                            <span className="text-brand-300">{item.activeStationName ?? 'Estação desconhecida'}</span>
                            <span>· desde {formatTime(item.today.enabledAt ?? now)}</span>
                          </>
                        ) : (
                          <span>
                            {unlimitedQuota
                              ? 'Sem cota fixa até 00:00'
                              : `${Math.round(pct)}% da cota usada hoje`}
                          </span>
                        )}
                      </p>

                      {!item.isEnabledNow && !canEnable && status === 'active' && (
                        <p className="mt-1 text-xs text-amber-300/90">
                          Saldo insuficiente para iniciar uma nova sessão hoje.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-ink-800/70 pt-2.5">
                    {canEnable && !pickerOpen && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => {
                          setEnableForId(sub.id)
                          setEnableStationId('')
                          setConfirmEndId(null)
                        }}
                        className="gx-btn gx-btn-primary px-3 text-xs"
                      >
                        <Play size={13} /> Habilitar
                      </button>
                    )}

                    {item.isEnabledNow &&
                      (confirmEndId !== sub.id ? (
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => {
                            setConfirmEndId(sub.id)
                            setEnableForId(null)
                          }}
                          className="gx-btn gx-btn-danger px-3 text-xs"
                        >
                          <Square size={12} /> Encerrar dia
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-control border border-rose-500/35 bg-rose-500/10 px-2 py-1">
                          <span className="text-xs text-rose-200">Encerrar e salvar uso?</span>
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => void handleEndDay(item)}
                            className="gx-btn border-rose-500 bg-rose-500 px-2.5 text-xs font-semibold text-ink-950 hover:bg-rose-400"
                          >
                            {actionBusy === `end:${sub.id}` ? '...' : 'Confirmar'}
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy !== null}
                            onClick={() => setConfirmEndId(null)}
                            className="gx-btn border-ink-700 bg-ink-800 px-2.5 text-xs text-ink-300"
                          >
                            Cancelar
                          </button>
                        </div>
                      ))}

                    <div className="ml-auto flex flex-wrap items-center gap-1.5">
                      {status !== 'active' && (
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => void handleStatus(sub.id, 'active')}
                          className="gx-btn border-brand-500/35 bg-brand-500/10 px-2.5 text-xs text-brand-200 hover:border-brand-400/60 hover:bg-brand-500/20"
                        >
                          <Check size={12} /> Ativar
                        </button>
                      )}
                      {status === 'active' && (
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => void handleStatus(sub.id, 'paused')}
                          className="gx-btn border-amber-500/35 bg-amber-500/10 px-2.5 text-xs text-amber-200 hover:border-amber-400/60 hover:bg-amber-500/20"
                        >
                          <Pause size={12} /> Pausar
                        </button>
                      )}
                      {status !== 'expired' && (
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => void handleStatus(sub.id, 'expired')}
                          className="gx-btn gx-btn-ghost px-2.5 text-xs text-ink-400 hover:bg-rose-500/10 hover:text-rose-300"
                        >
                          <UserX size={12} /> Marcar vencido
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => openEdit(item)}
                        title="Editar assinante"
                        aria-label={`Editar ${sub.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-ink-700 bg-ink-800/50 text-ink-400 transition hover:border-brand-500/40 hover:text-brand-200 disabled:opacity-50"
                      >
                        <Edit3 size={15} />
                      </button>
                    </div>
                  </div>

                  {pickerOpen && canEnable && (
                    <div className="mt-2 rounded-control bg-royal-500/[0.06] px-3 py-2.5">
                      <p className="flex items-center gap-1.5 text-xs font-medium text-royal-200">
                        <Clock size={13} /> Selecionar estação livre para habilitar
                      </p>
                      {eligibleStations.length === 0 ? (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-amber-300/90">
                            Nenhuma estação livre compatível com as categorias deste plano.
                          </p>
                          <button
                            type="button"
                            onClick={() => setEnableForId(null)}
                            className="gx-btn px-2.5 text-xs"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <select
                            value={effectiveStationId}
                            onChange={(event) => setEnableStationId(event.target.value)}
                            aria-label="Estação livre"
                            className="gx-field min-w-0 flex-1 text-xs"
                          >
                            <option value="">Selecione uma estação...</option>
                            {CATEGORY_LIST.map((group) => {
                              const groupStations = eligibleStations.filter(
                                (station) => station.category === group.key
                              )
                              if (groupStations.length === 0) return null
                              return (
                                <optgroup key={group.key} label={group.label}>
                                  {groupStations.map((station) => (
                                    <option key={station.id} value={station.id}>
                                      {station.name}
                                    </option>
                                  ))}
                                </optgroup>
                              )
                            })}
                          </select>
                          <div className="flex shrink-0 gap-1.5">
                            <button
                              type="button"
                              disabled={!effectiveStationId || actionBusy !== null}
                              onClick={() => void handleEnable(item, effectiveStationId)}
                              className="gx-btn gx-btn-primary px-3 text-xs"
                            >
                              {actionBusy === busyKey ? '...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() => {
                                setEnableForId(null)
                                setEnableStationId('')
                              }}
                              className="gx-btn px-3 text-xs"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {modal && (
        <SubscriberFormModal
          key={modal.editing?.id ?? 'create'}
          editing={modal.editing}
          busy={modalBusy}
          error={modalError}
          onClose={() => {
            if (!modalBusy) setModal(null)
          }}
          onSubmit={(form) => void handleFormSubmit(form)}
        />
      )}
    </div>
  )
}
