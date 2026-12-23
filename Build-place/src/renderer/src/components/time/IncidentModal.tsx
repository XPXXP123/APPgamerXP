import { useEffect, useState } from 'react'
import {
  ArrowRightLeft,
  CircleAlert,
  Flag,
  Gamepad2,
  Gift,
  Glasses,
  Headset,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Wrench,
  X,
  type LucideIcon
} from 'lucide-react'
import type {
  ClientSession,
  IncidentAction,
  Station,
  StationCategory
} from '@shared/types'
import { cn } from '../../lib/cn'

const MINUTE_MS = 60_000

const CATEGORY_META: Record<StationCategory, { label: string; icon: LucideIcon; group: string }> = {
  pc: { label: 'PC', icon: Monitor, group: 'PCs' },
  console: { label: 'Console', icon: Gamepad2, group: 'Consoles' },
  vr: { label: 'VR', icon: Glasses, group: 'VRs' },
  vr_console: { label: 'VR/Console', icon: Headset, group: 'VR/Console' },
  kart_kard: { label: 'Kart / Kard', icon: Flag, group: 'Kart / Kard' }
}

const CATEGORY_ORDER: StationCategory[] = ['pc', 'console', 'vr', 'vr_console', 'kart_kard']

const QUICK_REASONS = [
  'PC travou / tela azul',
  'Queda de energia',
  'Falha no jogo / atualização',
  'Problema no VR / controle',
  'Troca de máquina',
  'Problema no Kart / Kard'
] as const

function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
}

function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / MINUTE_MS))
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`
  return `${minutes} min`
}

export interface IncidentModalProps {
  session: ClientSession
  stations: Station[]
  occupiedStationIds: Set<string>
  onClose: () => void
  onSaved: () => void
}

export default function IncidentModal({
  session,
  stations,
  occupiedStationIds,
  onClose,
  onSaved
}: IncidentModalProps) {
  const isUnlimited =
    session.mode === 'unlimited' ||
    (session.mode === 'subscriber' && session.initialDurationMs === 0)
  const [action, setAction] = useState<IncidentAction>(() =>
    isUnlimited ? 'station_swap' : 'reset_initial_time'
  )
  const [reason, setReason] = useState('')
  const [newStationId, setNewStationId] = useState('')
  const [bonusMinutes, setBonusMinutes] = useState('15')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    function handleKey(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  const actions: ReadonlyArray<{
    id: IncidentAction
    label: string
    description: string
    icon: LucideIcon
    enabled: boolean
  }> = [
    {
      id: 'reset_initial_time',
      label: 'Repor Tempo Inicial',
      description:
        'Devolve integralmente a duração inicial contratada a partir de agora. O início original é preservado para auditoria.',
      icon: RotateCcw,
      enabled: !isUnlimited
    },
    {
      id: 'pause',
      label: 'Pausar por Falha',
      description: 'Congela o cronômetro até a retomada da sessão.',
      icon: Pause,
      enabled: !isUnlimited && session.status === 'active'
    },
    {
      id: 'resume',
      label: 'Retomar Sessão',
      description: 'Volta a contar o tempo que estava pausado.',
      icon: Play,
      enabled: !isUnlimited && session.status === 'paused_incident'
    },
    {
      id: 'station_swap',
      label: 'Trocar Máquina',
      description: 'Move a sessão para outra estação livre.',
      icon: ArrowRightLeft,
      enabled: true
    },
    {
      id: 'bonus_time',
      label: 'Bônus Manual',
      description: 'Acrescenta minutos extras ao tempo restante.',
      icon: Gift,
      enabled: !isUnlimited
    }
  ]

  const availableStations = stations.filter(
    (station) => station.active && !occupiedStationIds.has(station.id)
  )

  async function handleSubmit(): Promise<void> {
    if (!window.gamerxp) {
      setError('API local indisponível — abra o app pelo Electron.')
      return
    }
    const cleanedReason = reason.trim()
    if (!cleanedReason) {
      setError('Informe o motivo do incidente para confirmar.')
      return
    }
    if (action === 'station_swap' && !newStationId) {
      setError('Selecione a nova máquina.')
      return
    }

    let bonusMs: number | null = null
    if (action === 'bonus_time') {
      const minutes = Number(bonusMinutes)
      if (!Number.isFinite(minutes) || minutes <= 0) {
        setError('Informe uma quantidade válida de minutos para o bônus.')
        return
      }
      bonusMs = Math.round(minutes * MINUTE_MS)
    }

    setBusy(true)
    setError(null)
    try {
      await window.gamerxp.applyIncident({
        sessionId: session.id,
        action,
        reason: cleanedReason,
        newStationId: action === 'station_swap' ? newStationId : null,
        bonusMs
      })
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível aplicar o incidente.')
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/85 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="flex max-h-[94vh] w-full max-w-3xl flex-col rounded-panel border border-ink-700 bg-ink-900"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="incident-modal-title"
      >
        <div className="flex shrink-0 items-start gap-4 px-5 pt-4">
          <div className="min-w-0 flex-1">
            <h2 id="incident-modal-title" className="gx-title">
              Registrar Incidente
            </h2>
            <p className="text-sm text-ink-400">Ações sobre a sessão com registro local para auditoria.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="gx-btn gx-btn-ghost -mr-2 w-9 shrink-0 px-0"
          >
            <X size={18} />
          </button>
        </div>

        <dl
          aria-label="Resumo da sessão"
          className="mx-5 mt-3 grid shrink-0 grid-cols-2 gap-3 min-[700px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_auto_auto] min-[700px]:gap-x-6 border-y border-ink-800 py-2.5"
        >
          <div className="min-w-0">
            <dt className="gx-section-title">Cliente</dt>
            <dd className="truncate text-sm font-semibold text-ink-50" title={session.customerName}>
              {session.customerName}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="gx-section-title">Estação atual</dt>
            <dd className="truncate text-sm font-semibold text-ink-50">
              {stations.find((station) => station.id === session.stationId)?.name ?? session.stationId}
            </dd>
          </div>
          <div>
            <dt className="gx-section-title">Início original</dt>
            <dd className="text-sm text-ink-100">{formatTime(session.originalStartedAt)}</dd>
          </div>
          <div>
            <dt className="gx-section-title">Duração inicial contratada</dt>
            <dd className="text-sm text-ink-100">
              {isUnlimited ? 'Ilimitado' : formatDuration(session.initialDurationMs)}
            </dd>
          </div>
        </dl>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {isUnlimited && (
            <p className="flex items-start gap-2 text-sm leading-relaxed text-royal-200">
              <CircleAlert size={16} className="mt-0.5 shrink-0" />
              <span>
                <strong>Sessão Ilimitada:</strong> apenas <strong>troca de máquina</strong> é permitida.
                Pausar, retomar, repor tempo inicial e conceder bônus estão bloqueados para não alterar
                o encerramento na virada do dia (00:00).
              </span>
            </p>
          )}

          <div className="grid gap-x-6 gap-y-4 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <section aria-labelledby="incident-action-title">
              <h3 id="incident-action-title" className="mb-2 text-sm font-semibold text-ink-100">
                Ação a aplicar
              </h3>
              <div className="divide-y divide-ink-800 overflow-hidden rounded-control border border-ink-700">
                {actions.map((option) => {
                  const Icon = option.icon
                  const selected = action === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      disabled={!option.enabled || busy}
                      aria-pressed={selected}
                      onClick={() => {
                        setAction(option.id)
                        setError(null)
                      }}
                      className={cn(
                        'flex w-full items-start gap-3 px-3 py-2 text-left transition-colors duration-150 -outline-offset-2',
                        selected ? 'bg-brand-950' : 'enabled:hover:bg-ink-800',
                        !option.enabled && 'cursor-not-allowed'
                      )}
                    >
                      <Icon
                        size={17}
                        className={cn(
                          'mt-0.5 shrink-0',
                          selected ? 'text-brand-300' : option.enabled ? 'text-ink-300' : 'text-ink-500'
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span
                            className={cn(
                              'text-sm font-semibold',
                              selected ? 'text-brand-100' : option.enabled ? 'text-ink-100' : 'text-ink-500'
                            )}
                          >
                            {option.label}
                          </span>
                          {option.id === 'reset_initial_time' && !isUnlimited && (
                            <span className="text-xs text-ink-400">Padrão</span>
                          )}
                          {isUnlimited && !option.enabled && (
                            <span className="text-xs text-ink-500">Bloqueado</span>
                          )}
                        </span>
                        <span
                          className={cn(
                            'block text-xs leading-snug',
                            selected ? 'text-ink-300' : option.enabled ? 'text-ink-400' : 'text-ink-500'
                          )}
                        >
                          {option.description}
                          {isUnlimited && !option.enabled ? ' (indisponível em sessão Ilimitada)' : ''}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2',
                          selected ? 'border-brand-400 bg-brand-400' : 'border-ink-600'
                        )}
                      />
                    </button>
                  )
                })}
              </div>
            </section>

            <div className="space-y-4">
              {action === 'station_swap' && (
                <section>
                  <label className="block">
                    <span className="mb-2 block text-sm font-semibold text-ink-100">
                      Nova máquina <span className="font-normal text-ink-400">(apenas estações livres)</span>
                    </span>
                    {availableStations.length === 0 ? (
                      <span className="block text-sm text-amber-300">Nenhuma estação livre no momento.</span>
                    ) : (
                      <select
                        value={newStationId}
                        onChange={(event) => setNewStationId(event.target.value)}
                        className="gx-field"
                      >
                        <option value="">Selecione a estação...</option>
                        {CATEGORY_ORDER.map((category) => {
                          const group = availableStations.filter((station) => station.category === category)
                          if (group.length === 0) return null
                          return (
                            <optgroup key={category} label={CATEGORY_META[category].group}>
                              {group.map((station) => (
                                <option key={station.id} value={station.id}>
                                  {station.name}
                                </option>
                              ))}
                            </optgroup>
                          )
                        })}
                      </select>
                    )}
                  </label>
                </section>
              )}

              {action === 'bonus_time' && (
                <section>
                  <h3 className="mb-2 text-sm font-semibold text-ink-100">Tempo de bônus</h3>
                  <div className="flex items-center gap-1.5">
                    {[10, 15, 30].map((minutes) => {
                      const selected = bonusMinutes === String(minutes)
                      return (
                        <button
                          key={minutes}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setBonusMinutes(String(minutes))}
                          className={cn(
                            'gx-btn px-2.5',
                            selected && 'border-brand-400 bg-brand-950 text-brand-200'
                          )}
                        >
                          +{minutes}m
                        </button>
                      )
                    })}
                    <label className="ml-auto flex items-center gap-2 text-xs text-ink-400">
                      Minutos livres
                      <input
                        type="number"
                        min={1}
                        value={bonusMinutes}
                        onChange={(event) => setBonusMinutes(event.target.value)}
                        className="gx-field w-16 px-2"
                      />
                    </label>
                  </div>
                </section>
              )}

              <section aria-labelledby="incident-reason-title">
                <h3 id="incident-reason-title" className="mb-2 text-sm font-semibold text-ink-100">
                  Motivo
                </h3>
                <textarea
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value)
                    setError(null)
                  }}
                  rows={3}
                  aria-labelledby="incident-reason-title"
                  placeholder="Descreva o que aconteceu (obrigatório)"
                  className="gx-field resize-none py-2"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {QUICK_REASONS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      aria-pressed={reason === chip}
                      onClick={() => {
                        setReason(chip)
                        setError(null)
                      }}
                      className={cn(
                        'gx-btn px-2.5 text-xs font-medium text-ink-200',
                        reason === chip && 'border-brand-400 bg-brand-950 text-brand-200'
                      )}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t border-ink-800 px-5 py-3">
          <div className="min-w-0 flex-1">
            {error ? (
              <p role="alert" className="flex items-center gap-1.5 text-sm text-rose-300">
                <CircleAlert size={15} className="shrink-0" /> {error}
              </p>
            ) : (
              <p className="text-xs text-ink-400">ESC para fechar</p>
            )}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="gx-btn">
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={busy}
            className="gx-btn gx-btn-primary"
          >
            <Wrench size={15} />
            {busy ? 'Salvando...' : 'Aplicar Incidente'}
          </button>
        </div>
      </div>
    </div>
  )
}
