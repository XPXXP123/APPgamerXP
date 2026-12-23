import { useMemo, useState } from 'react'
import {
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Flag,
  Gamepad2,
  Glasses,
  Headset,
  Infinity as InfinityIcon,
  Layers,
  Monitor,
  TriangleAlert,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import type { ClientSession, SessionStatus, Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'

const CATEGORY_META: Record<StationCategory, { label: string; icon: LucideIcon }> = {
  pc: { label: 'PC', icon: Monitor },
  console: { label: 'Console', icon: Gamepad2 },
  vr: { label: 'VR', icon: Glasses },
  vr_console: { label: 'VR/Console', icon: Headset },
  kart_kard: { label: 'Kart / Kard', icon: Flag }
}

const CATEGORY_GROUPS: ReadonlyArray<{ key: StationCategory; label: string }> = [
  { key: 'pc', label: 'PCs' },
  { key: 'console', label: 'Consoles' },
  { key: 'vr', label: 'VRs' },
  { key: 'vr_console', label: 'VR/Console' },
  { key: 'kart_kard', label: 'Kart / Kard' }
]

const STATUS_META: Record<SessionStatus, { label: string; className: string }> = {
  active: { label: 'Ativa', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  paused_incident: { label: 'Em incidente', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  expired_unacked: { label: 'Vencida', className: 'border-rose-500/30 bg-rose-500/10 text-rose-300' },
  finished: { label: 'Encerrada', className: 'border-slate-700 bg-slate-800/60 text-slate-400' }
}

const MINUTE_MS = 60_000
const WARN_MS = 5 * MINUTE_MS
const CAUTION_MS = 10 * MINUTE_MS

function urgencyRank(status: SessionStatus): number {
  if (status === 'expired_unacked') return 0
  if (status === 'active') return 1
  if (status === 'paused_incident') return 2
  return 3
}

function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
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

export interface CorujaoGroupCardProps {
  groupId: string
  sessions: ClientSession[]
  stations: Station[]
  occupiedStationIds: ReadonlySet<string>
  serverTime: number
  onOpenIncident: (session: ClientSession) => void
  onDataChanged: () => void
}

export default function CorujaoGroupCard({
  groupId,
  sessions,
  stations,
  occupiedStationIds,
  serverTime,
  onOpenIncident,
  onDataChanged
}: CorujaoGroupCardProps) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmFinishGroup, setConfirmFinishGroup] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [swappingSessionId, setSwappingSessionId] = useState<string | null>(null)
  const [swapTargetId, setSwapTargetId] = useState('')
  const [confirmFinishSessionId, setConfirmFinishSessionId] = useState<string | null>(null)

  const stationMap = useMemo(
    () => new Map(stations.map((station) => [station.id, station])),
    [stations]
  )

  const sortedSessions = useMemo(() => {
    return [...sessions].sort((a, b) => {
      const nameA = stationMap.get(a.stationId)?.name ?? a.stationId
      const nameB = stationMap.get(b.stationId)?.name ?? b.stationId
      return nameA.localeCompare(nameB, 'pt-BR', { numeric: true })
    })
  }, [sessions, stationMap])

  const uniqueNotes = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const member of sortedSessions) {
      const note = member.notes?.trim()
      if (note && !seen.has(note)) {
        seen.add(note)
        result.push(note)
      }
    }
    return result
  }, [sortedSessions])

  if (sortedSessions.length === 0) return null

  const primarySession = sortedSessions[0]
  const mostUrgentStatus = sortedSessions.reduce<SessionStatus>(
    (current, member) =>
      urgencyRank(member.status) < urgencyRank(current) ? member.status : current,
    sortedSessions[0].status
  )
  const statusMeta = STATUS_META[mostUrgentStatus]
  const isUnlimitedGroup = sortedSessions.some(isCountdownless)

  const nonPausedSessions = sortedSessions.filter((member) => member.status !== 'paused_incident')
  const isAllPaused = nonPausedSessions.length === 0
  const pausedCount = sortedSessions.length - nonPausedSessions.length
  const referenceSessions = isAllPaused ? sortedSessions : nonPausedSessions

  const earliestStartAt = Math.min(...sortedSessions.map((member) => member.startedAt))
  const earliestOriginalStartAt = Math.min(
    ...sortedSessions.map((member) => member.originalStartedAt)
  )
  const hasModifiedStart = sortedSessions.some(
    (member) => member.startedAt !== member.originalStartedAt
  )

  const earliestEndSession = referenceSessions.reduce((earliest, member) =>
    member.expectedEndAt < earliest.expectedEndAt ? member : earliest
  )
  const earliestEndAt = earliestEndSession.expectedEndAt

  const rawRemainingMs = isAllPaused
    ? Math.min(...sortedSessions.map((member) => member.pausedRemainingMs ?? 0))
    : earliestEndAt - serverTime
  const remainingMs = Math.max(0, rawRemainingMs)
  const expired =
    !isUnlimitedGroup &&
    !isAllPaused &&
    (sortedSessions.some((member) => member.status === 'expired_unacked') || rawRemainingMs <= 0)
  const elapsedMs = Math.max(0, serverTime - earliestStartAt)
  const overdueMs = Math.max(0, serverTime - earliestEndAt)
  const pct = clamp((remainingMs / Math.max(1, earliestEndSession.initialDurationMs)) * 100, 0, 100)

  let barClass = 'bg-slate-500'
  if (expired) barClass = 'bg-rose-600'
  else if (isAllPaused) barClass = 'bg-amber-500/70'
  else if (remainingMs > CAUTION_MS) barClass = 'bg-emerald-500'
  else if (remainingMs > WARN_MS) barClass = 'bg-amber-400'
  else barClass = 'bg-rose-500 animate-pulse'

  const remainingLabel = expired ? `+${formatMMSS(overdueMs)} vencido` : formatRemaining(remainingMs)
  const remainingTone = expired
    ? 'text-rose-400'
    : isAllPaused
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

  function extendGroup(addMs: number, key: string): void {
    void runAction(key, () => window.gamerxp.extendSessionGroup({ groupId, addMs }))
  }

  return (
    <li className="gx-card border-violet-500/30 bg-gradient-to-br from-violet-950/20 via-slate-900/60 to-slate-900/50 transition hover:border-violet-400/45">
      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/15 text-violet-300">
              {isUnlimitedGroup ? <InfinityIcon size={18} /> : <Layers size={18} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {primarySession.customerName}
                </p>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-violet-200">
                  {isUnlimitedGroup ? (
                    <InfinityIcon size={11} className="text-emerald-300" />
                  ) : (
                    <Layers size={11} className="text-emerald-300" />
                  )}
                  {isUnlimitedGroup ? 'ILIMITADO' : 'GRUPO'} · {sortedSessions.length} MÁQUINAS
                </span>
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium',
                    statusMeta.className
                  )}
                >
                  {statusMeta.label}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                {sortedSessions.map((member) => {
                  const station = stationMap.get(member.stationId)
                  const category = station ? CATEGORY_META[station.category] : null
                  const StationIcon = category?.icon ?? Monitor
                  const memberUnlimited = isCountdownless(member)
                  const memberExpired =
                    !memberUnlimited &&
                    (member.status === 'expired_unacked' ||
                      (member.status !== 'paused_incident' && member.expectedEndAt <= serverTime))
                  const memberPaused = member.status === 'paused_incident'

                  return (
                    <span
                      key={member.id}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                        memberExpired
                          ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                          : memberPaused
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                            : 'border-slate-700/80 bg-slate-900/80 text-slate-200'
                      )}
                    >
                      <StationIcon
                        size={12}
                        className={cn(
                          'shrink-0',
                          memberExpired
                            ? 'text-rose-300'
                            : memberPaused
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                        )}
                      />
                      <span>{station?.name ?? 'Estação desconhecida'}</span>
                    </span>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
            <div>
              <p className="gx-section-title">Início</p>
              <p className="mt-0.5 font-mono text-sm tabular-nums text-slate-200">
                {formatTime(earliestStartAt)}
              </p>
              {hasModifiedStart && (
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Original {formatTime(earliestOriginalStartAt)}
                </p>
              )}
            </div>
            <div>
              <p className="gx-section-title">{isUnlimitedGroup ? 'Término' : 'Término previsto'}</p>
              <p
                className={cn(
                  'mt-0.5 text-sm tabular-nums text-slate-200',
                  !isUnlimitedGroup && 'font-mono'
                )}
              >
                {isUnlimitedGroup ? 'Manual · Virada 00:00' : formatTime(earliestEndAt)}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-2">
              <p className="gx-section-title">
                {isUnlimitedGroup ? 'Tempo decorrido' : 'Tempo restante'}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'font-mono text-lg font-semibold tabular-nums',
                    isUnlimitedGroup ? 'text-violet-300' : remainingTone
                  )}
                >
                  {isUnlimitedGroup ? formatRemaining(elapsedMs) : remainingLabel}
                </span>
                {!isUnlimitedGroup && isAllPaused && (
                  <span className="gx-badge border-amber-500/30 bg-amber-500/10 text-amber-300">
                    Pausado
                  </span>
                )}
                {!isUnlimitedGroup && !isAllPaused && pausedCount > 0 && (
                  <span className="gx-badge border-amber-500/30 bg-amber-500/10 text-amber-300">
                    {pausedCount} pausada(s)
                  </span>
                )}
                {expired && <CircleAlert size={14} className="shrink-0 text-rose-400" />}
              </div>
            </div>
          </div>

          {!isUnlimitedGroup && (
            <div>
              <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500">
                <span>Progresso do tempo do grupo</span>
                <span className="tabular-nums">{Math.round(pct)}%</span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
                aria-label="Progresso do tempo restante do grupo"
              >
                <div className={cn('h-full rounded-full transition-all', barClass)} style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          {uniqueNotes.length > 0 && (
            <p className="line-clamp-2 text-[11px] italic text-slate-500">
              “{uniqueNotes.join(' · ')}”
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-800 pt-3 lg:w-52 lg:flex-col lg:items-stretch lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
          <p className="gx-section-title hidden lg:block">Ações do grupo</p>
          {!isUnlimitedGroup && (
            <div className="flex w-full flex-wrap gap-1.5">
              {[
                { label: '+15m', key: 'gext15', ms: 15 * MINUTE_MS },
                { label: '+30m', key: 'gext30', ms: 30 * MINUTE_MS },
                { label: '+1h', key: 'gext60', ms: 60 * MINUTE_MS }
              ].map((option) => (
                <button
                  key={option.key}
                  type="button"
                  disabled={busy !== null}
                  onClick={() => extendGroup(option.ms, option.key)}
                  className="flex-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === option.key ? '...' : option.label}
                </button>
              ))}
            </div>
          )}

          {!confirmFinishGroup ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setConfirmFinishSessionId(null)
                setConfirmFinishGroup(true)
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-rose-500/45 bg-gradient-to-r from-violet-500/20 to-rose-500/20 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:from-violet-500/30 hover:to-rose-500/30 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <TriangleAlert size={13} /> {isUnlimitedGroup ? 'Encerrar Ilimitado' : 'Encerrar Grupo'}
            </button>
          ) : (
            <div className="w-full space-y-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 p-2">
              <p className="flex items-start gap-1 text-[10px] font-medium leading-snug text-rose-200">
                <CircleAlert size={12} className="mt-0.5 shrink-0" />
                <span>Encerrar todas as {sortedSessions.length} máquinas?</span>
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void runAction(
                      'finish-group',
                      () => window.gamerxp.finishSessionGroup(groupId),
                      () => setConfirmFinishGroup(false)
                    )
                  }
                  className="flex-1 rounded bg-rose-500 px-2 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === 'finish-group' ? '...' : 'Confirmar'}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirmFinishGroup(false)}
                  className="flex-1 rounded border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-600"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            className={cn(
              'flex w-full items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition',
              expanded
                ? 'border-violet-400/50 bg-violet-500/15 text-violet-200'
                : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-violet-500/40 hover:text-violet-200'
            )}
          >
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            Gerenciar máquinas ({sortedSessions.length})
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-4 space-y-2 border-t border-slate-800 pt-3">
          {sortedSessions.map((member) => {
            const station = stationMap.get(member.stationId)
            const category = station ? CATEGORY_META[station.category] : null
            const StationIcon = category?.icon ?? Monitor
            const memberStatus = STATUS_META[member.status]
            const memberUnlimited = isCountdownless(member)
            const memberPaused = member.status === 'paused_incident'
            const memberRawRemaining = memberPaused
              ? (member.pausedRemainingMs ?? 0)
              : member.expectedEndAt - serverTime
            const memberRemaining = Math.max(0, memberRawRemaining)
            const memberExpired =
              !memberUnlimited &&
              (member.status === 'expired_unacked' || (!memberPaused && memberRawRemaining <= 0))
            const memberOverdue = Math.max(0, serverTime - member.expectedEndAt)
            const memberRemainingLabel = memberExpired
              ? `+${formatMMSS(memberOverdue)} vencido`
              : formatRemaining(memberRemaining)
            const memberTone = memberUnlimited
              ? 'text-violet-300'
              : memberExpired
                ? 'text-rose-400'
                : memberPaused
                  ? 'text-amber-300'
                  : memberRemaining <= WARN_MS
                    ? 'text-rose-300'
                    : memberRemaining <= CAUTION_MS
                      ? 'text-amber-300'
                      : 'text-emerald-300'

            const isSwapping = swappingSessionId === member.id
            const isConfirmingFinish = confirmFinishSessionId === member.id
            const swapOptions = stations.filter(
              (candidate) =>
                candidate.active &&
                candidate.id !== member.stationId &&
                !occupiedStationIds.has(candidate.id)
            )
            const effectiveSwapTargetId = swapOptions.some(
              (candidate) => candidate.id === swapTargetId
            )
              ? swapTargetId
              : ''

            return (
              <div
                key={member.id}
                className="rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-800/80 text-sky-300">
                      <StationIcon size={15} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-semibold text-slate-100">
                          {station?.name ?? 'Estação desconhecida'}
                        </p>
                        {category && (
                          <span className="shrink-0 text-[10px] text-slate-500">
                            · {category.label}
                          </span>
                        )}
                        <span
                          className={cn(
                            'shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium',
                            memberStatus.className
                          )}
                        >
                          {memberStatus.label}
                        </span>
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                        <span className={cn('font-mono font-semibold', memberTone)}>
                          {memberUnlimited
                            ? formatRemaining(Math.max(0, serverTime - member.startedAt))
                            : memberRemainingLabel}
                        </span>
                        <span className="text-slate-500">
                          {memberUnlimited
                            ? 'Manual · Virada 00:00'
                            : `Término ${formatTime(member.expectedEndAt)}`}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        if (isSwapping) {
                          setSwappingSessionId(null)
                          setSwapTargetId('')
                        } else {
                          setSwappingSessionId(member.id)
                          setSwapTargetId('')
                          setConfirmFinishSessionId(null)
                          setError(null)
                        }
                      }}
                      aria-expanded={isSwapping}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
                        isSwapping
                          ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                          : 'border-sky-500/35 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                      )}
                    >
                      <ArrowRightLeft size={12} /> Trocar máquina
                    </button>

                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => onOpenIncident(member)}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Wrench size={12} /> Incidente
                    </button>

                    {!isConfirmingFinish ? (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          setSwappingSessionId(null)
                          setConfirmFinishGroup(false)
                          setConfirmFinishSessionId(member.id)
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/5 px-2.5 py-1.5 text-[11px] font-medium text-rose-300/85 transition hover:bg-rose-500/15 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <TriangleAlert size={12} /> Encerrar
                      </button>
                    ) : (
                      <div className="flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/10 px-1.5 py-1">
                        <span className="px-1 text-[10px] font-medium text-rose-200">
                          Encerrar só esta?
                        </span>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(
                              `finish-${member.id}`,
                              () => window.gamerxp.finishSession(member.id),
                              () => setConfirmFinishSessionId(null)
                            )
                          }
                          className="rounded bg-rose-500 px-2 py-0.5 text-[10px] font-semibold text-slate-950 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {busy === `finish-${member.id}` ? '...' : 'Confirmar'}
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => setConfirmFinishSessionId(null)}
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-slate-600"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {isSwapping && (
                  <div className="mt-2.5 rounded-md border border-sky-500/25 bg-slate-900/80 p-2.5">
                    {swapOptions.length === 0 ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-amber-300/90">
                          Nenhuma estação livre disponível para troca no momento.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSwappingSessionId(null)
                            setSwapTargetId('')
                          }}
                          className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-600"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <select
                          value={effectiveSwapTargetId}
                          onChange={(event) => {
                            setSwapTargetId(event.target.value)
                            setError(null)
                          }}
                          aria-label={`Nova estação para ${station?.name ?? member.stationId}`}
                          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500/50"
                        >
                          <option value="">Selecione a nova estação...</option>
                          {CATEGORY_GROUPS.map((group) => {
                            const groupStations = swapOptions.filter(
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
                            disabled={!effectiveSwapTargetId || busy !== null}
                            onClick={() =>
                              void runAction(
                                `swap-${member.id}`,
                                () =>
                                  window.gamerxp.changeSessionStation({
                                    sessionId: member.id,
                                    newStationId: effectiveSwapTargetId
                                  }),
                                () => {
                                  setSwappingSessionId(null)
                                  setSwapTargetId('')
                                }
                              )
                            }
                            className="rounded-md bg-sky-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {busy === `swap-${member.id}` ? '...' : 'Confirmar'}
                          </button>
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => {
                              setSwappingSessionId(null)
                              setSwapTargetId('')
                              setError(null)
                            }}
                            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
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
