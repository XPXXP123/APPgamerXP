import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  FileSpreadsheet,
  Monitor,
  Radio,
  RefreshCw,
  RotateCcw,
  Users,
  WifiOff
} from 'lucide-react'
import { BookingsView } from './components/BookingsView'
import { BrandIntro } from './components/brand/BrandIntro'
import { formatClock, errorMessage } from './components/format'
import { HistoryView } from './components/HistoryView'
import { LiveView } from './components/LiveView'
import { LogsView } from './components/LogsView'
import { PairPlaceModal } from './components/PairPlaceModal'
import { PcView } from './components/PcView'
import { PlacesDrawer } from './components/PlacesDrawer'
import { PlacesHome } from './components/PlacesHome'
import { SubscribersView } from './components/SubscribersView'
import { PrimaryButton, SecondaryButton } from './components/ui'
import { usePlaceActions } from './hooks/usePlaceActions'
import { ModalContext, VisitDrafts, type Modal } from './hooks/useModal'
import { usePlaceConnection } from './hooks/usePlaceConnection'
import { getActivePlaceId, loadPlaces, placeStorage } from './lib/storage'
import type { SavedPlace } from './types/place'

const APP_VERSION = '0.2.0'

type TabKey = 'live' | 'agenda' | 'subscribers' | 'history' | 'pc'

// Entrada do histórico do navegador: o botão voltar (Android/navegador) usa isto.
interface NavState {
  placeId: string | null
  logs?: boolean
  modalId?: number
  tab?: TabKey
}

const TABS: Array<{ key: TabKey; label: string; icon: typeof Radio }> = [
  { key: 'live', label: 'Ao Vivo', icon: Radio },
  { key: 'agenda', label: 'Agenda', icon: CalendarClock },
  { key: 'subscribers', label: 'Assinantes', icon: Users },
  { key: 'history', label: 'Histórico', icon: FileSpreadsheet },
  { key: 'pc', label: 'PC', icon: Monitor }
]

export default function App() {
  const [places, setPlaces] = useState(() => loadPlaces())
  // Sempre começa na lista; a última Place usada só fica destacada.
  const [lastUsedId, setLastUsedId] = useState(() => getActivePlaceId())
  const [openPlaceId, setOpenPlaceId] = useState<string | null>(null)
  const [logsOpen, setLogsOpen] = useState(false)
  const [introVisible, setIntroVisible] = useState(true)
  const [tab, setTab] = useState<TabKey>('live')
  const [drafts] = useState(() => new VisitDrafts())
  const [modal, setModal] = useState<Modal | null>(null)
  const pair = modal?.kind === 'pair' ? modal : null
  const lastModal = useRef<{ id: number; modal: Modal } | null>(null)
  const nextModalId = useRef(0)
  const closingModalId = useRef<number | null>(null)
  const pendingPlace = useRef<string | null>(null)
  const [revokedPlace, setRevokedPlace] = useState<SavedPlace | null>(null)
  const openedAtRef = useRef(0)
  const finishIntro = useCallback(() => setIntroVisible(false), [])

  const activePlace = useMemo(
    () => places.find((place) => place.id === openPlaceId) ?? null,
    [places, openPlaceId]
  )

  const handleUnauthorized = useCallback((place: SavedPlace) => {
    setRevokedPlace(place)
  }, [])

  const connection = usePlaceConnection(activePlace, handleUnauthorized)
  const writable = connection.status === 'online' && !connection.wrongPc && !connection.unauthorized &&
    revokedPlace?.id !== activePlace?.id
  const actions = usePlaceActions(writable ? activePlace : null, {
    onSuccess: () => void connection.refresh(),
    onUnauthorized: handleUnauthorized
  })

  const syncPlaces = useCallback(() => {
    setPlaces(loadPlaces())
    setLastUsedId(getActivePlaceId())
  }, [])

  useEffect(() => {
    const onPopState = (event: PopStateEvent): void => {
      closingModalId.current = null
      let nav = event.state as NavState | null
      if (pendingPlace.current) {
        nav = { placeId: pendingPlace.current }
        pendingPlace.current = null
        window.history.pushState(nav, '')
        setTab('live')
      }
      const entry = lastModal.current
      const restored = entry && entry.id === nav?.modalId ? entry.modal : null
      setModal(restored)
      if (restored && nav?.tab) setTab(nav.tab)
      setOpenPlaceId(nav?.placeId ?? null)
      setLogsOpen(Boolean(nav?.logs))
      if (nav?.logs) setTab('pc')
      syncPlaces()
    }
    // Após recarregar, a entrada atual pode ter sobrado do painel: começa na lista.
    window.history.replaceState(null, '')
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [syncPlaces])

  const openModal = (next: Modal): void => {
    const id = ++nextModalId.current
    lastModal.current = { id, modal: next }
    const nav: NavState = { placeId: openPlaceId, tab, modalId: id }
    if (modal) window.history.replaceState(nav, '')
    else window.history.pushState(nav, '')
    setModal(next)
  }

  const closeModal = (): void => {
    // Uma resposta tardia não deve fechar outra tela.
    if (!modal || lastModal.current?.modal !== modal) return
    const id = lastModal.current.id
    // O popstate é assíncrono: um toque duplo não pode voltar duas vezes.
    if (closingModalId.current === id || window.history.state?.modalId !== id) return
    closingModalId.current = id
    window.history.back()
  }

  // Entradas do histórico entre a tela atual e a lista de PCs.
  const stepsToHome = 1 + (logsOpen ? 1 : 0) + (modal ? 1 : 0)

  const openPlace = (id: string): void => {
    const nav: NavState = { placeId: id }
    // Troca de Place pelo painel substitui a entrada: voltar sempre leva à lista.
    if (modal && openPlaceId) {
      // Volta à lista e empilha só o novo PC, descartando a gaveta e o PC anterior.
      pendingPlace.current = id
      window.history.go(-stepsToHome)
    } else if (openPlaceId || modal) window.history.replaceState(nav, '')
    else window.history.pushState(nav, '')
    if (id !== openPlaceId) openedAtRef.current = Date.now()
    placeStorage.setActivePlaceId(id)
    setModal(null)
    syncPlaces()
    setOpenPlaceId(id)
    setLogsOpen(false)
    setRevokedPlace(null)
    setTab('live')
    window.scrollTo(0, 0)
  }

  const openLogs = (): void => {
    if (!openPlaceId) return
    window.history.pushState({ placeId: openPlaceId, logs: true } satisfies NavState, '')
    setLogsOpen(true)
    window.scrollTo(0, 0)
  }

  const selectTab = (key: TabKey): void => {
    if (logsOpen) window.history.back()
    setTab(key)
  }

  const handleRemovePlace = (id: string): void => {
    drafts.remove(id)
    placeStorage.removePlace(id)
    syncPlaces()
    if (revokedPlace?.id === id) setRevokedPlace(null)
    if (openPlaceId === id) {
      lastModal.current = null
      window.history.go(-stepsToHome)
    }
  }

  const handlePaired = (place: SavedPlace): void => {
    openPlace(place.id)
  }

  const snapshot = connection.snapshot
  // Resposta atrasada de outro PC não mostra o aviso neste painel.
  const revoked = revokedPlace?.id === openPlaceId ? revokedPlace : null
  const pendingBookingAlertIds = useMemo(() => {
    if (!snapshot) return new Set<string>()
    const ids = new Set(snapshot.bookingAlerts.map((item) => item.bookingId))
    for (const booking of snapshot.bookings) {
      if (booking.status === 'late_unacked' || booking.status === 'expired_unacked') {
        ids.add(booking.id)
      }
    }
    return ids
  }, [snapshot])

  // Sem resposta nova desde que a Place foi aberta e sem erro: ainda conectando.
  const connecting =
    connection.status !== 'online' &&
    !connection.error &&
    (connection.lastSyncedAt ?? 0) < openedAtRef.current

  const statusInfo = connecting
    ? { label: 'Conectando', tone: 'text-amber-300', dot: 'bg-amber-400' }
    : connection.status === 'online'
      ? { label: 'Online', tone: 'text-brand-300', dot: 'bg-brand-400' }
      : connection.status === 'offline'
        ? { label: 'Offline', tone: 'text-rose-300', dot: 'bg-rose-400' }
        : { label: 'Reconectando', tone: 'text-amber-300', dot: 'bg-amber-400' }

  const liveBadge = snapshot ? snapshot.alerts.length + pendingBookingAlertIds.size : 0
  const agendaBadge = pendingBookingAlertIds.size
  const historyBadge = snapshot
    ? snapshot.dailyHistoryFiles.filter((file) => file.status !== 'valid').length
    : 0

  const badgeForTab = (key: TabKey): number => {
    switch (key) {
      case 'live':
        return liveBadge
      case 'agenda':
        return agendaBadge
      case 'history':
        return historyBadge
      default:
        return 0
    }
  }

  const panel = activePlace ? (
    <div className="flex min-h-dvh flex-col bg-ink-950 font-body text-ink-100">
      <header className="sticky top-0 z-20 border-b border-ink-700/60 bg-ink-950/95">
        <div className="mx-auto flex w-full max-w-md items-center gap-2 px-3 py-2.5">
          <button
            type="button"
            onClick={() => window.history.go(logsOpen ? -2 : -1)}
            aria-label="Voltar para a lista de PCs"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink-200 transition duration-150 ease-gx hover:text-brand-300 active:scale-90"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>

          <img
            src="./assets/brand/gamerxp-logo.png"
            alt="Logo GamerXP"
            className="hidden h-9 w-9 shrink-0 object-contain min-[360px]:block"
          />

          <button
            type="button"
            onClick={() => openModal({ kind: 'drawer' })}
            disabled={logsOpen}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-left transition-colors hover:bg-ink-900"
            aria-label="Selecionar Place ativa"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold leading-tight text-ink-50">
                {activePlace.name}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-400">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusInfo.dot}`} aria-hidden />
                <span className={`shrink-0 font-medium ${statusInfo.tone}`}>{statusInfo.label}</span>
                <span aria-hidden>·</span>
                <span className="truncate">{places.length} place{places.length === 1 ? '' : 's'}</span>
              </span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-400" aria-hidden />
          </button>

          <button
            type="button"
            onClick={() => void connection.refresh()}
            aria-label="Atualizar agora"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-ink-700 text-ink-300 transition-colors hover:border-brand-400/50 hover:text-brand-300"
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {connecting && snapshot ? (
          <div className="relative h-0.5 overflow-hidden" role="status" aria-label="Conectando ao PC">
            <span className="gx-sweep" />
          </div>
        ) : null}
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-3 pb-28 pt-3">
        {revoked ? (
          <section className="rounded-panel border border-rose-500/40 bg-rose-500/[0.07] p-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-rose-100">Dispositivo revogado</p>
                <p className="mt-0.5 text-xs leading-relaxed text-rose-200/80">
                  O acesso a <strong className="font-semibold text-rose-100">{revoked.name}</strong>{' '}
                  foi revogado ou expirou no PC. Gere um novo código de pareamento para continuar.
                </p>
                <div className="mt-3 flex gap-2">
                  <PrimaryButton
                    onClick={() =>
                      openModal({ kind: 'pair', baseUrl: revoked.baseUrl, name: '', revokedName: revoked.name })
                    }
                    className="flex-1 bg-rose-400 text-ink-950 hover:bg-rose-300"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden />
                    Re-parear
                  </PrimaryButton>
                  <SecondaryButton
                    onClick={() => handleRemovePlace(revoked.id)}
                    className="flex-1 border-rose-400/40 text-rose-200 hover:border-rose-400/60 hover:text-rose-100"
                  >
                    Remover Place
                  </SecondaryButton>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {snapshot && actions.blockedReason ? (
          <div className="flex items-center gap-2 rounded-control border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              {actions.blockedReason} Última atualização{' '}
              {connection.lastSyncedAt ? formatClock(connection.lastSyncedAt) : '--:--'}
            </span>
          </div>
        ) : null}

        {connection.error && snapshot && !revoked && connection.status === 'offline' ? (
          <div className="rounded-control border border-ink-700 bg-ink-900 px-3 py-2 text-xs text-ink-300">
            {errorMessage(connection.error)}
          </div>
        ) : null}

        {tab === 'pc' && !connection.wrongPc ? (
          logsOpen ? (
            <LogsView place={activePlace} onBack={() => window.history.back()} />
          ) : (
            <PcView place={activePlace} nowMs={connection.nowMs} onOpenLogs={openLogs} />
          )
        ) : snapshot && !(connection.wrongPc && (tab === 'pc' || tab === 'history')) ? (
          <div key={activePlace.id} className="gx-enter flex flex-col gap-3">
            {tab === 'live' ? (
              <LiveView snapshot={snapshot} nowMs={connection.nowMs} actions={actions} cached={connection.showingCachedData} />
            ) : null}
            {tab === 'agenda' ? (
              <BookingsView snapshot={snapshot} nowMs={connection.nowMs} actions={actions} />
            ) : null}
            {tab === 'subscribers' ? (
              <SubscribersView snapshot={snapshot} nowMs={connection.nowMs} actions={actions} cached={connection.showingCachedData} />
            ) : null}
            {tab === 'history' ? (
              <HistoryView
                place={activePlace}
                initialFiles={snapshot.dailyHistoryFiles}
                onUnauthorized={() => handleUnauthorized(activePlace)}
              />
            ) : null}
          </div>
        ) : connecting ? (
          <section className="gx-enter flex flex-col items-center gap-4 px-6 py-16 text-center" role="status">
            <p className="gx-title text-xl">Conectando</p>
            <p className="max-w-full truncate text-sm text-ink-300">{activePlace.name}</p>
            <div className="relative h-1 w-40 overflow-hidden rounded-full bg-ink-800">
              <span className="gx-sweep" />
            </div>
          </section>
        ) : (
          <section className="flex flex-col items-center gap-3 rounded-panel border border-ink-700/60 bg-ink-900 px-6 py-12 text-center">
            <WifiOff className="h-7 w-7 text-ink-500" aria-hidden />
            <p className="text-sm font-semibold text-ink-100">
              Sem dados da Place
            </p>
            <p className="max-w-xs text-xs leading-relaxed text-ink-400">
              {connection.error ??
                'Aguardando o primeiro snapshot. Verifique se o PC está ligado e o Tailscale ativo.'}
            </p>
            <SecondaryButton onClick={() => void connection.refresh()} className="px-4">
              <RefreshCw className="h-4 w-4" aria-hidden />
              Tentar novamente
            </SecondaryButton>
          </section>
        )}

        <p className="pt-1 text-center text-xs text-ink-500">GamerXP Mobile · v{APP_VERSION}</p>
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-20 border-t border-ink-700/60 bg-ink-950/95">
        <div className="mx-auto grid w-full max-w-md grid-cols-5">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = tab === key
            const count = badgeForTab(key)
            return (
              <button
                key={key}
                type="button"
                onClick={() => selectTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 pb-1.5 pt-2 text-xs font-medium tracking-tight transition duration-150 ease-gx active:scale-95 ${
                  active ? 'text-brand-300' : 'text-ink-500 hover:text-ink-300'
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" aria-hidden />
                  {count > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 flex min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-xs font-bold leading-4 text-white">
                      {count > 9 ? '9+' : count}
                    </span>
                  ) : null}
                </span>
                {key === 'live' && connection.status !== 'online' ? 'Sessões' : label}
                {active ? (
                  <span className="absolute inset-x-0 top-0 mx-auto h-0.5 w-10 rounded-full bg-brand-400" />
                ) : null}
              </button>
            )
          })}
        </div>
      </nav>

      {modal?.kind === 'drawer' ? (
        <PlacesDrawer
          places={places}
          activePlace={activePlace}
          onClose={closeModal}
          onSelect={openPlace}
          onRemove={handleRemovePlace}
          onAdd={() => openModal({ kind: 'pair', baseUrl: '', name: '' })}
        />
      ) : null}
    </div>
  ) : null

  return (
    <ModalContext.Provider value={{ modal, open: openModal, close: closeModal, drafts: drafts.forPlace(openPlaceId) }}>
      {panel ?? (
        <PlacesHome
          places={places}
          lastUsedId={lastUsedId}
          onSelect={openPlace}
          onRemove={handleRemovePlace}
          onPair={(prefill) => openModal({ kind: 'pair', ...(prefill ?? { baseUrl: '', name: '' }) })}
        />
      )}
      {pair ? (
        <PairPlaceModal
          onClose={closeModal}
          onPaired={handlePaired}
          initialBaseUrl={pair.baseUrl}
          initialPlaceName={pair.name}
          revokedPlaceName={pair.revokedName}
        />
      ) : null}
      {introVisible ? <BrandIntro onDone={finishIntro} /> : null}
    </ModalContext.Provider>
  )
}
