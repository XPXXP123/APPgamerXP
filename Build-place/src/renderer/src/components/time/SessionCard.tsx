import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  CalendarClock,
  CircleAlert,
  Clock,
  Crown,
  Flag,
  Gamepad2,
  Glasses,
  Headset,
  Infinity as InfinityIcon,
  Monitor,
  TriangleAlert,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import type { PlaceAvailability } from '@shared/place'
import type { ClientSession, SessionStatus, Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'

const CATEGORY_META: Record<StationCategory, { label: string; icon: LucideIcon }> = {
  pc: { label: 'PC', icon: Monitor },
  console: { label: 'Console', icon: Gamepad2 },
  vr: { label: 'VR', icon: Glasses },
  vr_console: { label: 'VR/Console', icon: Headset },
  kart_kard: { label: 'Kart / Kard', icon: Flag }
}

const STATUS_META: Record<SessionStatus, { label: string; className: string }> = {
  active: { label: 'Ativa', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  paused_incident: { label: 'Em incidente', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  expired_unacked: { label: 'Vencida', className: 'border-rose-500/30 bg-rose-500/10 text-rose-300' },
  finished: { label: 'Encerrada', className: 'border-slate-700 bg-slate-800/60 text-slate-400' }
}

const MINUTE_MS = 60_000
const WARN_MS = 5 * MINUTE_MS
const CAUTION_MS = 10 * MINUTE_MS
const AVAILABILITY_HORIZON_MS = 24 * 60 * MINUTE_MS
const AVAILABILITY_REFRESH_MS = 30_000

const CATEGORY_GROUPS: ReadonlyArray<{ key: StationCategory; label: string }> = [
  { key: 'pc', label: 'PCs' },
  { key: 'console', label: 'Consoles' },
  { key: 'vr', label: 'VRs' },
  { key: 'vr_console', label: 'VR/Console' },
  { key: 'kart_kard', label: 'Kart / Kard' }
]

function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
}

function formatCap(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / MINUTE_MS))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}min` : `${hours}h`
  return `${minutes}min`
}

function formatMMSS(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/** MM:SS quando < 1h; Xh YYm quando >= 1h. */
function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  if (hours > 0) {
    const minutes = Math.floor((total % 3600) / 60)
    return `${hours}h ${String(minutes).padStart(2, '0')}m`
  }
  return formatMMSS(total * 1000)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Sessões sem contagem regressiva: Ilimitado ou assinante sem cota fixa. */
function isCountdownless(session: ClientSession): boolean {
  return (
    session.mode === 'unlimited' ||
    (session.mode === 'subscriber' && session.initialDurationMs === 0)
  )
}

export interface SessionCardProps {
  session: ClientSession
  station?: Station
  stations?: Station[]
  occupiedStationIds?: ReadonlySet<string>
  serverTime: number
  onOpenIncident: (session: ClientSession) => void
  onDataChanged: () => void
}

export default function SessionCard({
  session,
  station,
  stations,
  occupiedStationIds,
  serverTime,
  onOpenIncident,
  onDataChanged
}: SessionCardProps) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmFinish, setConfirmFinish] = useState(false)
  const [showSwap, setShowSwap] = useState(false)
  const [targetStationId, setTargetStationId] = useState('')
  const [availability, setAvailability] = useState<PlaceAvailability | null>(null)

  const isUnlimited = isCountdownless(session)
  const isSubscriber = session.mode === 'subscriber'

  const availableStations = useMemo(
    () =>
      (stations ?? []).filter(
        (candidate) =>
          candidate.active &&
          candidate.id !== session.stationId &&
          !(occupiedStationIds?.has(candidate.id))
      ),
    [stations, session.stationId, occupiedStationIds]
  )

  const effectiveTargetStationId = availableStations.some(
    (candidate) => candidate.id === targetStationId
  )
    ? targetStationId
    : ''

  const isPaused = session.status === 'paused_incident'
  const elapsedMs = Math.max(0, serverTime - session.startedAt)
  const rawRemainingMs = isPaused
    ? (session.pausedRemainingMs ?? 0)
    : session.expectedEndAt - serverTime
  const remainingMs = Math.max(0, rawRemainingMs)
  const expired = !isUnlimited && (session.status === 'expired_unacked' || rawRemainingMs <= 0)
  const overdueMs = Math.max(0, serverTime - session.expectedEndAt)
  const pct = clamp((remainingMs / Math.max(1, session.initialDurationMs)) * 100, 0, 100)

  const category = station ? CATEGORY_META[station.category] : null
  const StationIcon = category?.icon ?? Monitor
  const status = STATUS_META[session.status]

  // Espelha domainService.projectedExtensionStart: consulta a capacidade a partir
  // do fim projetado da sessão para não invadir reservas futuras.
  const extensionStartAt = isPaused
    ? serverTime + remainingMs
    : session.status === 'expired_unacked'
      ? serverTime
      : Math.max(serverTime, session.expectedEndAt)
  const extensionAnchor = Math.floor(extensionStartAt / AVAILABILITY_REFRESH_MS) * AVAILABILITY_REFRESH_MS
  const extensionStartAtRef = useRef(extensionStartAt)
  useEffect(() => {
    extensionStartAtRef.current = extensionStartAt
  }, [extensionStartAt])

  const refreshAvailability = useCallback(async () => {
    const api = window.gamerxp
    if (!api) {
      setAvailability(null)
      return
    }
    const from = extensionStartAtRef.current
    try {
      const result = await api.getBookingAvailability({
        mode: 'specific_stations',
        stationIds: [session.stationId],
        from,
        to: from + AVAILABILITY_HORIZON_MS
      })
      setAvailability(result)
    } catch {
      setAvailability(null)
    }
  }, [session.stationId])

  // Atualiza a cada 30s (sem consultar a cada tick) e quando a sessão muda.
  // Sessões sem contagem regressiva não aceitam extensão.
  useEffect(() => {
    if (isUnlimited) {
      setAvailability(null)
      return
    }
    void refreshAvailability()
  }, [
    isUnlimited,
    refreshAvailability,
    extensionAnchor,
    session.status,
    session.expectedEndAt,
    session.pausedRemainingMs
  ])

  useEffect(() => {
    const api = window.gamerxp
    if (!api) return
    return api.onBookingsUpdate(() => void refreshAvailability())
  }, [refreshAvailability])

  const maxExtendMs = availability?.maxAllocatableMs ?? Infinity
  const restrictedByBooking = availability !== null && availability.maxAllocatableMs < AVAILABILITY_HORIZON_MS - MINUTE_MS
  const nextReservationAt =
    availability?.windows.find((window) => window.freeCount < 1)?.startsAt ??
    (restrictedByBooking ? extensionStartAt + (availability?.maxAllocatableMs ?? 0) : null)
  const reservationBadgeText = restrictedByBooking
    ? maxExtendMs < MINUTE_MS || availability?.stations?.[0]?.reservedNow
      ? 'Reservado · extensão bloqueada'
      : `Reservado às ${formatTime(nextReservationAt ?? extensionStartAt)} · máx ${formatCap(maxExtendMs)}`
    : null

  let barClass = 'bg-slate-500'
  if (expired) barClass = 'bg-rose-600'
  else if (isPaused) barClass = 'bg-amber-500/70'
  else if (remainingMs > CAUTION_MS) barClass = 'bg-emerald-500'
  else if (remainingMs > WARN_MS) barClass = 'bg-amber-400'
  else barClass = 'bg-rose-500 animate-pulse'

  const remainingLabel = expired ? `+${formatMMSS(overdueMs)} vencido` : formatRemaining(remainingMs)
  const remainingTone = expired
    ? 'text-rose-400'
    : isPaused
      ? 'text-amber-300'
      : remainingMs <= WARN_MS
        ? 'text-rose-300'
        : remainingMs <= CAUTION_MS
          ? 'text-amber-300'
          : 'text-emerald-300'

  async function runAction(
    key: string,
    fn: () => Promise<unknown>,
    onSuccess?: () => void
  ): Promise<void> {
    if (!window.gamerxp) {
      setError('API local indisponível — abra o app pelo Electron.')
      return
    }
    setBusy(key)
    setError(null)
    try {
      await fn()
      onSuccess?.()
      onDataChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir a ação.')
    } finally {
      setBusy(null)
    }
  }

  function extend(addMs: number, key: string): void {
    void runAction(key, () =>
      window.gamerxp.extendSession({ sessionId: session.id, addMs })
    )
  }

  return (
    <li className="gx-card transition hover:border-slate-700">
      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-start gap-3">
            <div
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                isSubscriber
                  ? 'bg-violet-500/15 text-violet-300 ring-1 ring-violet-500/20'
                  : 'bg-emerald-500/10 text-emerald-300'
              )}
            >
              {isSubscriber ? <Crown size={18} /> : <Clock size={18} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-semibold text-slate-100">{session.customerName}</p>
                {isUnlimited && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-300">
                    <InfinityIcon size={10} />
                    Ilimitado
                  </span>
                )}
                {isSubscriber && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/45 bg-gradient-to-r from-violet-500/20 to-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    <Crown size={10} className="text-amber-300" />
                    Assinante
                  </span>
                )}
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium',
                    status.className
                  )}
                >
                  {status.label}
                </span>
              </div>
              <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-400">
                <StationIcon size={13} className="shrink-0 text-sky-300" />
                <span className="truncate">{station?.name ?? 'Estação desconhecida'}</span>
                {category && <span className="shrink-0 text-slate-500">· {category.label}</span>}
              </p>
              {reservationBadgeText && (
                <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-200">
                  <CalendarClock size={10} className="shrink-0" />
                  {reservationBadgeText}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
            <div>
              <p className="gx-section-title">Início</p>
              <p className="mt-0.5 font-mono text-sm tabular-nums text-slate-200">
                {formatTime(session.startedAt)}
              </p>
              {session.startedAt !== session.originalStartedAt && (
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Original {formatTime(session.originalStartedAt)}
                </p>
              )}
            </div>
            <div>
              <p className="gx-section-title">{isUnlimited ? 'Término' : 'Término previsto'}</p>
              <p
                className={cn(
                  'mt-0.5 text-sm tabular-nums text-slate-200',
                  !isUnlimited && 'font-mono'
                )}
              >
                {isUnlimited ? 'Manual · Virada 00:00' : formatTime(session.expectedEndAt)}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-2">
              <p className="gx-section-title">{isUnlimited ? 'Tempo decorrido' : 'Tempo restante'}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'font-mono text-lg font-semibold tabular-nums',
                    isUnlimited ? 'text-violet-300' : remainingTone
                  )}
                >
                  {isUnlimited ? formatRemaining(elapsedMs) : remainingLabel}
                </span>
                {!isUnlimited && isPaused && (
                  <span className="gx-badge border-amber-500/30 bg-amber-500/10 text-amber-300">
                    Pausado
                  </span>
                )}
                {expired && <CircleAlert size={14} className="shrink-0 text-rose-400" />}
              </div>
            </div>
          </div>

          {!isUnlimited && (
            <div>
              <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500">
                <span>Progresso do tempo</span>
                <span className="tabular-nums">{Math.round(pct)}%</span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
                aria-label="Progresso do tempo restante"
              >
                <div className={cn('h-full rounded-full transition-all', barClass)} style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          {session.notes && (
            <p className="line-clamp-2 text-[11px] italic text-slate-500">“{session.notes}”</p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-800 pt-3 lg:w-48 lg:flex-col lg:items-stretch lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
          <p className="gx-section-title hidden lg:block">Ações rápidas</p>
          {!isUnlimited && (
            <div className="flex w-full flex-wrap gap-1.5">
              {[
                { label: '+15m', key: 'ext15', ms: 15 * MINUTE_MS },
                { label: '+30m', key: 'ext30', ms: 30 * MINUTE_MS },
                { label: '+1h', key: 'ext60', ms: 60 * MINUTE_MS }
              ].map((option) => {
                const blockedByBooking = option.ms > maxExtendMs
                return (
                  <button
                    key={option.key}
                    type="button"
                    disabled={busy !== null || blockedByBooking}
                    title={
                      blockedByBooking
                        ? reservationBadgeText ?? 'Extensão limitada por reserva futura'
                        : undefined
                    }
                    onClick={() => extend(option.ms, option.key)}
                    className="flex-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy === option.key ? '...' : option.label}
                  </button>
                )
              })}
            </div>
          )}

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              setShowSwap((open) => {
                const next = !open
                if (next) {
                  setConfirmFinish(false)
                  setTargetStationId('')
                  setError(null)
                }
                return next
              })
            }}
            aria-expanded={showSwap}
            className={cn(
              'flex w-full items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
              showSwap
                ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                : 'border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
            )}
          >
            <ArrowRightLeft size={14} /> Trocar máquina
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => onOpenIncident(session)}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Wrench size={14} /> Incidente
          </button>

          {!confirmFinish ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setShowSwap(false)
                setConfirmFinish(true)
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-medium text-rose-300/80 transition hover:bg-rose-500/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <TriangleAlert size={13} /> Encerrar
            </button>
          ) : (
            <div className="w-full space-y-1.5 rounded-md border border-rose-500/30 bg-rose-500/5 p-1.5">
              <p className="flex items-center gap-1 px-1 text-[10px] font-medium text-rose-200">
                <CircleAlert size={12} /> Encerrar esta sessão?
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction(
                      'finish',
                      () => window.gamerxp.finishSession(session.id),
                      () => setConfirmFinish(false)
                    )
                  }
                  className="flex-1 rounded bg-rose-500 px-2 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === 'finish' ? '...' : 'Confirmar'}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirmFinish(false)}
                  className="flex-1 rounded border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-600"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {showSwap && (
        <div className="mt-3 rounded-lg border border-sky-500/25 bg-slate-950/60 p-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-sky-200">
            <ArrowRightLeft size={13} className="shrink-0 text-sky-300" />
            <span>Trocar máquina</span>
            <span className="text-[11px] font-normal text-slate-500">
              {isUnlimited
                ? '(mantém tempo decorrido e status, sem incidente)'
                : '(mantém tempo restante e status, sem incidente)'}
            </span>
          </div>

          {availableStations.length === 0 ? (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-amber-300/90">
                Nenhuma estação livre disponível para troca no momento.
              </p>
              <button
                type="button"
                onClick={() => {
                  setShowSwap(false)
                  setTargetStationId('')
                  setError(null)
                }}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-600"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                value={effectiveTargetStationId}
                onChange={(event) => {
                  setTargetStationId(event.target.value)
                  setError(null)
                }}
                aria-label="Selecionar nova estação"
                className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500/50"
              >
                <option value="">Selecione a nova estação...</option>
                {CATEGORY_GROUPS.map((group) => {
                  const groupStations = availableStations.filter(
                    (candidate) => candidate.category === group.key
                  )
                  if (groupStations.length === 0) return null
                  return (
                    <optgroup key={group.key} label={group.label}>
                      {groupStations.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.name}
                        </option>
                      ))}
                    </optgroup>
                  )
                })}
              </select>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  disabled={!effectiveTargetStationId || busy !== null}
                  onClick={() =>
                    void runAction(
                      'swap',
                      () =>
                        window.gamerxp.changeSessionStation({
                          sessionId: session.id,
                          newStationId: effectiveTargetStationId
                        }),
                      () => {
                        setShowSwap(false)
                        setTargetStationId('')
                      }
                    )
                  }
                  className="rounded-md bg-sky-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === 'swap' ? '...' : 'Confirmar'}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setShowSwap(false)
                    setTargetStationId('')
                    setError(null)
                  }}
                  className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="mt-2 flex items-center gap-1.5 border-t border-rose-500/10 pt-2 text-[11px] text-rose-300">
          <CircleAlert size={12} className="shrink-0" /> {error}
        </p>
      )}
    </li>
  )
}
