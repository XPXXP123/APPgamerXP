import { useCallback, useEffect, useMemo, useState } from 'react'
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

const STATUS_META: Record<SubscriberStatus, { label: string; className: string }> = {
  active: {
    label: 'Ativo',
    className: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
  },
  paused: {
    label: 'Pausado',
    className: 'border-amber-500/35 bg-amber-500/10 text-amber-300'
  },
  expired: {
    label: 'Vencido',
    className: 'border-rose-500/35 bg-rose-500/10 text-rose-300'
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editing ? 'Editar assinante' : 'Novo assinante'}
        className="gx-panel w-full max-w-2xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
              <Crown size={18} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {editing ? 'Editar assinante' : 'Novo assinante'}
              </h2>
              <p className="text-[11px] text-slate-500">Plano, cota diária e categorias permitidas</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="gx-section-title">Nome *</span>
              <input
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                placeholder="Ex.: Ana Paula"
                className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-500/60"
              />
            </label>
            <label className="block space-y-1">
              <span className="gx-section-title">Telefone</span>
              <input
                value={form.phone}
                onChange={(event) => update('phone', event.target.value)}
                placeholder="(11) 99999-9999"
                className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-500/60"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="gx-section-title">Plano *</span>
            <input
              value={form.planName}
              onChange={(event) => update('planName', event.target.value)}
              placeholder="Ex.: Plano Ouro"
              className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-500/60"
            />
          </label>

          <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="gx-section-title">Cota diária</span>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={form.unlimitedQuota}
                  onChange={(event) => update('unlimitedQuota', event.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-violet-500"
                />
                <span className="inline-flex items-center gap-1">
                  <InfinityIcon size={13} className="text-violet-300" />
                  Sem cota fixa / Ilimitado
                </span>
              </label>
            </div>

            {form.unlimitedQuota ? (
              <p className="text-[11px] text-violet-200/80">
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
                      className="rounded-md border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-violet-500/50 hover:text-violet-200"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-end gap-2">
                  <label className="block w-28 space-y-1">
                    <span className="gx-section-title">Horas</span>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={form.quotaHours}
                      onChange={(event) => update('quotaHours', event.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-sm tabular-nums text-slate-100 outline-none focus:border-violet-500/60"
                    />
                  </label>
                  <label className="block w-28 space-y-1">
                    <span className="gx-section-title">Minutos</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={form.quotaMinutes}
                      onChange={(event) => update('quotaMinutes', event.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-sm tabular-nums text-slate-100 outline-none focus:border-violet-500/60"
                    />
                  </label>
                  <span className="pb-2 text-[11px] text-slate-500">
                    = {formatDuration(formToInput(form).dailyQuotaMs ?? 0)} por dia
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/40 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="gx-section-title">Categorias permitidas</span>
              <span className="text-[10px] text-slate-500">Vazio = todas as estações</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_LIST.map(({ key, label }) => {
                const selected = form.allowedCategories.includes(key)
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleCategory(key)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition',
                      selected
                        ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                        : 'border-slate-700 bg-slate-800/50 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    )}
                  >
                    {selected && <Check size={12} />}
                    {label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="gx-section-title">Validade (opcional)</span>
              <input
                type="datetime-local"
                value={form.validUntil}
                onChange={(event) => update('validUntil', event.target.value)}
                className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none focus:border-violet-500/60"
              />
            </label>
            <label className="block space-y-1">
              <span className="gx-section-title">Notas</span>
              <input
                value={form.notes}
                onChange={(event) => update('notes', event.target.value)}
                placeholder="Observações do plano"
                className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-500/60"
              />
            </label>
          </div>

          {(localError || error) && (
            <p className="flex items-center gap-1.5 rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <CircleAlert size={13} className="shrink-0" />
              {localError ?? error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-800/60 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-600 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-md bg-violet-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="gx-badge border-violet-500/30 bg-violet-500/10 text-violet-200">
            <Crown size={12} /> Ativos <strong className="tabular-nums">{kpis.active}</strong>
          </span>
          <span className="gx-badge border-emerald-500/25 bg-emerald-500/5 text-emerald-300">
            Habilitados agora <strong className="tabular-nums">{kpis.enabledNow}</strong>
          </span>
          <span className="gx-badge border-rose-500/25 bg-rose-500/5 text-rose-300">
            Esgotados <strong className="tabular-nums">{kpis.exhausted}</strong>
          </span>
          <span className="gx-badge">
            Pausados/Vencidos <strong className="tabular-nums">{kpis.inactive}</strong>
          </span>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md bg-violet-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-violet-400"
        >
          <Plus size={14} /> Novo Assinante
        </button>
      </div>

      <div className="gx-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setFilter(option.id)}
              className={cn(
                'rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition',
                filter === option.id
                  ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                  : 'border-slate-700/70 bg-slate-800/40 text-slate-400 hover:text-slate-200'
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <label className="relative flex min-w-[220px] flex-1 items-center sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 text-slate-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por nome, telefone ou plano..."
            className="w-full rounded-md border border-slate-700 bg-slate-950/70 py-1.5 pl-9 pr-3 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-violet-500/60"
          />
        </label>
      </div>

      {notice && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <CalendarClock size={15} className="mt-0.5 shrink-0 text-amber-300" />
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Fechar aviso"
            className="shrink-0 text-amber-300/80 hover:text-amber-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <CircleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Fechar erro"
            className="shrink-0 text-rose-300/80 hover:text-rose-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="gx-panel px-6 py-10 text-center text-sm text-slate-400">
          Carregando assinantes...
        </div>
      ) : filtered.length === 0 ? (
        <div className="gx-panel px-6 py-10 text-center">
          <Crown size={26} className="mx-auto text-slate-600" />
          <p className="mt-2 text-sm text-slate-300">
            {items.length === 0 ? 'Nenhum assinante cadastrado.' : 'Nenhum assinante encontrado.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {items.length === 0
              ? 'Cadastre o primeiro plano para habilitar o tempo diário em 1 clique.'
              : 'Ajuste os filtros ou a busca.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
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
              <article key={sub.id} className="gx-card space-y-3 transition hover:border-violet-500/30">
                <div className="flex flex-wrap items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300 ring-1 ring-violet-500/20">
                    <Crown size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-slate-100">{sub.name}</p>
                      <span
                        className={cn(
                          'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium',
                          statusMeta.className
                        )}
                      >
                        {statusMeta.label}
                      </span>
                      {item.isEnabledNow && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                          <Play size={9} /> Habilitado agora
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                      <span className="font-medium text-violet-300/90">{sub.planName}</span>
                      {sub.phone && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Phone size={11} /> {sub.phone}
                        </span>
                      )}
                      {sub.validUntil !== null && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <CalendarClock size={11} /> até {formatDateTime(sub.validUntil)}
                        </span>
                      )}
                    </p>
                    {sub.allowedCategories.length > 0 && (
                      <p className="mt-1 text-[10px] text-slate-500">
                        Categorias: {sub.allowedCategories.map((c) => CATEGORY_META[c].label).join(', ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => openEdit(item)}
                    title="Editar assinante"
                    className="shrink-0 rounded-md border border-slate-700 bg-slate-800/50 p-1.5 text-slate-400 transition hover:border-violet-500/40 hover:text-violet-200 disabled:opacity-50"
                  >
                    <Edit3 size={14} />
                  </button>
                </div>

                <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="gx-section-title">Saldo de hoje</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-100">
                        {unlimitedQuota ? (
                          <span className="inline-flex items-center gap-1 text-violet-300">
                            <InfinityIcon size={14} /> Ilimitado
                          </span>
                        ) : (
                          <>
                            <span className="text-emerald-300">{formatDuration(remainingMs ?? 0)}</span>
                            <span className="text-xs font-normal text-slate-500">
                              {' '}
                              / {formatDuration(sub.dailyQuotaMs ?? 0)}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="gx-section-title">Usado hoje</p>
                      <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-300">
                        {formatDuration(item.liveUsedMs)}
                      </p>
                    </div>
                  </div>

                  {!unlimitedQuota && (
                    <div
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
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
                              : 'bg-violet-500'
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}

                  {item.isEnabledNow && (
                    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-300/90">
                      <Monitor size={12} className="shrink-0" />
                      Em uso: <strong>{item.activeStationName ?? 'Estação desconhecida'}</strong>
                      <span className="text-slate-500">· desde {formatTime(item.today.enabledAt ?? now)}</span>
                    </p>
                  )}
                  {!item.isEnabledNow && !canEnable && status === 'active' && (
                    <p className="mt-2 text-[11px] text-amber-300/90">
                      Saldo insuficiente para iniciar uma nova sessão hoje.
                    </p>
                  )}
                </div>

                {sub.notes && (
                  <p className="line-clamp-2 flex items-start gap-1.5 text-[11px] italic text-slate-500">
                    <StickyNote size={12} className="mt-0.5 shrink-0" /> “{sub.notes}”
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {canEnable && !pickerOpen && (
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => {
                        setEnableForId(sub.id)
                        setEnableStationId('')
                        setConfirmEndId(null)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-violet-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-50"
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
                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Square size={12} /> Encerrar dia
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-1">
                        <span className="text-[11px] text-rose-200">Encerrar e salvar uso?</span>
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => void handleEndDay(item)}
                          className="rounded bg-rose-500 px-2 py-1 text-[11px] font-semibold text-slate-950 hover:bg-rose-400 disabled:opacity-50"
                        >
                          {actionBusy === `end:${sub.id}` ? '...' : 'Confirmar'}
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => setConfirmEndId(null)}
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300"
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
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        <Check size={12} /> Ativar
                      </button>
                    )}
                    {status === 'active' && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => void handleStatus(sub.id, 'paused')}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        <Pause size={12} /> Pausar
                      </button>
                    )}
                    {status !== 'expired' && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => void handleStatus(sub.id, 'expired')}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-[11px] font-medium text-slate-400 transition hover:border-rose-500/30 hover:text-rose-300 disabled:opacity-50"
                      >
                        <UserX size={12} /> Marcar vencido
                      </button>
                    )}
                  </div>
                </div>

                {pickerOpen && canEnable && (
                  <div className="rounded-lg border border-violet-500/30 bg-violet-500/5 p-3">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-violet-200">
                      <Clock size={13} /> Selecionar estação livre para habilitar
                    </p>
                    {eligibleStations.length === 0 ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-amber-300/90">
                          Nenhuma estação livre compatível com as categorias deste plano.
                        </p>
                        <button
                          type="button"
                          onClick={() => setEnableForId(null)}
                          className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
                        <select
                          value={effectiveStationId}
                          onChange={(event) => setEnableStationId(event.target.value)}
                          aria-label="Estação livre"
                          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-violet-500/60"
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
                            className="rounded-md bg-violet-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-50"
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
                            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-300"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            )
          })}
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
