// Tela inicial: cada PC pareado com estado ao vivo, busca na rede e pareamento.
import { useMemo, useState } from 'react'
import { ChevronRight, KeyRound, Radar, RefreshCw, Trash2, X } from 'lucide-react'
import { useDiscovery } from '../hooks/useDiscovery'
import { usePlacesOverview } from '../hooks/usePlacesOverview'
import { placeStorage } from '../lib/storage'
import type { SavedPlace } from '../types/place'
import { GamerXpMark } from './brand/GamerXpMark'
import { formatDateTime } from './format'
import { PrimaryButton, SecondaryButton } from './ui'

export interface PlacesHomeProps {
  places: SavedPlace[]
  lastUsedId: string | null
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  onPair: (prefill?: { baseUrl: string; name: string; placeId: string }) => void
}

const STATUS = {
  checking: { label: 'Verificando', tone: 'text-ink-300', dot: 'bg-ink-400' },
  online: { label: 'Online', tone: 'text-brand-300', dot: 'bg-brand-400' },
  offline: { label: 'Offline', tone: 'text-rose-300', dot: 'bg-rose-400' },
  mismatch: { label: 'Outro PC neste endereço', tone: 'text-amber-300', dot: 'bg-amber-400' }
}

const ICON_BUTTON =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-control transition duration-150 ease-gx active:scale-90'

export function PlacesHome({ places, lastUsedId, onSelect, onRemove, onPair }: PlacesHomeProps) {
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const { overview, refresh } = usePlacesOverview(places, true)
  const savedBaseUrls = useMemo(() => places.map((place) => place.baseUrl), [places])
  const discovery = useDiscovery(savedBaseUrls)
  const scanning = discovery.state === 'scanning'

  // Só o que ainda não está pareado neste mesmo endereço.
  const newFound = discovery.found.filter(
    (found) => !places.some((place) => place.placeId === found.placeId && place.baseUrl === found.baseUrl)
  )

  return (
    <div className="flex min-h-dvh flex-col bg-ink-950 font-body text-ink-100">
      <header className="mx-auto flex w-full max-w-md items-center gap-3 px-4 pb-2 pt-4">
        <span data-brand-anchor className="block h-14 w-14 shrink-0">
          <GamerXpMark className="h-full w-full" title="GamerXP" />
        </span>
        <div data-intro-reveal="header" className="min-w-0 flex-1">
          <h1 className="gx-title text-xl">Seus PCs</h1>
          <p className="text-xs text-ink-400">
            {places.length === 0
              ? 'Nenhum pareado'
              : `${places.length} pareado${places.length === 1 ? '' : 's'}`}
          </p>
        </div>
        {places.length > 0 ? (
          <button
            data-intro-reveal="header"
            type="button"
            onClick={refresh}
            aria-label="Verificar os PCs de novo"
            className={`${ICON_BUTTON} border border-ink-700 text-ink-300 hover:text-brand-300`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </header>

      <main data-intro-reveal="main" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 pb-8 pt-2">
        {places.length === 0 ? (
          <p className="text-sm leading-relaxed text-ink-300">
            No PC, abra o GamerXP, entre no servidor Multi-Place e toque em “Gerar Código de Pareamento”.
          </p>
        ) : (
          <ul className="divide-y divide-ink-700/60 border-y border-ink-700/60">
            {places.map((place) => {
              const info = overview[place.id]
              const state = info?.status ?? 'checking'
              const status = STATUS[state]
              const lastUsed = place.id === lastUsedId
              const confirming = confirmRemoveId === place.id
              return (
                <li key={place.id}>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSelect(place.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3.5 text-left transition duration-150 ease-gx hover:bg-ink-900 active:scale-[0.98] active:bg-ink-900"
                    >
                      <span className="relative ml-1 flex h-2.5 w-2.5 shrink-0" aria-hidden>
                        {(lastUsed && state === 'online') || state === 'checking' ? (
                          <span className={`gx-ping absolute inset-0 rounded-full ${status.dot}`} />
                        ) : null}
                        <span className={`relative h-2.5 w-2.5 rounded-full ${status.dot}`} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base font-semibold text-ink-50">{place.name}</span>
                        {lastUsed ? <span className="block text-xs font-semibold text-brand-300">Última usada</span> : null}
                        <span className="mt-0.5 block text-xs text-ink-400">
                          <span className={`font-semibold ${status.tone}`}>{status.label}</span>
                          {state === 'online' && info?.latencyMs != null ? ` · ${Math.round(info.latencyMs)} ms` : ''}
                          {info?.version ? ` · v${info.version}` : ''}
                        </span>
                        <span className="block text-xs text-ink-500">
                          {place.lastSyncedAt
                            ? `Sincronizado em ${formatDateTime(place.lastSyncedAt)}`
                            : 'Nunca sincronizado'}
                        </span>
                        {state === 'offline' || state === 'mismatch' ? (
                          <span className="block text-xs text-ink-300">
                            {placeStorage.hasSnapshot(place.id) ? 'Toque para ver os últimos dados salvos' : 'Ainda não há dados salvos'}
                          </span>
                        ) : null}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveId(confirming ? null : place.id)}
                      aria-label={`Remover ${place.name}`}
                      aria-expanded={confirming}
                      className={`${ICON_BUTTON} text-ink-500 hover:bg-rose-500/10 hover:text-rose-300`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                  {confirming ? (
                    <div className="gx-enter flex flex-wrap items-center justify-between gap-2 pb-3">
                      <span className="text-xs text-rose-200">Remover este PC do app?</span>
                      <span className="flex gap-2">
                        <SecondaryButton onClick={() => setConfirmRemoveId(null)}>Não</SecondaryButton>
                        <button
                          type="button"
                          onClick={() => {
                            onRemove(place.id)
                            setConfirmRemoveId(null)
                          }}
                          className="gx-btn-danger"
                        >
                          Remover
                        </button>
                      </span>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}

        <div className="flex flex-col gap-2">
          {scanning ? (
            <SecondaryButton onClick={discovery.cancel}>
              <X className="h-4 w-4" aria-hidden />
              Cancelar busca
            </SecondaryButton>
          ) : (
            <PrimaryButton onClick={discovery.start} className="transition active:scale-[0.98]">
              <Radar className="h-4 w-4" aria-hidden />
              Procurar na rede
            </PrimaryButton>
          )}
          <SecondaryButton onClick={() => onPair()}>
            <KeyRound className="h-4 w-4" aria-hidden />
            Parear com código
          </SecondaryButton>
        </div>

        {discovery.state !== 'idle' ? (
          <section aria-label="Busca na rede">
            {scanning ? (
              <div
                role="progressbar"
                aria-label="Procurando PCs"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(discovery.progress * 100)}
                className="h-1 overflow-hidden rounded-full bg-ink-800"
              >
                <div
                  className="h-full origin-left bg-brand-400 transition-transform duration-200 ease-gx"
                  style={{ transform: `scaleX(${discovery.progress})` }}
                />
              </div>
            ) : null}
            <p className="mt-2 text-xs text-ink-400" aria-live="polite">
              {scanning
                ? 'Procurando PCs com o GamerXP…'
                : newFound.length > 0
                  ? `${newFound.length} PC${newFound.length === 1 ? '' : 's'} para parear`
                  : 'Nenhum PC novo encontrado. Confira o Wi‑Fi ou o Tailscale, ou pareie com o código.'}
            </p>
            <ul className="divide-y divide-ink-700/60">
              {newFound.map((found) => (
                <li key={`${found.placeId}@${found.baseUrl}`} className="gx-enter flex items-center gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink-100">{found.name}</span>
                    <span className="block truncate text-xs text-ink-400">{found.baseUrl}</span>
                    <span className="block text-xs text-ink-500">
                      v{found.version} · {Math.round(found.latencyMs)} ms
                      {places.some((place) => place.placeId === found.placeId) ? ' · já pareado em outro endereço' : ''}
                    </span>
                  </span>
                  <SecondaryButton onClick={() => onPair({ baseUrl: found.baseUrl, name: found.name, placeId: found.placeId })}>
                    Parear
                  </SecondaryButton>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </div>
  )
}
