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
  Pause,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import type { ClientSession, SessionStatus, Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'
import { CONFIRM_FINISH_CLASS, SessionClock, StatusLabel, TIME_BTN_CLASS, type ClockTone } from './SessionCard'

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

  const clockTone: ClockTone = isUnlimitedGroup
    ? 'elapsed'
    : expired
      ? 'expired'
      : isAllPaused
        ? 'paused'
        : remainingMs <= WARN_MS
          ? 'warn'
          : remainingMs <= CAUTION_MS
            ? 'caution'
            : 'normal'
  const clockValue = isUnlimitedGroup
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

  function extendGroup(addMs: number, key: string): void {
    void runAction(key, () => window.gamerxp.extendSessionGroup({ groupId, addMs }))
  }

  return (
    <li
      data-flip={groupId}
      data-stations={sortedSessions.map((member) => member.stationId).join(' ')}
      data-urgent={clockTone === 'expired'}
      className="gx-row relative px-3 py-3 last:rounded-b-panel @3xl:px-4 @5xl:py-3.5"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 @3xl:flex-nowrap @3xl:gap-x-4">
        <SessionClock
          key={sortedSessions.length}
          tone={clockTone}
          value={clockValue}
          pct={isUnlimitedGroup ? null : pct}
          progressLabel="Progresso do tempo restante do grupo"
          endAt={earliestEndAt}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-1 @5xl:flex-row @5xl:items-center">
          <div className="min-w-0 flex-1 space-y-0.5 @5xl:space-y-1">
            <p
              className="line-clamp-2 text-base font-semibold leading-tight text-ink-50"
              title={primarySession.customerName}
            >
              {primarySession.customerName}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 text-sm font-semibold',
                  isUnlimitedGroup ? 'text-royal-300' : 'text-ink-100'
                )}
              >
                {isUnlimitedGroup ? (
                  <InfinityIcon size={15} className="shrink-0" />
                ) : (
                  <Layers size={15} className="shrink-0 text-ink-400" />
                )}
                {isUnlimitedGroup ? 'Ilimitado' : 'Grupo'} · {sortedSessions.length} máquinas
              </span>
              <StatusLabel status={mostUrgentStatus} />
              {!isUnlimitedGroup && !isAllPaused && pausedCount > 0 && (
                <span className="font-medium text-amber-300">{pausedCount} pausada(s)</span>
              )}
            </div>
            <ul className="grid grid-cols-1 gap-x-2 @md:grid-cols-2 gap-y-0.5 text-xs font-medium @5xl:flex @5xl:flex-wrap @5xl:gap-x-3">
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
                const MemberIcon = memberExpired ? CircleAlert : memberPaused ? Pause : StationIcon
                return (
                  <li
                    key={member.id}
                    className={cn(
                      'inline-flex min-w-0 items-center gap-1',
                      memberExpired ? 'text-rose-300' : memberPaused ? 'text-amber-300' : 'text-ink-200'
                    )}
                  >
                    <MemberIcon
                      size={13}
                      className={cn('shrink-0', !memberExpired && !memberPaused && 'text-ink-400')}
                    />
                    <span className="truncate" title={station?.name}>
                      {station?.name.split(' · ')[0] ?? 'Estação desconhecida'}
                    </span>
                  </li>
                )
              })}
            </ul>
            {uniqueNotes.length > 0 && (
              <p className="truncate text-xs text-ink-400" title={uniqueNotes.join(' · ')}>
                “{uniqueNotes.join(' · ')}”
              </p>
            )}
          </div>

          <dl className="flex shrink-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-400 @5xl:w-44 @5xl:flex-col">
            <div className="flex gap-1.5">
              <dt>Início</dt>
              <dd className="font-medium text-ink-200">
                {formatTime(earliestStartAt)}
                {hasModifiedStart && (
                  <span className="ml-1.5 font-normal text-ink-400">
                    Original {formatTime(earliestOriginalStartAt)}
                  </span>
                )}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{isUnlimitedGroup ? 'Término' : 'Término previsto'}</dt>
              <dd className="font-medium text-ink-200">
                {isUnlimitedGroup ? 'Manual · Virada 00:00' : formatTime(earliestEndAt)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-1.5 @3xl:w-auto @3xl:flex-col @3xl:flex-nowrap @3xl:items-end @6xl:flex-row @6xl:items-center @6xl:gap-2">
          {!isUnlimitedGroup && (
            <div className="flex" role="group" aria-label="Adicionar tempo ao grupo">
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
                  className={TIME_BTN_CLASS}
                >
                  {busy === option.key ? '...' : option.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => setExpanded((open) => !open)}
              aria-expanded={expanded}
              className={cn('gx-btn gx-btn-ghost whitespace-nowrap px-2.5', expanded && 'bg-ink-800 text-ink-50')}
            >
              {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              Gerenciar máquinas ({sortedSessions.length})
            </button>
            <span aria-hidden="true" className="mx-1.5 h-5 w-px bg-ink-700" />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setConfirmFinishSessionId(null)
                setConfirmFinishGroup(true)
              }}
              aria-expanded={confirmFinishGroup}
              className={cn(
                'gx-btn whitespace-nowrap px-2.5',
                expired || confirmFinishGroup ? 'gx-btn-danger' : 'gx-btn-ghost'
              )}
            >
              {isUnlimitedGroup ? 'Encerrar Ilimitado' : 'Encerrar Grupo'}
            </button>
          </div>
        </div>
      </div>

      {confirmFinishGroup && (
        <div className="gx-drop mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-ink-700 pt-3">
          <p className="mr-1 flex items-center gap-1.5 text-sm font-medium text-rose-200">
            <CircleAlert size={15} className="shrink-0" />
            Encerrar todas as {sortedSessions.length} máquinas?
          </p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setConfirmFinishGroup(false)}
            className="gx-btn"
          >
            Cancelar
          </button>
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
            className={CONFIRM_FINISH_CLASS}
          >
            {busy === 'finish-group' ? '...' : 'Confirmar'}
          </button>
        </div>
      )}

      {expanded && (
        <ul className="mt-3 divide-y divide-ink-800 border-t border-ink-700">
          {sortedSessions.map((member) => {
            const station = stationMap.get(member.stationId)
            const category = station ? CATEGORY_META[station.category] : null
            const StationIcon = category?.icon ?? Monitor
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
            const memberTone = memberUnlimited
              ? 'text-royal-300'
              : memberExpired
                ? 'text-rose-300'
                : memberPaused || memberRemaining <= CAUTION_MS
                  ? 'text-amber-300'
                  : 'text-ink-50'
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
              <li key={member.id} className="py-2 last:pb-0">
                <div className="flex items-center gap-4">
                  <div className="w-44 shrink-0 px-3">
                    <p className={cn('gx-clock whitespace-nowrap text-xl', memberTone)}>
                      {memberUnlimited
                        ? formatRemaining(Math.max(0, serverTime - member.startedAt))
                        : memberExpired
                          ? `+${formatMMSS(memberOverdue)}`
                          : formatRemaining(memberRemaining)}
                      {memberExpired && (
                        <span className="ml-1.5 font-body text-xs font-medium">vencido</span>
                      )}
                    </p>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="flex min-w-0 items-center gap-1.5 text-sm">
                      <StationIcon size={15} className="shrink-0 text-ink-400" />
                      <span className="truncate font-semibold text-ink-100">
                        {station?.name ?? 'Estação desconhecida'}
                      </span>
                      {category && <span className="shrink-0 text-xs text-ink-400">{category.label}</span>}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-ink-400">
                      <StatusLabel status={member.status} />
                      <span>
                        {memberUnlimited
                          ? 'Manual · Virada 00:00'
                          : `Término ${formatTime(member.expectedEndAt)}`}
                      </span>
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center">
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
                        'gx-btn gx-btn-ghost whitespace-nowrap px-2.5',
                        isSwapping && 'bg-ink-800 text-ink-50'
                      )}
                    >
                      <ArrowRightLeft size={15} /> Trocar máquina
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => onOpenIncident(member)}
                      className="gx-btn gx-btn-ghost px-2.5"
                    >
                      <Wrench size={15} /> Incidente
                    </button>
                    <span aria-hidden="true" className="mx-1.5 h-5 w-px bg-ink-700" />
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        setSwappingSessionId(null)
                        setConfirmFinishGroup(false)
                        setConfirmFinishSessionId(member.id)
                      }}
                      aria-expanded={isConfirmingFinish}
                      className={cn('gx-btn px-2.5', isConfirmingFinish ? 'gx-btn-danger' : 'gx-btn-ghost')}
                    >
                      Encerrar
                    </button>
                  </div>
                </div>

                {isConfirmingFinish && (
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                    <p className="mr-1 flex items-center gap-1.5 text-sm font-medium text-rose-200">
                      <CircleAlert size={15} className="shrink-0" /> Encerrar só esta?
                    </p>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => setConfirmFinishSessionId(null)}
                      className="gx-btn"
                    >
                      Cancelar
                    </button>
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
                      className={CONFIRM_FINISH_CLASS}
                    >
                      {busy === `finish-${member.id}` ? '...' : 'Confirmar'}
                    </button>
                  </div>
                )}

                {isSwapping && (
                  <div className="mt-2 flex items-center gap-2">
                    {swapOptions.length === 0 ? (
                      <>
                        <p className="flex-1 text-sm text-amber-300">
                          Nenhuma estação livre disponível para troca no momento.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSwappingSessionId(null)
                            setSwapTargetId('')
                          }}
                          className="gx-btn"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <select
                          value={effectiveSwapTargetId}
                          onChange={(event) => {
                            setSwapTargetId(event.target.value)
                            setError(null)
                          }}
                          aria-label={`Nova estação para ${station?.name ?? member.stationId}`}
                          className="gx-field min-w-0 flex-1"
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
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => {
                            setSwappingSessionId(null)
                            setSwapTargetId('')
                            setError(null)
                          }}
                          className="gx-btn"
                        >
                          Cancelar
                        </button>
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
                          className="gx-btn gx-btn-primary"
                        >
                          {busy === `swap-${member.id}` ? '...' : 'Confirmar'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-sm text-rose-300">
          <CircleAlert size={14} className="shrink-0" /> {error}
        </p>
      )}
    </li>
  )
}
