import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  CalendarClock,
  CircleAlert,
  Clock,
  Crown,
  History,
  Monitor,
  MonitorPlay,
  ShieldCheck,
  TriangleAlert,
  Wifi,
  WifiOff,
  type LucideIcon
} from 'lucide-react'
import type {
  AlertQueueItem,
  AppHealthInfo,
  ClientSession,
  DashboardTab,
  DisplayInfo,
  IncidentLog,
  Station,
  SubscriberWithTodayUsage
} from '@shared/types'
import type { BookingAlertItem, PlaceServerStatus } from '@shared/place'
import { cn } from '../lib/cn'
import TimeTab from '../components/time/TimeTab'
import BookingsTab from '../components/bookings/BookingsTab'
import SubscribersTab from '../components/subscribers/SubscribersTab'
import CorujaoTab from '../components/hud/CorujaoTab'
import StationsTab from '../components/stations/StationsTab'
import HistoryTab from '../components/history/HistoryTab'
import PlaceServerModal from '../components/place/PlaceServerModal'

const TABS: ReadonlyArray<{
  id: DashboardTab
  label: string
  caption: string
  icon: LucideIcon
}> = [
  { id: 'time', label: 'Gestão de Tempo', caption: 'Sessões ativas e cronômetros', icon: Clock },
  { id: 'corujao', label: 'Corujão HUD', caption: 'Monitores e templates de transmissão', icon: MonitorPlay },
  { id: 'stations', label: 'Estações', caption: 'Máquinas da LAN House', icon: Monitor },
  { id: 'bookings', label: 'Agendamentos', caption: 'Reservas de estações e pools por categoria', icon: CalendarClock },
  { id: 'subscribers', label: 'Assinantes', caption: 'Planos recorrentes e tempo diário', icon: Crown },
  { id: 'history', label: 'Histórico / Incidentes', caption: 'Ocorrências registradas', icon: History }
]

interface DashboardData {
  health: AppHealthInfo | null
  sessions: ClientSession[]
  displays: DisplayInfo[]
  stations: Station[]
  incidents: IncidentLog[]
  alerts: AlertQueueItem[]
  bookingAlerts: BookingAlertItem[]
  subscribers: SubscriberWithTodayUsage[]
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
  const [bookingAlerts, setBookingAlerts] = useState<BookingAlertItem[]>([])
  const [subscribers, setSubscribers] = useState<SubscriberWithTodayUsage[]>([])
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
      window.gamerxp.listBookingAlerts(),
      window.gamerxp.listDisplays(),
      window.gamerxp.listStations(),
      window.gamerxp.listIncidents(),
      window.gamerxp.listSubscribers()
    ]).then(
      ([
        healthRes,
        sessionsRes,
        alertsRes,
        bookingAlertsRes,
        displaysRes,
        stationsRes,
        incidentsRes,
        subscribersRes
      ]) => {
        if (cancelled) return

        if (healthRes.status === 'fulfilled') setHealth(healthRes.value)
        if (sessionsRes.status === 'fulfilled') setSessions(sessionsRes.value)
        if (alertsRes.status === 'fulfilled') setAlerts(alertsRes.value)
        if (bookingAlertsRes.status === 'fulfilled') setBookingAlerts(bookingAlertsRes.value)
        if (displaysRes.status === 'fulfilled') setDisplays(displaysRes.value)
        if (stationsRes.status === 'fulfilled') setStations(stationsRes.value)
        if (incidentsRes.status === 'fulfilled') setIncidents(incidentsRes.value)
        if (subscribersRes.status === 'fulfilled') setSubscribers(subscribersRes.value)

        const failed = [
          healthRes,
          sessionsRes,
          alertsRes,
          bookingAlertsRes,
          displaysRes,
          stationsRes,
          incidentsRes,
          subscribersRes
        ].some((result) => result.status === 'rejected')
        if (failed) {
          setError('Alguns dados locais não puderam ser carregados. Use “Atualizar dados” para tentar de novo.')
        }
        setLoading(false)
      }
    )

    return () => {
      cancelled = true
    }
  }, [reloadToken])

  useEffect(() => {
    if (!window.gamerxp) return
    const api = window.gamerxp

    const unsubscribeSessions = api.onSessionsTick((payload) => {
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

    const unsubscribeAlerts = api.onAlertsUpdate((nextAlerts) => setAlerts(nextAlerts))
    const unsubscribeBookingAlerts = api.onBookingAlertsUpdate((nextAlerts) => setBookingAlerts(nextAlerts))
    const unsubscribeBookings = api.onBookingsUpdate(() => reload())
    const unsubscribeSubscribers = api.onSubscribersUpdate((nextSubscribers) =>
      setSubscribers(nextSubscribers)
    )

    const unsubDisplays =
      typeof api.onDisplaysUpdate === 'function'
        ? api.onDisplaysUpdate((nextDisplays) => {
            setDisplays(nextDisplays)
          })
        : undefined

    return () => {
      unsubscribeSessions()
      unsubscribeAlerts()
      unsubscribeBookingAlerts()
      unsubscribeBookings()
      unsubscribeSubscribers()
      unsubDisplays?.()
    }
  }, [reload])

  return {
    health,
    sessions,
    displays,
    stations,
    incidents,
    alerts,
    bookingAlerts,
    subscribers,
    serverTime,
    error,
    loading,
    reload
  }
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

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<DashboardTab>('time')
  const [placeStatus, setPlaceStatus] = useState<PlaceServerStatus | null>(null)
  const [placeModalOpen, setPlaceModalOpen] = useState(false)
  const {
    health,
    sessions,
    displays,
    stations,
    incidents,
    alerts,
    bookingAlerts,
    subscribers,
    serverTime,
    error,
    loading,
    reload
  } = useDashboardData()

  // Status do servidor Multi-Place: leitura inicial + push do main (sem polling).
  useEffect(() => {
    if (!window.gamerxp) return
    const api = window.gamerxp
    let cancelled = false

    api
      .getPlaceServerStatus()
      .then((status) => {
        if (!cancelled) setPlaceStatus(status)
      })
      .catch(() => {
        // Card permanece no estado "parado" se o status não puder ser lido.
      })

    const unsubscribe = api.onPlaceServerStatus((status) => setPlaceStatus(status))
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const placeRunning = placeStatus?.running ?? false
  const activeMeta = TABS.find((tab) => tab.id === activeTab) ?? TABS[0]
  const subscribersPlayingNow = subscribers.filter((item) => item.isEnabledNow).length
  const subscribersActive = subscribers.filter(
    (item) =>
      item.subscriber.status === 'active' &&
      (item.subscriber.validUntil === null || item.subscriber.validUntil >= serverTime)
  ).length

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900/60">
        <div className="flex h-20 shrink-0 items-center gap-3 border-b border-slate-800 px-5">
          <img src="./assets/brand/gamerxp-logo.png" alt="GamerXP" className="h-9 w-9 shrink-0 rounded-lg object-contain ring-1 ring-slate-700/80" />
          <div className="min-w-0">
            <p className="text-base font-bold tracking-tight">
              Gamer<span className="text-emerald-400">XP</span>
            </p>
            <p className="truncate text-[10px] uppercase tracking-widest text-slate-500">E-SPORTS ARENA</p>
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
                {tab.id === 'bookings' && bookingAlerts.length > 0 && (
                  <span
                    title="Reservas aguardando decisão"
                    className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-slate-950"
                  >
                    {bookingAlerts.length}
                  </span>
                )}
                {tab.id === 'subscribers' &&
                  (subscribersPlayingNow > 0 || subscribersActive > 0) && (
                    <span
                      title={
                        subscribersPlayingNow > 0
                          ? `${subscribersPlayingNow} assinantes jogando agora · ${subscribersActive} ativos`
                          : `${subscribersActive} assinantes ativos`
                      }
                      className={cn(
                        'inline-flex h-5 min-w-5 shrink-0 items-center gap-1 rounded-full border px-1.5 text-[10px] font-semibold tabular-nums',
                        subscribersPlayingNow > 0
                          ? 'border-violet-400/40 bg-violet-500/20 text-violet-200'
                          : 'border-slate-700 bg-slate-800/80 text-slate-400'
                      )}
                    >
                      {subscribersPlayingNow > 0 && <Crown size={10} />}
                      {subscribersPlayingNow > 0 ? subscribersPlayingNow : subscribersActive}
                    </span>
                  )}
                {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />}
              </button>
            )
          })}
        </nav>

        <div className="shrink-0 border-t border-slate-800 p-4">
          <button
            type="button"
            onClick={() => setPlaceModalOpen(true)}
            title="Configurar servidor Multi-Place e pareamento de dispositivos"
            className={cn(
              'flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left transition',
              placeRunning
                ? 'border-emerald-500/40 bg-emerald-500/10 hover:border-emerald-400/60'
                : 'border-slate-700/70 bg-slate-800/40 hover:border-slate-600'
            )}
          >
            {placeRunning ? (
              <Wifi size={14} className="shrink-0 text-emerald-400" />
            ) : (
              <WifiOff size={14} className="shrink-0 text-slate-400" />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  'truncate text-[11px] font-semibold',
                  placeRunning ? 'text-emerald-300' : 'text-slate-300'
                )}
              >
                {placeRunning ? `Servidor ativo · :${placeStatus?.port}` : 'Servidor parado'}
              </p>
              <p className="truncate text-[10px] text-slate-500">
                {placeRunning
                  ? `${placeStatus?.clientsCount ?? 0} cliente(s) SSE conectado(s)`
                  : 'Clique para configurar'}
              </p>
            </div>
            {placeRunning && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
            )}
          </button>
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
          {activeTab === 'corujao' && <CorujaoTab displays={displays} onRefreshDisplays={reload} />}
          {activeTab === 'stations' && (
            <StationsTab stations={stations} sessions={sessions} onDataChanged={reload} />
          )}
          {activeTab === 'bookings' && <BookingsTab onDataChanged={reload} />}
          {activeTab === 'subscribers' && <SubscribersTab onDataChanged={reload} />}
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
          <StatusBarItem
            icon={CalendarClock}
            label="Reservas pendentes"
            value={String(bookingAlerts.length)}
            valueClassName={bookingAlerts.length > 0 ? 'text-amber-300 font-semibold' : 'text-slate-300'}
          />
          <StatusBarItem
            icon={Crown}
            label="Assinantes"
            value={`${subscribersPlayingNow}/${subscribersActive}`}
            hint="Jogando agora / ativos"
            valueClassName={subscribersPlayingNow > 0 ? 'text-violet-300 font-semibold' : 'text-slate-300'}
          />
          <StatusBarItem icon={Monitor} label="Estações" value={String(stations.length)} />
          <StatusBarItem icon={MonitorPlay} label="Monitores" value={String(displays.length)} />
          <div className="ml-auto flex items-center gap-3 text-slate-500">
            <WifiOff size={12} className="text-slate-500" />
            <span>App v{health?.appVersion ?? '—'}</span>
            <span>Electron v{health?.electronVersion ?? '—'}</span>
          </div>
        </footer>
      </div>

      {placeModalOpen && <PlaceServerModal onClose={() => setPlaceModalOpen(false)} />}
    </div>
  )
}
