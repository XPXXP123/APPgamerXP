// Drawer Multi-Place: alternância instantânea, remoção e pareamento de nova Place.
import { useState } from 'react'
import { Check, MapPin, Plus, Trash2, X } from 'lucide-react'
import type { SavedPlace } from '../types/place'
import { formatClock } from './format'
import { SecondaryButton } from './ui'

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
    <div className="fixed inset-0 z-40 flex bg-black/75 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Minhas Places">
      <button
        type="button"
        aria-label="Fechar painel de Places"
        onClick={onClose}
        className="flex-1 cursor-default"
      />
      <aside className="flex h-full w-full max-w-sm flex-col border-l border-gx-line bg-gx-panel shadow-neon">
        <div className="flex items-center justify-between border-b border-gx-line px-4 py-4">
          <div>
            <h2 className="font-display text-lg font-bold uppercase tracking-wider text-white">
              Minhas Places
            </h2>
            <p className="text-xs text-slate-400">
              {places.length} dispositivo{places.length === 1 ? '' : 's'} pareado{places.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg border border-gx-line p-1.5 text-slate-400 transition hover:border-gx-cyan/50 hover:text-gx-cyan"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
          {places.map((place) => {
            const active = place.id === activePlace?.id
            const confirming = confirmRemoveId === place.id
            return (
              <div
                key={place.id}
                className={`rounded-2xl border p-3 transition ${
                  active
                    ? 'border-gx-cyan/60 bg-gx-cyan/10 shadow-[0_0_18px_rgba(34,211,238,0.12)]'
                    : 'border-gx-line bg-gx-card hover:border-gx-line/90'
                }`}
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(place.id)
                      onClose()
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        active
                          ? 'border-gx-cyan/50 bg-gx-cyan/15 text-gx-cyan'
                          : 'border-gx-line bg-gx-panel text-slate-400'
                      }`}
                    >
                      {active ? <Check className="h-4 w-4" aria-hidden /> : <MapPin className="h-4 w-4" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{place.name}</span>
                      <span className="block truncate text-[11px] text-slate-400">{place.baseUrl}</span>
                      <span className="block text-[10px] text-slate-500">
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
                    className="rounded-lg border border-transparent p-1.5 text-slate-500 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                {confirming ? (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2">
                    <span className="text-xs text-rose-200">Remover esta Place do app?</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 hover:text-white"
                      >
                        Não
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRemove(place.id)
                          setConfirmRemoveId(null)
                        }}
                        className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-bold text-white hover:bg-rose-400"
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
            <p className="rounded-xl border border-dashed border-gx-line p-6 text-center text-xs text-slate-400">
              Nenhuma Place pareada neste dispositivo.
            </p>
          ) : null}
        </div>

        <div className="border-t border-gx-line p-4">
          <SecondaryButton onClick={onAdd} className="w-full border-gx-cyan/40 text-gx-cyan">
            <Plus className="h-4 w-4" aria-hidden />
            Parear nova Place
          </SecondaryButton>
        </div>
      </aside>
    </div>
  )
}
