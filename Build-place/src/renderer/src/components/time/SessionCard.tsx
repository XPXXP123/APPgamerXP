import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  CalendarClock,
  CircleAlert,
  Crown,
  Flag,
  Gamepad2,
  Glasses,
  Headset,
  Infinity as InfinityIcon,
  Monitor,
  Pause,
  Timer,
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

const STATUS_META: Record<SessionStatus, { label: string; dotClass: string; textClass: string }> = {
  active: { label: 'Ativa', dotClass: 'bg-brand-400', textClass: 'text-ink-300' },
  paused_incident: { label: 'Em incidente', dotClass: 'bg-amber-400', textClass: 'text-amber-300' },
  expired_unacked: { label: 'Vencida', dotClass: 'bg-rose-400', textClass: 'text-rose-300' },
  finished: { label: 'Encerrada', dotClass: 'bg-ink-500', textClass: 'text-ink-400' }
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

/** Botões de +tempo: um bloco único, dividido por linhas. */
export const TIME_BTN_CLASS =
  'gx-btn min-w-14 rounded-none disabled:border-transparent disabled:bg-transparent px-2.5 not-first:-ml-px first:rounded-l-control last:rounded-r-control hover:z-10 focus-visible:z-10'

/** Confirmação de encerramento: único botão vermelho cheio da tela. */
export const CONFIRM_FINISH_CLASS =
  'gx-btn border-rose-400 bg-rose-400 text-ink-950 hover:not-disabled:border-rose-300 hover:not-disabled:bg-rose-300'

export type ClockTone = 'normal' | 'caution' | 'warn' | 'expired' | 'paused' | 'elapsed'

/** Ponto + rótulo do status da sessão. */
export function StatusLabel({ status }: { status: SessionStatus }) {
  const meta = STATUS_META[status]
  // "Ativa" é o normal: o relógio correndo já diz isso na tela.
  if (status === 'active') return <span className="sr-only">{meta.label}</span>
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5', meta.textClass)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
      {meta.label}
    </span>
  )
}

const CLOCK_META: Record<
  ClockTone,
  { caption: string; icon: LucideIcon | null; plate: string; captionClass: string; bar: string; quiet?: boolean }
> = {
  normal: {
    caption: 'Tempo restante',
    icon: null,
    plate: 'text-ink-50',
    captionClass: 'text-ink-400',
    bar: 'bg-brand-500',
    quiet: true
  },
  caution: {
    caption: 'Tempo restante',
    icon: null,
    plate: 'text-amber-300',
    captionClass: 'text-amber-200',
    bar: 'bg-amber-400',
    quiet: true
  },
  warn: {
    caption: 'Acabando',
    icon: Timer,
    plate: 'bg-amber-400 text-ink-950',
    captionClass: 'text-ink-950',
    bar: 'bg-amber-400'
  },
  expired: {
    caption: 'Vencido',
    icon: TriangleAlert,
    plate: 'bg-rose-400 text-ink-950',
    captionClass: 'text-ink-950',
    bar: 'bg-rose-400'
  },
  paused: {
    caption: 'Pausado',
    icon: Pause,
    plate: 'text-amber-300',
    captionClass: 'text-amber-200',
    bar: 'bg-amber-500'
  },
  elapsed: {
    caption: 'Tempo decorrido',
    icon: InfinityIcon,
    plate: 'text-royal-300',
    captionClass: 'text-royal-200',
    bar: 'bg-royal-500'
  }
}

/** Relógio da sessão. A placa só é preenchida quando exige ação (acabando ou vencido). */
export function SessionClock({
  tone,
  value,
  pct,
  progressLabel,
  endAt
}: {
  tone: ClockTone
  value: string
  pct: number | null
  progressLabel: string
  /** Fim previsto; quando avança com o relógio correndo, o ganho aparece sobre a placa. */
  endAt: number
}) {
  const [gain, setGain] = useState<{ id: number; label: string } | null>(null)
  const previousRef = useRef({ endAt, tone })
  useEffect(() => {
    const previous = previousRef.current
    previousRef.current = { endAt, tone }
    const still = (value: ClockTone): boolean => value === 'paused' || value === 'elapsed'
    const added = endAt - previous.endAt
    if (added < MINUTE_MS || still(previous.tone) || still(tone)) return
    setGain({ id: endAt, label: `+${formatCap(Math.round(added / MINUTE_MS) * MINUTE_MS)}` })
  }, [endAt, tone])
  // Nos minutos finais cada segundo bate; fora disso o número só troca.
  const beat = tone === 'warn' || tone === 'expired' ? value : 'calm'
  const meta = CLOCK_META[tone]
  const Icon = meta.icon
  return (
    <>
      <div className="relative w-36 shrink-0 @3xl:w-44">
      <div key={`plate-${gain?.id ?? 0}`} className={cn('gx-cut px-3 py-2', gain && 'gx-pop', meta.plate)} title={pct === null ? undefined : `${Math.round(pct)}% restante`}>
        <p
          key={beat}
          className={cn(
            'gx-clock origin-left whitespace-nowrap',
            value.length > 7 ? 'text-2xl @3xl:text-3xl' : 'text-3xl @3xl:text-4xl',
            beat !== 'calm' && 'gx-tick'
          )}
        >
          {value}
        </p>
        <p
          className={cn(
            meta.quiet ? 'sr-only' : 'mt-1 flex items-center gap-1 text-xs font-semibold',
            meta.captionClass
          )}
        >
          {Icon && <Icon size={13} className={cn('shrink-0', tone === 'expired' && 'animate-pulse')} />}
          {meta.caption}
        </p>
      </div>
      {gain && (
        <span
          key={`gain-${gain.id}`}
          aria-hidden="true"
          className="gx-gain pointer-events-none absolute -top-5 right-0 z-10 @3xl:-top-2 rounded-control bg-brand-400 px-2 py-0.5 font-display text-base font-bold text-ink-950"
        >
          {gain.label}
        </span>
      )}
      </div>
      {/* A divisória da linha é o próprio cronômetro: esvazia da direita para a esquerda. */}
      {pct === null ? (
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-ink-800" />
      ) : (
        <div
          className="absolute inset-x-0 bottom-0 h-0.5 bg-ink-800"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-label={progressLabel}
        >
          <div
            className={cn('h-full w-full origin-left transition-transform duration-200 ease-gx', meta.bar)}
            style={{ transform: `scaleX(${pct / 100})` }}
          />
        </div>
      )}
    </>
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

  const clockTone: ClockTone = isUnlimited
    ? 'elapsed'
    : expired
      ? 'expired'
      : isPaused
        ? 'paused'
        : remainingMs <= WARN_MS
          ? 'warn'
          : remainingMs <= CAUTION_MS
            ? 'caution'
            : 'normal'
  const clockValue = isUnlimited
    ? formatRemaining(elapsedMs)
    : expired
      ? `+${formatMMSS(overdueMs)}`
      : formatRemaining(remainingMs)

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
    <li
      data-flip={session.id}
      data-stations={session.stationId}
      data-urgent={clockTone === 'expired'}
      className="gx-row relative px-3 py-3 last:rounded-b-panel @3xl:px-4 @5xl:py-3.5"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 @3xl:flex-nowrap @3xl:gap-x-4">
        <SessionClock
          tone={clockTone}
          value={clockValue}
          pct={isUnlimited ? null : pct}
          progressLabel="Progresso do tempo restante"
          endAt={session.expectedEndAt}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-1 @5xl:flex-row @5xl:items-center">
          <div className="min-w-0 flex-1 space-y-0.5 @5xl:space-y-1">
            <div className="flex min-w-0 items-center gap-2">
              <p className="truncate text-base font-semibold leading-tight text-ink-50" title={session.customerName}>
                {session.customerName}
              </p>
              {isUnlimited && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-royal-300">
                  <InfinityIcon size={13} /> Ilimitado
                </span>
              )}
              {isSubscriber && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-royal-300">
                  <Crown size={13} /> Assinante
                </span>
              )}
            </div>
            <div className="flex min-w-0 items-center gap-x-2 text-sm @5xl:gap-x-3">
              <span className="flex min-w-0 items-center gap-1.5">
                <StationIcon size={15} className="shrink-0 text-ink-400" />
                <span className="truncate font-semibold text-ink-100" title={station?.name}>
                  {station?.name ?? 'Estação desconhecida'}
                </span>
                {category && !station?.name.toLowerCase().includes(category.label.toLowerCase()) && <span className="shrink-[999] truncate text-xs text-ink-400" title={category.label}>
                    {category.label}
                  </span>}
              </span>
              <span className="shrink-0 text-xs">
                <StatusLabel status={session.status} />
              </span>
            </div>
            {session.notes && (
              <p className="truncate text-xs text-ink-400" title={session.notes}>
                “{session.notes}”
              </p>
            )}
          </div>

          <dl className="flex shrink-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-400 @5xl:w-44 @5xl:flex-col">
            <div className="flex gap-1.5">
              <dt>Início</dt>
              <dd className="font-medium text-ink-200">
                {formatTime(session.startedAt)}
                {session.startedAt !== session.originalStartedAt && (
                  <span className="ml-1.5 font-normal text-ink-400">
                    Original {formatTime(session.originalStartedAt)}
                  </span>
                )}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{isUnlimited ? 'Término' : 'Término previsto'}</dt>
              <dd className="font-medium text-ink-200">
                {isUnlimited ? 'Manual · Virada 00:00' : formatTime(session.expectedEndAt)}
              </dd>
            </div>
            {reservationBadgeText && (
              <div className="flex items-start gap-1 text-tide-300">
                <dt className="sr-only">Reserva</dt>
                <CalendarClock size={13} className="mt-px shrink-0" />
                <dd>{reservationBadgeText}</dd>
              </div>
            )}
          </dl>
        </div>

        <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-y-1.5 @3xl:w-70 @6xl:w-auto @6xl:flex-nowrap">
          {!isUnlimited && (
            <div className="flex @6xl:mr-2" role="group" aria-label="Adicionar tempo">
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
                    className={TIME_BTN_CLASS}
                  >
                    {busy === option.key ? '...' : option.label}
                  </button>
                )
              })}
            </div>
          )}

          <div className="contents">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => onOpenIncident(session)}
              className="gx-btn gx-btn-ghost px-2.5"
            >
              <Wrench size={15} /> Incidente
            </button>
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
              className={cn('gx-btn gx-btn-ghost whitespace-nowrap px-2.5', showSwap && 'bg-ink-800 text-ink-50')}
            >
              <ArrowRightLeft size={15} /> Trocar máquina
            </button>
            <span
              aria-hidden="true"
              className={cn('mx-1.5 h-5 w-px bg-ink-700', isUnlimited && 'hidden @6xl:block')}
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setShowSwap(false)
                setConfirmFinish(true)
              }}
              aria-expanded={confirmFinish}
              className={cn('gx-btn px-2.5', expired || confirmFinish ? 'gx-btn-danger' : 'gx-btn-ghost')}
            >
              Encerrar
            </button>
          </div>
        </div>
      </div>

      {confirmFinish && (
        <div className="gx-drop mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-ink-700 pt-3">
          <p className="mr-1 flex items-center gap-1.5 text-sm font-medium text-rose-200">
            <CircleAlert size={15} className="shrink-0" /> Encerrar esta sessão?
          </p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setConfirmFinish(false)}
            className="gx-btn"
          >
            Cancelar
          </button>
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
            className={CONFIRM_FINISH_CLASS}
          >
            {busy === 'finish' ? '...' : 'Confirmar'}
          </button>
        </div>
      )}

      {showSwap && (
        <div className="gx-drop mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ink-700 pt-3">
          <p className="text-sm font-medium text-ink-100">
            Trocar máquina
            <span className="block text-xs font-normal text-ink-400">
              {isUnlimited
                ? 'Mantém tempo decorrido e status, sem incidente'
                : 'Mantém tempo restante e status, sem incidente'}
            </span>
          </p>
          {availableStations.length === 0 ? (
            <>
              <p className="flex-1 text-sm text-amber-300">
                Nenhuma estação livre disponível para troca no momento.
              </p>
              <button
                type="button"
                onClick={() => {
                  setShowSwap(false)
                  setTargetStationId('')
                  setError(null)
                }}
                className="gx-btn"
              >
                Cancelar
              </button>
            </>
          ) : (
            <div className="flex min-w-60 flex-1 flex-wrap items-center gap-2">
              <select
                value={effectiveTargetStationId}
                onChange={(event) => {
                  setTargetStationId(event.target.value)
                  setError(null)
                }}
                aria-label="Selecionar nova estação"
                className="gx-field min-w-40 flex-1"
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
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setShowSwap(false)
                  setTargetStationId('')
                  setError(null)
                }}
                className="gx-btn"
              >
                Cancelar
              </button>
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
                className="gx-btn gx-btn-primary"
              >
                {busy === 'swap' ? '...' : 'Confirmar'}
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm text-rose-300">
          <CircleAlert size={14} className="shrink-0" /> {error}
        </p>
      )}
    </li>
  )
}
