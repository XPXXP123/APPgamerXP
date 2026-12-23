import type { HudTeam, SeriesFormat } from '@shared/types'
import { readFightingExtra, type FightingBracket, type FightingFinish } from '@shared/hudPresets'
import { cn } from '../../../lib/cn'
import {
  FONT,
  SERIES_TARGETS,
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
// Assets estritamente relativos (compatível com file:// no pacote Electron)
// ---------------------------------------------------------------------------

const FIGHTING_ASSETS = {
  logo: './assets/games/fighting/logo.svg',
  roundWin: './assets/games/fighting/round-win.svg',
  ko: './assets/games/fighting/ko.svg',
  perfect: './assets/games/fighting/perfect.svg'
} as const

const P1_ACCENT = '#f59e0b'
const P2_ACCENT = '#ef4444'
const MAX_ROUND_SLOTS = 3

const FIGHTING_FONT = {
  vs: 'clamp(16px, 4.4cqw, 70px)',
  clock: 'clamp(12px, 3.1cqw, 50px)',
  finishLabel: 'clamp(10px, 1.95cqw, 28px)',
  finishWinner: 'clamp(8px, 1.45cqw, 20px)'
} as const

const BRACKET_STYLES: Record<
  FightingBracket,
  { badge: string; text: string; dot: string; skewBg: string }
> = {
  WINNERS: {
    badge: 'border-emerald-400/75 shadow-[0_0_16px_rgba(16,185,129,0.28)]',
    text: 'text-emerald-200',
    dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]',
    skewBg: 'bg-emerald-500/20'
  },
  LOSERS: {
    badge: 'border-rose-400/75 shadow-[0_0_16px_rgba(244,63,94,0.3)]',
    text: 'text-rose-200',
    dot: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]',
    skewBg: 'bg-rose-500/20'
  },
  'GRAND FINALS': {
    badge: 'border-amber-300/85 shadow-[0_0_20px_rgba(245,158,11,0.45)]',
    text: 'text-amber-100',
    dot: 'bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.95)]',
    skewBg: 'bg-gradient-to-r from-amber-500/35 via-yellow-400/25 to-amber-500/35'
  },
  POOLS: {
    badge: 'border-sky-400/75 shadow-[0_0_16px_rgba(56,189,248,0.28)]',
    text: 'text-sky-200',
    dot: 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]',
    skewBg: 'bg-sky-500/20'
  }
}

function safeNonNegativeInt(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

function resolveTeamColor(color: string, fallback: string): string {
  return typeof color === 'string' && color.trim().length > 0 ? color.trim() : fallback
}

// ---------------------------------------------------------------------------
// Fundo Arcade EVO / FGC 16:9
// ---------------------------------------------------------------------------

function ArcadeBackground({ lastFinish }: { lastFinish: FightingFinish }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Base escura arcade */}
      <div className="absolute inset-0 bg-[#10090d]" />

      {/* Feixes radiais âmbar à esquerda e vermelho/carmesim à direita */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 56% 68% at 10% 34%, rgba(245, 158, 11, 0.30), transparent 64%)'
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 56% 68% at 90% 34%, rgba(239, 68, 68, 0.30), transparent 64%)'
        }}
      />

      {/* Feixe superior âmbar de palco */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 62% 32% at 50% 0%, rgba(251, 191, 36, 0.16), transparent 68%)'
        }}
      />

      {/* Painéis diagonais decorativos (-skew-x-12) */}
      <div
        className="absolute -left-[8cqw] inset-y-0 w-[26cqw] -skew-x-12 border-r border-amber-400/20"
        style={{
          background:
            'linear-gradient(180deg, rgba(245, 158, 11, 0.18) 0%, rgba(245, 158, 11, 0.03) 75%, transparent 100%)'
        }}
      />
      <div
        className="absolute -right-[8cqw] inset-y-0 w-[26cqw] -skew-x-12 border-l border-red-500/20"
        style={{
          background:
            'linear-gradient(180deg, rgba(239, 68, 68, 0.18) 0%, rgba(239, 68, 68, 0.03) 75%, transparent 100%)'
        }}
      />

      {/* Split central inclinado sutil */}
      <div
        className="absolute left-1/2 inset-y-0 w-[14cqw] -translate-x-1/2 -skew-x-12 border-x border-white/[0.05]"
        style={{
          background:
            'linear-gradient(180deg, rgba(255, 255, 255, 0.04) 0%, rgba(245, 158, 11, 0.03) 50%, rgba(239, 68, 68, 0.04) 100%)'
        }}
      />
      <div className="absolute left-1/2 inset-y-0 w-px -translate-x-1/2 -skew-x-12 bg-gradient-to-b from-transparent via-amber-400/20 to-transparent" />

      {/* Glow inferior contextual para K.O. ou PERFECT */}
      {lastFinish === 'KO' && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 42% 30% at 50% 92%, rgba(239, 68, 68, 0.28), rgba(245, 158, 11, 0.12) 48%, transparent 74%)'
          }}
        />
      )}
      {lastFinish === 'PERFECT' && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 42% 30% at 50% 92%, rgba(56, 189, 248, 0.26), rgba(37, 99, 235, 0.14) 48%, transparent 74%)'
          }}
        />
      )}

      {/* Vinheta de contraste */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,transparent_44%,rgba(8,3,6,0.72)_100%)]" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Painel Espelhado do Jogador (P1 vs P2)
// ---------------------------------------------------------------------------

interface FighterPanelProps {
  team: HudTeam
  opponentScore: number
  hasSeriesScore: boolean
  seriesFormat: SeriesFormat
  defaultColor: string
  defaultSide: string
  mirror: boolean
  textScale: number
}

function FighterPanel({
  team,
  opponentScore,
  hasSeriesScore,
  seriesFormat,
  defaultColor,
  defaultSide,
  mirror,
  textScale
}: FighterPanelProps) {
  const accentColor = resolveTeamColor(team.color, defaultColor)
  const sideLabel = team.side?.trim() ? team.side.trim() : defaultSide
  const tagText = team.tag?.trim() ?? ''
  const showTag =
    tagText.length > 0 &&
    tagText.toUpperCase() !== sideLabel.toUpperCase() &&
    tagText.toUpperCase() !== team.name.trim().toUpperCase()

  const score = safeNonNegativeInt(team.score)
  const seriesScore = safeNonNegativeInt(team.seriesScore)
  const target = SERIES_TARGETS[seriesFormat] ?? 2
  const filledSegments = Math.min(score, target)
  const isSetWon = score >= target
  const isMatchPoint = target > 1 && score === target - 1 && opponentScore < target

  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'
  const textAlign = mirror ? 'text-right' : 'text-left'
  const metaAlign = mirror ? 'items-end' : 'items-start'

  return (
    <div className="relative min-w-0 overflow-hidden rounded-[0.85cqw] border border-white/15 bg-[#180d14]/88 px-[1.55cqw] py-[1.25cqw] shadow-[0_14px_34px_rgba(0,0,0,0.62)] backdrop-blur-sm">
      {/* Lavagem direcional com a cor do jogador */}
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundColor: accentColor,
          opacity: 0.12,
          maskImage: mirror
            ? 'linear-gradient(250deg, black 0%, transparent 78%)'
            : 'linear-gradient(110deg, black 0%, transparent 78%)',
          WebkitMaskImage: mirror
            ? 'linear-gradient(250deg, black 0%, transparent 78%)'
            : 'linear-gradient(110deg, black 0%, transparent 78%)'
        }}
      />

      {/* Feixe decorativo inclinado (-skew-x-12) sem distorcer o texto */}
      <span
        className={cn(
          'pointer-events-none absolute inset-y-0 w-[14cqw] -skew-x-12',
          mirror ? '-left-[4cqw]' : '-right-[4cqw]'
        )}
        style={{
          background:
            'linear-gradient(90deg, transparent, rgba(255,255,255,0.06), transparent)'
        }}
      />

      {/* Filete superior de energia */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.3cqw]"
        style={{ backgroundColor: accentColor, opacity: 0.92 }}
      />

      <div className="relative flex min-w-0 flex-col gap-[1cqw]">
        {/* Linha 1: Barra de acento + Logo + Nome / Tag */}
        <div className={cn('flex min-w-0 items-center gap-[1.05cqw]', rowDir)}>
          <span
            className="h-[4.8cqw] w-[0.82cqw] shrink-0 rounded-full"
            style={{
              backgroundColor: accentColor,
              boxShadow: `0 0 14px ${accentColor}`
            }}
          />
          <TeamBadgeLogo
            team={{ ...team, color: accentColor }}
            sizeClass="h-[4.6cqw] w-[4.6cqw]"
          />
          <div className={cn('flex min-w-0 flex-1 flex-col gap-[0.22cqw]', metaAlign)}>
            <p
              className={cn(
                'hud-font-display w-full font-black uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.88)]',
                TEAM_NAME_CLASS,
                textAlign
              )}
              style={{ fontSize: scaledTeamFontSize(team.name, 4.0, textScale) }}
              title={team.name}
            >
              {team.name}
            </p>
            {showTag && (
              <span
                className="rounded-[0.28cqw] border border-white/15 bg-white/[0.06] px-[0.55cqw] py-[0.1cqw] font-bold uppercase tracking-[0.16em] text-slate-300"
                style={{ fontSize: FONT.micro }}
              >
                {tagText}
              </span>
            )}
          </div>
        </div>

        {/* Linha 2: Badge P1/P2 + SeriesPips (externo) e Placar grande Sets/Games (interno) */}
        <div className={cn('flex min-w-0 items-end justify-between gap-[1cqw]', rowDir)}>
          <div className={cn('flex min-w-0 flex-col gap-[0.65cqw]', metaAlign)}>
            <span
              className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[0.38cqw] border px-[0.85cqw] py-[0.26cqw] font-black uppercase tracking-[0.2em] text-white"
              style={{ fontSize: FONT.label, borderColor: accentColor }}
            >
              <span
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: accentColor, opacity: 0.25 }}
              />
              <span className="relative">{sideLabel}</span>
            </span>

            <div className={cn('flex items-center gap-[0.55cqw]', rowDir)}>
              {hasSeriesScore && (
                <span
                  className="font-bold uppercase tracking-[0.14em] text-slate-400"
                  style={{ fontSize: FONT.micro }}
                >
                  SÉRIE
                </span>
              )}
              <SeriesPips
                seriesScore={hasSeriesScore ? seriesScore : score}
                seriesFormat={seriesFormat}
                color={accentColor}
                mirror={mirror}
                sizeClass="h-[1.45cqw] w-[1.45cqw]"
              />
            </div>
          </div>

          <span
            className="hud-font-display shrink-0 font-black leading-[0.84] tabular-nums tracking-tighter drop-shadow-[0_4px_14px_rgba(0,0,0,0.9)]"
            style={{
              fontSize: scaledScoreFontSize(score, 8.6, textScale),
              color: accentColor
            }}
          >
            {score}
          </span>
        </div>

        {/* Linha 3: Barra de progresso para o alvo FT2/FT3 (baseada em team.score) */}
        <div className="flex flex-col gap-[0.42cqw] border-t border-white/10 pt-[0.65cqw]">
          <div className={cn('flex items-center justify-between gap-[0.6cqw]', rowDir)}>
            <span
              className="font-extrabold uppercase tracking-[0.18em] text-slate-300 tabular-nums"
              style={{ fontSize: FONT.micro }}
            >
              {seriesFormat} • {score}/{target}
            </span>

            {isSetWon ? (
              <span
                className="rounded-[0.3cqw] border border-amber-300/80 bg-amber-500/25 px-[0.55cqw] py-[0.1cqw] font-black uppercase tracking-[0.16em] text-amber-200"
                style={{ fontSize: FONT.micro }}
              >
                SET
              </span>
            ) : isMatchPoint ? (
              <span
                className="animate-pulse rounded-[0.3cqw] border border-rose-400/75 bg-rose-500/20 px-[0.55cqw] py-[0.1cqw] font-black uppercase tracking-[0.16em] text-rose-200"
                style={{ fontSize: FONT.micro }}
              >
                MATCH POINT
              </span>
            ) : null}
          </div>

          <div className={cn('flex items-center gap-[0.45cqw]', rowDir)}>
            {Array.from({ length: target }, (_, index) => {
              const filled = index < filledSegments
              return (
                <span
                  key={index}
                  className={cn(
                    'block h-[0.68cqw] flex-1 -skew-x-12 rounded-[0.15cqw] border transition-colors',
                    filled ? 'border-white/45' : 'border-white/15 bg-white/[0.06]'
                  )}
                  style={
                    filled
                      ? {
                          backgroundColor: accentColor,
                          boxShadow: `0 0 10px ${accentColor}`
                        }
                      : undefined
                  }
                />
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco Central: Emblema VS + Cronômetro + LIVE
// ---------------------------------------------------------------------------

interface CenterMatchHubProps {
  clockSeconds: number
  clockRunning: boolean
  isOvertime: boolean
}

function CenterMatchHub({ clockSeconds, clockRunning, isOvertime }: CenterMatchHubProps) {
  return (
    <div className="relative flex min-w-[15.2cqw] shrink-0 flex-col items-center justify-center gap-[0.55cqw] overflow-hidden rounded-[0.95cqw] border border-amber-400/30 bg-[#160a11]/92 px-[1.5cqw] py-[1.2cqw] shadow-[0_14px_34px_rgba(0,0,0,0.72)] backdrop-blur-md">
      {/* Glow inclinado decorativo de fundo */}
      <span
        className="pointer-events-none absolute -left-[2.5cqw] inset-y-0 w-[9cqw] -skew-x-12"
        style={{
          background: 'linear-gradient(180deg, rgba(245,158,11,0.18), rgba(239,68,68,0.12))'
        }}
      />
      {/* Filete superior âmbar -> vermelho */}
      <span className="pointer-events-none absolute inset-x-0 top-0 h-[0.3cqw] bg-gradient-to-r from-amber-400 via-yellow-200 to-red-500" />

      <span
        className="hud-font-display relative bg-gradient-to-b from-amber-200 via-amber-400 to-red-500 bg-clip-text font-black italic leading-none tracking-[0.06em] text-transparent drop-shadow-[0_3px_12px_rgba(239,68,68,0.45)]"
        style={{ fontSize: FIGHTING_FONT.vs }}
      >
        VS
      </span>

      <div className="relative flex w-full items-center gap-[0.45cqw]">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-400/70" />
        <span className="h-[0.5cqw] w-[0.5cqw] shrink-0 rotate-45 bg-amber-400" />
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-red-400/70" />
      </div>

      <span
        className="hud-font-display relative font-black leading-none tabular-nums tracking-wider text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.88)]"
        style={{ fontSize: FIGHTING_FONT.clock }}
      >
        {formatClock(clockSeconds)}
      </span>

      {clockRunning ? (
        <span
          className="relative inline-flex items-center gap-[0.48cqw] rounded-full border border-emerald-400/45 bg-emerald-500/15 px-[0.85cqw] py-[0.18cqw] font-black uppercase tracking-[0.26em] text-emerald-300"
          style={{ fontSize: FONT.micro }}
        >
          <span className="h-[0.75cqw] w-[0.75cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.95)]" />
          LIVE
        </span>
      ) : (
        <span
          className="relative font-bold uppercase tracking-[0.22em] text-slate-400"
          style={{ fontSize: FONT.micro }}
        >
          {isOvertime ? 'DECIDER' : 'PRONTO'}
        </span>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Marcadores de Rounds do Game Atual (3 slots)
// ---------------------------------------------------------------------------

interface RoundSlotsProps {
  rounds: number
  playerLabel: string
  mirror: boolean
}

function RoundSlots({ rounds, playerLabel, mirror }: RoundSlotsProps) {
  const clampedRounds = Math.min(safeNonNegativeInt(rounds), MAX_ROUND_SLOTS)

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-[0.85cqw]',
        mirror && 'flex-row-reverse'
      )}
    >
      <span
        className="shrink-0 font-extrabold uppercase tracking-[0.18em] text-amber-200/80"
        style={{ fontSize: FONT.micro }}
      >
        ROUNDS
      </span>

      <div
        className={cn('flex items-center gap-[0.55cqw]', mirror && 'flex-row-reverse')}
        aria-label={`${playerLabel}: ${clampedRounds} de ${MAX_ROUND_SLOTS} rounds vencidos`}
      >
        {Array.from({ length: MAX_ROUND_SLOTS }, (_, index) => {
          const filled = index < clampedRounds
          return (
            <div
              key={index}
              className={cn(
                'relative flex h-[2.9cqw] w-[2.9cqw] shrink-0 items-center justify-center rounded-[0.42cqw] border transition-colors',
                filled
                  ? 'border-amber-300/85 bg-amber-500/20 shadow-[0_0_14px_rgba(245,158,11,0.38)]'
                  : 'border-white/15 bg-white/[0.04]'
              )}
            >
              {filled ? (
                <img
                  src={FIGHTING_ASSETS.roundWin}
                  alt="Round vencido"
                  draggable={false}
                  className="h-[2.1cqw] w-[2.1cqw] object-contain drop-shadow-[0_0_8px_rgba(245,158,11,0.6)]"
                />
              ) : (
                <span className="h-[0.72cqw] w-[0.72cqw] rotate-45 border border-white/20 bg-white/[0.04]" />
              )}
            </div>
          )
        })}
      </div>

      <span
        className="shrink-0 font-black tabular-nums tracking-wider text-slate-300"
        style={{ fontSize: FONT.micro }}
      >
        {clampedRounds}/{MAX_ROUND_SLOTS}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Selo Central de Finalização (K.O. / PERFECT)
// ---------------------------------------------------------------------------

interface FinishSealProps {
  lastFinish: FightingFinish
  winnerName: string
  winnerColor: string | null
  currentRound: number
}

function FinishSeal({ lastFinish, winnerName, winnerColor, currentRound }: FinishSealProps) {
  if (lastFinish === 'KO' || lastFinish === 'PERFECT') {
    const isPerfect = lastFinish === 'PERFECT'
    const iconSrc = isPerfect ? FIGHTING_ASSETS.perfect : FIGHTING_ASSETS.ko

    return (
      <div className="relative flex max-w-[44cqw] shrink-0 items-center justify-center px-[1.4cqw] py-[0.5cqw]">
        {/* Fundo inclinado decorativo */}
        <span
          className={cn(
            'pointer-events-none absolute inset-0 -skew-x-12 rounded-[0.45cqw] border',
            isPerfect
              ? 'border-cyan-300/85 bg-gradient-to-r from-blue-700/55 via-sky-500/40 to-blue-700/55 shadow-[0_0_24px_rgba(56,189,248,0.45)]'
              : 'border-amber-300/85 bg-gradient-to-r from-red-700/60 via-amber-500/35 to-red-700/60 shadow-[0_0_24px_rgba(239,68,68,0.48)]'
          )}
        />

        <div className="relative flex min-w-0 items-center gap-[0.85cqw]">
          <img
            src={iconSrc}
            alt={isPerfect ? 'Perfect' : 'K.O.'}
            draggable={false}
            className="h-[3.2cqw] w-[3.2cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(255,255,255,0.45)]"
          />

          <span
            className={cn(
              'hud-font-display shrink-0 font-black italic uppercase leading-none tracking-[0.12em] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]',
              isPerfect ? 'text-cyan-100' : 'text-amber-200'
            )}
            style={{ fontSize: FIGHTING_FONT.finishLabel }}
          >
            {isPerfect ? 'PERFECT!' : 'K.O.!'}
          </span>

          {winnerName.trim().length > 0 && (
            <>
              <span className="h-[1.8cqw] w-px shrink-0 bg-white/30" />
              <div className="flex min-w-0 items-center gap-[0.48cqw]">
                {winnerColor && (
                  <span
                    className="h-[0.85cqw] w-[0.85cqw] shrink-0 rounded-full ring-1 ring-white/45"
                    style={{ backgroundColor: winnerColor }}
                  />
                )}
                <span
                  className="hud-font-display max-w-[16cqw] truncate font-black uppercase leading-none tracking-wide text-white"
                  style={{ fontSize: FIGHTING_FONT.finishWinner }}
                >
                  {winnerName}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="relative flex shrink-0 items-center gap-[0.65cqw] px-[1.4cqw] py-[0.42cqw]">
      <span className="pointer-events-none absolute inset-0 -skew-x-12 rounded-[0.38cqw] border border-amber-400/25 bg-white/[0.04]" />
      <span className="relative h-[0.55cqw] w-[0.55cqw] rotate-45 bg-amber-400" />
      <span
        className="relative font-extrabold uppercase tracking-[0.22em] text-amber-100/85 tabular-nums"
        style={{ fontSize: FONT.label }}
      >
        ROUND {currentRound}
      </span>
      <span className="relative h-[0.55cqw] w-[0.55cqw] rotate-45 bg-red-500" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Template Jogos de Luta (EVO / FGC 16:9)
// ---------------------------------------------------------------------------

export default function FightingHud({ state, compact = false }: HudTemplateProps) {
  const extra = readFightingExtra(state.extra)
  const textScale = getHudTextScale(state.extra)
  const bracketStyle = BRACKET_STYLES[extra.bracket]

  const teamAColor = resolveTeamColor(state.teamA.color, P1_ACCENT)
  const teamBColor = resolveTeamColor(state.teamB.color, P2_ACCENT)
  const scoreA = safeNonNegativeInt(state.teamA.score)
  const scoreB = safeNonNegativeInt(state.teamB.score)
  const hasSeriesScore =
    safeNonNegativeInt(state.teamA.seriesScore) > 0 ||
    safeNonNegativeInt(state.teamB.seriesScore) > 0
  const currentRound = extra.roundsA + extra.roundsB + 1

  const winnerName =
    extra.lastWinner === 'A'
      ? state.teamA.name
      : extra.lastWinner === 'B'
        ? state.teamB.name
        : ''
  const winnerColor =
    extra.lastWinner === 'A'
      ? teamAColor
      : extra.lastWinner === 'B'
        ? teamBColor
        : null

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#10090d] ring-amber-500/20"
      background={<ArcadeBackground lastFinish={extra.lastFinish} />}
      footerText="Fighting Games • GamerXP Arena"
    >
      {/* Barra superior energética */}
      <div
        className="h-[0.38cqw] w-full shrink-0"
        style={{
          background: `linear-gradient(90deg, ${teamAColor} 0%, #fde047 50%, ${teamBColor} 100%)`
        }}
      />

      {/* Cabeçalho */}
      <header className="flex shrink-0 items-center gap-[1.35cqw] border-b border-amber-500/20 bg-[#0b0509]/82 px-[2.8cqw] py-[0.95cqw] backdrop-blur-sm">
        <img
          src={FIGHTING_ASSETS.logo}
          alt="Fighting Games"
          draggable={false}
          className="h-[4.2cqw] w-[4.2cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(245,158,11,0.45)]"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-wide text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(state.tournamentName, 2.1, textScale) }}
            title={state.tournamentName}
          >
            {state.tournamentName}
          </p>
          <p
            className="truncate font-bold uppercase leading-tight tracking-[0.2em] text-amber-200/80"
            style={{ fontSize: FONT.label }}
          >
            {state.currentMap || 'Arena'}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-[1cqw]">
          {/* Badge de chaveamento (fundo inclinado, texto reto) */}
          <div className="relative inline-flex shrink-0 items-center px-[1.25cqw] py-[0.34cqw]">
            <span
              className={cn(
                'pointer-events-none absolute inset-0 -skew-x-12 rounded-[0.38cqw] border',
                bracketStyle.badge,
                bracketStyle.skewBg
              )}
            />
            <span className="relative flex items-center gap-[0.55cqw]">
              <span
                className={cn('h-[0.72cqw] w-[0.72cqw] shrink-0 rounded-full', bracketStyle.dot)}
              />
              <span
                className={cn(
                  'whitespace-nowrap font-black uppercase tracking-[0.18em]',
                  bracketStyle.text
                )}
                style={{ fontSize: FONT.label }}
              >
                {extra.bracket}
              </span>
            </span>
          </div>

          {/* Badge de formato FT2 / FT3 / seriesFormat */}
          <div className="relative inline-flex shrink-0 items-center px-[1.1cqw] py-[0.34cqw]">
            <span className="pointer-events-none absolute inset-0 -skew-x-12 rounded-[0.38cqw] border border-amber-400/50 bg-amber-500/15" />
            <span
              className="relative whitespace-nowrap font-black uppercase tracking-[0.18em] text-amber-100"
              style={{ fontSize: FONT.label }}
            >
              {state.seriesFormat}
            </span>
          </div>
        </div>
      </header>

      {/* Placar principal P1 vs P2 */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[2.8cqw] py-[1.25cqw]">
        <div
          className="grid w-full items-center gap-[1.6cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <FighterPanel
            team={state.teamA}
            opponentScore={scoreB}
            hasSeriesScore={hasSeriesScore}
            seriesFormat={state.seriesFormat}
            defaultColor={P1_ACCENT}
            defaultSide="P1"
            mirror={false}
            textScale={textScale}
          />

          <CenterMatchHub
            clockSeconds={state.clockSeconds}
            clockRunning={state.clockRunning}
            isOvertime={state.isOvertime}
          />

          <FighterPanel
            team={state.teamB}
            opponentScore={scoreA}
            hasSeriesScore={hasSeriesScore}
            seriesFormat={state.seriesFormat}
            defaultColor={P2_ACCENT}
            defaultSide="P2"
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      {/* Faixa inferior: rounds do game atual + selo KO / PERFECT */}
      <section className="shrink-0 border-t border-amber-500/25 bg-[#0c060a]/88 px-[2.8cqw] py-[0.85cqw] backdrop-blur-sm">
        <div
          className="grid w-full items-center gap-[1.4cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <div className="flex min-w-0 items-center justify-start">
            <RoundSlots
              rounds={extra.roundsA}
              playerLabel={state.teamA.name}
              mirror={false}
            />
          </div>

          <FinishSeal
            lastFinish={extra.lastFinish}
            winnerName={winnerName}
            winnerColor={winnerColor}
            currentRound={currentRound}
          />

          <div className="flex min-w-0 items-center justify-end">
            <RoundSlots
              rounds={extra.roundsB}
              playerLabel={state.teamB.name}
              mirror
            />
          </div>
        </div>
      </section>
    </StageFrame>
  )
}
