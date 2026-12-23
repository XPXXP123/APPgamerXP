import { useCallback, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  FileSpreadsheet,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  Users,
  Wifi,
  WifiOff
} from 'lucide-react'
import { BookingsView } from './components/BookingsView'
import { formatClock, errorMessage } from './components/format'
import { HistoryView } from './components/HistoryView'
import { LiveView } from './components/LiveView'
import { PairPlaceModal } from './components/PairPlaceModal'
import { PlacesDrawer } from './components/PlacesDrawer'
import { SubscribersView } from './components/SubscribersView'
import { PrimaryButton, SecondaryButton } from './components/ui'
import { usePlaceActions } from './hooks/usePlaceActions'
import { usePlaceConnection } from './hooks/usePlaceConnection'
import { getActivePlaceId, loadPlaces, placeStorage } from './lib/storage'
import type { SavedPlace } from './types/place'

const APP_VERSION = '0.2.0'

type TabKey = 'live' | 'agenda' | 'subscribers' | 'history'

const TABS: Array<{ key: TabKey; label: string; icon: typeof Radio }> = [
  { key: 'live', label: 'Ao Vivo', icon: Radio },
  { key: 'agenda', label: 'Agenda', icon: CalendarClock },
  { key: 'subscribers', label: 'Assinantes', icon: Users },
  { key: 'history', label: 'Histórico', icon: FileSpreadsheet }
]

export default function App() {
  const [places, setPlaces] = useState(() => loadPlaces())
  const [activePlaceId, setActivePlaceId] = useState(() => getActivePlaceId())
  const [tab, setTab] = useState<TabKey>('live')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [pairOpen, setPairOpen] = useState(false)
  const [revokedPlace, setRevokedPlace] = useState<SavedPlace | null>(null)

  const activePlace = useMemo(
    () => places.find((place) => place.id === activePlaceId) ?? places[0] ?? null,
    [places, activePlaceId]
  )

  const handleUnauthorized = useCallback((place: SavedPlace) => {
    setRevokedPlace(place)
  }, [])

  const connection = usePlaceConnection(activePlace, handleUnauthorized)
  const actions = usePlaceActions(activePlace, {
    onSuccess: () => void connection.refresh(),
    onUnauthorized: handleUnauthorized
  })

  const syncPlaces = useCallback(() => {
    setPlaces(loadPlaces())
    setActivePlaceId(getActivePlaceId())
  }, [])

  const handleSelectPlace = (id: string): void => {
    placeStorage.setActivePlaceId(id)
    setActivePlaceId(id)
    setRevokedPlace(null)
    setTab('live')
  }

  const handleRemovePlace = (id: string): void => {
    placeStorage.removePlace(id)
    syncPlaces()
    if (revokedPlace?.id === id) setRevokedPlace(null)
  }

  const handlePaired = (): void => {
    syncPlaces()
    setRevokedPlace(null)
    setPairOpen(false)
    setTab('live')
  }

  const snapshot = connection.snapshot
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

  // Nenhuma Place pareada: entra direto na tela de boas-vindas/pareamento.
  if (places.length === 0) {
    return (
      <div className="min-h-dvh bg-ink-950 text-ink-100">
        <PairPlaceModal welcome onClose={() => undefined} onPaired={handlePaired} />
      </div>
    )
  }

  const statusInfo =
    connection.status === 'online'
      ? { label: 'Online', tone: 'text-brand-300', dot: 'bg-brand-400', icon: Wifi }
      : connection.status === 'offline'
        ? { label: 'Offline', tone: 'text-rose-300', dot: 'bg-rose-400', icon: WifiOff }
        : { label: 'Reconectando', tone: 'text-amber-300', dot: 'bg-amber-400', icon: Loader2 }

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

  return (
    <div className="flex min-h-dvh flex-col bg-ink-950 font-body text-ink-100">
      <header className="sticky top-0 z-20 border-b border-ink-700/60 bg-ink-950/95">
        <div className="mx-auto flex w-full max-w-md items-center gap-2 px-3 py-2.5">
          <img
            src="./assets/brand/gamerxp-logo.png"
            alt="Logo GamerXP"
            className="h-9 w-9 shrink-0 object-contain"
          />

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-left transition-colors hover:bg-ink-900"
            aria-label="Selecionar Place ativa"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold leading-tight text-ink-50">
                {activePlace?.name ?? 'Nenhuma'}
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
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-3 pb-28 pt-3">
        {revokedPlace ? (
          <section className="rounded-panel border border-rose-500/40 bg-rose-500/[0.07] p-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-rose-100">Dispositivo revogado</p>
                <p className="mt-0.5 text-xs leading-relaxed text-rose-200/80">
                  O acesso a <strong className="font-semibold text-rose-100">{revokedPlace.name}</strong>{' '}
                  foi revogado ou expirou no PC. Gere um novo código de pareamento para continuar.
                </p>
                <div className="mt-3 flex gap-2">
                  <PrimaryButton
                    onClick={() => setPairOpen(true)}
                    className="flex-1 bg-rose-400 text-ink-950 hover:bg-rose-300"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden />
                    Re-parear
                  </PrimaryButton>
                  <SecondaryButton
                    onClick={() => handleRemovePlace(revokedPlace.id)}
                    className="flex-1 border-rose-400/40 text-rose-200 hover:border-rose-400/60 hover:text-rose-100"
                  >
                    Remover Place
                  </SecondaryButton>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {connection.showingCachedData ? (
          <div className="flex items-center gap-2 rounded-control border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              Modo offline · Última atualização{' '}
              {connection.lastSyncedAt ? formatClock(connection.lastSyncedAt) : '--:--'}
            </span>
          </div>
        ) : null}

        {connection.error && !revokedPlace && connection.status === 'offline' ? (
          <div className="rounded-control border border-ink-700 bg-ink-900 px-3 py-2 text-xs text-ink-300">
            {errorMessage(connection.error)}
          </div>
        ) : null}

        {snapshot ? (
          <>
            {tab === 'live' ? <LiveView snapshot={snapshot} nowMs={connection.nowMs} actions={actions} /> : null}
            {tab === 'agenda' ? (
              <BookingsView snapshot={snapshot} nowMs={connection.nowMs} actions={actions} />
            ) : null}
            {tab === 'subscribers' ? (
              <SubscribersView snapshot={snapshot} nowMs={connection.nowMs} actions={actions} />
            ) : null}
            {tab === 'history' && activePlace ? (
              <HistoryView
                place={activePlace}
                initialFiles={snapshot.dailyHistoryFiles}
                onUnauthorized={() => activePlace && handleUnauthorized(activePlace)}
              />
            ) : null}
          </>
        ) : (
          <section className="flex flex-col items-center gap-3 rounded-panel border border-ink-700/60 bg-ink-900 px-6 py-12 text-center">
            {connection.status === 'connecting' ? (
              <Loader2 className="h-7 w-7 animate-spin text-brand-400" aria-hidden />
            ) : (
              <WifiOff className="h-7 w-7 text-ink-500" aria-hidden />
            )}
            <p className="text-sm font-semibold text-ink-100">
              {connection.status === 'connecting' ? 'Conectando à Place…' : 'Sem dados da Place'}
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
        <div className="mx-auto grid w-full max-w-md grid-cols-4">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = tab === key
            const count = badgeForTab(key)
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-1 pb-1.5 pt-2 text-xs font-medium transition-colors ${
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
                {label}
                {active ? (
                  <span className="absolute inset-x-0 top-0 mx-auto h-0.5 w-10 rounded-full bg-brand-400" />
                ) : null}
              </button>
            )
          })}
        </div>
      </nav>

      {drawerOpen ? (
        <PlacesDrawer
          places={places}
          activePlace={activePlace}
          onClose={() => setDrawerOpen(false)}
          onSelect={handleSelectPlace}
          onRemove={handleRemovePlace}
          onAdd={() => {
            setDrawerOpen(false)
            setPairOpen(true)
          }}
        />
      ) : null}

      {pairOpen ? (
        <PairPlaceModal
          onClose={() => setPairOpen(false)}
          onPaired={handlePaired}
          initialBaseUrl={revokedPlace?.baseUrl ?? ''}
          revokedPlaceName={revokedPlace?.name}
        />
      ) : null}
    </div>
  )
}
