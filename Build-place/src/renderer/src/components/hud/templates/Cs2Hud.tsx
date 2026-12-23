import type { HudState, HudTeam, RoundHistoryEntry, SeriesFormat } from '@shared/types'
import { cn } from '../../../lib/cn'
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
import type { HudTemplateProps } from './types'

// ---------------------------------------------------------------------------
// Assets estritamente relativos ("./assets/..." funciona sob file:// no .exe)
// ---------------------------------------------------------------------------

const CS2_LOGO = './assets/games/cs2/logo.svg'

const CS2_SIDE_ICONS = {
  CT: './assets/games/cs2/side-ct.svg',
  TR: './assets/games/cs2/side-t.svg'
} as const

const CS2_ROUND_ICON_FALLBACK = './assets/games/cs2/round-elimination.svg'

const CS2_ROUND_ICONS: Record<string, string> = {
  elimination: './assets/games/cs2/round-elimination.svg',
  bomb_exploded: './assets/games/cs2/round-bomb-exploded.svg',
  bomb_defused: './assets/games/cs2/round-bomb-defused.svg',
  time_expired: './assets/games/cs2/round-time-expired.svg'
}

const CS2_WIN_LABELS: Record<string, string> = {
  elimination: 'Eliminação',
  bomb_exploded: 'C4 Explodida',
  bomb_defused: 'Kit Defuse',
  time_expired: 'Tempo'
}

const CS2_WIN_LEGEND: ReadonlyArray<{ key: string; label: string; iconSrc: string }> = [
  { key: 'elimination', label: 'Eliminação', iconSrc: CS2_ROUND_ICONS.elimination },
  { key: 'bomb_exploded', label: 'C4 Explodida', iconSrc: CS2_ROUND_ICONS.bomb_exploded },
  { key: 'bomb_defused', label: 'Kit Defuse', iconSrc: CS2_ROUND_ICONS.bomb_defused },
  { key: 'time_expired', label: 'Tempo', iconSrc: CS2_ROUND_ICONS.time_expired }
]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type SideKind = 'CT' | 'TR' | 'OTHER'

interface SideMeta {
  kind: SideKind
  label: string
  iconSrc: string | null
}

function roundIconFor(winType: string): string {
  return Object.prototype.hasOwnProperty.call(CS2_ROUND_ICONS, winType)
    ? CS2_ROUND_ICONS[winType]
    : CS2_ROUND_ICON_FALLBACK
}

function roundWinLabel(winType: string): string {
  return Object.prototype.hasOwnProperty.call(CS2_WIN_LABELS, winType)
    ? CS2_WIN_LABELS[winType]
    : winType
}

function resolveSideMeta(side?: string): SideMeta | null {
  if (typeof side !== 'string') return null
  const normalized = side.trim().toUpperCase()
  if (!normalized) return null
  if (normalized === 'CT') {
    return { kind: 'CT', label: 'CT', iconSrc: CS2_SIDE_ICONS.CT }
  }
  if (normalized === 'TR' || normalized === 'T') {
    return { kind: 'TR', label: normalized, iconSrc: CS2_SIDE_ICONS.TR }
  }
  return { kind: 'OTHER', label: normalized, iconSrc: null }
}

// ---------------------------------------------------------------------------
// Fundo tático aço/chumbo com glows CT (#3b82f6) e TR (#f59e0b)
// ---------------------------------------------------------------------------

interface Cs2BackgroundProps {
  teamASide?: SideKind
  teamBSide?: SideKind
}

function Cs2Background({ teamASide, teamBSide }: Cs2BackgroundProps) {
  const leftIsTr = teamASide === 'TR' && teamBSide !== 'TR'
  const rightIsCt = teamBSide === 'CT' && teamASide !== 'CT'

  const leftGlow = leftIsTr
    ? 'radial-gradient(ellipse at 12% 48%, rgba(245,158,11,0.16), transparent 52%)'
    : 'radial-gradient(ellipse at 12% 48%, rgba(59,130,246,0.16), transparent 52%)'

  const rightGlow = rightIsCt
    ? 'radial-gradient(ellipse at 88% 48%, rgba(59,130,246,0.16), transparent 52%)'
    : 'radial-gradient(ellipse at 88% 48%, rgba(245,158,11,0.16), transparent 52%)'

  const topLine = leftIsTr
    ? 'linear-gradient(90deg, rgba(245,158,11,0.85) 0%, rgba(148,163,184,0.22) 50%, rgba(59,130,246,0.85) 100%)'
    : 'linear-gradient(90deg, rgba(59,130,246,0.85) 0%, rgba(148,163,184,0.22) 50%, rgba(245,158,11,0.85) 100%)'

  return (
    <>
      <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: leftGlow }} />
      <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: rightGlow }} />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.045) 1px, transparent 1px)',
          backgroundSize: '2.6cqw 2.6cqw'
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(180deg, rgba(148,163,184,0.07) 0%, transparent 32%, rgba(2,6,23,0.48) 100%)'
        }}
      />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.22cqw]"
        style={{ backgroundImage: topLine }}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Painel de equipe espelhado
// ---------------------------------------------------------------------------

interface Cs2TeamPanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  mirror: boolean
  textScale: number
}

function Cs2TeamPanel({ team, seriesFormat, mirror, textScale }: Cs2TeamPanelProps) {
  const sideMeta = resolveSideMeta(team.side)

  const sideBadgeClass =
    sideMeta?.kind === 'CT'
      ? 'border-blue-400/50 bg-blue-500/20 text-blue-200'
      : sideMeta?.kind === 'TR'
        ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
        : 'border-slate-500/50 bg-slate-800/80 text-slate-200'

  return (
    <div
      className={cn(
        'relative flex min-w-0 items-stretch overflow-hidden rounded-[0.65cqw] border border-slate-700/60 bg-gradient-to-b from-[#131a29]/90 to-[#0d121d]/90 shadow-[0_10px_28px_rgba(0,0,0,0.45)]',
        mirror && 'flex-row-reverse'
      )}
    >
      <span className="w-[0.75cqw] shrink-0" style={{ backgroundColor: team.color }} />

      <span
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{ backgroundColor: team.color }}
      />

      <div className="relative flex min-w-0 flex-1 flex-col gap-[0.9cqw] px-[1.5cqw] py-[1.3cqw]">
        <div
          className={cn(
            'flex w-full min-w-0 items-center gap-[1.1cqw]',
            mirror && 'flex-row-reverse'
          )}
        >
          <TeamBadgeLogo team={team} sizeClass="h-[4.4cqw] w-[4.4cqw]" />
          <span
            className={cn(
              'hud-font-display min-w-0 flex-1 font-black uppercase text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]',
              TEAM_NAME_CLASS,
              mirror ? 'text-right' : 'text-left'
            )}
            style={{ fontSize: scaledTeamFontSize(team.name, 3.8, textScale) }}
            title={team.name}
          >
            {team.name}
          </span>
        </div>

        <div className="h-px w-full bg-white/10" />

        <div
          className={cn(
            'flex w-full min-w-0 items-center justify-between gap-[1cqw]',
            mirror && 'flex-row-reverse'
          )}
        >
          <div
            className={cn(
              'flex min-w-0 flex-wrap items-center gap-[0.75cqw]',
              mirror && 'flex-row-reverse'
            )}
          >
            {sideMeta && (
              <div
                className={cn(
                  'flex shrink-0 items-center gap-[0.45cqw]',
                  mirror && 'flex-row-reverse'
                )}
              >
                {sideMeta.iconSrc && (
                  <img
                    src={sideMeta.iconSrc}
                    alt={sideMeta.label}
                    draggable={false}
                    className="h-[2.2cqw] w-[2.2cqw] shrink-0 object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.7)]"
                  />
                )}
                <span
                  className={cn(
                    'shrink-0 rounded-[0.35cqw] border px-[0.75cqw] py-[0.2cqw] font-black uppercase tracking-[0.14em]',
                    sideBadgeClass
                  )}
                  style={{ fontSize: FONT.label }}
                >
                  {sideMeta.label}
                </span>
              </div>
            )}

            <SeriesPips
              seriesScore={team.seriesScore}
              seriesFormat={seriesFormat}
              color={team.color}
              mirror={mirror}
            />
          </div>

          <span
            className="hud-font-display shrink-0 font-black leading-none tabular-nums tracking-tighter drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)]"
            style={{ fontSize: scaledScoreFontSize(team.score, 8.2, textScale), color: team.color }}
          >
            {team.score}
          </span>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco central: cronômetro, pulso LIVE e ROUND
// ---------------------------------------------------------------------------

function Cs2CenterPanel({ state }: { state: HudState }) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-[0.6cqw] rounded-[0.65cqw] border border-slate-700/70 bg-[#0d1320]/90 px-[1.9cqw] py-[1.2cqw] shadow-[0_10px_28px_rgba(0,0,0,0.5)]">
      {state.clockRunning && (
        <div className="flex items-center gap-[0.55cqw]">
          <span className="h-[0.95cqw] w-[0.95cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
          <span
            className="animate-pulse font-black uppercase tracking-[0.28em] text-emerald-400"
            style={{ fontSize: FONT.micro }}
          >
            LIVE
          </span>
        </div>
      )}

      <span
        className="hud-font-display font-black leading-none tabular-nums tracking-wider text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]"
        style={{ fontSize: FONT.clock }}
      >
        {formatClock(state.clockSeconds)}
      </span>

      <span
        className={cn(
          'whitespace-nowrap rounded-[0.35cqw] border px-[1.05cqw] py-[0.26cqw] font-black uppercase tracking-[0.18em]',
          state.isOvertime
            ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
            : 'border-slate-600/70 bg-slate-800/80 text-slate-100'
        )}
        style={{ fontSize: FONT.label }}
      >
        ROUND {state.currentRound}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Histórico de rounds (1º Half | INT | 2º Half | OT MR3)
// ---------------------------------------------------------------------------

interface Cs2RoundGroupProps {
  label: string
  rounds: RoundHistoryEntry[]
  state: HudState
  className?: string
  labelClassName?: string
  onRoundClick?: (roundNumber: number) => void
  selectedRoundNumber?: number | null
}

function Cs2RoundGroup({
  label,
  rounds,
  state,
  className,
  labelClassName,
  onRoundClick,
  selectedRoundNumber
}: Cs2RoundGroupProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-[0.4cqw]', className)}>
      <span
        className={cn(
          'truncate font-bold uppercase tracking-[0.16em] text-slate-400',
          labelClassName
        )}
        style={{ fontSize: FONT.roundLabel }}
      >
        {label}
      </span>
      <div className="flex min-h-[2.5cqw] flex-wrap items-center gap-[0.3cqw]">
        {rounds.length === 0 ? (
          <span className="text-slate-600" style={{ fontSize: FONT.micro }}>
            —
          </span>
        ) : (
          rounds.map((round) => {
            const team = round.winner === 'A' ? state.teamA : state.teamB
            return (
              <RoundSlotButton
                key={round.roundNumber}
                round={round}
                team={team}
                iconSrc={roundIconFor(round.winType)}
                iconAlt={roundWinLabel(round.winType)}
                selected={selectedRoundNumber === round.roundNumber}
                onClick={onRoundClick}
              />
            )
          })
        )}
      </div>
    </div>
  )
}

interface Cs2RoundHistoryProps {
  state: HudState
  compact: boolean
  onRoundClick?: (roundNumber: number) => void
  selectedRoundNumber?: number | null
}

function Cs2RoundHistory({
  state,
  compact,
  onRoundClick,
  selectedRoundNumber
}: Cs2RoundHistoryProps) {
  const sortedRounds = [...state.rounds].sort((a, b) => a.roundNumber - b.roundNumber)
  const firstHalf = sortedRounds.filter((round) => round.roundNumber >= 1 && round.roundNumber <= 12)
  const secondHalf = sortedRounds.filter((round) => round.roundNumber >= 13 && round.roundNumber <= 24)
  const overtime = sortedRounds.filter((round) => round.roundNumber > 24)
  const showOvertime = overtime.length > 0 || state.isOvertime
  const halfFlexClass = showOvertime ? 'flex-[1.35]' : 'flex-1'

  return (
    <section className="shrink-0 border-t border-slate-700/60 bg-[#0d1320]/85 px-[2.8cqw] py-[0.95cqw]">
      <div className="flex items-stretch gap-[1.1cqw]">
        <Cs2RoundGroup
          label="1º HALF (1–12)"
          rounds={firstHalf}
          state={state}
          className={halfFlexClass}
          onRoundClick={onRoundClick}
          selectedRoundNumber={selectedRoundNumber}
        />

        <div className="flex shrink-0 items-center">
          <div className="flex h-full items-center border-x border-slate-700/70 bg-slate-900/70 px-[0.65cqw] font-black uppercase tracking-[0.14em] text-slate-400">
            <span style={{ fontSize: FONT.roundLabel }}>INT</span>
          </div>
        </div>

        <Cs2RoundGroup
          label="2º HALF (13–24)"
          rounds={secondHalf}
          state={state}
          className={halfFlexClass}
          onRoundClick={onRoundClick}
          selectedRoundNumber={selectedRoundNumber}
        />

        {showOvertime && (
          <>
            <div className="flex shrink-0 items-center">
              <div className="h-[70%] w-px bg-amber-400/40" />
            </div>
            <Cs2RoundGroup
              label="OT MR3"
              rounds={overtime}
              state={state}
              className="flex-1"
              labelClassName="text-amber-300"
              onRoundClick={onRoundClick}
              selectedRoundNumber={selectedRoundNumber}
            />
          </>
        )}
      </div>

      {!compact && (
        <div className="mt-[0.7cqw] flex flex-wrap items-center justify-end gap-[1.4cqw] border-t border-white/10 pt-[0.6cqw]">
          {CS2_WIN_LEGEND.map((item) => (
            <div
              key={item.key}
              className="flex shrink-0 items-center gap-[0.45cqw] font-semibold uppercase tracking-[0.12em] text-slate-400"
              style={{ fontSize: FONT.micro }}
            >
              <img
                src={item.iconSrc}
                alt={item.label}
                draggable={false}
                className="h-[1.3cqw] w-[1.3cqw] shrink-0 object-contain opacity-90"
              />
              <span>{item.label}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Template CS2 Major Tático
// ---------------------------------------------------------------------------

export default function Cs2Hud({
  state,
  compact = false,
  onRoundClick,
  selectedRoundNumber = null
}: HudTemplateProps) {
  const textScale = getHudTextScale(state.extra)
  const teamASide = resolveSideMeta(state.teamA.side)
  const teamBSide = resolveSideMeta(state.teamB.side)

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#0b0f17]"
      footerText="CS2 Major HUD • GamerXP Arena"
      background={<Cs2Background teamASide={teamASide?.kind} teamBSide={teamBSide?.kind} />}
    >
      <header className="flex shrink-0 items-center gap-[1.3cqw] border-b border-slate-700/60 bg-[#0d1320]/85 px-[2.8cqw] py-[1.05cqw]">
        <img
          src={CS2_LOGO}
          alt="CS2"
          draggable={false}
          className="h-[4.3cqw] w-[4.3cqw] shrink-0 object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-wide text-slate-50',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(state.tournamentName, 2.0, textScale) }}
            title={state.tournamentName}
          >
            {state.tournamentName}
          </p>
          <div className="mt-[0.15cqw] flex min-w-0 items-center gap-[0.55cqw]">
            <span className="h-[0.55cqw] w-[0.55cqw] shrink-0 rotate-45 bg-amber-400/90" />
            <p
              className="truncate font-semibold uppercase leading-tight tracking-[0.22em] text-slate-300"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.7cqw]">
          {state.isOvertime ? (
            <span
              className="shrink-0 animate-pulse rounded-[0.35cqw] border border-amber-400/70 bg-amber-500/20 px-[0.95cqw] py-[0.3cqw] font-black uppercase tracking-[0.14em] text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.35)]"
              style={{ fontSize: FONT.label }}
            >
              OT MR3
            </span>
          ) : (
            <span
              className="shrink-0 rounded-[0.35cqw] border border-slate-500/50 bg-slate-800/80 px-[0.95cqw] py-[0.3cqw] font-black uppercase tracking-[0.14em] text-slate-200"
              style={{ fontSize: FONT.label }}
            >
              MR12
            </span>
          )}

          <span
            className="shrink-0 rounded-[0.35cqw] border border-blue-400/45 bg-blue-500/15 px-[0.95cqw] py-[0.3cqw] font-black uppercase tracking-[0.14em] text-blue-200"
            style={{ fontSize: FONT.label }}
          >
            {state.seriesFormat}
          </span>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 items-center justify-center px-[2.8cqw]">
        <div
          className="grid w-full items-center gap-[1.8cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <Cs2TeamPanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            mirror={false}
            textScale={textScale}
          />
          <Cs2CenterPanel state={state} />
          <Cs2TeamPanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      <Cs2RoundHistory
        state={state}
        compact={compact}
        onRoundClick={onRoundClick}
        selectedRoundNumber={selectedRoundNumber}
      />
    </StageFrame>
  )
}
