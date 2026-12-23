import { useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Check,
  Flag,
  Gamepad2,
  Glasses,
  Headset,
  LayoutDashboard,
  Monitor,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Trash2,
  X,
  type LucideIcon
} from 'lucide-react'
import type { ClientSession, Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'

export interface StationsTabProps {
  stations: Station[]
  sessions: ClientSession[]
  onDataChanged: () => void
}

const CATEGORY_META: Record<StationCategory, { label: string; icon: LucideIcon }> = {
  pc: { label: 'PC', icon: Monitor },
  console: { label: 'Console', icon: Gamepad2 },
  vr: { label: 'VR', icon: Glasses },
  vr_console: { label: 'VR/Console', icon: Headset },
  kart_kard: { label: 'Kart / Kard', icon: Flag }
}

const FILTERS: ReadonlyArray<{ key: StationCategory | 'all'; label: string; icon: LucideIcon }> = [
  { key: 'all', label: 'Todas', icon: LayoutDashboard },
  { key: 'pc', label: 'PC', icon: Monitor },
  { key: 'console', label: 'Console', icon: Gamepad2 },
  { key: 'vr', label: 'VR', icon: Glasses },
  { key: 'vr_console', label: 'VR/Console', icon: Headset },
  { key: 'kart_kard', label: 'Kart / Kard', icon: Flag }
]

/** mensagem amigável em PT-BR para falhas vindas do IPC. */
function friendlyMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message
  return fallback
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className={cn('font-display text-2xl font-bold leading-none tabular-nums', tone)}>
        {value}
      </span>
      <span className="text-xs text-ink-400">{label}</span>
    </div>
  )
}

function LegendItem({ label, swatch }: { label: string; swatch: string }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn('h-2.5 w-2.5 shrink-0', swatch)} />
      {label}
    </li>
  )
}

function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-panel border border-ink-800 bg-ink-900 text-ink-500">
        <Monitor size={22} />
      </div>
      <p className="text-sm font-medium text-ink-300">{title}</p>
      <p className="max-w-sm text-xs leading-relaxed text-ink-500">{message}</p>
    </div>
  )
}

export default function StationsTab({ stations, sessions, onDataChanged }: StationsTabProps) {
  const [filter, setFilter] = useState<StationCategory | 'all'>('all')
  const [showForm, setShowForm] = useState(false)
  const [formName, setFormName] = useState('')
  const [formCategory, setFormCategory] = useState<StationCategory>('pc')
  const [formActive, setFormActive] = useState(true)
  const [createError, setCreateError] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editCategory, setEditCategory] = useState<StationCategory>('pc')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [rowError, setRowError] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  /** Estações ocupadas por sessões não encerradas -> nome do(s) cliente(s). */
  const occupiedByStation = useMemo(() => {
    const map = new Map<string, string>()
    for (const session of sessions) {
      if (session.status === 'finished') continue
      const current = map.get(session.stationId)
      map.set(session.stationId, current ? `${current}, ${session.customerName}` : session.customerName)
    }
    return map
  }, [sessions])

  const kpis = useMemo(
    () => ({
      total: stations.length,
      ativas: stations.filter((station) => station.active).length,
      ocupadas: stations.filter((station) => occupiedByStation.has(station.id)).length,
      livres: stations.filter((station) => station.active && !occupiedByStation.has(station.id)).length
    }),
    [stations, occupiedByStation]
  )

  const filtered = useMemo(
    () => (filter === 'all' ? stations : stations.filter((station) => station.category === filter)),
    [stations, filter]
  )

  function setErrorFor(id: string, message: string): void {
    setRowError((previous) => ({ ...previous, [id]: message }))
  }

  function clearErrorFor(id: string): void {
    setRowError((previous) => {
      if (!previous[id]) return previous
      const next = { ...previous }
      delete next[id]
      return next
    })
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const name = formName.trim()
    if (!name) {
      setCreateError('Informe o nome da estação.')
      return
    }
    if (!window.gamerxp) {
      setCreateError('API local indisponível — abra o app pelo Electron.')
      return
    }

    setCreateError(null)
    setBusy('create')
    try {
      await window.gamerxp.createStation({ name, category: formCategory, active: formActive })
      setFormName('')
      setFormCategory('pc')
      setFormActive(true)
      setShowForm(false)
      onDataChanged()
    } catch (error) {
      setCreateError(friendlyMessage(error, 'Não foi possível criar a estação. Tente novamente.'))
    } finally {
      setBusy(null)
    }
  }

  function startEdit(station: Station): void {
    clearErrorFor(station.id)
    setConfirmDeleteId(null)
    setEditingId(station.id)
    setEditName(station.name)
    setEditCategory(station.category)
  }

  async function handleSaveEdit(station: Station): Promise<void> {
    const name = editName.trim()
    if (!name) {
      setErrorFor(station.id, 'Informe o nome da estação.')
      return
    }
    if (!window.gamerxp) {
      setErrorFor(station.id, 'API local indisponível — abra o app pelo Electron.')
      return
    }

    clearErrorFor(station.id)
    setBusy(station.id)
    try {
      await window.gamerxp.updateStation({ id: station.id, name, category: editCategory })
      setEditingId(null)
      onDataChanged()
    } catch (error) {
      setErrorFor(station.id, friendlyMessage(error, 'Não foi possível salvar as alterações.'))
    } finally {
      setBusy(null)
    }
  }

  async function handleToggle(station: Station): Promise<void> {
    if (!window.gamerxp) {
      setErrorFor(station.id, 'API local indisponível — abra o app pelo Electron.')
      return
    }

    clearErrorFor(station.id)
    setBusy(station.id)
    try {
      await window.gamerxp.updateStation({ id: station.id, active: !station.active })
      onDataChanged()
    } catch (error) {
      setErrorFor(station.id, friendlyMessage(error, 'Não foi possível alterar o status da estação.'))
    } finally {
      setBusy(null)
    }
  }

  async function handleDelete(station: Station): Promise<void> {
    const occupied = occupiedByStation.get(station.id)
    if (occupied) {
      setErrorFor(station.id, `Não é possível remover esta estação: ocupada por ${occupied}.`)
      setConfirmDeleteId(null)
      return
    }
    if (!window.gamerxp) {
      setErrorFor(station.id, 'API local indisponível — abra o app pelo Electron.')
      setConfirmDeleteId(null)
      return
    }

    clearErrorFor(station.id)
    setBusy(station.id)
    try {
      const result = await window.gamerxp.deleteStation(station.id)
      if (!result.ok) {
        setErrorFor(station.id, 'Estação não encontrada. Atualize os dados e tente novamente.')
        setConfirmDeleteId(null)
        return
      }
      setConfirmDeleteId(null)
      onDataChanged()
    } catch (error) {
      setErrorFor(station.id, friendlyMessage(error, 'Não foi possível remover a estação.'))
      setConfirmDeleteId(null)
    } finally {
      setBusy(null)
    }
  }

  const iconButton =
    'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control border transition disabled:cursor-not-allowed disabled:opacity-40'
  const neutralButton = `${iconButton} border-ink-700 text-ink-400 hover:border-ink-600 hover:text-ink-100`
  const primaryButton = `${iconButton} border-brand-400/40 bg-brand-500/10 text-brand-300 hover:bg-brand-500/20`
  const dangerButton = `${iconButton} border-rose-500/30 text-rose-300 hover:border-rose-400/60 hover:bg-rose-500/10`

  return (
    <section className="space-y-4">
      {/* Resumo compacto da frota */}
      <div className="gx-panel gx-cut flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-3">
        <Stat label="estações" value={kpis.total} tone="text-ink-100" />
        <Stat label="ativas" value={kpis.ativas} tone="text-brand-300" />
        <Stat label="ocupadas" value={kpis.ocupadas} tone="text-amber-300" />
        <Stat label="livres" value={kpis.livres} tone="text-tide-300" />
      </div>

      <div className="gx-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-800 px-5 py-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="gx-title text-base">Mapa do salão</h2>
            <p className="text-xs text-ink-400">
              Frota local de PCs, consoles, VR, VR/Console e kart/kard
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowForm((open) => !open)
              setCreateError(null)
            }}
            className="gx-btn gx-btn-primary"
          >
            {showForm ? <X size={14} /> : <Plus size={14} />}
            {showForm ? 'Fechar' : 'Nova Estação'}
          </button>
        </div>

        <div className="space-y-4 p-4 md:p-5">
          {showForm && (
            <form onSubmit={handleCreate} className="gx-panel space-y-3 bg-ink-950/60 p-4">
              <p className="gx-section-title">Nova estação</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-ink-400">Nome *</span>
                  <input
                    value={formName}
                    onChange={(event) => {
                      setFormName(event.target.value)
                      setCreateError(null)
                    }}
                    placeholder="Ex.: PC-01"
                    className="gx-field"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-ink-400">Categoria</span>
                  <select
                    value={formCategory}
                    onChange={(event) => setFormCategory(event.target.value as StationCategory)}
                    className="gx-field"
                  >
                    {(Object.keys(CATEGORY_META) as StationCategory[]).map((key) => (
                      <option key={key} value={key}>
                        {CATEGORY_META[key].label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-ink-400">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(event) => setFormActive(event.target.checked)}
                  className="h-4 w-4 accent-brand-500"
                />
                Estação ativa
              </label>
              {createError && (
                <p className="flex items-center gap-1.5 text-xs text-rose-300">
                  <AlertCircle size={13} className="shrink-0" /> {createError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false)
                    setCreateError(null)
                  }}
                  className="gx-btn gx-btn-ghost"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={busy === 'create'} className="gx-btn gx-btn-primary">
                  <Check size={14} /> {busy === 'create' ? 'Salvando...' : 'Criar estação'}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar estações por categoria">
              {FILTERS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  aria-pressed={filter === key}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-control border px-3 text-xs font-medium transition',
                    filter === key
                      ? 'border-brand-400/40 bg-brand-500/10 text-brand-300'
                      : 'border-ink-800 bg-transparent text-ink-400 hover:border-ink-700 hover:text-ink-200'
                  )}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>

            <ul className="hidden flex-wrap items-center gap-3 text-xs text-ink-400 md:flex">
              <LegendItem label="Livre" swatch="rounded-[1px] bg-tide-400" />
              <LegendItem label="Ocupada" swatch="rounded-full bg-amber-400" />
              <LegendItem
                label="Inativa"
                swatch="rounded-full border border-dashed border-ink-500"
              />
            </ul>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={filter === 'all' ? 'Nenhuma estação cadastrada' : 'Nenhuma estação nesta categoria'}
              message="Use “Nova Estação” para cadastrar as máquinas da LAN House e acompanhar sua disponibilidade."
            />
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {filtered.map((station) => {
                const meta = CATEGORY_META[station.category]
                const Icon = meta.icon
                const occupied = occupiedByStation.get(station.id)
                const isEditing = editingId === station.id
                const isConfirming = confirmDeleteId === station.id
                const rowBusy = busy === station.id
                const error = rowError[station.id]

                // Estado por forma + texto + cor: livre = contorno sólido e marcador quadrado,
                // ocupada = contorno âmbar e marcador circular cheio, inativa = contorno tracejado.
                const state = !station.active
                  ? {
                      card: 'border-dashed border-ink-700 bg-ink-950/50 hover:border-ink-600',
                      marker: 'rounded-full border border-dashed border-ink-500',
                      label: 'Inativa',
                      labelClass: 'text-ink-400'
                    }
                  : occupied
                    ? {
                        card: 'border-ink-700 bg-ink-900 hover:border-ink-600',
                        marker: 'rounded-full bg-amber-400',
                        label: `Ocupada · ${occupied}`,
                        labelClass: 'text-amber-200'
                      }
                    : {
                        card: 'border-ink-700 bg-ink-900 hover:border-tide-500/50',
                        marker: 'rounded-[1px] bg-tide-400',
                        label: 'Livre',
                        labelClass: 'text-tide-300'
                      }

                return (
                  <li
                    key={station.id}
                    className={cn(
                      'flex min-h-[8rem] min-w-0 flex-col gap-2 rounded-panel border p-3 transition-colors',
                      state.card
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-ink-400">
                        <Icon size={13} className="shrink-0" />
                        <span className="truncate">{meta.label}</span>
                      </span>
                      <span aria-hidden className={cn('h-2.5 w-2.5 shrink-0', state.marker)} />
                    </div>

                    {isEditing ? (
                      <div className="space-y-1.5">
                        <input
                          value={editName}
                          aria-label="Nome da estação"
                          onChange={(event) => setEditName(event.target.value)}
                          className="gx-field min-h-8 px-2 py-1 text-sm"
                        />
                        <select
                          value={editCategory}
                          aria-label="Categoria da estação"
                          onChange={(event) => setEditCategory(event.target.value as StationCategory)}
                          className="gx-field min-h-8 px-2 py-1 text-xs"
                        >
                          {(Object.keys(CATEGORY_META) as StationCategory[]).map((key) => (
                            <option key={key} value={key}>
                              {CATEGORY_META[key].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <p
                          className="truncate font-display text-sm font-bold text-ink-50"
                          title={station.name}
                        >
                          {station.name}
                        </p>
                        <p className={cn('truncate text-xs', state.labelClass)} title={state.label}>
                          {state.label}
                        </p>
                      </div>
                    )}

                    <div className="mt-auto flex items-center gap-1 border-t border-ink-800/70 pt-2">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            disabled={rowBusy}
                            onClick={() => void handleSaveEdit(station)}
                            title="Salvar alterações"
                            aria-label="Salvar alterações"
                            className={primaryButton}
                          >
                            <Check size={15} />
                          </button>
                          <button
                            type="button"
                            disabled={rowBusy}
                            onClick={() => {
                              setEditingId(null)
                              clearErrorFor(station.id)
                            }}
                            title="Cancelar edição"
                            aria-label="Cancelar edição"
                            className={neutralButton}
                          >
                            <X size={15} />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={rowBusy}
                            onClick={() => startEdit(station)}
                            title="Editar"
                            aria-label={`Editar ${station.name}`}
                            className={neutralButton}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            disabled={rowBusy || (station.active && Boolean(occupied))}
                            onClick={() => void handleToggle(station)}
                            title={
                              station.active && occupied
                                ? 'Estação ocupada — encerre ou troque a sessão antes de desativar'
                                : station.active
                                  ? 'Desativar'
                                  : 'Ativar'
                            }
                            aria-label={
                              station.active
                                ? `Desativar ${station.name}`
                                : `Ativar ${station.name}`
                            }
                            className={station.active ? neutralButton : primaryButton}
                          >
                            {station.active ? <PowerOff size={15} /> : <Power size={15} />}
                          </button>
                          {isConfirming ? (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => {
                                setConfirmDeleteId(null)
                                clearErrorFor(station.id)
                              }}
                              title="Cancelar remoção"
                              aria-label="Cancelar remoção"
                              className={cn(neutralButton, 'ml-auto')}
                            >
                              <X size={15} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => {
                                clearErrorFor(station.id)
                                setConfirmDeleteId(station.id)
                              }}
                              title="Remover"
                              aria-label={`Remover ${station.name}`}
                              className={cn(dangerButton, 'ml-auto')}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    {isConfirming && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="min-w-0 flex-1 basis-full truncate text-xs text-amber-200/80">
                          Remover “{station.name}”?
                        </span>
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => void handleDelete(station)}
                          className="gx-btn gx-btn-danger min-h-8 flex-1 px-2 text-xs"
                        >
                          <Check size={13} /> Confirmar?
                        </button>
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => {
                            setConfirmDeleteId(null)
                            clearErrorFor(station.id)
                          }}
                          className="gx-btn gx-btn-ghost min-h-8 px-2 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}

                    {error && (
                      <p className="flex items-start gap-1.5 text-xs leading-snug text-rose-300">
                        <AlertCircle size={13} className="mt-0.5 shrink-0" /> {error}
                      </p>
                    )}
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
