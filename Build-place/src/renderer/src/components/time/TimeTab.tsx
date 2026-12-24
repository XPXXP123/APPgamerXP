import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  CalendarClock,
  Check,
  CircleAlert,
  Infinity as InfinityIcon,
  Plus,
  Search,
  Volume2,
  VolumeX,
  X,
  Zap
} from 'lucide-react'
import { MIN_BOOKING_SESSION_MS, type StationAvailability } from '@shared/place'
import type { ClientSession, Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'
import { motionAllowed, useListMotion, useSlidingMarker } from '../../lib/motion'
import CorujaoGroupCard from './CorujaoGroupCard'
import IncidentModal from './IncidentModal'
import SessionCard from './SessionCard'

export interface TimeTabProps {
  sessions: ClientSession[]
  stations: Station[]
  serverTime: number
  onDataChanged: () => void
  /** Pedido vindo do salão ao vivo: levar até a sessão desta estação. */
  locate: { stationId: string } | null
}

const MINUTE_MS = 60_000
const WARN_WINDOW_MS = 5 * MINUTE_MS
const AVAILABILITY_HORIZON_MS = 24 * 60 * MINUTE_MS
const AVAILABILITY_REFRESH_MS = 30_000
const AUDIO_PATH = './assets/sounds/warning-5min.wav'

const DURATION_PRESETS: ReadonlyArray<{ label: string; ms: number; isUnlimited?: boolean }> = [
  { label: '1h', ms: 60 * MINUTE_MS },
  { label: '2h', ms: 120 * MINUTE_MS },
  { label: '3h', ms: 180 * MINUTE_MS },
  { label: '4h', ms: 240 * MINUTE_MS },
  { label: '5h', ms: 300 * MINUTE_MS },
  { label: 'Ilimitado', ms: 0, isUnlimited: true }
]

const timeFormatter = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

function formatTime(ts: number): string {
  return timeFormatter.format(new Date(ts))
}

/** Fim do dia local (00:00 do dia seguinte), mesma regra do motor de timers. */
function endOfLocalDayMs(ts: number): number {
  const date = new Date(ts)
  date.setHours(24, 0, 0, 0)
  return date.getTime()
}

function isCountdownlessSession(session: ClientSession): boolean {
  return (
    session.mode === 'unlimited' ||
    (session.mode === 'subscriber' && session.initialDurationMs === 0)
  )
}

/** Rotula um teto de alocação (ex.: 1h, 45min). */
function formatCap(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / MINUTE_MS))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}min` : `${hours}h`
  return `${minutes}min`
}

function computeStartTimestamp(timeStr: string, nowMs: number): number | undefined {
  const cleaned = timeStr.trim()
  if (!cleaned) return undefined
  const match = /^(\d{1,2}):(\d{2})$/.exec(cleaned)
  if (!match) return undefined
  const hh = Number(match[1])
  const mm = Number(match[2])
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return undefined
  }
  const candidate = new Date(nowMs)
  candidate.setHours(hh, mm, 0, 0)
  if (candidate.getTime() > nowMs + 14 * MINUTE_MS) {
    candidate.setTime(candidate.getTime() - 24 * 60 * MINUTE_MS)
  }
  return candidate.getTime()
}

type DisplayItem =
  | {
      kind: 'group'
      key: string
      groupId: string
      sessions: ClientSession[]
      rank: number
      earliestEndAt: number
    }
  | {
      kind: 'single'
      key: string
      session: ClientSession
      rank: number
      earliestEndAt: number
    }

const CATEGORY_GROUPS: ReadonlyArray<{ key: StationCategory; label: string }> = [
  { key: 'pc', label: 'PCs' },
  { key: 'console', label: 'Consoles' },
  { key: 'vr', label: 'VRs' },
  { key: 'vr_console', label: 'VR/Console' },
  { key: 'kart_kard', label: 'Kart / Kard' }
]

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'active', label: 'Ativas' },
  { id: 'incident', label: 'Em Incidente' },
  { id: 'expired', label: 'Expiradas' }
] as const

type FilterId = (typeof FILTERS)[number]['id']

function urgencyRank(session: ClientSession): number {
  if (session.status === 'expired_unacked') return 0
  if (session.status === 'active') return 1
  if (session.status === 'paused_incident') return 2
  return 3
}

/** Opção escolhida em grupos de botões (duração, estações, início). */
const SELECTED_CLASS =
  'border-brand-400 bg-brand-950 text-brand-200 hover:not-disabled:border-brand-300 hover:not-disabled:bg-brand-900'

export default function TimeTab({ sessions, stations, serverTime, locate, onDataChanged }: TimeTabProps) {
  // Em tela estreita a lista vem primeiro; o formulário abre pelo botão.
  const [showForm, setShowForm] = useState(() => window.innerWidth >= 900)
  const [customerName, setCustomerName] = useState('')
  const [stationId, setStationId] = useState('')
  const [multiMode, setMultiMode] = useState(false)
  const [selectedStationIds, setSelectedStationIds] = useState<string[]>([])
  const [durationMs, setDurationMs] = useState(60 * MINUTE_MS)
  const [unlimited, setUnlimited] = useState(false)
  const [customMinutes, setCustomMinutes] = useState('')
  const [startTimeStr, setStartTimeStr] = useState('')
  const [notes, setNotes] = useState('')
  const [formBusy, setFormBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [filter, setFilter] = useState<FilterId>('all')
  const [search, setSearch] = useState('')
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [selectedIncidentSession, setSelectedIncidentSession] = useState<ClientSession | null>(null)

  const warnedSessionsRef = useRef<Set<string>>(new Set())
  const [stationAvailability, setStationAvailability] = useState<Record<string, StationAvailability>>({})
  const [availabilityVersion, setAvailabilityVersion] = useState(0)

  const stationMap = useMemo(
    () => new Map(stations.map((station) => [station.id, station])),
    [stations]
  )

  const occupiedStationIds = useMemo(
    () => new Set(sessions.filter((session) => session.status !== 'finished').map((session) => session.stationId)),
    [sessions]
  )

  const freeStations = useMemo(
    () => stations.filter((station) => station.active && !occupiedStationIds.has(station.id)),
    [stations, occupiedStationIds]
  )

  const freeStationIdSet = useMemo(
    () => new Set(freeStations.map((station) => station.id)),
    [freeStations]
  )

  // Remove automaticamente seleções que passaram a estar ocupadas ou inativas.
  useEffect(() => {
    setSelectedStationIds((prev) => {
      const next = prev.filter((id) => freeStationIdSet.has(id))
      return next.length === prev.length ? prev : next
    })
    setStationId((prev) => (prev && !freeStationIdSet.has(prev) ? '' : prev))
  }, [freeStationIdSet])

  const summary = useMemo(
    () => ({
      active: sessions.filter((session) => session.status === 'active').length,
      expired: sessions.filter((session) => session.status === 'expired_unacked').length,
      incident: sessions.filter((session) => session.status === 'paused_incident').length,
      free: freeStations.length
    }),
    [sessions, freeStations]
  )

  const visibleSessions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR')
    return sessions
      .filter((session) => {
        if (session.status === 'finished') return false
        if (filter === 'active' && session.status !== 'active') return false
        if (filter === 'incident' && session.status !== 'paused_incident') return false
        if (filter === 'expired' && session.status !== 'expired_unacked') return false
        if (query) {
          const stationName = stationMap.get(session.stationId)?.name ?? ''
          const name = session.customerName.toLocaleLowerCase('pt-BR')
          const machine = stationName.toLocaleLowerCase('pt-BR')
          if (!name.includes(query) && !machine.includes(query)) return false
        }
        return true
      })
      .sort((a, b) => {
        const rank = urgencyRank(a) - urgencyRank(b)
        if (rank !== 0) return rank
        return a.expectedEndAt - b.expectedEndAt
      })
  }, [sessions, filter, search, stationMap])

  const displayItems = useMemo<DisplayItem[]>(() => {
    const visibleIds = new Set(visibleSessions.map((session) => session.id))
    const openSessions = sessions.filter((session) => session.status !== 'finished')
    const byGroup = new Map<string, ClientSession[]>()
    for (const session of openSessions) {
      const gid = session.groupId?.trim()
      if (!gid) continue
      const list = byGroup.get(gid)
      if (list) list.push(session)
      else byGroup.set(gid, [session])
    }

    const items: DisplayItem[] = []
    const emittedGroups = new Set<string>()

    for (const session of visibleSessions) {
      const gid = session.groupId?.trim()
      const groupSessions = gid ? byGroup.get(gid) : undefined
      // Mantém o grupo completo sempre que ao menos 1 membro casar com o filtro/busca,
      // evitando que ações em lote afetem máquinas ocultas.
      if (
        gid &&
        groupSessions &&
        groupSessions.length >= 2 &&
        groupSessions.some((member) => visibleIds.has(member.id))
      ) {
        if (emittedGroups.has(gid)) continue
        emittedGroups.add(gid)
        items.push({
          kind: 'group',
          key: `group:${gid}`,
          groupId: gid,
          sessions: [...groupSessions].sort((a, b) => a.expectedEndAt - b.expectedEndAt),
          rank: Math.min(...groupSessions.map(urgencyRank)),
          earliestEndAt: Math.min(...groupSessions.map((member) => member.expectedEndAt))
        })
      } else {
        items.push({
          kind: 'single',
          key: `session:${session.id}`,
          session,
          rank: urgencyRank(session),
          earliestEndAt: session.expectedEndAt
        })
      }
    }

    return items.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank
      return a.earliestEndAt - b.earliestEndAt
    })
  }, [visibleSessions])

  const parsedStartAt = computeStartTimestamp(startTimeStr, serverTime)
  const previewStartAt = parsedStartAt ?? serverTime
  const previewEndAt = !unlimited && durationMs > 0 ? previewStartAt + durationMs : null
  const previewAlreadyExpired = previewEndAt !== null && previewEndAt <= serverTime

  // Disponibilidade de todas as estações livres: atualiza quando sessões ou
  // reservas mudam (push onBookingsUpdate) e periodicamente a cada 30s.
  const freeStationIdsKey = freeStations.map((station) => station.id).join(',')
  const sessionsSignature = sessions
    .map((session) => `${session.id}:${session.status}:${session.stationId}:${session.expectedEndAt}:${session.pausedRemainingMs}`)
    .join('|')
  const availabilityAnchor = Math.floor(serverTime / AVAILABILITY_REFRESH_MS) * AVAILABILITY_REFRESH_MS

  useEffect(() => {
    const api = window.gamerxp
    if (!api || freeStationIdsKey.length === 0) {
      setStationAvailability({})
      return
    }

    let cancelled = false
    const from = parsedStartAt ?? serverTime
    const targetIds = freeStationIdsKey.split(',')
    void api
      .getBookingAvailability({
        mode: 'specific_stations',
        stationIds: targetIds,
        from,
        to: from + AVAILABILITY_HORIZON_MS
      })
      .then((result) => {
        if (cancelled) return
        const map: Record<string, StationAvailability> = {}
        for (const item of result.stations ?? []) map[item.stationId] = item
        setStationAvailability(map)
      })
      .catch(() => {
        if (!cancelled) setStationAvailability({})
      })

    return () => {
      cancelled = true
    }
    // freeStationIdsKey e sessionsSignature resumem as mudanças relevantes.
  }, [freeStationIdsKey, sessionsSignature, availabilityAnchor, parsedStartAt, availabilityVersion])

  useEffect(() => {
    const api = window.gamerxp
    if (!api) return
    return api.onBookingsUpdate(() => setAvailabilityVersion((version) => version + 1))
  }, [])

  const selectedStationIdsKey = (multiMode ? selectedStationIds : stationId ? [stationId] : []).join(',')

  const selectionAvailability = useMemo(() => {
    const ids = selectedStationIdsKey ? selectedStationIdsKey.split(',') : []
    const entries = ids
      .map((id) => stationAvailability[id])
      .filter((entry): entry is StationAvailability => Boolean(entry))
    if (entries.length === 0) return null
    const nextFreeTimes = entries
      .map((entry) => entry.nextFreeAt)
      .filter((value): value is number => value !== null)
    return {
      maxAllocatableMs: Math.min(...entries.map((entry) => entry.maxAllocatableMs)),
      nextFreeAt: nextFreeTimes.length > 0 ? Math.min(...nextFreeTimes) : null,
      reservedNow: entries.some((entry) => entry.reservedNow)
    }
  }, [selectedStationIdsKey, stationAvailability])

  const restrictedByBooking =
    selectionAvailability !== null &&
    selectionAvailability.maxAllocatableMs < AVAILABILITY_HORIZON_MS - MINUTE_MS
  const maxAllowedMs = restrictedByBooking ? (selectionAvailability?.maxAllocatableMs ?? Infinity) : Infinity
  const durationExceedsCap = !unlimited && durationMs > maxAllowedMs

  // Ilimitado só é permitido se nenhuma estação selecionada tiver reserva antes
  // do fim do dia local (00:00), independentemente da janela de 24h.
  const unlimitedDayRemainingMs = Math.max(0, endOfLocalDayMs(previewStartAt) - previewStartAt)
  const unlimitedBlockedByBooking = selectedStationIdsKey
    .split(',')
    .filter(Boolean)
    .some((id) => {
      const cap = stationAvailability[id]?.maxAllocatableMs
      return cap !== undefined && cap < unlimitedDayRemainingMs - MINUTE_MS
    })

  const reservationAt =
    selectionAvailability?.nextFreeAt ??
    (restrictedByBooking ? previewStartAt + maxAllowedMs : null)
  const reservationBadgeText =
    selectionAvailability?.reservedNow || maxAllowedMs < MINUTE_MS
      ? 'Reservado agora · aguardando decisão'
      : `Reservado às ${formatTime(reservationAt ?? previewStartAt)} · máx ${formatCap(maxAllowedMs)}`

  // Aviso sonoro de 5 minutos: toca uma única vez por sessão ao cruzar a janela.
  useEffect(() => {
    const activeIds = new Set(
      sessions.filter((session) => session.status === 'active').map((session) => session.id)
    )
    for (const id of warnedSessionsRef.current) {
      if (!activeIds.has(id)) {
        warnedSessionsRef.current.delete(id)
      }
    }

    let shouldPlay = false
    for (const session of sessions) {
      if (session.status !== 'active' || isCountdownlessSession(session)) continue
      const remaining = session.expectedEndAt - serverTime
      if (remaining > 0 && remaining <= WARN_WINDOW_MS && !warnedSessionsRef.current.has(session.id)) {
        warnedSessionsRef.current.add(session.id)
        shouldPlay = true
      }
    }

    if (shouldPlay && soundEnabled) {
      try {
        const audio = new Audio(AUDIO_PATH)
        const cleanup = () => {
          audio.src = ''
          audio.removeEventListener('ended', cleanup)
        }
        audio.addEventListener('ended', cleanup)
        void audio.play().catch(() => {
          cleanup()
        })
      } catch {
        // Áudio indisponível — falha silenciosa.
      }
    }
  }, [sessions, serverTime, soundEnabled])

  function selectPreset(ms: number, isUnlimitedPreset = false): void {
    setUnlimited(isUnlimitedPreset)
    setDurationMs(isUnlimitedPreset ? 0 : ms)
    setCustomMinutes('')
    setFormError(null)
  }

  function handleToggleMultiMode(checked: boolean): void {
    setMultiMode(checked)
    setFormError(null)
    if (checked) {
      if (stationId && freeStationIdSet.has(stationId)) {
        setSelectedStationIds((prev) => (prev.includes(stationId) ? prev : [...prev, stationId]))
      }
    } else if (selectedStationIds.length === 1) {
      setStationId(selectedStationIds[0])
    }
  }

  function toggleStationSelection(id: string): void {
    setSelectedStationIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
    setFormError(null)
  }

  function handleCustomMinutes(value: string): void {
    setCustomMinutes(value)
    setUnlimited(false)
    if (!value.trim()) {
      setDurationMs(0)
      return
    }
    const minutes = Number(value)
    if (Number.isFinite(minutes) && minutes > 0) {
      setDurationMs(Math.round(minutes * MINUTE_MS))
      setFormError(null)
    } else {
      setDurationMs(0)
    }
  }

  async function handleCreate(): Promise<void> {
    if (!window.gamerxp) {
      setFormError('API local indisponível — abra o app pelo Electron.')
      return
    }
    const name = customerName.trim()
    if (!name) {
      setFormError('Informe o nome do cliente.')
      return
    }
    if (!unlimited && durationMs <= 0) {
      setFormError('Informe uma duração válida.')
      return
    }

    const startedAt = computeStartTimestamp(startTimeStr, serverTime)
    const cleanedNotes = notes.trim() ? notes.trim() : null
    const sessionMode = unlimited ? 'unlimited' : 'timed'
    const effectiveDurationMs = unlimited ? 0 : durationMs

    // Revalida junto ao motor antes de submeter (nunca ultrapassa maxAllocatableMs).
    const allocationFrom = startedAt ?? serverTime
    const dayEndAt = endOfLocalDayMs(allocationFrom)
    const targetStationIds = multiMode
      ? selectedStationIds.filter((id) => freeStationIdSet.has(id))
      : stationId
        ? [stationId]
        : []
    if (targetStationIds.length > 0) {
      try {
        const availability = await window.gamerxp.getBookingAvailability({
          mode: 'specific_stations',
          stationIds: targetStationIds,
          from: allocationFrom,
          to: unlimited ? dayEndAt : allocationFrom + AVAILABILITY_HORIZON_MS
        })
        if (unlimited) {
          const expectedDayMs = Math.max(MINUTE_MS, dayEndAt - allocationFrom)
          const hasReservationBeforeDayEnd =
            availability.blocked ||
            (availability.stations ?? []).some((entry) => entry.maxAllocatableMs < expectedDayMs - MINUTE_MS)
          if (hasReservationBeforeDayEnd) {
            setFormError(
              'Conflito com reserva futura hoje: o modo Ilimitado só pode ser iniciado sem reservas antes da virada do dia (00:00).'
            )
            return
          }
        } else if (availability.blocked || effectiveDurationMs > availability.maxAllocatableMs) {
          setFormError(
            `Conflito com reserva futura: tempo máximo alocável é ${formatCap(availability.maxAllocatableMs)}${
              availability.maxAllocatableMs < MIN_BOOKING_SESSION_MS ? ' (mínimo de 1h não atendido)' : ''
            }.`
          )
          return
        }
      } catch {
        // O backend valida a alocação na criação; falha de consulta não libera a ação.
      }
    }

    function resetForm(): void {
      setCustomerName('')
      setStationId('')
      setMultiMode(false)
      setSelectedStationIds([])
      setStartTimeStr('')
      setUnlimited(false)
      setDurationMs(60 * MINUTE_MS)
      setCustomMinutes('')
      setNotes('')
    }

    if (multiMode) {
      const validStationIds = selectedStationIds.filter((id) => freeStationIdSet.has(id))
      if (validStationIds.length === 0) {
        setFormError('Selecione ao menos uma estação livre.')
        return
      }

      setFormBusy(true)
      setFormError(null)
      try {
        if (validStationIds.length >= 2) {
          await window.gamerxp.createBatchSession({
            customerName: name,
            stationIds: validStationIds,
            durationMs: effectiveDurationMs,
            mode: sessionMode,
            ...(startedAt !== undefined ? { startedAt } : {}),
            notes: cleanedNotes
          })
        } else {
          await window.gamerxp.createSession({
            customerName: name,
            stationId: validStationIds[0],
            durationMs: effectiveDurationMs,
            mode: sessionMode,
            ...(startedAt !== undefined ? { startedAt } : {}),
            notes: cleanedNotes
          })
        }
        resetForm()
        onDataChanged()
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Não foi possível iniciar a sessão.')
      } finally {
        setFormBusy(false)
      }
      return
    }

    if (!stationId) {
      setFormError('Selecione uma estação livre.')
      return
    }

    setFormBusy(true)
    setFormError(null)
    try {
      await window.gamerxp.createSession({
        customerName: name,
        stationId,
        durationMs: effectiveDurationMs,
        mode: sessionMode,
        ...(startedAt !== undefined ? { startedAt } : {}),
        notes: cleanedNotes
      })
      resetForm()
      onDataChanged()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível iniciar a sessão.')
    } finally {
      setFormBusy(false)
    }
  }

  function renderStationOptions(): ReactNode {
    return CATEGORY_GROUPS.map((group) => {
      const options = freeStations.filter((station) => station.category === group.key)
      if (options.length === 0) return null
      return (
        <optgroup key={group.key} label={group.label}>
          {options.map((station) => {
            const cap = stationAvailability[station.id]?.maxAllocatableMs
            const limited = cap !== undefined && cap < AVAILABILITY_HORIZON_MS - MINUTE_MS
            return (
              <option key={station.id} value={station.id}>
                {station.name}
                {limited ? ` · máx ${formatCap(cap)}` : ''}
              </option>
            )
          })}
        </optgroup>
      )
    })
  }

  const filterCounts: Record<FilterId, number> = {
    all: summary.active + summary.expired + summary.incident,
    active: summary.active,
    incident: summary.incident,
    expired: summary.expired
  }

  // Só apresentação: marcador dos filtros, movimento da lista e salto a partir do salão ao vivo.
  const filterBarRef = useRef<HTMLDivElement>(null)
  const filterMarkerRef = useRef<HTMLSpanElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  useSlidingMarker(filterBarRef, filterMarkerRef, filter)
  useListMotion(listRef, displayItems.map((item) => item.key).join('|'))
  useEffect(() => {
    if (!locate) return
    setFilter('all')
    setSearch('')
    // Espera a lista sem filtro aparecer antes de rolar até a linha.
    const timer = window.setTimeout(() => {
      const row = Array.from(listRef.current?.children ?? []).find((element) =>
        ((element as HTMLElement).dataset.stations ?? '').split(' ').includes(locate.stationId)
      )
      if (!row) return
      row.scrollIntoView({ block: 'center', behavior: motionAllowed() ? 'smooth' : 'auto' })
      row.animate(
        [
          { boxShadow: 'inset 0 0 0 2px rgb(34 211 238)' },
          { boxShadow: 'inset 0 0 0 2px rgb(34 211 238)', offset: 0.6 },
          { boxShadow: `inset 0 0 0 2px rgb(34 211 238${motionAllowed() ? ' / 0' : ''})` }
        ],
        { duration: 1500 }
      )
    }, 60)
    return () => window.clearTimeout(timer)
  }, [locate])

  const startLabel = <strong className="font-semibold text-ink-50">{formatTime(previewStartAt)}</strong>

  return (
    <section
      className={cn(
        'grid grid-cols-[minmax(0,1fr)] items-start gap-4',
        showForm && 'min-[1400px]:grid-cols-[minmax(0,1fr)_22rem]'
      )}
    >
      {showForm && (
        <div className="gx-panel @container min-[1400px]:sticky min-[1400px]:top-0 min-[1400px]:max-h-[calc(100dvh-7.5rem)] min-[1400px]:overflow-y-auto min-[1400px]:col-start-2 min-[1400px]:row-start-1">
          <div className="flex items-center gap-3 pl-4 pr-2 pt-2">
            <h2 className="gx-title shrink-0">Nova Entrada</h2>
            <p className="ml-auto shrink-0 text-sm text-ink-300">
              <strong className="font-semibold text-ink-50">{summary.free}</strong> estações livres
            </p>
            <button
              type="button"
              onClick={() => setShowForm((value) => !value)}
              aria-expanded={true}
              aria-label="Ocultar formulário"
              title="Ocultar formulário"
              className="gx-btn gx-btn-ghost w-9 shrink-0 px-0"
            >
              <X size={16} />
            </button>
          </div>

          <div className="space-y-2.5 px-4 pb-3 pt-1">
            <div className="flex flex-col gap-3 @2xl:flex-row @2xl:flex-wrap">
              <label className="block min-w-0 @2xl:flex-1">
                <span className="gx-section-title">Nome do cliente *</span>
                <input
                  value={customerName}
                  onChange={(event) => {
                    setCustomerName(event.target.value)
                    setFormError(null)
                  }}
                  placeholder="Ex.: Maria Souza"
                  className="gx-field mt-1"
                />
              </label>

              <div
                className={cn(
                  'min-w-0',
                  multiMode ? '@2xl:order-last @2xl:basis-full' : '@2xl:w-80 @2xl:shrink-0'
                )}
              >
                <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3">
                  <span className="gx-section-title">
                    {multiMode ? 'Estações livres (Grupo) *' : 'Estação livre *'}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-300 hover:text-ink-100">
                    <input
                      type="checkbox"
                      checked={multiMode}
                      onChange={(event) => handleToggleMultiMode(event.target.checked)}
                      className="h-3.5 w-3.5 accent-brand-400"
                    />
                    Ocupar várias máquinas (Grupo)
                  </label>
                </div>

                {!multiMode ? (
                  <>
                    <select
                      value={stationId}
                      onChange={(event) => {
                        setStationId(event.target.value)
                        setFormError(null)
                      }}
                      aria-label="Estação livre"
                      className="gx-field mt-1"
                    >
                      <option value="">Selecione a estação...</option>
                      {renderStationOptions()}
                    </select>
                    {freeStations.length === 0 && (
                      <span className="mt-1 block text-xs text-amber-300">
                        Nenhuma estação livre no momento.
                      </span>
                    )}
                    {restrictedByBooking && (
                      <p
                        className={cn(
                          'mt-1 flex items-center gap-1.5 text-xs font-medium',
                          maxAllowedMs < MIN_BOOKING_SESSION_MS ? 'text-amber-300' : 'text-tide-300'
                        )}
                      >
                        <CalendarClock size={13} className="shrink-0" /> {reservationBadgeText}
                      </p>
                    )}
                  </>
                ) : freeStations.length === 0 ? (
                  <p className="mt-1 text-xs text-amber-300">Nenhuma estação livre no momento.</p>
                ) : (
                  <div className="mt-1 max-h-24 overflow-y-auto rounded-control border border-ink-700 bg-ink-950 p-2.5 min-[1400px]:max-h-none">
                    <div className="flex flex-col gap-2 @2xl:flex-row @2xl:flex-wrap @2xl:gap-x-5">
                      {CATEGORY_GROUPS.map((group) => {
                        const groupStations = freeStations.filter(
                          (station) => station.category === group.key
                        )
                        if (groupStations.length === 0) return null
                        return (
                          <div key={group.key} className="flex flex-col gap-x-3 gap-y-1 @2xl:flex-row">
                            <p className="shrink-0 text-xs text-ink-400 @2xl:pt-2.5">{group.label}</p>
                            <div className="flex flex-wrap gap-1.5">
                              {groupStations.map((station) => {
                                const selected = selectedStationIds.includes(station.id)
                                const cap = stationAvailability[station.id]?.maxAllocatableMs
                                const limited = cap !== undefined && cap < AVAILABILITY_HORIZON_MS - MINUTE_MS
                                return (
                                  <button
                                    key={station.id}
                                    type="button"
                                    aria-pressed={selected}
                                    title={limited ? `Reservado · máx ${formatCap(cap)}` : undefined}
                                    onClick={() => toggleStationSelection(station.id)}
                                    className={cn(
                                      'gx-btn gap-1.5 px-2.5 font-medium',
                                      selected && SELECTED_CLASS
                                    )}
                                  >
                                    {selected && <Check size={14} />}
                                    {station.name}
                                    {limited && (
                                      <span className="inline-flex items-center gap-1 text-xs text-tide-300">
                                        <CalendarClock size={12} /> {formatCap(cap)}
                                      </span>
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-ink-800 pt-1.5 text-xs">
                      <span className="text-ink-300">
                        {selectedStationIds.length} máquina(s) selecionada(s)
                      </span>
                      <button
                        type="button"
                        disabled={selectedStationIds.length === 0}
                        onClick={() => setSelectedStationIds([])}
                        className="gx-btn gx-btn-ghost px-2 text-xs"
                      >
                        Limpar seleção
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="@2xl:w-48 @2xl:shrink-0">
                <label className="block">
                  <span className="gx-section-title">Horário de início (opcional)</span>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="time"
                      value={startTimeStr}
                      onChange={(event) => {
                        setStartTimeStr(event.target.value)
                        setFormError(null)
                      }}
                      title="Deixe vazio para usar o horário atual"
                      className="gx-field min-w-0 flex-1 px-2.5"
                    />
                    <button
                      type="button"
                      aria-pressed={!startTimeStr}
                      onClick={() => {
                        setStartTimeStr('')
                        setFormError(null)
                      }}
                      className={cn('gx-btn shrink-0 px-2.5', !startTimeStr && SELECTED_CLASS)}
                    >
                      Agora
                    </button>
                  </div>
                </label>
                <p className="mt-1 text-xs text-ink-400 @2xl:sr-only">
                  Deixe vazio para usar o horário atual
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 @2xl:flex-row @2xl:flex-wrap @2xl:items-end">
              <div role="group" aria-labelledby="new-session-duration">
                <p id="new-session-duration" className="gx-section-title">
                  Duração
                </p>
                <div className="mt-1 grid grid-cols-5 gap-1.5 @2xl:flex">
                  {DURATION_PRESETS.map((preset) => {
                    const active = preset.isUnlimited
                      ? unlimited
                      : !unlimited && durationMs === preset.ms && !customMinutes
                    const tooLong = !preset.isUnlimited && preset.ms > maxAllowedMs
                    const blocked = preset.isUnlimited ? unlimitedBlockedByBooking : tooLong
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={blocked}
                        aria-pressed={active}
                        title={
                          preset.isUnlimited && unlimitedBlockedByBooking
                            ? 'Reservado hoje · Ilimitado indisponível antes da virada do dia (00:00)'
                            : tooLong
                              ? `Reservado · máx ${formatCap(maxAllowedMs)}`
                              : undefined
                        }
                        onClick={() => selectPreset(preset.ms, preset.isUnlimited)}
                        className={cn(
                          'gx-btn min-w-9 px-2',
                          preset.isUnlimited && 'col-span-5 gap-1.5 text-royal-200',
                          active &&
                            (preset.isUnlimited
                              ? 'border-royal-400 bg-royal-950 text-royal-100'
                              : SELECTED_CLASS)
                        )}
                      >
                        {preset.isUnlimited && <InfinityIcon size={15} />}
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="block @2xl:w-34 @2xl:shrink-0">
                <span className="gx-section-title whitespace-nowrap">Minutos customizados</span>
                <input
                  type="number"
                  min={1}
                  value={customMinutes}
                  onChange={(event) => handleCustomMinutes(event.target.value)}
                  placeholder="Ex.: 45"
                  className="gx-field mt-1"
                />
              </label>

              <label className="block min-w-0 @2xl:flex-1">
                <span className="gx-section-title">Observações (opcional)</span>
                <input
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Ex.: cliente preferiu o PC 03"
                  className="gx-field mt-1"
                />
              </label>

            {(restrictedByBooking || unlimitedBlockedByBooking) && (
              <p
                className={cn(
                  'flex items-start gap-1.5 text-xs leading-relaxed @2xl:order-last @2xl:basis-full',
                  durationExceedsCap || unlimitedBlockedByBooking || maxAllowedMs < MIN_BOOKING_SESSION_MS
                    ? 'text-amber-200'
                    : 'text-tide-200'
                )}
              >
                <CalendarClock size={14} className="mt-0.5 shrink-0" />
                <span>
                  {unlimitedBlockedByBooking ? (
                    <>
                      <strong>Reserva futura hoje</strong> — o modo Ilimitado fica bloqueado quando há
                      reserva antes da virada do dia (00:00) nesta seleção.
                    </>
                  ) : (
                    <>
                      <strong>{reservationBadgeText}</strong> — duração máxima permitida para esta seleção.
                    </>
                  )}
                </span>
              </p>
            )}

              <div className="min-w-0 space-y-0.5 text-sm text-ink-300 @2xl:order-last @2xl:basis-full">
                {unlimited ? (
                  <p>
                    Início: {startLabel} · Modo: <strong className="text-royal-300">Ilimitado</strong>{' '}
                    <span className="text-xs text-ink-400">
                      (encerra ao remover manualmente ou na virada do dia 00:00)
                    </span>
                  </p>
                ) : previewEndAt !== null ? (
                  <p>
                    Início: {startLabel} · Término previsto:{' '}
                    <strong className="font-semibold text-ink-50">{formatTime(previewEndAt)}</strong>
                    {previewAlreadyExpired && (
                      <span className="ml-1.5 font-medium text-amber-300">
                        (já vencido — alerta tocará ao iniciar)
                      </span>
                    )}
                  </p>
                ) : (
                  <p>Início: {startLabel} · Informe uma duração válida</p>
                )}
                {durationExceedsCap && (
                  <p className="text-xs font-medium text-amber-300">
                    Duração acima do máximo permitido pela reserva futura ({formatCap(maxAllowedMs)}).
                  </p>
                )}
                {unlimited && unlimitedBlockedByBooking && (
                  <p className="text-xs font-medium text-amber-300">
                    Ilimitado indisponível: há reserva futura hoje nesta seleção.
                  </p>
                )}
                {formError && (
                  <p role="alert" className="flex items-start gap-1.5 text-sm text-rose-300">
                    <CircleAlert size={15} className="mt-0.5 shrink-0" /> {formError}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={formBusy || durationExceedsCap || (unlimited && unlimitedBlockedByBooking)}
                onClick={() => void handleCreate()}
                className="gx-btn gx-btn-primary shrink-0 px-4"
              >
                <Zap size={15} fill="currentColor" />
                {formBusy ? 'Iniciando...' : 'Iniciar Sessão'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="gx-panel @container min-w-0 min-[1400px]:col-start-1 min-[1400px]:row-start-1">
        <div className="flex flex-wrap items-center gap-x-3 border-b border-ink-800 pl-1.5 pr-2">
          <div
            ref={filterBarRef}
            className="relative flex min-w-0 max-w-full overflow-x-auto [scrollbar-width:none]"
            role="group"
            aria-label="Filtrar sessões"
          >
            <span
              ref={filterMarkerRef}
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 origin-top-left border-b-2 border-brand-400"
            />
            {FILTERS.map((item) => {
              const selected = filter === item.id
              const count = filterCounts[item.id]
              const alerting = item.id === 'expired' && count > 0
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  data-marker-active={selected}
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    'flex h-12 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 max-[420px]:gap-1 max-[420px]:px-1.5 text-sm font-medium transition-colors duration-150 -outline-offset-2',
                    selected
                      ? 'text-ink-50'
                      : 'text-ink-300 hover:text-ink-50'
                  )}
                >
                  {item.label}
                  <span
                    className={cn(
                      'text-xs font-semibold',
                      alerting
                        ? 'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-400 px-1.5 text-ink-950'
                        : item.id === 'incident' && count > 0
                          ? 'text-amber-300'
                          : 'text-ink-400'
                    )}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center justify-end gap-1.5 py-1.5 @2xl:min-w-60 @2xl:basis-0 @2xl:flex-nowrap">
            <label className="relative flex min-w-32 flex-1 basis-full items-center @2xl:max-w-64 @2xl:basis-0">
              <Search size={15} className="pointer-events-none absolute left-2.5 text-ink-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar cliente ou máquina"
                aria-label="Buscar cliente ou máquina"
                className="gx-field px-8"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Limpar busca"
                  className="absolute right-0 flex h-9 w-9 items-center justify-center text-ink-400 transition-colors hover:text-ink-100"
                >
                  <X size={15} />
                </button>
              )}
            </label>

            <button
              type="button"
              onClick={() => setSoundEnabled((value) => !value)}
              title="Aviso sonoro quando o tempo chega a 5 minutos"
              aria-label="Aviso 5 min"
              aria-pressed={soundEnabled}
              className={cn(
                'gx-btn gx-btn-ghost shrink-0 whitespace-nowrap px-2.5',
                soundEnabled ? 'text-ink-200' : 'text-ink-400 line-through'
              )}
            >
              {soundEnabled ? <Volume2 size={16} className="text-brand-300" /> : <VolumeX size={16} />}
              <span className={cn(!showForm && 'hidden @4xl:inline')}>Aviso 5 min</span>
            </button>

            {!showForm && (
              <button
                type="button"
                onClick={() => setShowForm((value) => !value)}
                aria-expanded={false}
                title="Abrir formulário"
                className="gx-btn gx-btn-primary shrink-0 whitespace-nowrap px-3"
              >
                <Plus size={16} /> Nova Entrada
                <span className="font-medium">· {summary.free} livres</span>
              </button>
            )}
          </div>
        </div>

        {visibleSessions.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="gx-title">Nenhuma sessão encontrada</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-ink-400">
              Inicie uma sessão em Nova Entrada ou ajuste os filtros e a busca.
            </p>
          </div>
        ) : (
          <ul ref={listRef} className="relative">
            {displayItems.map((item) =>
              item.kind === 'group' ? (
                <CorujaoGroupCard
                  key={item.key}
                  groupId={item.groupId}
                  sessions={item.sessions}
                  stations={stations}
                  occupiedStationIds={occupiedStationIds}
                  serverTime={serverTime}
                  onOpenIncident={setSelectedIncidentSession}
                  onDataChanged={onDataChanged}
                />
              ) : (
                <SessionCard
                  key={item.key}
                  session={item.session}
                  station={stationMap.get(item.session.stationId)}
                  stations={stations}
                  occupiedStationIds={occupiedStationIds}
                  serverTime={serverTime}
                  onOpenIncident={setSelectedIncidentSession}
                  onDataChanged={onDataChanged}
                />
              )
            )}
          </ul>
        )}
      </div>

      {selectedIncidentSession && (
        <IncidentModal
          session={selectedIncidentSession}
          stations={stations}
          occupiedStationIds={occupiedStationIds}
          onClose={() => setSelectedIncidentSession(null)}
          onSaved={() => {
            onDataChanged()
            setSelectedIncidentSession(null)
          }}
        />
      )}
    </section>
  )
}
