import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Activity,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock,
  Flag,
  Gamepad2,
  Glasses,
  HardDrive,
  History,
  Info,
  LayoutDashboard,
  Monitor,
  MonitorPlay,
  Radio,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Users,
  WifiOff,
  Zap,
  type LucideIcon
} from 'lucide-react'
import type { GamerXpApi } from '@shared/ipc'
import type {
  AppHealthInfo,
  ClientSession,
  DashboardTab,
  DisplayInfo,
  GameTemplateId,
  IncidentAction,
  IncidentLog,
  SessionStatus,
  Station,
  StationCategory
} from '@shared/types'
import { cn } from '../lib/cn'

/** API exposta pelo preload. Cast local evita depender do .d.ts da Fase F1.2. */
function getApi(): GamerXpApi | undefined {
  return (window as unknown as { gamerxp?: GamerXpApi }).gamerxp
}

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

const CATEGORY_META: Record<StationCategory, { label: string; icon: LucideIcon }> = {
  pc: { label: 'PC', icon: Monitor },
  console: { label: 'Console', icon: Gamepad2 },
  vr: { label: 'VR', icon: Glasses },
  kart_kard: { label: 'Kart / Kard', icon: Flag }
}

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

const SESSION_STATUS_META: Record<SessionStatus, { label: string; className: string }> = {
  active: { label: 'Ativa', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  paused_incident: { label: 'Em incidente', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  expired_unacked: { label: 'Alerta', className: 'border-rose-500/30 bg-rose-500/10 text-rose-300' },
  finished: { label: 'Encerrada', className: 'border-slate-700 bg-slate-800/60 text-slate-400' }
}

const INCIDENT_ACTION_LABEL: Record<IncidentAction, string> = {
  reset_initial_time: 'Repor tempo inicial',
  pause: 'Pausar sessão',
  resume: 'Retomar sessão',
  station_swap: 'Troca de estação',
  bonus_time: 'Bônus de tempo'
}

function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
}

function formatDateTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(ts))
}

function formatRemaining(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60000))
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`
}

interface DashboardData {
  health: AppHealthInfo | null
  sessions: ClientSession[]
  displays: DisplayInfo[]
  stations: Station[]
  incidents: IncidentLog[]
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
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    const api = getApi()

    if (!api) {
      setError('API local indisponível — abra o app pelo Electron para carregar os dados.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    Promise.allSettled([
      api.getHealth(),
      api.listSessions(true),
      api.listDisplays(),
      api.listStations(),
      api.listIncidents()
    ]).then(([healthRes, sessionsRes, displaysRes, stationsRes, incidentsRes]) => {
      if (cancelled) return

      if (healthRes.status === 'fulfilled') setHealth(healthRes.value)
      if (sessionsRes.status === 'fulfilled') setSessions(sessionsRes.value)
      if (displaysRes.status === 'fulfilled') setDisplays(displaysRes.value)
      if (stationsRes.status === 'fulfilled') setStations(stationsRes.value)
      if (incidentsRes.status === 'fulfilled') setIncidents(incidentsRes.value)

      const failed = [healthRes, sessionsRes, displaysRes, stationsRes, incidentsRes].some(
        (result) => result.status === 'rejected'
      )
      if (failed) setError('Alguns dados locais não puderam ser carregados. Use “Atualizar dados” para tentar de novo.')
      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [reloadToken])

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  return { health, sessions, displays, stations, incidents, error, loading, reload }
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

function SummaryCard({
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
    <div className="gx-card flex items-center gap-3">
      <div className={cn('flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800/70', tone)}>
        <Icon size={18} />
      </div>
      <div className="min-w-0">
        <p className={cn('text-2xl font-semibold leading-none tabular-nums', tone)}>{value}</p>
        <p className="mt-1 truncate text-xs text-slate-500">{label}</p>
      </div>
    </div>
  )
}

function StatusBarItem({
  icon: Icon,
  label,
  value,
  hint
}: {
  icon: LucideIcon
  label: string
  value: string
  hint?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5" title={hint}>
      <Icon size={13} className="shrink-0 text-slate-500" />
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className="truncate font-medium text-slate-300">{value}</span>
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

function TimePanel({ sessions, stations }: { sessions: ClientSession[]; stations: Station[] }) {
  const stationNames = useMemo(() => new Map(stations.map((station) => [station.id, station.name])), [stations])

  const summary = useMemo(() => {
    const ativas = sessions.filter((session) => session.status === 'active').length
    const alertas = sessions.filter((session) => session.status === 'expired_unacked').length
    const incidente = sessions.filter((session) => session.status === 'paused_incident').length
    const ocupadas = sessions.filter((session) => session.status !== 'finished').length
    return {
      ativas,
      alertas,
      incidente,
      livres: Math.max(0, stations.length - ocupadas)
    }
  }, [sessions, stations])

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Activity} label="Sessões ativas" value={summary.ativas} tone="text-emerald-300" />
        <SummaryCard icon={TriangleAlert} label="Alertas" value={summary.alertas} tone="text-rose-300" />
        <SummaryCard icon={CircleAlert} label="Em incidente" value={summary.incidente} tone="text-amber-300" />
        <SummaryCard icon={CircleCheck} label="Estações livres" value={summary.livres} tone="text-sky-300" />
      </div>

      <div className="gx-panel">
        <PanelHeader title="Sessões em andamento" subtitle="Dados reais do banco SQLite local">
          <span className="gx-badge">
            <Zap size={12} /> Controles completos na Fase 2
          </span>
        </PanelHeader>
        <div className="p-5">
          {sessions.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Nenhuma sessão registrada"
              message="As sessões aparecerão aqui assim que forem iniciadas na aba Estações. Os controles de tempo chegam na Fase 2."
            />
          ) : (
            <ul className="space-y-2">
              {sessions.map((session) => {
                const status = SESSION_STATUS_META[session.status]
                return (
                  <li
                    key={session.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3 transition hover:border-slate-700"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-300">
                      <Clock size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{session.customerName}</p>
                      <p className="truncate text-xs text-slate-500">
                        {stationNames.get(session.stationId) ?? session.stationId} · até{' '}
                        {formatTime(session.expectedEndAt)}
                        {session.status === 'active' && ` · ${formatRemaining(session.expectedEndAt - Date.now())} restantes`}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                        status.className
                      )}
                    >
                      {status.label}
                    </span>
                    <ChevronRight size={15} className="shrink-0 text-slate-600" />
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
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

function StationsPanel({ stations }: { stations: Station[] }) {
  const [filter, setFilter] = useState<StationCategory | 'all'>('all')

  const filtered = filter === 'all' ? stations : stations.filter((station) => station.category === filter)

  return (
    <section className="space-y-5">
      <div className="gx-panel">
        <PanelHeader title="Estações cadastradas" subtitle="Frota local de PCs, consoles, VR e kart/kard">
          <span className="gx-badge">
            <HardDrive size={12} /> {stations.length} {stations.length === 1 ? 'estação' : 'estações'}
          </span>
        </PanelHeader>
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap gap-2">
            {(['all', 'pc', 'console', 'vr', 'kart_kard'] as const).map((key) => {
              const meta = key === 'all' ? null : CATEGORY_META[key]
              const Icon = meta?.icon ?? LayoutDashboard
              const label = meta?.label ?? 'Todas'
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition',
                    filter === key
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-800 bg-slate-900/40 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  )}
                >
                  <Icon size={13} /> {label}
                </button>
              )
            })}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={Monitor}
              title={filter === 'all' ? 'Nenhuma estação cadastrada' : 'Nenhuma estação nesta categoria'}
              message="Cadastre as máquinas da LAN House na Fase 2 para acompanhar disponibilidade e iniciar sessões."
            />
          ) : (
            <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {filtered.map((station) => {
                const meta = CATEGORY_META[station.category]
                const Icon = meta.icon
                return (
                  <li
                    key={station.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3 transition hover:border-slate-700"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-800 text-emerald-300">
                      <Icon size={17} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{station.name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {meta.label} · desde {formatDateTime(station.createdAt)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                        station.active
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/60 text-slate-400'
                      )}
                    >
                      {station.active ? 'Ativa' : 'Inativa'}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

function HistoryPanel({ incidents }: { incidents: IncidentLog[] }) {
  return (
    <section className="space-y-5">
      <div className="gx-panel">
        <PanelHeader title="Histórico de incidentes" subtitle="Registro local de ações sobre sessões">
          <span className="gx-badge">
            <Info size={12} /> {incidents.length} {incidents.length === 1 ? 'registro' : 'registros'}
          </span>
        </PanelHeader>
        <div className="p-5">
          {incidents.length === 0 ? (
            <EmptyState
              icon={History}
              title="Nenhum incidente registrado"
              message="Ações como pausar, trocar máquina ou repor tempo aparecerão aqui. O registro completo chega na Fase 2."
            />
          ) : (
            <ul className="space-y-2">
              {incidents.map((incident) => (
                <li
                  key={incident.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-amber-500/10 text-amber-300">
                    <TriangleAlert size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{INCIDENT_ACTION_LABEL[incident.action]}</p>
                    <p className="truncate text-xs text-slate-500">
                      {incident.reason} · sessão {incident.sessionId.slice(0, 8)}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-500">{formatDateTime(incident.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<DashboardTab>('time')
  const { health, sessions, displays, stations, incidents, error, loading, reload } = useDashboardData()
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
          {activeTab === 'time' && <TimePanel sessions={sessions} stations={stations} />}
          {activeTab === 'corujao' && <CorujaoPanel displays={displays} />}
          {activeTab === 'stations' && <StationsPanel stations={stations} />}
          {activeTab === 'history' && <HistoryPanel incidents={incidents} />}
        </main>

        <footer className="flex h-10 shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-800 bg-slate-950/80 px-6 text-[11px]">
          <StatusBarItem
            icon={health ? ShieldCheck : CircleAlert}
            label="SQLite local"
            value={health ? 'Conectado' : 'Indisponível'}
            hint={health?.dbPath}
          />
          <StatusBarItem icon={Monitor} label="Estações" value={health ? String(health.stationsCount) : '—'} />
          <StatusBarItem
            icon={Activity}
            label="Sessões ativas"
            value={health ? String(health.activeSessionsCount) : '—'}
          />
          <StatusBarItem icon={MonitorPlay} label="Monitores" value={health ? String(health.displaysCount) : '—'} />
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
