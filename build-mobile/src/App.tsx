import { useCallback, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  FileSpreadsheet,
  Loader2,
  MapPin,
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
import { Badge, Card, PrimaryButton, SecondaryButton } from './components/ui'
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
      <div className="min-h-dvh bg-gx-dark text-slate-100">
        <PairPlaceModal welcome onClose={() => undefined} onPaired={handlePaired} />
      </div>
    )
  }

  const statusInfo =
    connection.status === 'online'
      ? { label: 'Online', tone: 'green' as const, icon: Wifi }
      : connection.status === 'offline'
        ? { label: 'Offline', tone: 'red' as const, icon: WifiOff }
        : { label: 'Reconectando', tone: 'amber' as const, icon: Loader2 }

  const StatusIcon = statusInfo.icon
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
    <div className="flex min-h-dvh flex-col bg-gx-dark text-slate-100">
      <header className="sticky top-0 z-20 border-b border-gx-line/80 bg-gx-dark/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-md items-center gap-2.5 px-3 py-2.5">
          <img
            src="./assets/brand/gamerxp-logo.png"
            alt="Logo GamerXP"
            className="h-10 w-10 shrink-0 rounded-xl border border-gx-cyan/30 bg-gx-panel p-1 shadow-neon"
          />

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-gx-line bg-gx-panel px-2.5 py-1.5 text-left transition hover:border-gx-cyan/50"
            aria-label="Selecionar Place ativa"
          >
            <MapPin className="h-4 w-4 shrink-0 text-gx-cyan" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[10px] uppercase tracking-widest text-slate-500">
                Place ativa · {places.length}
              </span>
              <span className="block truncate text-sm font-semibold text-white">
                {activePlace?.name ?? 'Nenhuma'}
              </span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
          </button>

          <Badge tone={statusInfo.tone} className="gap-1 px-2 py-1">
            <StatusIcon
              className={`h-3 w-3 ${connection.status === 'reconnecting' || connection.status === 'connecting' ? 'animate-spin' : ''}`}
              aria-hidden
            />
            {statusInfo.label}
          </Badge>

          <button
            type="button"
            onClick={() => void connection.refresh()}
            aria-label="Atualizar agora"
            className="rounded-xl border border-gx-line bg-gx-panel p-2 text-slate-400 transition hover:border-gx-cyan/50 hover:text-gx-cyan"
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-3 pb-24 pt-3">
        {revokedPlace ? (
          <Card className="border-rose-500/50 bg-rose-500/10">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-rose-100">Dispositivo revogado</p>
                <p className="mt-0.5 text-xs leading-relaxed text-rose-200/80">
                  O acesso a <strong>{revokedPlace.name}</strong> foi revogado ou expirou no PC.
                  Gere um novo código de pareamento para continuar.
                </p>
                <div className="mt-3 flex gap-2">
                  <PrimaryButton
                    onClick={() => setPairOpen(true)}
                    className="flex-1 bg-rose-400 py-2 text-xs text-gx-dark hover:bg-rose-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                    Re-parear
                  </PrimaryButton>
                  <SecondaryButton
                    onClick={() => handleRemovePlace(revokedPlace.id)}
                    className="flex-1 border-rose-400/40 py-2 text-xs text-rose-200"
                  >
                    Remover Place
                  </SecondaryButton>
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        {connection.showingCachedData ? (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              Modo offline · Última atualização{' '}
              {connection.lastSyncedAt ? formatClock(connection.lastSyncedAt) : '--:--'}
            </span>
          </div>
        ) : null}

        {connection.error && !revokedPlace && connection.status === 'offline' ? (
          <div className="rounded-xl border border-gx-line bg-gx-panel px-3 py-2 text-xs text-slate-400">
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
          <Card className="flex flex-col items-center gap-3 py-12 text-center">
            {connection.status === 'connecting' ? (
              <Loader2 className="h-7 w-7 animate-spin text-gx-cyan" aria-hidden />
            ) : (
              <WifiOff className="h-7 w-7 text-slate-600" aria-hidden />
            )}
            <p className="text-sm font-semibold text-white">
              {connection.status === 'connecting' ? 'Conectando à Place…' : 'Sem dados da Place'}
            </p>
            <p className="max-w-xs text-xs leading-relaxed text-slate-400">
              {connection.error ??
                'Aguardando o primeiro snapshot. Verifique se o PC está ligado e o Tailscale ativo.'}
            </p>
            <SecondaryButton onClick={() => void connection.refresh()} className="px-4 py-2 text-xs">
              <RefreshCw className="h-4 w-4" aria-hidden />
              Tentar novamente
            </SecondaryButton>
          </Card>
        )}

        <p className="pt-2 text-center text-[10px] uppercase tracking-widest text-slate-600">
          GamerXP Mobile · v{APP_VERSION}
        </p>
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-20 border-t border-gx-line/80 bg-gx-dark/95 backdrop-blur">
        <div className="mx-auto grid w-full max-w-md grid-cols-4">
          {TABS.map(({ key, label, icon: Icon }) => {
            const active = tab === key
            const count = badgeForTab(key)
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`relative flex flex-col items-center gap-1 py-2.5 text-[10px] font-semibold uppercase tracking-wider transition ${
                  active ? 'text-gx-cyan' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" aria-hidden />
                  {count > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 flex min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                      {count > 9 ? '9+' : count}
                    </span>
                  ) : null}
                </span>
                {label}
                {active ? (
                  <span className="absolute bottom-0 h-0.5 w-10 rounded-full bg-gx-cyan shadow-neon" />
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
