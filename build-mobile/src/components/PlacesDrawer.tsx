// Drawer Multi-Place: alternância instantânea, remoção e pareamento de nova Place.
import { useState } from 'react'
import { Check, MapPin, Plus, Trash2, X } from 'lucide-react'
import type { SavedPlace } from '../types/place'
import { formatClock } from './format'

export interface PlacesDrawerProps {
  places: SavedPlace[]
  activePlace: SavedPlace | null
  onClose: () => void
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  onAdd: () => void
}

export function PlacesDrawer({
  places,
  activePlace,
  onClose,
  onSelect,
  onRemove,
  onAdd
}: PlacesDrawerProps) {
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)

  return (
    <div className="fixed inset-0 z-40 flex bg-ink-950/85" role="dialog" aria-modal="true" aria-label="Minhas Places">
      <button
        type="button"
        aria-label="Fechar painel de Places"
        onClick={onClose}
        className="flex-1 cursor-default"
      />
      <aside className="flex h-full w-full max-w-sm flex-col border-l border-ink-700 bg-ink-900">
        <div className="flex items-center justify-between gap-2 border-b border-ink-700/70 px-4 py-3">
          <div className="min-w-0">
            <h2 className="gx-title text-lg">Minhas Places</h2>
            <p className="text-xs text-ink-400">
              {places.length} dispositivo{places.length === 1 ? '' : 's'} pareado{places.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink-400 transition-colors hover:bg-ink-800 hover:text-brand-300"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {places.map((place) => {
            const active = place.id === activePlace?.id
            const confirming = confirmRemoveId === place.id
            return (
              <div key={place.id} className="border-b border-ink-700/50">
                <div className="flex items-center gap-2 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(place.id)
                      onClose()
                    }}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center ${
                        active ? 'text-brand-300' : 'text-ink-400'
                      }`}
                    >
                      {active ? <Check className="h-4 w-4" aria-hidden /> : <MapPin className="h-4 w-4" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-sm font-semibold ${
                          active ? 'text-brand-300' : 'text-ink-100'
                        }`}
                      >
                        {place.name}
                      </span>
                      <span className="block truncate text-xs text-ink-400">{place.baseUrl}</span>
                      <span className="block text-xs text-ink-500">
                        {place.lastSyncedAt
                          ? `Sincronizado às ${formatClock(place.lastSyncedAt)}`
                          : 'Aguardando primeira sincronização'}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveId(confirming ? null : place.id)}
                    aria-label={`Remover ${place.name}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink-500 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                {confirming ? (
                  <div className="mb-3 ml-4 mr-4 flex items-center justify-between gap-2 rounded-control border border-rose-500/40 bg-rose-500/10 px-3 py-2">
                    <span className="text-xs text-rose-200">Remover esta Place do app?</span>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="min-h-11 rounded-control px-2 text-xs font-semibold text-ink-300 hover:text-ink-50"
                      >
                        Não
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRemove(place.id)
                          setConfirmRemoveId(null)
                        }}
                        className="min-h-11 rounded-control bg-rose-500 px-3 text-xs font-bold text-white transition-colors hover:bg-rose-400"
                      >
                        Remover
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}

          {places.length === 0 ? (
            <p className="m-4 rounded-panel border border-dashed border-ink-700 p-6 text-center text-xs text-ink-400">
              Nenhuma Place pareada neste dispositivo.
            </p>
          ) : null}
        </div>

        <div className="border-t border-ink-700/70 p-4">
          <button
            type="button"
            onClick={onAdd}
            className="gx-btn-ghost w-full border-brand-400/40 text-brand-300 hover:bg-brand-400/10"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Parear nova Place
          </button>
        </div>
      </aside>
    </div>
  )
}
