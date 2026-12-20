import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  CircleAlert,
  CircleCheck,
  Clock,
  History,
  Monitor,
  MonitorPlay,
  Radio,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  WifiOff,
  Zap,
  type LucideIcon
} from 'lucide-react'
import type {
  AlertQueueItem,
  AppHealthInfo,
  ClientSession,
  DashboardTab,
  DisplayInfo,
  GameTemplateId,
  IncidentLog,
  Station
} from '@shared/types'
import { cn } from '../lib/cn'
import TimeTab from '../components/time/TimeTab'
import StationsTab from '../components/stations/StationsTab'
import HistoryTab from '../components/history/HistoryTab'

const TABS: ReadonlyArray<{
  id: DashboardTab
  label: string
  caption: string
  icon: LucideIcon
}> = [
  { id: 'time', label: 'Gestão de Tempo', caption: 'Sessões ativas e cronômetros', icon: Clock },
  { id: 'corujao', label: 'Corujão (HUD)', caption: 'Monitores e templates de transmissão', icon: MonitorPlay },
  { id: 'stations', label: 'Estações', caption: 'Máquinas da LAN House', icon: Monitor },
  { id: 'history', label: 'Histórico / Incidentes', caption: 'Ocorrências registradas', icon: History }
]

const TEMPLATES: ReadonlyArray<{ id: GameTemplateId; name: string; icon: string }> = [
  { id: 'valorant', name: 'Valorant', icon: './assets/games/valorant/logo.svg' },
  { id: 'cs2', name: 'CS2', icon: './assets/games/cs2/logo.svg' },
  { id: 'lol', name: 'League of Legends', icon: './assets/games/lol/logo.svg' },
  { id: 'rocket-league', name: 'Rocket League', icon: './assets/games/rocket-league/logo.svg' },
  { id: 'r6', name: 'Rainbow Six', icon: './assets/games/r6/logo.svg' },
  { id: 'eafc', name: 'EA FC', icon: './assets/games/eafc/logo.svg' },
  { id: 'fighting', name: 'Jogos de Luta', icon: './assets/games/fighting/logo.svg' },
  { id: 'generic', name: 'Genérico', icon: './assets/games/generic/trophy.svg' }
]

interface DashboardData {
  health: AppHealthInfo | null
  sessions: ClientSession[]
  displays: DisplayInfo[]
  stations: Station[]
  incidents: IncidentLog[]
  alerts: AlertQueueItem[]
  serverTime: number
  error: string | null
  loading: boolean
  reload: () => void
}

function useDashboardData(): DashboardData {
  const [health, setHealth] = useState<AppHealthInfo | null>(null)
  const [sessions, setSessions] = useState<ClientSession[]>([])
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  const [stations, setStations] = useState<Station[]>([])
  const [incidents, setIncidents] = useState<IncidentLog[]>([])
  const [alerts, setAlerts] = useState<AlertQueueItem[]>([])
  const [serverTime, setServerTime] = useState<number>(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  // Espelhos em ref evitam re-assinar os eventos a cada mudança de estado.
  const sessionsRef = useRef<ClientSession[]>([])
  const reloadGuardRef = useRef(false)

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  useEffect(() => {
    sessionsRef.current = sessions
  }, [sessions])

  useEffect(() => {
    if (!window.gamerxp) {
      setError('API local indisponível — abra o app pelo Electron para carregar os dados.')
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)

    Promise.allSettled([
      window.gamerxp.getHealth(),
      window.gamerxp.listSessions(true),
      window.gamerxp.listAlerts(),
      window.gamerxp.listDisplays(),
      window.gamerxp.listStations(),
      window.gamerxp.listIncidents()
    ]).then(([healthRes, sessionsRes, alertsRes, displaysRes, stationsRes, incidentsRes]) => {
      if (cancelled) return

      if (healthRes.status === 'fulfilled') setHealth(healthRes.value)
      if (sessionsRes.status === 'fulfilled') setSessions(sessionsRes.value)
      if (alertsRes.status === 'fulfilled') setAlerts(alertsRes.value)
      if (displaysRes.status === 'fulfilled') setDisplays(displaysRes.value)
      if (stationsRes.status === 'fulfilled') setStations(stationsRes.value)
      if (incidentsRes.status === 'fulfilled') setIncidents(incidentsRes.value)

      const failed = [healthRes, sessionsRes, alertsRes, displaysRes, stationsRes, incidentsRes].some(
        (result) => result.status === 'rejected'
      )
      if (failed) setError('Alguns dados locais não puderam ser carregados. Use “Atualizar dados” para tentar de novo.')
      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [reloadToken])

  useEffect(() => {
    if (!window.gamerxp) return

    const unsubscribeSessions = window.gamerxp.onSessionsTick((payload) => {
      setServerTime(payload.serverTime)

      const previous = sessionsRef.current
      const finished = previous.filter((session) => session.status === 'finished')
      const incoming = payload.sessions.filter((session) => session.status !== 'finished')
      const incomingIds = new Set(incoming.map((session) => session.id))
      const disappeared = previous.some(
        (session) => session.status !== 'finished' && !incomingIds.has(session.id)
      )

      const merged = [...finished, ...incoming]
      sessionsRef.current = merged
      setSessions(merged)

      // Uma sessão não-encerrada sumiu (foi encerrada): recarrega finished + incidentes.
      // A guarda evita loops enquanto o reload ainda não atualizou o estado.
      if (disappeared) {
        if (!reloadGuardRef.current) {
          reloadGuardRef.current = true
          reload()
        }
      } else {
        reloadGuardRef.current = false
      }
    })

    const unsubscribeAlerts = window.gamerxp.onAlertsUpdate((nextAlerts) => setAlerts(nextAlerts))

    return () => {
      unsubscribeSessions()
      unsubscribeAlerts()
    }
  }, [reload])

  return { health, sessions, displays, stations, incidents, alerts, serverTime, error, loading, reload }
}

function EmptyState({
  icon: Icon,
  title,
  message
}: {
  icon: LucideIcon
  title: string
  message: string
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-500">
        <Icon size={22} />
      </div>
      <p className="text-sm font-medium text-slate-300">{title}</p>
      <p className="max-w-sm text-xs leading-relaxed text-slate-500">{message}</p>
    </div>
  )
}

function StatusBarItem({
  icon: Icon,
  label,
  value,
  hint,
  valueClassName
}: {
  icon: LucideIcon
  label: string
  value: string
  hint?: string
  valueClassName?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5" title={hint}>
      <Icon size={13} className="shrink-0 text-slate-500" />
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className={cn('truncate font-medium', valueClassName ?? 'text-slate-300')}>{value}</span>
    </div>
  )
}

function PanelHeader({
  title,
  subtitle,
  children
}: {
  title: string
  subtitle: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      {children}
    </div>
  )
}

function CorujaoPanel({ displays }: { displays: DisplayInfo[] }) {
  return (
    <section className="space-y-5">
      <div className="gx-panel">
        <PanelHeader title="Monitores detectados" subtitle="Saídas disponíveis para o HUD de transmissão">
          <span className="gx-badge">
            <Radio size={12} /> {displays.length} {displays.length === 1 ? 'monitor' : 'monitores'}
          </span>
        </PanelHeader>
        <div className="p-5">
          {displays.length === 0 ? (
            <EmptyState
              icon={MonitorPlay}
              title="Nenhum monitor detectado"
              message="Conecte uma segunda tela ou verifique as configurações do Windows para usar o HUD no Corujão."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {displays.map((display) => (
                <div
                  key={display.id}
                  className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3"
                >
                  <MonitorPlay size={18} className="shrink-0 text-sky-300" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{display.label}</p>
                    <p className="text-xs text-slate-500">
                      {display.bounds.width}×{display.bounds.height} · ID {display.id}
                    </p>
                  </div>
                  {display.isPrimary && (
                    <span className="gx-badge shrink-0">
                      <CircleCheck size={12} /> Principal
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="gx-panel">
        <PanelHeader title="Templates de transmissão" subtitle="Logos locais prontos para o HUD esports">
          <span className="gx-badge">
            <Sparkles size={12} /> Pronto para Fase 3/4
          </span>
        </PanelHeader>
        <div className="p-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {TEMPLATES.map((template) => (
              <div
                key={template.id}
                className="flex flex-col items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4 text-center transition hover:border-emerald-500/30"
              >
                <div className="flex h-14 w-full items-center justify-center rounded-md bg-slate-950/60">
                  <img
                    src={template.icon}
                    alt={`Logo ${template.name}`}
                    className="h-10 w-20 object-contain"
                  />
                </div>
                <div>
                  <p className="truncate text-xs font-medium">{template.name}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{template.id}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<DashboardTab>('time')
  const { health, sessions, displays, stations, incidents, alerts, serverTime, error, loading, reload } =
    useDashboardData()
  const activeMeta = TABS.find((tab) => tab.id === activeTab) ?? TABS[0]

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900/60">
        <div className="flex h-20 shrink-0 items-center gap-3 border-b border-slate-800 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-slate-950">
            <Zap size={20} fill="currentColor" />
          </div>
          <div className="min-w-0">
            <p className="text-base font-bold tracking-tight">
              Gamer<span className="text-emerald-400">XP</span>
            </p>
            <p className="truncate text-[10px] uppercase tracking-widest text-slate-500">LAN House & Corujão</p>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
          <p className="gx-section-title px-3 pb-2 pt-1">Navegação</p>
          {TABS.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition',
                  active
                    ? 'bg-emerald-500/10 text-emerald-300 ring-1 ring-inset ring-emerald-500/20'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                )}
              >
                <Icon size={17} className={active ? 'text-emerald-400' : 'text-slate-500 group-hover:text-slate-300'} />
                <span className="flex-1 truncate">{tab.label}</span>
                {tab.id === 'time' && alerts.length > 0 && (
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                    {alerts.length}
                  </span>
                )}
                {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />}
              </button>
            )
          })}
        </nav>

        <div className="shrink-0 border-t border-slate-800 p-4">
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
            <WifiOff size={14} className="shrink-0 text-emerald-400" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-emerald-300">100% Local • Offline</p>
              <p className="text-[10px] text-slate-500">Sem conexão externa</p>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-20 shrink-0 items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/60 px-6">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold tracking-tight">{activeMeta.label}</h1>
            <p className="truncate text-xs text-slate-500">{activeMeta.caption}</p>
          </div>
          <button
            type="button"
            onClick={reload}
            className="gx-badge shrink-0 transition hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <Activity size={12} /> {loading ? 'Carregando dados...' : 'Atualizar dados'}
          </button>
        </header>

        {error && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-amber-500/20 bg-amber-500/5 px-6 py-2 text-xs text-amber-200/80">
            <CircleAlert size={13} className="shrink-0" />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={reload}
              className="shrink-0 underline underline-offset-2 transition hover:text-amber-100"
            >
              Tentar novamente
            </button>
          </div>
        )}

        <main className="min-h-0 flex-1 overflow-y-auto p-6">
          {activeTab === 'time' && (
            <TimeTab
              sessions={sessions}
              stations={stations}
              serverTime={serverTime}
              onDataChanged={reload}
            />
          )}
          {activeTab === 'corujao' && <CorujaoPanel displays={displays} />}
          {activeTab === 'stations' && (
            <StationsTab stations={stations} sessions={sessions} onDataChanged={reload} />
          )}
          {activeTab === 'history' && (
            <HistoryTab incidents={incidents} sessions={sessions} stations={stations} />
          )}
        </main>

        <footer className="flex h-10 shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-800 bg-slate-950/80 px-6 text-[11px]">
          <StatusBarItem
            icon={health ? ShieldCheck : CircleAlert}
            label="SQLite local"
            value={health ? 'Conectado' : 'Indisponível'}
            hint={health?.dbPath}
          />
          <StatusBarItem
            icon={Activity}
            label="Sessões ativas"
            value={String(sessions.filter((session) => session.status === 'active').length)}
          />
          <StatusBarItem
            icon={TriangleAlert}
            label="Alertas"
            value={String(alerts.length)}
            valueClassName={alerts.length > 0 ? 'text-rose-300 font-semibold' : 'text-slate-300'}
          />
          <StatusBarItem icon={Monitor} label="Estações" value={String(stations.length)} />
          <StatusBarItem icon={MonitorPlay} label="Monitores" value={String(displays.length)} />
          <div className="ml-auto flex items-center gap-3 text-slate-500">
            <WifiOff size={12} className="text-emerald-400" />
            <span>App v{health?.appVersion ?? '—'}</span>
            <span>Electron v{health?.electronVersion ?? '—'}</span>
          </div>
        </footer>
      </div>
    </div>
  )
}
