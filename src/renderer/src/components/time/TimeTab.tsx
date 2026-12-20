import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  Layers,
  Moon,
  Plus,
  Search,
  TriangleAlert,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap
} from 'lucide-react'
import type { ClientSession, Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'
import CorujaoGroupCard from './CorujaoGroupCard'
import IncidentModal from './IncidentModal'
import SessionCard from './SessionCard'

export interface TimeTabProps {
  sessions: ClientSession[]
  stations: Station[]
  serverTime: number
  onDataChanged: () => void
}

const MINUTE_MS = 60_000
const WARN_WINDOW_MS = 5 * MINUTE_MS
const CORUJAO_DURATION_MS = 480 * MINUTE_MS
const AUDIO_PATH = './assets/sounds/warning-5min.wav'

const DURATION_PRESETS: ReadonlyArray<{ label: string; ms: number; isCorujao?: boolean }> = [
  { label: '1h', ms: 60 * MINUTE_MS },
  { label: '2h', ms: 120 * MINUTE_MS },
  { label: '3h', ms: 180 * MINUTE_MS },
  { label: '4h', ms: 240 * MINUTE_MS },
  { label: '5h', ms: 300 * MINUTE_MS },
  { label: 'Corujão (8h)', ms: CORUJAO_DURATION_MS, isCorujao: true }
]

const timeFormatter = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

function formatTime(ts: number): string {
  return timeFormatter.format(new Date(ts))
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

function KpiCard({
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
    <div className="gx-card flex items-center gap-3">
      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-800/70', tone)}>
        <Icon size={18} />
      </div>
      <div className="min-w-0">
        <p className={cn('text-2xl font-semibold leading-none tabular-nums', tone)}>{value}</p>
        <p className="mt-1 truncate text-xs text-slate-500">{label}</p>
      </div>
    </div>
  )
}

export default function TimeTab({ sessions, stations, serverTime, onDataChanged }: TimeTabProps) {
  const [showForm, setShowForm] = useState(true)
  const [customerName, setCustomerName] = useState('')
  const [stationId, setStationId] = useState('')
  const [multiMode, setMultiMode] = useState(false)
  const [selectedStationIds, setSelectedStationIds] = useState<string[]>([])
  const [durationMs, setDurationMs] = useState(60 * MINUTE_MS)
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
  const previewEndAt = durationMs > 0 ? previewStartAt + durationMs : null
  const previewAlreadyExpired = previewEndAt !== null && previewEndAt <= serverTime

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
      if (session.status !== 'active') continue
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

  function selectPreset(ms: number): void {
    setDurationMs(ms)
    setCustomMinutes('')
    setFormError(null)
    if (ms === CORUJAO_DURATION_MS) {
      setMultiMode(true)
      if (stationId && freeStationIdSet.has(stationId)) {
        setSelectedStationIds((prev) => (prev.includes(stationId) ? prev : [...prev, stationId]))
      }
    }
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
    if (durationMs <= 0) {
      setFormError('Informe uma duração válida.')
      return
    }

    const startedAt = computeStartTimestamp(startTimeStr, serverTime)
    const cleanedNotes = notes.trim() ? notes.trim() : null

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
            durationMs,
            ...(startedAt !== undefined ? { startedAt } : {}),
            notes: cleanedNotes
          })
        } else {
          await window.gamerxp.createSession({
            customerName: name,
            stationId: validStationIds[0],
            durationMs,
            ...(startedAt !== undefined ? { startedAt } : {}),
            notes: cleanedNotes
          })
        }
        setCustomerName('')
        setStationId('')
        setMultiMode(false)
        setSelectedStationIds([])
        setStartTimeStr('')
        setDurationMs(60 * MINUTE_MS)
        setCustomMinutes('')
        setNotes('')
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
        durationMs,
        ...(startedAt !== undefined ? { startedAt } : {}),
        notes: cleanedNotes
      })
      setCustomerName('')
      setStationId('')
      setMultiMode(false)
      setSelectedStationIds([])
      setStartTimeStr('')
      setDurationMs(60 * MINUTE_MS)
      setCustomMinutes('')
      setNotes('')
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
          {options.map((station) => (
            <option key={station.id} value={station.id}>
              {station.name}
            </option>
          ))}
        </optgroup>
      )
    })
  }

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={Activity} label="Ativas" value={summary.active} tone="text-emerald-300" />
        <KpiCard icon={TriangleAlert} label="Alertas Vencidos" value={summary.expired} tone="text-rose-300" />
        <KpiCard icon={CircleAlert} label="Em Incidente" value={summary.incident} tone="text-amber-300" />
        <KpiCard icon={CircleCheck} label="Estações Livres" value={summary.free} tone="text-sky-300" />
      </div>

      <div className="gx-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold">Nova Entrada</h2>
            <p className="text-xs text-slate-500">Inicie uma sessão em uma estação livre</p>
          </div>
          <button
            type="button"
            onClick={() => setShowForm((value) => !value)}
            className="gx-badge transition hover:border-emerald-500/40 hover:text-emerald-300"
          >
            {showForm ? <X size={12} /> : <Plus size={12} />}
            {showForm ? 'Ocultar formulário' : 'Abrir formulário'}
          </button>
        </div>

        {showForm && (
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <label className="block">
                <span className="gx-section-title">Nome do cliente *</span>
                <input
                  value={customerName}
                  onChange={(event) => {
                    setCustomerName(event.target.value)
                    setFormError(null)
                  }}
                  placeholder="Ex.: Maria Souza"
                  className="mt-1.5 w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-emerald-500/50"
                />
              </label>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="gx-section-title">
                    {multiMode ? 'Estações livres (Grupo) *' : 'Estação livre *'}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-violet-300">
                    <input
                      type="checkbox"
                      checked={multiMode}
                      onChange={(event) => handleToggleMultiMode(event.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-violet-500"
                    />
                    <Layers size={12} className="shrink-0" />
                    Ocupar várias máquinas (Corujão / Grupo)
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
                      className="mt-1.5 w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500/50"
                    >
                      <option value="">Selecione a estação...</option>
                      {renderStationOptions()}
                    </select>
                    {freeStations.length === 0 && (
                      <span className="mt-1 block text-[11px] text-amber-300/80">
                        Nenhuma estação livre no momento.
                      </span>
                    )}
                  </>
                ) : (
                  <div className="mt-1.5 rounded-lg border border-violet-500/30 bg-slate-950/60 p-3">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/35 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-200 tabular-nums">
                        {selectedStationIds.length} máquina(s) selecionada(s)
                      </span>
                      <button
                        type="button"
                        disabled={selectedStationIds.length === 0}
                        onClick={() => setSelectedStationIds([])}
                        className="rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Limpar seleção
                      </button>
                    </div>

                    {freeStations.length === 0 ? (
                      <p className="text-[11px] text-amber-300/80">
                        Nenhuma estação livre no momento.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {CATEGORY_GROUPS.map((group) => {
                          const groupStations = freeStations.filter(
                            (station) => station.category === group.key
                          )
                          if (groupStations.length === 0) return null
                          return (
                            <div key={group.key}>
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                {group.label}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {groupStations.map((station) => {
                                  const selected = selectedStationIds.includes(station.id)
                                  return (
                                    <button
                                      key={station.id}
                                      type="button"
                                      aria-pressed={selected}
                                      onClick={() => toggleStationSelection(station.id)}
                                      className={cn(
                                        'inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition',
                                        selected
                                          ? 'border-violet-400/60 bg-violet-500/20 text-violet-100 ring-1 ring-inset ring-emerald-400/30'
                                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-slate-100'
                                      )}
                                    >
                                      {selected && <Check size={12} className="text-emerald-300" />}
                                      {station.name}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto]">
                <div>
                  <p className="gx-section-title mb-2">Duração</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {DURATION_PRESETS.map((preset) => {
                      const active = durationMs === preset.ms && !customMinutes
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => selectPreset(preset.ms)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition',
                            active
                              ? preset.isCorujao
                                ? 'border-violet-400/60 bg-violet-500/15 text-violet-200'
                                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : preset.isCorujao
                                ? 'border-violet-500/30 bg-violet-500/5 text-violet-300 hover:border-violet-400/50'
                                : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600'
                          )}
                        >
                          {preset.isCorujao && <Moon size={12} />}
                          {preset.label}
                        </button>
                      )
                    })}
                    <label className="flex items-center gap-2 text-xs text-slate-400 sm:ml-auto">
                      Minutos customizados
                      <input
                        type="number"
                        min={1}
                        value={customMinutes}
                        onChange={(event) => handleCustomMinutes(event.target.value)}
                        placeholder="Ex.: 45"
                        className="w-24 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm tabular-nums text-slate-100 outline-none placeholder:text-slate-600 focus:border-emerald-500/50"
                      />
                    </label>
                  </div>
                </div>

                <div className="lg:w-64">
                  <label className="block">
                    <span className="gx-section-title">Horário de início (opcional)</span>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="time"
                        value={startTimeStr}
                        onChange={(event) => {
                          setStartTimeStr(event.target.value)
                          setFormError(null)
                        }}
                        className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm tabular-nums text-slate-100 outline-none focus:border-emerald-500/50"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setStartTimeStr('')
                          setFormError(null)
                        }}
                        className={cn(
                          'shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-medium transition',
                          !startTimeStr
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600'
                        )}
                      >
                        Agora
                      </button>
                    </div>
                  </label>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Deixe vazio para usar o horário atual
                  </p>
                </div>
              </div>

              <p className="flex flex-wrap items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs text-slate-300 tabular-nums">
                <Clock size={13} className="shrink-0 text-emerald-400" />
                {previewEndAt !== null ? (
                  <>
                    <span>
                      Início: <strong className="font-mono text-slate-100">{formatTime(previewStartAt)}</strong>
                      {' · '}
                      Término previsto:{' '}
                      <strong className="font-mono text-slate-100">{formatTime(previewEndAt)}</strong>
                    </span>
                    {previewAlreadyExpired && (
                      <span className="font-medium text-amber-300">
                        (já vencido — alerta tocará ao iniciar)
                      </span>
                    )}
                  </>
                ) : (
                  <span>
                    Início: <strong className="font-mono text-slate-100">{formatTime(previewStartAt)}</strong>
                    {' · '}
                    Informe uma duração válida
                  </span>
                )}
              </p>
            </div>

            <label className="block">
              <span className="gx-section-title">Observações (opcional)</span>
              <input
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Ex.: cliente preferiu o PC 03"
                className="mt-1.5 w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-emerald-500/50"
              />
            </label>

            {formError && (
              <p className="flex items-center gap-1.5 text-xs text-rose-300">
                <CircleAlert size={13} className="shrink-0" /> {formError}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={formBusy}
                onClick={() => void handleCreate()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Zap size={14} fill="currentColor" />
                {formBusy ? 'Iniciando...' : 'Iniciar Sessão'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="gx-panel">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-5 py-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={cn(
                  'rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition',
                  filter === item.id
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-800 bg-slate-900/40 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <label className="relative ml-auto flex min-w-[180px] flex-1 items-center sm:max-w-xs">
            <Search size={13} className="pointer-events-none absolute left-2.5 text-slate-500" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar cliente ou máquina"
              className="w-full rounded-md border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-8 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-emerald-500/50"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2 text-slate-500 transition hover:text-slate-200"
              >
                <X size={13} />
              </button>
            )}
          </label>

          <button
            type="button"
            onClick={() => setSoundEnabled((value) => !value)}
            title="Aviso sonoro quando o tempo chega a 5 minutos"
            aria-pressed={soundEnabled}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition',
              soundEnabled
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-800 bg-slate-900/40 text-slate-500 hover:text-slate-300'
            )}
          >
            {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
            Aviso 5 min
          </button>
        </div>

        <div className="p-5">
          {visibleSessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-500">
                <Users size={22} />
              </div>
              <p className="text-sm font-medium text-slate-300">Nenhuma sessão encontrada</p>
              <p className="max-w-sm text-xs leading-relaxed text-slate-500">
                Inicie uma sessão no formulário acima ou ajuste os filtros e a busca.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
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
