import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  CircleAlert,
  CircleCheck,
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
const AUDIO_PATH = './assets/sounds/warning-5min.wav'

const DURATION_PRESETS: ReadonlyArray<{ label: string; ms: number }> = [
  { label: '30m', ms: 30 * MINUTE_MS },
  { label: '1h', ms: 60 * MINUTE_MS },
  { label: '2h', ms: 120 * MINUTE_MS },
  { label: '3h', ms: 180 * MINUTE_MS },
  { label: 'Corujão (8h)', ms: 480 * MINUTE_MS }
]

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
  const [durationMs, setDurationMs] = useState(60 * MINUTE_MS)
  const [customMinutes, setCustomMinutes] = useState('')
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

    for (const session of sessions) {
      if (session.status !== 'active') continue
      const remaining = session.expectedEndAt - serverTime
      if (remaining > 0 && remaining <= WARN_WINDOW_MS && !warnedSessionsRef.current.has(session.id)) {
        warnedSessionsRef.current.add(session.id)
        if (!soundEnabled) continue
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
    }
  }, [sessions, serverTime, soundEnabled])

  function selectPreset(ms: number): void {
    setDurationMs(ms)
    setCustomMinutes('')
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
    if (!stationId) {
      setFormError('Selecione uma estação livre.')
      return
    }
    if (durationMs <= 0) {
      setFormError('Informe uma duração válida.')
      return
    }

    setFormBusy(true)
    setFormError(null)
    try {
      await window.gamerxp.createSession({
        customerName: name,
        stationId,
        durationMs,
        notes: notes.trim() ? notes.trim() : null
      })
      setCustomerName('')
      setStationId('')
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
              <label className="block">
                <span className="gx-section-title">Estação livre *</span>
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
              </label>
            </div>

            <div>
              <p className="gx-section-title mb-2">Duração</p>
              <div className="flex flex-wrap items-center gap-2">
                {DURATION_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => selectPreset(preset.ms)}
                    className={cn(
                      'rounded-md border px-3 py-1.5 text-xs font-medium transition',
                      durationMs === preset.ms && !customMinutes
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600'
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
                <label className="ml-auto flex items-center gap-2 text-xs text-slate-400">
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
              {visibleSessions.map((session) => (
                <SessionCard
                  key={session.id}
                  session={session}
                  station={stationMap.get(session.stationId)}
                  serverTime={serverTime}
                  onOpenIncident={setSelectedIncidentSession}
                  onDataChanged={onDataChanged}
                />
              ))}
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
