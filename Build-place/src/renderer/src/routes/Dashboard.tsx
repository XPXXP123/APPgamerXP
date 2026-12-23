import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  CalendarClock,
  CircleAlert,
  Clock,
  Crown,
  History,
  Monitor,
  MonitorPlay,
  RefreshCw,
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
import { usePanelLight } from '../lib/motion'
import TimeTab from '../components/time/TimeTab'
import BookingsTab from '../components/bookings/BookingsTab'
import SubscribersTab from '../components/subscribers/SubscribersTab'
import CorujaoTab from '../components/hud/CorujaoTab'
import StationsTab from '../components/stations/StationsTab'
import HistoryTab from '../components/history/HistoryTab'
import PlaceServerModal from '../components/place/PlaceServerModal'
import BrandIntro from '../components/brand/BrandIntro'
import LiveMark from '../components/brand/LiveMark'
import ArenaStrip from '../components/shell/ArenaStrip'
import ShellMetric from '../components/shell/ShellMetric'
import ShellNav, { ShellNavCount, ShellNavItem } from '../components/shell/ShellNav'

const TABS: ReadonlyArray<{
  id: DashboardTab
  label: string
  short: string
  caption: string
  icon: LucideIcon
}> = [
  { id: 'time', label: 'Gestão de Tempo', short: 'Tempo', caption: 'Sessões ativas e cronômetros', icon: Clock },
  { id: 'corujao', label: 'Corujão HUD', short: 'Corujão', caption: 'Monitores e templates de transmissão', icon: MonitorPlay },
  { id: 'stations', label: 'Estações', short: 'Estações', caption: 'Máquinas da LAN House', icon: Monitor },
  { id: 'bookings', label: 'Agendamentos', short: 'Reservas', caption: 'Reservas de estações e pools por categoria', icon: CalendarClock },
  { id: 'subscribers', label: 'Assinantes', short: 'Assinantes', caption: 'Planos recorrentes e tempo diário', icon: Crown },
  { id: 'history', label: 'Histórico / Incidentes', short: 'Histórico', caption: 'Ocorrências registradas', icon: History }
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

function StatusBarItem({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-ink-400" title={hint}>
      {label} <span className="font-medium text-ink-200">{value}</span>
    </p>
  )
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<DashboardTab>('time')
  const [placeStatus, setPlaceStatus] = useState<PlaceServerStatus | null>(null)
  const [placeModalOpen, setPlaceModalOpen] = useState(false)
  const [introVisible, setIntroVisible] = useState(true)
  const handleIntroDone = useCallback(() => setIntroVisible(false), [])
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

  const activeSessions = sessions.filter((session) => session.status === 'active').length

  // Só apresentação: ligação entre placas do salão e linhas da lista, e sentido da troca de aba.
  const rootRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  usePanelLight(rootRef)
  const [linkedKey, setLinkedKey] = useState('')
  const linkedStations = linkedKey === '' ? [] : linkedKey.split(' ')
  const [locate, setLocate] = useState<{ stationId: string } | null>(null)
  const [tabDirection, setTabDirection] = useState(1)
  const floorSignal = [
    ...sessions.filter((session) => session.status !== 'finished').map((session) => session.id).sort(),
    alerts.length
  ].join('|')

  const openTab = (tab: DashboardTab): void => {
    const position = (id: DashboardTab): number => TABS.findIndex((item) => item.id === id)
    if (tab !== activeTab) {
      setTabDirection(position(tab) > position(activeTab) ? 1 : -1)
      mainRef.current?.scrollTo({ top: 0 })
    }
    setLocate(null)
    setActiveTab(tab)
  }
  const locateStation = (stationId: string): void => {
    openTab('time')
    setLocate({ stationId })
  }

  useEffect(() => {
    const ids = linkedKey.split(' ')
    mainRef.current?.querySelectorAll<HTMLElement>('[data-stations]').forEach((row) => {
      const linked = (row.dataset.stations ?? '').split(' ').some((id) => id !== '' && ids.includes(id))
      row.toggleAttribute('data-linked', linked)
    })
  }, [linkedKey])

  return (
    <div ref={rootRef} className="gx-ui flex h-dvh w-screen flex-col overflow-hidden min-[700px]:flex-row">
      <ShellNav
        activeKey={activeTab}
        signal={floorSignal}
        markHidden={introVisible}
        footer={
          <button
            type="button"
            onClick={() => setPlaceModalOpen(true)}
            title="Configurar servidor Multi-Place e pareamento de dispositivos"
            className="flex min-h-12 w-full min-w-11 items-center justify-center gap-1 rounded-control py-1.5 text-left transition-colors duration-150 ease-gx hover:bg-ink-800 min-[700px]:flex-col min-[1280px]:flex-row min-[1280px]:justify-start min-[1280px]:gap-3 min-[1280px]:px-3"
          >
            {placeRunning ? (
              <Wifi size={18} aria-hidden="true" className="shrink-0 text-brand-300" />
            ) : (
              <WifiOff size={18} aria-hidden="true" className="shrink-0 text-ink-400" />
            )}
            <span aria-hidden="true" className="text-xs text-ink-300 max-[699px]:hidden min-[1280px]:hidden">
              Servidor
            </span>
            <span className="sr-only min-w-0 min-[1280px]:not-sr-only min-[1280px]:flex-1">
              <span className="block truncate text-sm font-medium text-ink-100">
                {placeRunning ? `Servidor ativo · :${placeStatus?.port}` : 'Servidor parado'}
              </span>
              <span className="block truncate text-xs text-ink-400">
                {placeRunning
                  ? `${placeStatus?.clientsCount ?? 0} cliente(s) SSE conectado(s)`
                  : 'Clique para configurar'}
              </span>
            </span>
          </button>
        }
      >
        {TABS.map((tab) => (
          <ShellNavItem
            key={tab.id}
            icon={tab.icon}
            label={tab.label}
            shortLabel={tab.short}
            active={activeTab === tab.id}
            onSelect={() => openTab(tab.id)}
          >
            {tab.id === 'time' && alerts.length > 0 && (
              <ShellNavCount key={alerts.length} className="bg-rose-500 text-ink-950">{alerts.length}</ShellNavCount>
            )}
            {tab.id === 'bookings' && bookingAlerts.length > 0 && (
              <ShellNavCount title="Reservas aguardando decisão" className="bg-amber-400 text-ink-950">
                {bookingAlerts.length}
              </ShellNavCount>
            )}
            {tab.id === 'subscribers' && (subscribersPlayingNow > 0 || subscribersActive > 0) && (
              <ShellNavCount
                title={
                  subscribersPlayingNow > 0
                    ? `${subscribersPlayingNow} assinantes jogando agora · ${subscribersActive} ativos`
                    : `${subscribersActive} assinantes ativos`
                }
                className={
                  subscribersPlayingNow > 0 ? 'bg-royal-800 text-royal-100' : 'bg-ink-800 text-ink-300'
                }
              >
                {subscribersPlayingNow > 0 && <Crown size={12} aria-hidden="true" className="max-[1279px]:hidden" />}
                {subscribersPlayingNow > 0 ? subscribersPlayingNow : subscribersActive}
              </ShellNavCount>
            )}
          </ShellNavItem>
        ))}
      </ShellNav>

      <div inert={introVisible} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header
          data-intro-reveal="header"
          className="flex min-h-22 shrink-0 flex-wrap items-center gap-x-4 gap-y-3 border-b border-ink-800 px-4 py-3 min-[1000px]:h-22 min-[1000px]:flex-nowrap min-[1000px]:py-0 min-[1280px]:gap-x-6 min-[1280px]:px-6"
        >
          <LiveMark
            title="GamerXP E-Sports Arena"
            signal={floorSignal}
            hidden={introVisible}
            className="w-12 shrink-0 min-[700px]:hidden"
          />
          <div key={activeTab} className="gx-drop min-w-0 flex-1 min-[1000px]:min-w-60">
            <h1 className="gx-title truncate text-2xl" title={activeMeta.caption}>
              <span className="max-[419px]:hidden">{activeMeta.label}</span>
              <span className="min-[420px]:hidden">{activeMeta.id === 'history' ? activeMeta.short : activeMeta.label}</span>
            </h1>
            <dl aria-label="Resumo da operação" className="mt-1 flex flex-wrap gap-x-3.5">
              <ShellMetric
                label={activeSessions === 1 ? 'sessão ativa' : 'sessões ativas'}
                value={String(activeSessions)}
                highlight={activeSessions > 0}
              />
              <ShellMetric
                label={alerts.length === 1 ? 'alerta' : 'alertas'}
                value={String(alerts.length)}
                highlight={alerts.length > 0}
                highlightClassName="text-rose-300"
              />
              <ShellMetric
                label={bookingAlerts.length === 1 ? 'reserva pendente' : 'reservas pendentes'}
                value={String(bookingAlerts.length)}
                highlight={bookingAlerts.length > 0}
                highlightClassName="text-amber-300"
              />
              <ShellMetric
                label="assinantes"
                value={`${subscribersPlayingNow}/${subscribersActive}`}
                hint="Jogando agora / ativos"
                highlight={subscribersPlayingNow > 0}
                highlightClassName="text-royal-300"
              />
            </dl>
          </div>

          <ArenaStrip
            stations={stations}
            sessions={sessions}
            now={serverTime}
            live={!introVisible}
            linkedStations={linkedStations}
            onLink={(stationId) => setLinkedKey(stationId ?? '')}
            onLocate={locateStation}
          />

          <button
            type="button"
            onClick={reload}
            title={loading ? 'Carregando dados...' : 'Atualizar dados'}
            className="gx-btn min-w-9 shrink-0 px-2.5"
          >
            <RefreshCw size={16} aria-hidden="true" className={loading ? 'animate-spin' : undefined} />
            <span className="sr-only">{loading ? 'Carregando dados...' : 'Atualizar dados'}</span>
          </button>
        </header>

        {error && (
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-6 text-sm text-amber-100">
            <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-amber-300" />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={reload}
              className="min-h-9 shrink-0 px-2 font-semibold underline underline-offset-2 transition-colors hover:text-amber-50"
            >
              Tentar novamente
            </button>
          </div>
        )}

        <main
          ref={mainRef}
          data-intro-reveal="main"
          onPointerOver={(event) => {
            const row = (event.target as HTMLElement).closest<HTMLElement>('[data-stations]')
            setLinkedKey(row?.dataset.stations ?? '')
          }}
          onPointerLeave={() => setLinkedKey('')}
          className="min-h-0 flex-1 overflow-y-auto p-3 min-[700px]:p-4 min-[1280px]:p-6"
        >
          <div key={activeTab} className="gx-tab-in" style={{ '--tab-dir': tabDirection } as CSSProperties}>
          {activeTab === 'time' && (
            <TimeTab
              sessions={sessions}
              stations={stations}
              serverTime={serverTime}
              locate={locate}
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
          </div>
        </main>

        <footer className="flex h-8 shrink-0 items-center gap-x-6 overflow-hidden border-t border-ink-800 px-4 text-xs max-[699px]:hidden min-[1280px]:px-6">
          <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-ink-400" title={health?.dbPath}>
            <span
              aria-hidden="true"
              className={cn('h-1.5 w-1.5 shrink-0 rounded-full', health ? 'bg-brand-400' : 'bg-rose-400')}
            />
            SQLite local{' '}
            <span className={cn('font-medium', health ? 'text-ink-200' : 'text-rose-300')}>
              {health ? 'Conectado' : 'Indisponível'}
            </span>
          </p>
          <StatusBarItem label="Estações" value={String(stations.length)} />
          <StatusBarItem label="Monitores" value={String(displays.length)} />
          <p className="ml-auto whitespace-nowrap text-ink-400">
            App v{health?.appVersion ?? '—'}
            <span className="ml-4">Electron v{health?.electronVersion ?? '—'}</span>
          </p>
        </footer>
      </div>

      {placeModalOpen && <PlaceServerModal onClose={() => setPlaceModalOpen(false)} />}
      {introVisible && <BrandIntro onDone={handleIntroDone} />}
    </div>
  )
}
