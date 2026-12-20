import { useEffect, useState } from 'react'
import type {
  GameTemplateId,
  HudState,
  HudTeam,
  RoundHistoryEntry,
  SeriesFormat
} from '@shared/types'
import { cn } from '../../lib/cn'

export interface HudStageProps {
  state: HudState
  compact?: boolean
}

// ---------------------------------------------------------------------------
// Assets (SEMPRE relativos: "./assets/..." — funciona sob file:// no .exe)
// ---------------------------------------------------------------------------

const GAME_LOGOS: Record<GameTemplateId, string> = {
  valorant: './assets/games/valorant/logo.svg',
  cs2: './assets/games/cs2/logo.svg',
  lol: './assets/games/lol/logo.svg',
  'rocket-league': './assets/games/rocket-league/logo.svg',
  r6: './assets/games/r6/logo.svg',
  eafc: './assets/games/eafc/logo.svg',
  fighting: './assets/games/fighting/logo.svg',
  generic: './assets/games/generic/trophy.svg'
}

const ROUND_GAMES: ReadonlySet<GameTemplateId> = new Set(['valorant', 'cs2', 'r6'])

const ROUND_ICONS: Partial<Record<GameTemplateId, Record<string, string>>> = {
  valorant: {
    elimination: './assets/games/valorant/round-elimination.svg',
    spike_detonated: './assets/games/valorant/round-spike-detonated.svg',
    spike_defused: './assets/games/valorant/round-spike-defused.svg',
    time_expired: './assets/games/valorant/round-time-expired.svg'
  },
  cs2: {
    elimination: './assets/games/cs2/round-elimination.svg',
    bomb_exploded: './assets/games/cs2/round-bomb-exploded.svg',
    bomb_defused: './assets/games/cs2/round-bomb-defused.svg',
    time_expired: './assets/games/cs2/round-time-expired.svg'
  },
  r6: {
    elimination: './assets/games/r6/round-elimination.svg',
    defuser_planted: './assets/games/r6/round-defuser-planted.svg',
    defuser_disabled: './assets/games/r6/round-defuser-disabled.svg',
    time_expired: './assets/games/r6/round-time-expired.svg'
  }
}

const SERIES_TARGETS: Record<SeriesFormat, number> = {
  BO1: 1,
  BO3: 2,
  BO5: 3,
  FT2: 2,
  FT3: 3
}

/** Escala tipográfica em cqw: o palco escala como um vídeo 16:9 em qualquer container. */
const FONT = {
  title: 'clamp(9px, 2.1cqw, 30px)',
  team: 'clamp(13px, 4.2cqw, 66px)',
  score: 'clamp(24px, 8.6cqw, 138px)',
  clock: 'clamp(14px, 4.6cqw, 74px)',
  label: 'clamp(7px, 1.35cqw, 18px)',
  micro: 'clamp(6px, 1.05cqw, 13px)',
  roundLabel: 'clamp(7px, 1.25cqw, 16px)',
  tag: 'clamp(9px, 2cqw, 28px)'
} as const

function roundIconFor(templateId: GameTemplateId, winType: string): string {
  const icons = ROUND_ICONS[templateId]
  return icons?.[winType] ?? icons?.elimination ?? './assets/games/generic/trophy.svg'
}

function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Blocos
// ---------------------------------------------------------------------------

function TeamLogo({ team }: { team: HudTeam }) {
  const [failed, setFailed] = useState(false)

  useEffect(() => setFailed(false), [team.logoUrl])

  if (team.logoUrl && !failed) {
    return (
      <img
        src={team.logoUrl}
        alt={team.name}
        draggable={false}
        onError={() => setFailed(true)}
        className="h-[4.4cqw] w-[4.4cqw] shrink-0 object-contain"
      />
    )
  }

  return (
    <span
      className="flex h-[4.4cqw] w-[4.4cqw] shrink-0 items-center justify-center rounded-[0.6cqw] border-2 bg-white/5 font-black tracking-tighter text-white"
      style={{ fontSize: FONT.tag, borderColor: team.color }}
      title={team.name}
    >
      {(team.tag || team.name || '?').slice(0, 4).toUpperCase()}
    </span>
  )
}

interface TeamBlockProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  /** true = time B (lado direito): espelha a linha e alinha à direita. */
  mirror: boolean
}

function TeamBlock({ team, seriesFormat, mirror }: TeamBlockProps) {
  const target = SERIES_TARGETS[seriesFormat]
  const filled = Math.max(0, Math.min(team.seriesScore, target))
  const rowDirection = mirror ? 'flex-row-reverse' : 'flex-row'
  const alignment = mirror ? 'items-end text-right' : 'items-start text-left'

  return (
    <div className={cn('flex min-w-0 flex-col gap-[0.8cqw]', alignment)}>
      {/* Identidade: barra de acento + logo/nome */}
      <div className={cn('flex w-full min-w-0 items-center gap-[1.2cqw]', rowDirection)}>
        <span
          className="h-[5cqw] w-[0.9cqw] shrink-0 rounded-full shadow-[0_0_10px_rgba(0,0,0,0.6)]"
          style={{ backgroundColor: team.color }}
        />
        <TeamLogo team={team} />
        <span
          className="min-w-0 truncate font-black uppercase leading-none tracking-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]"
          style={{ fontSize: FONT.team }}
        >
          {team.name}
        </span>
      </div>

      {/* Lado + bolinhas de série + placar */}
      <div className={cn('flex w-full min-w-0 items-center gap-[1.2cqw]', rowDirection)}>
        {team.side && (
          <span
            className="shrink-0 rounded-[0.4cqw] border border-white/20 bg-white/10 px-[0.9cqw] py-[0.25cqw] font-bold uppercase tracking-widest text-slate-100"
            style={{ fontSize: FONT.label }}
          >
            {team.side}
          </span>
        )}
        <div className={cn('flex shrink-0 items-center gap-[0.55cqw]', rowDirection)}>
          {Array.from({ length: target }, (_, index) => (
            <span
              key={index}
              className="block rounded-full ring-1 ring-white/30"
              style={{
                width: '1.5cqw',
                height: '1.5cqw',
                backgroundColor: index < filled ? team.color : 'rgba(255,255,255,0.10)'
              }}
            />
          ))}
        </div>
        <span
          className="font-black leading-none tabular-nums tracking-tighter drop-shadow-[0_2px_8px_rgba(0,0,0,0.7)]"
          style={{ fontSize: FONT.score, color: team.color }}
        >
          {team.score}
        </span>
      </div>
    </div>
  )
}

function CenterBlock({ state }: { state: HudState }) {
  const isRoundGame = ROUND_GAMES.has(state.templateId)

  return (
    <div className="flex shrink-0 flex-col items-center gap-[0.6cqw] px-[1.4cqw]">
      <div className="flex items-center gap-[1cqw]">
        {state.clockRunning && (
          <span className="h-[1.4cqw] w-[1.4cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
        )}
        <span
          className="font-black leading-none tabular-nums tracking-wider text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]"
          style={{ fontSize: FONT.clock }}
        >
          {formatClock(state.clockSeconds)}
        </span>
      </div>

      {isRoundGame && (
        <span
          className="whitespace-nowrap rounded-full border border-white/20 bg-white/10 px-[1.1cqw] py-[0.3cqw] font-bold uppercase tracking-[0.18em] text-slate-100"
          style={{ fontSize: FONT.label }}
        >
          ROUND {state.currentRound}
        </span>
      )}

      {state.clockRunning && (
        <span
          className="font-black uppercase tracking-[0.3em] text-emerald-400"
          style={{ fontSize: FONT.micro }}
        >
          LIVE
        </span>
      )}
    </div>
  )
}

interface RoundGroupProps {
  label: string
  rounds: RoundHistoryEntry[]
  state: HudState
}

function RoundGroup({ label, rounds, state }: RoundGroupProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[0.4cqw]">
      <span
        className="truncate font-bold uppercase tracking-[0.16em] text-slate-500"
        style={{ fontSize: FONT.roundLabel }}
      >
        {label}
      </span>
      <div className="flex min-h-[2.6cqw] flex-wrap items-center gap-[0.3cqw]">
        {rounds.length === 0 ? (
          <span className="text-slate-700" style={{ fontSize: FONT.micro }}>
            —
          </span>
        ) : (
          rounds.map((round) => {
            const team = round.winner === 'A' ? state.teamA : state.teamB
            const tooltip = `R${round.roundNumber}: ${team.name} (${round.winnerSide}) — ${round.winType}`
            return (
              <div
                key={round.roundNumber}
                title={tooltip}
                className="relative flex h-[2.2cqw] w-[2.2cqw] shrink-0 items-center justify-center overflow-hidden rounded-[0.35cqw] border"
                style={{ borderColor: team.color }}
              >
                <span
                  className="absolute inset-0"
                  style={{ backgroundColor: team.color, opacity: 0.22 }}
                />
                <img
                  src={roundIconFor(state.templateId, round.winType)}
                  alt=""
                  draggable={false}
                  className="relative h-[1.6cqw] w-[1.6cqw] object-contain"
                />
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

function RoundHistory({ state }: { state: HudState }) {
  const firstHalf = state.rounds.filter((round) => round.roundNumber >= 1 && round.roundNumber <= 12)
  const secondHalf = state.rounds.filter((round) => round.roundNumber >= 13 && round.roundNumber <= 24)
  const overtime = state.rounds.filter((round) => round.roundNumber > 24)

  return (
    <section className="shrink-0 border-t border-white/10 bg-black/40 px-[3cqw] py-[1cqw]">
      <div className="flex items-stretch gap-[1.4cqw]">
        <RoundGroup label="1º HALF (1–12)" rounds={firstHalf} state={state} />
        <div
          className="flex shrink-0 items-center px-[0.6cqw] font-black text-slate-600"
          style={{ fontSize: FONT.label }}
        >
          INT
        </div>
        <RoundGroup label="2º HALF (13–24)" rounds={secondHalf} state={state} />
        {(overtime.length > 0 || state.isOvertime) && (
          <RoundGroup label="OT" rounds={overtime} state={state} />
        )}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Palco
// ---------------------------------------------------------------------------

export default function HudStage({ state, compact = false }: HudStageProps) {
  const isRoundGame = ROUND_GAMES.has(state.templateId)

  return (
    <div
      className="relative aspect-video w-full overflow-hidden bg-slate-950 text-white shadow-2xl shadow-black ring-1 ring-white/10"
      style={{ containerType: 'inline-size' }}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(56,189,248,0.12),transparent_58%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.035),transparent_40%)]" />

      <div className="relative flex h-full w-full flex-col">
        <header className="flex shrink-0 items-center gap-[1.4cqw] border-b border-white/10 bg-black/40 px-[3cqw] py-[1.1cqw]">
          <img
            src={GAME_LOGOS[state.templateId]}
            alt=""
            draggable={false}
            className="h-[4.6cqw] w-[4.6cqw] shrink-0 object-contain"
          />
          <div className="min-w-0 flex-1">
            <p
              className="truncate font-black uppercase leading-tight tracking-wide text-white"
              style={{ fontSize: FONT.title }}
            >
              {state.tournamentName}
            </p>
            <p
              className="truncate font-semibold uppercase leading-tight tracking-[0.2em] text-slate-400"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap}
            </p>
          </div>
          <span
            className="shrink-0 rounded-[0.4cqw] border border-emerald-400/40 bg-emerald-400/10 px-[1cqw] py-[0.3cqw] font-black tracking-wider text-emerald-300"
            style={{ fontSize: FONT.label }}
          >
            {state.seriesFormat}
          </span>
          {state.isOvertime && (
            <span
              className="shrink-0 animate-pulse rounded-[0.4cqw] border border-rose-400/50 bg-rose-500/20 px-[1cqw] py-[0.3cqw] font-black uppercase tracking-wider text-rose-200"
              style={{ fontSize: FONT.label }}
            >
              OVERTIME
            </span>
          )}
        </header>

        <main className="flex min-h-0 flex-1 items-center justify-center px-[3cqw]">
          <div
            className="grid w-full items-center gap-[2cqw]"
            style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
          >
            <TeamBlock team={state.teamA} seriesFormat={state.seriesFormat} mirror={false} />
            <CenterBlock state={state} />
            <TeamBlock team={state.teamB} seriesFormat={state.seriesFormat} mirror />
          </div>
        </main>

        {isRoundGame && <RoundHistory state={state} />}

        {!compact && (
          <footer
            className="flex shrink-0 items-center justify-end gap-[0.5cqw] border-t border-white/10 bg-black/40 px-[3cqw] py-[0.7cqw] font-semibold uppercase tracking-[0.18em] text-slate-500"
            style={{ fontSize: FONT.micro }}
          >
            <span className="h-[0.7cqw] w-[0.7cqw] rounded-full bg-emerald-500" />
            100% Local
          </footer>
        )}
      </div>
    </div>
  )
}
