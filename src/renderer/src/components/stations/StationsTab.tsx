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

function KpiCard({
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

function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-500">
        <Monitor size={22} />
      </div>
      <p className="text-sm font-medium text-slate-300">{title}</p>
      <p className="max-w-sm text-xs leading-relaxed text-slate-500">{message}</p>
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

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={Monitor} label="Total" value={kpis.total} tone="text-slate-200" />
        <KpiCard icon={Power} label="Ativas" value={kpis.ativas} tone="text-emerald-300" />
        <KpiCard icon={AlertCircle} label="Ocupadas" value={kpis.ocupadas} tone="text-amber-300" />
        <KpiCard icon={Check} label="Livres" value={kpis.livres} tone="text-sky-300" />
      </div>

      <div className="gx-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold">Estações cadastradas</h2>
            <p className="text-xs text-slate-500">Frota local de PCs, consoles, VR, VR/Console e kart/kard</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowForm((open) => !open)
              setCreateError(null)
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
          >
            {showForm ? <X size={14} /> : <Plus size={14} />}
            {showForm ? 'Fechar' : 'Nova Estação'}
          </button>
        </div>

        <div className="space-y-4 p-5">
          {showForm && (
            <form onSubmit={handleCreate} className="gx-card space-y-3">
              <p className="gx-section-title">Nova estação</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-slate-400">Nome *</span>
                  <input
                    value={formName}
                    onChange={(event) => {
                      setFormName(event.target.value)
                      setCreateError(null)
                    }}
                    placeholder="Ex.: PC-01"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-500/50"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-slate-400">Categoria</span>
                  <select
                    value={formCategory}
                    onChange={(event) => setFormCategory(event.target.value as StationCategory)}
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-emerald-500/50"
                  >
                    {(Object.keys(CATEGORY_META) as StationCategory[]).map((key) => (
                      <option key={key} value={key}>
                        {CATEGORY_META[key].label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(event) => setFormActive(event.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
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
                  className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy === 'create'}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  <Check size={14} /> {busy === 'create' ? 'Salvando...' : 'Criar estação'}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap gap-2">
            {FILTERS.map(({ key, label, icon: Icon }) => (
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
            ))}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={filter === 'all' ? 'Nenhuma estação cadastrada' : 'Nenhuma estação nesta categoria'}
              message="Use “Nova Estação” para cadastrar as máquinas da LAN House e acompanhar sua disponibilidade."
            />
          ) : (
            <ul className="space-y-2">
              {filtered.map((station) => {
                const meta = CATEGORY_META[station.category]
                const Icon = meta.icon
                const occupied = occupiedByStation.get(station.id)
                const isEditing = editingId === station.id
                const isConfirming = confirmDeleteId === station.id
                const rowBusy = busy === station.id
                const error = rowError[station.id]

                return (
                  <li
                    key={station.id}
                    className="rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3 transition hover:border-slate-700"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-800 text-emerald-300">
                        <Icon size={17} />
                      </div>

                      {isEditing ? (
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <input
                            value={editName}
                            onChange={(event) => setEditName(event.target.value)}
                            className="min-w-[10rem] flex-1 rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-sm outline-none focus:border-emerald-500/50"
                          />
                          <select
                            value={editCategory}
                            onChange={(event) => setEditCategory(event.target.value as StationCategory)}
                            className="rounded-md border border-slate-700 bg-slate-950/60 px-2 py-1.5 text-sm outline-none focus:border-emerald-500/50"
                          >
                            {(Object.keys(CATEGORY_META) as StationCategory[]).map((key) => (
                              <option key={key} value={key}>
                                {CATEGORY_META[key].label}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{station.name}</p>
                          <p className="truncate text-xs text-slate-500">{meta.label}</p>
                        </div>
                      )}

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
                      <span
                        className={cn(
                          'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                          occupied
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                        )}
                      >
                        {occupied ? `Ocupada · ${occupied}` : 'Livre'}
                      </span>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => void handleSaveEdit(station)}
                              title="Salvar alterações"
                              className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-1.5 text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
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
                              className="rounded-md border border-slate-700 p-1.5 text-slate-400 transition hover:border-slate-600 disabled:opacity-50"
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
                              className="rounded-md border border-slate-700 p-1.5 text-slate-400 transition hover:border-slate-600 hover:text-slate-200 disabled:opacity-50"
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
                              className={cn(
                                'rounded-md border p-1.5 transition disabled:opacity-50',
                                station.active
                                  ? 'border-slate-700 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              )}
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
                                className="rounded-md border border-slate-700 p-1.5 text-slate-400 transition hover:border-slate-600 disabled:opacity-50"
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
                                className="rounded-md border border-slate-700 p-1.5 text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50"
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {isConfirming && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-xs text-amber-200/80">Remover “{station.name}”?</span>
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => void handleDelete(station)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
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
                          className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-slate-600 disabled:opacity-50"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                    {error && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-rose-300">
                        <AlertCircle size={13} className="shrink-0" /> {error}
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
