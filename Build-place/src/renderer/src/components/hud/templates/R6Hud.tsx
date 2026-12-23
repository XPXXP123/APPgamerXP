import type { HudState, HudTeam, RoundHistoryEntry, SeriesFormat } from '@shared/types'
import { cn } from '../../../lib/cn'
import type { HudTemplateProps } from './types'
import {
  FONT,
  RoundSlotButton,
  SeriesPips,
  StageFrame,
  TEAM_NAME_CLASS,
  TITLE_TEXT_CLASS,
  TeamBadgeLogo,
  formatClock,
  getHudTextScale,
  scaledScoreFontSize,
  scaledTeamFontSize,
  scaledTitleFontSize
} from './shared'

// ---------------------------------------------------------------------------
// Assets estritamente relativos ("./assets/..." — funciona sob file:// no .exe)
// ---------------------------------------------------------------------------

type R6RoundWinType =
  | 'elimination'
  | 'defuser_planted'
  | 'defuser_disabled'
  | 'time_expired'

const R6_LOGO = './assets/games/r6/logo.svg'

const R6_ROUND_ICON_FALLBACK = './assets/games/r6/round-elimination.svg'

const R6_ROUND_ICONS: Record<R6RoundWinType, string> = {
  elimination: './assets/games/r6/round-elimination.svg',
  defuser_planted: './assets/games/r6/round-defuser-planted.svg',
  defuser_disabled: './assets/games/r6/round-defuser-disabled.svg',
  time_expired: './assets/games/r6/round-time-expired.svg'
}

const R6_ROUND_LABELS: Record<R6RoundWinType, string> = {
  elimination: 'Eliminação',
  defuser_planted: 'Desarmador Plantado',
  defuser_disabled: 'Desarmador Desativado',
  time_expired: 'Tempo'
}

const R6_ROUND_LEGEND: ReadonlyArray<{
  type: R6RoundWinType
  label: string
  icon: string
}> = [
  {
    type: 'elimination',
    label: 'Eliminação',
    icon: R6_ROUND_ICONS.elimination
  },
  {
    type: 'defuser_planted',
    label: 'Desarmador Plantado',
    icon: R6_ROUND_ICONS.defuser_planted
  },
  {
    type: 'defuser_disabled',
    label: 'Desarmador Desativado',
    icon: R6_ROUND_ICONS.defuser_disabled
  },
  {
    type: 'time_expired',
    label: 'Tempo',
    icon: R6_ROUND_ICONS.time_expired
  }
]

const FIRST_HALF_SLOTS = [1, 2, 3, 4, 5, 6]
const SECOND_HALF_SLOTS = [7, 8, 9, 10, 11, 12]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type SideKind = 'ATK' | 'DEF' | 'OTHER'

interface SideMeta {
  kind: SideKind
  label: string
}

function resolveRoundIcon(winType: string): string {
  if (Object.prototype.hasOwnProperty.call(R6_ROUND_ICONS, winType)) {
    return R6_ROUND_ICONS[winType as R6RoundWinType]
  }
  return R6_ROUND_ICON_FALLBACK
}

function resolveRoundLabel(winType: string): string {
  if (Object.prototype.hasOwnProperty.call(R6_ROUND_LABELS, winType)) {
    return R6_ROUND_LABELS[winType as R6RoundWinType]
  }
  return winType || R6_ROUND_LABELS.elimination
}

function resolveSideMeta(side?: string): SideMeta | null {
  if (typeof side !== 'string') return null
  const normalized = side.trim().toUpperCase()
  if (!normalized) return null
  if (normalized === 'ATK') {
    return { kind: 'ATK', label: 'ATK' }
  }
  if (normalized === 'DEF') {
    return { kind: 'DEF', label: 'DEF' }
  }
  return { kind: 'OTHER', label: normalized }
}

function getSideBadgeStyle(kind: SideKind): { badge: string; dot: string } {
  if (kind === 'ATK') {
    return {
      badge: 'border-[#38bdf8]/55 bg-[#38bdf8]/15 text-[#7dd3fc]',
      dot: 'bg-[#38bdf8]'
    }
  }
  if (kind === 'DEF') {
    return {
      badge: 'border-[#f59e0b]/55 bg-[#f59e0b]/18 text-[#fcd34d]',
      dot: 'bg-[#f59e0b]'
    }
  }
  return {
    badge: 'border-slate-500/50 bg-slate-800/80 text-slate-200',
    dot: 'bg-slate-300'
  }
}

function safeScore(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

// ---------------------------------------------------------------------------
// Fundo tático Rainbow Six Siege (grade, retícula e brilhos ATK/DEF)
// ---------------------------------------------------------------------------

interface R6BackgroundProps {
  teamASide?: SideKind
  teamBSide?: SideKind
}

function R6Background({ teamASide, teamBSide }: R6BackgroundProps) {
  const leftIsDef = teamASide === 'DEF' && teamBSide !== 'DEF'
  const rightIsAtk = teamBSide === 'ATK' && teamASide !== 'ATK'

  const leftGlow = leftIsDef
    ? 'radial-gradient(ellipse at 12% 48%, rgba(245,158,11,0.16), transparent 52%)'
    : 'radial-gradient(ellipse at 12% 48%, rgba(56,189,248,0.16), transparent 52%)'

  const rightGlow = rightIsAtk
    ? 'radial-gradient(ellipse at 88% 48%, rgba(56,189,248,0.16), transparent 52%)'
    : 'radial-gradient(ellipse at 88% 48%, rgba(245,158,11,0.16), transparent 52%)'

  const topLine = leftIsDef
    ? 'linear-gradient(90deg, #f59e0b 0%, rgba(148,163,184,0.22) 50%, #38bdf8 100%)'
    : 'linear-gradient(90deg, #38bdf8 0%, rgba(148,163,184,0.22) 50%, #f59e0b 100%)'

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#090d14]">
      {/* Brilhos laterais ATK (#38bdf8) e DEF (#f59e0b) */}
      <div className="absolute inset-0" style={{ backgroundImage: leftGlow }} />
      <div className="absolute inset-0" style={{ backgroundImage: rightGlow }} />

      {/* Grade tática sutil */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.045) 1px, transparent 1px)',
          backgroundSize: '2.6cqw 2.6cqw'
        }}
      />

      {/* Retícula tática central sutil */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative h-[30cqw] w-[30cqw] rounded-full border border-white/[0.04]">
          <div className="absolute inset-[5cqw] rounded-full border border-white/[0.035]" />
          <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-white/[0.06] to-transparent" />
        </div>
      </div>

      {/* Marcas táticas sutis nos cantos */}
      <div className="absolute left-[1.6cqw] top-[1.6cqw] h-[1.4cqw] w-[1.4cqw] border-l border-t border-white/15" />
      <div className="absolute right-[1.6cqw] top-[1.6cqw] h-[1.4cqw] w-[1.4cqw] border-r border-t border-white/15" />
      <div className="absolute bottom-[1.6cqw] left-[1.6cqw] h-[1.4cqw] w-[1.4cqw] border-b border-l border-white/15" />
      <div className="absolute bottom-[1.6cqw] right-[1.6cqw] h-[1.4cqw] w-[1.4cqw] border-b border-r border-white/15" />

      {/* Scrim vertical e vinheta radial para alto contraste em TV 1080p */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(180deg, rgba(9,13,20,0.82) 0%, rgba(9,13,20,0.42) 45%, rgba(6,9,15,0.88) 100%)'
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 44%, transparent 25%, rgba(4,7,12,0.72) 100%)'
        }}
      />

      {/* Filete superior bicolor ATK / DEF */}
      <div className="absolute inset-x-0 top-0 h-[0.22cqw]" style={{ backgroundImage: topLine }} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Painel de equipe espelhado
// ---------------------------------------------------------------------------

interface R6TeamPanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  mirror: boolean
  textScale: number
}

function R6TeamPanel({ team, seriesFormat, mirror, textScale }: R6TeamPanelProps) {
  const sideMeta = resolveSideMeta(team.side)
  const sideStyle = sideMeta ? getSideBadgeStyle(sideMeta.kind) : null
  const scoreValue = safeScore(team.score)
  const rowDirection = mirror ? 'flex-row-reverse' : 'flex-row'
  const sideStackAlign = mirror ? 'items-end' : 'items-start'
  const clipPath = mirror
    ? 'polygon(0 0, calc(100% - 1.1cqw) 0, 100% 1.1cqw, 100% 100%, 1.1cqw 100%, 0 calc(100% - 1.1cqw))'
    : 'polygon(1.1cqw 0, 100% 0, 100% calc(100% - 1.1cqw), calc(100% - 1.1cqw) 100%, 0 100%, 0 1.1cqw)'

  return (
    <div
      className={cn(
        'relative flex min-w-0 items-stretch overflow-hidden border border-slate-700/65 bg-gradient-to-b from-[#111827]/92 to-[#0b101b]/92 shadow-[0_12px_32px_rgba(0,0,0,0.5)]',
        rowDirection
      )}
      style={{ clipPath }}
    >
      {/* Leve banho na cor da equipe sem concatenar alpha em string de cor */}
      <span
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{ backgroundColor: team.color }}
      />

      {/* Barra de acento vertical externa */}
      <span
        className="relative w-[0.75cqw] shrink-0"
        style={{ backgroundColor: team.color }}
      />

      {/* Conteúdo principal */}
      <div className="relative flex min-w-0 flex-1 flex-col gap-[1cqw] px-[1.55cqw] py-[1.4cqw]">
        {/* Linha 1: logo e nome */}
        <div className={cn('flex w-full min-w-0 items-center gap-[1.1cqw]', rowDirection)}>
          <TeamBadgeLogo team={team} sizeClass="h-[4.4cqw] w-[4.4cqw]" />
          <span
            className={cn(
              'hud-font-display min-w-0 flex-1 font-black uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]',
              TEAM_NAME_CLASS,
              mirror ? 'text-right' : 'text-left'
            )}
            style={{ fontSize: scaledTeamFontSize(team.name, 4.2, textScale) }}
            title={team.name}
          >
            {team.name}
          </span>
        </div>

        <div className="h-px w-full bg-white/10" />

        {/* Linha 2: lado + pips (externo) | placar grande (centro) */}
        <div className={cn('flex w-full min-w-0 items-end justify-between gap-[1cqw]', rowDirection)}>
          <div className={cn('flex min-w-0 flex-col gap-[0.8cqw]', sideStackAlign)}>
            {sideMeta && sideStyle && (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-[0.45cqw] rounded-[0.3cqw] border px-[0.85cqw] py-[0.26cqw] font-black uppercase leading-none tracking-[0.18em]',
                  sideStyle.badge
                )}
                style={{ fontSize: FONT.label }}
              >
                <span className={cn('h-[0.65cqw] w-[0.65cqw] rounded-full', sideStyle.dot)} />
                {sideMeta.label}
              </span>
            )}
            <SeriesPips
              seriesScore={team.seriesScore}
              seriesFormat={seriesFormat}
              color={team.color}
              mirror={mirror}
            />
          </div>

          <div className={cn('flex shrink-0 flex-col', mirror ? 'items-start' : 'items-end')}>
            <span
              className="hud-font-display font-black leading-[0.88] tabular-nums tracking-tighter text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.85)]"
              style={{ fontSize: scaledScoreFontSize(scoreValue, 8.6, textScale) }}
            >
              {scoreValue}
            </span>
            <span
              className="mt-[0.45cqw] h-[0.3cqw] w-full min-w-[4cqw] rounded-full"
              style={{ backgroundColor: team.color }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco central: cronômetro, pulso LIVE e ROUND
// ---------------------------------------------------------------------------

function R6CenterBlock({ state }: { state: HudState }) {
  const roundLabel = state.isOvertime
    ? `OT · ROUND ${state.currentRound}`
    : `ROUND ${state.currentRound}`

  return (
    <div
      className="relative flex shrink-0 flex-col items-center justify-center gap-[0.65cqw] overflow-hidden border border-slate-700/70 bg-[#0b101b]/92 px-[1.9cqw] py-[1.25cqw] shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
      style={{
        clipPath:
          'polygon(0.9cqw 0, calc(100% - 0.9cqw) 0, 100% 0.9cqw, 100% calc(100% - 0.9cqw), calc(100% - 0.9cqw) 100%, 0.9cqw 100%, 0 calc(100% - 0.9cqw), 0 0.9cqw)'
      }}
    >
      {/* Filete superior bicolor ATK -> DEF */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.22cqw]"
        style={{ background: 'linear-gradient(90deg, #38bdf8 0%, #f59e0b 100%)' }}
      />

      {state.clockRunning && (
        <span
          className="inline-flex items-center gap-[0.45cqw] rounded-full border border-[#38bdf8]/45 bg-[#38bdf8]/12 px-[0.8cqw] py-[0.18cqw] font-black uppercase leading-none tracking-[0.26em] text-[#7dd3fc]"
          style={{ fontSize: FONT.micro }}
        >
          <span className="h-[0.7cqw] w-[0.7cqw] shrink-0 animate-pulse rounded-full bg-[#38bdf8] shadow-[0_0_8px_rgba(56,189,248,0.95)]" />
          LIVE
        </span>
      )}

      <span
        className="hud-font-display font-black leading-none tabular-nums tracking-[0.06em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
        style={{ fontSize: FONT.clock }}
      >
        {formatClock(state.clockSeconds)}
      </span>

      <span
        className={cn(
          'whitespace-nowrap rounded-[0.3cqw] border px-[1cqw] py-[0.26cqw] font-black uppercase leading-none tracking-[0.18em]',
          state.isOvertime
            ? 'animate-pulse border-rose-400/65 bg-gradient-to-r from-rose-500/20 to-amber-500/20 text-amber-200'
            : 'border-slate-600/75 bg-slate-800/85 text-slate-100'
        )}
        style={{ fontSize: FONT.label }}
      >
        {roundLabel}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Histórico de rounds (Formato R6: 1º Half 1–6 | TROCA | 2º Half 7–12 | OT)
// ---------------------------------------------------------------------------

interface RoundSlotStripProps {
  label: string
  slots: number[]
  roundMap: Map<number, RoundHistoryEntry>
  state: HudState
  selectedRoundNumber: number | null
  onRoundClick?: (roundNumber: number) => void
  labelClassName?: string
  activeSlotClassName?: string
}

function RoundSlotStrip({
  label,
  slots,
  roundMap,
  state,
  selectedRoundNumber,
  onRoundClick,
  labelClassName,
  activeSlotClassName = 'border-[#38bdf8]/55 bg-[#38bdf8]/12 text-[#7dd3fc]'
}: RoundSlotStripProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[0.4cqw]">
      <span
        className={cn(
          'truncate font-black uppercase leading-none tracking-[0.18em] text-slate-400',
          labelClassName
        )}
        style={{ fontSize: FONT.roundLabel }}
      >
        {label}
      </span>

      <div className="flex min-h-[2.3cqw] flex-wrap items-center gap-[0.35cqw]">
        {slots.map((slotNumber) => {
          const round = roundMap.get(slotNumber)
          if (round) {
            const team = round.winner === 'A' ? state.teamA : state.teamB
            return (
              <RoundSlotButton
                key={slotNumber}
                round={round}
                team={team}
                iconSrc={resolveRoundIcon(round.winType)}
                iconAlt={resolveRoundLabel(round.winType)}
                selected={selectedRoundNumber === round.roundNumber}
                onClick={onRoundClick}
              />
            )
          }

          const isCurrent = slotNumber === state.currentRound
          return (
            <div
              key={slotNumber}
              aria-hidden="true"
              className={cn(
                'flex h-[2.2cqw] w-[2.2cqw] shrink-0 items-center justify-center rounded-[0.35cqw] border font-bold tabular-nums leading-none',
                isCurrent
                  ? activeSlotClassName
                  : 'border-white/10 bg-white/[0.03] text-slate-600'
              )}
              style={{ fontSize: FONT.micro }}
            >
              {slotNumber}
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface R6RoundHistoryProps {
  state: HudState
  compact: boolean
  selectedRoundNumber: number | null
  onRoundClick?: (roundNumber: number) => void
}

function R6RoundHistory({
  state,
  compact,
  selectedRoundNumber,
  onRoundClick
}: R6RoundHistoryProps) {
  const roundMap = new Map<number, RoundHistoryEntry>()
  for (const round of state.rounds) {
    roundMap.set(round.roundNumber, round)
  }

  const overtimeRounds = state.rounds
    .filter((round) => round.roundNumber > 12)
    .sort((a, b) => a.roundNumber - b.roundNumber)
  const showOvertime = overtimeRounds.length > 0 || state.isOvertime
  const overtimeSlots = overtimeRounds.map((round) => round.roundNumber)
  if (state.isOvertime) {
    const activeOtSlot = Math.max(13, state.currentRound)
    if (!roundMap.has(activeOtSlot) && !overtimeSlots.includes(activeOtSlot)) {
      overtimeSlots.push(activeOtSlot)
      overtimeSlots.sort((a, b) => a - b)
    }
  }

  return (
    <section className="relative shrink-0 border-t border-slate-700/60 bg-[#080c13]/90 px-[2.8cqw] py-[1cqw]">
      <div className="flex items-stretch gap-[1.1cqw]">
        <RoundSlotStrip
          label="1º HALF (1–6)"
          slots={FIRST_HALF_SLOTS}
          roundMap={roundMap}
          state={state}
          selectedRoundNumber={selectedRoundNumber}
          onRoundClick={onRoundClick}
        />

        {/* Divisor de troca de lados */}
        <div className="flex shrink-0 flex-col items-center justify-center gap-[0.3cqw] px-[0.25cqw]">
          <span className="h-full w-px bg-white/12" />
          <span
            className="rounded-[0.25cqw] border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-[0.6cqw] py-[0.18cqw] font-black uppercase leading-none tracking-[0.16em] text-[#fcd34d]"
            style={{ fontSize: FONT.label }}
          >
            TROCA
          </span>
          <span className="h-full w-px bg-white/12" />
        </div>

        <RoundSlotStrip
          label="2º HALF (7–12)"
          slots={SECOND_HALF_SLOTS}
          roundMap={roundMap}
          state={state}
          selectedRoundNumber={selectedRoundNumber}
          onRoundClick={onRoundClick}
          activeSlotClassName="border-[#f59e0b]/55 bg-[#f59e0b]/12 text-[#fcd34d]"
        />

        {showOvertime && (
          <>
            <div className="flex shrink-0 items-center">
              <span className="h-[75%] w-px bg-rose-400/45" />
            </div>
            <div className="flex min-w-0 shrink flex-col gap-[0.4cqw]">
              <span
                className="truncate font-black uppercase leading-none tracking-[0.18em] text-amber-300"
                style={{ fontSize: FONT.roundLabel }}
              >
                OT
              </span>
              <div className="flex min-h-[2.3cqw] flex-wrap items-center gap-[0.35cqw]">
                {overtimeSlots.length === 0 ? (
                  <span className="text-slate-600" style={{ fontSize: FONT.micro }}>
                    —
                  </span>
                ) : (
                  overtimeSlots.map((slotNumber) => {
                    const round = roundMap.get(slotNumber)
                    if (round) {
                      const team = round.winner === 'A' ? state.teamA : state.teamB
                      return (
                        <RoundSlotButton
                          key={slotNumber}
                          round={round}
                          team={team}
                          iconSrc={resolveRoundIcon(round.winType)}
                          iconAlt={resolveRoundLabel(round.winType)}
                          selected={selectedRoundNumber === round.roundNumber}
                          onClick={onRoundClick}
                        />
                      )
                    }

                    return (
                      <div
                        key={slotNumber}
                        aria-hidden="true"
                        className="flex h-[2.2cqw] w-[2.2cqw] shrink-0 items-center justify-center rounded-[0.35cqw] border border-rose-400/55 bg-gradient-to-br from-rose-500/20 to-amber-500/15 font-bold tabular-nums leading-none text-amber-200"
                        style={{ fontSize: FONT.micro }}
                      >
                        {slotNumber}
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {!compact && (
        <div className="mt-[0.75cqw] flex flex-wrap items-center justify-between gap-[1cqw] border-t border-white/10 pt-[0.55cqw]">
          <div className="flex flex-wrap items-center gap-[1.4cqw]">
            {R6_ROUND_LEGEND.map((item) => (
              <div
                key={item.type}
                className="flex shrink-0 items-center gap-[0.4cqw] text-slate-400"
                style={{ fontSize: FONT.micro }}
              >
                <img
                  src={item.icon}
                  alt=""
                  draggable={false}
                  className="h-[1.25cqw] w-[1.25cqw] shrink-0 object-contain opacity-90"
                />
                <span className="font-semibold uppercase tracking-[0.12em]">{item.label}</span>
              </div>
            ))}
          </div>
          {onRoundClick && (
            <span
              className="font-semibold uppercase tracking-[0.14em] text-slate-500"
              style={{ fontSize: FONT.micro }}
            >
              Clique em um round para editar
            </span>
          )}
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Template Rainbow Six Siege Tático (Six Invitational)
// ---------------------------------------------------------------------------

export default function R6Hud({
  state,
  compact = false,
  onRoundClick,
  selectedRoundNumber = null
}: HudTemplateProps) {
  const teamASide = resolveSideMeta(state.teamA.side)
  const teamBSide = resolveSideMeta(state.teamB.side)
  const textScale = getHudTextScale(state.extra)

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#090d14]"
      footerText="Rainbow Six Siege HUD • GamerXP Arena"
      background={<R6Background teamASide={teamASide?.kind} teamBSide={teamBSide?.kind} />}
    >
      {/* Cabeçalho */}
      <header className="relative flex shrink-0 items-center gap-[1.3cqw] border-b border-slate-700/60 bg-[#0b101a]/88 px-[2.8cqw] py-[1cqw]">
        <img
          src={R6_LOGO}
          alt="Rainbow Six Siege"
          draggable={false}
          className="h-[4.2cqw] w-[4.2cqw] shrink-0 object-contain drop-shadow-[0_0_10px_rgba(56,189,248,0.3)]"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-[0.06em] text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(state.tournamentName, 2.1, textScale) }}
            title={state.tournamentName}
          >
            {state.tournamentName}
          </p>
          <div className="mt-[0.15cqw] flex min-w-0 items-center gap-[0.55cqw]">
            <span className="h-[0.6cqw] w-[0.6cqw] shrink-0 rotate-45 bg-[#f59e0b]" />
            <p
              className="truncate font-bold uppercase leading-tight tracking-[0.22em] text-slate-300"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.7cqw]">
          <span
            className="shrink-0 rounded-[0.3cqw] border border-[#38bdf8]/45 bg-[#38bdf8]/12 px-[0.95cqw] py-[0.3cqw] font-black uppercase tracking-[0.14em] text-[#7dd3fc]"
            style={{ fontSize: FONT.label }}
          >
            {state.seriesFormat}
          </span>

          {state.isOvertime ? (
            <span
              className="shrink-0 animate-pulse rounded-[0.3cqw] border border-rose-400/70 bg-gradient-to-r from-rose-500/25 to-amber-500/25 px-[0.95cqw] py-[0.3cqw] font-black uppercase tracking-[0.16em] text-amber-200 shadow-[0_0_14px_rgba(244,63,94,0.45)]"
              style={{ fontSize: FONT.label }}
            >
              OVERTIME
            </span>
          ) : (
            <span
              className="shrink-0 rounded-[0.3cqw] border border-[#f59e0b]/45 bg-[#f59e0b]/12 px-[0.95cqw] py-[0.3cqw] font-black uppercase tracking-[0.14em] text-[#fcd34d]"
              style={{ fontSize: FONT.label }}
            >
              FT7
            </span>
          )}
        </div>
      </header>

      {/* Placar principal espelhado */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[2.8cqw] py-[1.2cqw]">
        <div
          className="grid w-full items-center gap-[1.6cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <R6TeamPanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            mirror={false}
            textScale={textScale}
          />
          <R6CenterBlock state={state} />
          <R6TeamPanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      {/* Barra de histórico de rounds (6 rounds por half) */}
      <R6RoundHistory
        state={state}
        compact={compact}
        selectedRoundNumber={selectedRoundNumber}
        onRoundClick={onRoundClick}
      />
    </StageFrame>
  )
}
