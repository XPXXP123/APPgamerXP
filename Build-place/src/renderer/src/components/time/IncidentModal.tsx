import { useEffect, useState } from 'react'
import {
  ArrowRightLeft,
  CircleAlert,
  Clock,
  Flag,
  Gamepad2,
  Gift,
  Glasses,
  Headset,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  TriangleAlert,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="gx-panel max-h-[92vh] w-full max-w-2xl overflow-y-auto border-amber-500/20"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Registrar incidente"
      >
        <div className="flex items-start gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-300">
            <Wrench size={19} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-amber-200">Registrar Incidente</h2>
            <p className="text-xs text-slate-500">Ações sobre a sessão com registro local para auditoria.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="shrink-0 rounded-md p-1.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {isUnlimited && (
            <p className="flex items-start gap-2 rounded-md border border-violet-500/35 bg-violet-500/10 px-3 py-2 text-xs leading-relaxed text-violet-200">
              <CircleAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                <strong>Sessão Ilimitada:</strong> apenas <strong>troca de máquina</strong> é permitida.
                Pausar, retomar, repor tempo inicial e conceder bônus estão bloqueados para não alterar
                o encerramento na virada do dia (00:00).
              </span>
            </p>
          )}

          <section className="gx-card border-slate-800">
            <p className="gx-section-title mb-3">Resumo da sessão</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              <div className="min-w-0">
                <p className="text-[10px] text-slate-500">Cliente</p>
                <p className="truncate text-sm font-medium text-slate-100">{session.customerName}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] text-slate-500">Estação atual</p>
                <p className="truncate text-sm text-slate-200">
                  {stations.find((station) => station.id === session.stationId)?.name ?? session.stationId}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] text-slate-500">Início original</p>
                <p className="flex items-center gap-1 font-mono text-sm tabular-nums text-slate-200">
                  <Clock size={12} className="text-slate-500" /> {formatTime(session.originalStartedAt)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] text-slate-500">Duração inicial contratada</p>
                <p className="font-mono text-sm tabular-nums text-slate-200">
                  {isUnlimited ? 'Ilimitado' : formatDuration(session.initialDurationMs)}
                </p>
              </div>
            </div>
          </section>

          <section>
            <p className="gx-section-title mb-2">Ação a aplicar</p>
            <div className="space-y-2">
              {actions.map((option) => {
                const Icon = option.icon
                const selected = action === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={!option.enabled || busy}
                    onClick={() => {
                      setAction(option.id)
                      setError(null)
                    }}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition',
                      selected
                        ? 'border-amber-500/50 bg-amber-500/10 ring-1 ring-inset ring-amber-500/20'
                        : 'border-slate-800 bg-slate-900/40 hover:border-slate-700',
                      !option.enabled && 'cursor-not-allowed opacity-40'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                        selected ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400'
                      )}
                    >
                      <Icon size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'text-sm font-semibold',
                            selected ? 'text-amber-200' : 'text-slate-200'
                          )}
                        >
                          {option.label}
                        </span>
                        {option.id === 'reset_initial_time' && !isUnlimited && (
                          <span className="gx-badge border-amber-500/30 bg-amber-500/10 text-amber-300">
                            Padrão
                          </span>
                        )}
                        {isUnlimited && !option.enabled && (
                          <span className="gx-badge border-slate-700 bg-slate-800/70 text-slate-400">
                            Bloqueado
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                        {option.description}
                        {isUnlimited && !option.enabled ? ' (indisponível em sessão Ilimitada)' : ''}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2',
                        selected ? 'border-amber-400 bg-amber-400' : 'border-slate-600'
                      )}
                    />
                  </button>
                )
              })}
            </div>
          </section>

          {action === 'station_swap' && (
            <section>
              <p className="gx-section-title mb-2">Nova máquina (apenas estações livres)</p>
              {availableStations.length === 0 ? (
                <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-200/80">
                  Nenhuma estação livre no momento.
                </p>
              ) : (
                <select
                  value={newStationId}
                  onChange={(event) => setNewStationId(event.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-500/50"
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
            </section>
          )}

          {action === 'bonus_time' && (
            <section>
              <p className="gx-section-title mb-2">Tempo de bônus</p>
              <div className="flex flex-wrap items-center gap-2">
                {[10, 15, 30].map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => setBonusMinutes(String(minutes))}
                    className={cn(
                      'rounded-md border px-3 py-1.5 text-xs font-medium transition',
                      bonusMinutes === String(minutes)
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600'
                    )}
                  >
                    +{minutes}m
                  </button>
                ))}
                <label className="ml-auto flex items-center gap-2 text-xs text-slate-400">
                  Minutos livres
                  <input
                    type="number"
                    min={1}
                    value={bonusMinutes}
                    onChange={(event) => setBonusMinutes(event.target.value)}
                    className="w-20 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm tabular-nums text-slate-100 outline-none focus:border-amber-500/50"
                  />
                </label>
              </div>
            </section>
          )}

          <section>
            <p className="gx-section-title mb-2">Motivo</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setReason(chip)
                    setError(null)
                  }}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] transition',
                    reason === chip
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  )}
                >
                  {chip}
                </button>
              ))}
            </div>
            <textarea
              value={reason}
              onChange={(event) => {
                setReason(event.target.value)
                setError(null)
              }}
              rows={2}
              placeholder="Descreva o que aconteceu (obrigatório)"
              className="mt-2 w-full resize-none rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-amber-500/50"
            />
          </section>

          {error && (
            <p className="flex items-center gap-1.5 rounded-md border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs text-rose-300">
              <CircleAlert size={13} className="shrink-0" /> {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3">
          <span className="mr-auto hidden items-center gap-1.5 text-[11px] text-slate-500 sm:flex">
            <TriangleAlert size={12} className="text-amber-400" /> ESC para fechar
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-md border border-slate-700 bg-slate-800/60 px-4 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-600 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={busy}
            className="rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Salvando...' : 'Aplicar Incidente'}
          </button>
        </div>
      </div>
    </div>
  )
}
