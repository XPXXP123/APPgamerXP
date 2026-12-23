import { useEffect, useRef, useState } from 'react'
import type { HudTeam, SeriesFormat } from '@shared/types'
import { readRlExtra } from '@shared/hudPresets'
import { cn } from '../../../lib/cn'
import {
  FONT,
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
// Assets estritamente relativos (compativel com file:// no pacote Electron)
// ---------------------------------------------------------------------------

const RL_ASSETS = {
  logo: './assets/games/rocket-league/logo.svg',
  ball: './assets/games/rocket-league/ball.svg',
  boost: './assets/games/rocket-league/boost.svg',
  goal: './assets/games/rocket-league/goal.svg'
} as const

const BLUE_ACCENT = '#0ea5e9'
const ORANGE_ACCENT = '#f97316'

const GOAL_BANNER_DURATION_MS = 3200
const GOAL_BANNER_MAX_AGE_MS = GOAL_BANNER_DURATION_MS

const RL_FONT = {
  clock: 'clamp(16px, 5.1cqw, 82px)',
  goalHeadline: 'clamp(28px, 8.2cqw, 132px)'
} as const

interface GoalBannerState {
  visible: boolean
  team: 'A' | 'B'
  nonce: number
}

function safeScore(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function resolveTeamColor(color: string, fallback: string): string {
  return typeof color === 'string' && color.trim().length > 0 ? color.trim() : fallback
}

// ---------------------------------------------------------------------------
// Fundo RLCS Arena 16:9
// ---------------------------------------------------------------------------

function ArenaBackground({ isOvertime }: { isOvertime: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Base de estadio */}
      <div className="absolute inset-0 bg-[#07101f]" />

      {/* Energia diagonal azul a esquerda */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 58% 68% at 10% 18%, rgba(14, 165, 233, 0.34), transparent 62%)'
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(116deg, rgba(14, 165, 233, 0.24) 0%, rgba(14, 165, 233, 0.08) 20%, transparent 44%)'
        }}
      />
      <div
        className="absolute -left-[8cqw] top-0 h-full w-[26cqw] -skew-x-[20deg] border-r border-sky-400/20"
        style={{
          background:
            'linear-gradient(180deg, rgba(14, 165, 233, 0.16) 0%, rgba(14, 165, 233, 0.03) 100%)'
        }}
      />

      {/* Energia diagonal laranja a direita */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 58% 68% at 90% 18%, rgba(249, 115, 22, 0.34), transparent 62%)'
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(244deg, rgba(249, 115, 22, 0.24) 0%, rgba(249, 115, 22, 0.08) 20%, transparent 44%)'
        }}
      />
      <div
        className="absolute -right-[8cqw] top-0 h-full w-[26cqw] skew-x-[20deg] border-l border-orange-400/20"
        style={{
          background:
            'linear-gradient(180deg, rgba(249, 115, 22, 0.16) 0%, rgba(249, 115, 22, 0.03) 100%)'
        }}
      />

      {/* Linhas sutis do centro da arena */}
      <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-white/10 to-transparent" />
      <div className="absolute left-1/2 top-1/2 h-[34cqw] w-[34cqw] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.06]" />
      <div className="absolute left-1/2 top-1/2 h-[18cqw] w-[18cqw] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.05]" />

      {/* Marca d'agua sutil de bola e boost */}
      <img
        src={RL_ASSETS.ball}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute left-1/2 top-1/2 h-[22cqw] w-[22cqw] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.07]"
      />
      <img
        src={RL_ASSETS.boost}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute bottom-[4.5cqw] left-[2.2cqw] h-[9.5cqw] w-[9.5cqw] -rotate-12 object-contain opacity-[0.1]"
      />
      <img
        src={RL_ASSETS.boost}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute bottom-[4.5cqw] right-[2.2cqw] h-[9.5cqw] w-[9.5cqw] rotate-12 object-contain opacity-[0.1]"
      />

      {/* Reforco visual em Overtime */}
      {isOvertime && (
        <div
          className="absolute inset-0 animate-pulse"
          style={{
            background:
              'radial-gradient(ellipse 48% 36% at 50% 10%, rgba(245, 158, 11, 0.24), rgba(239, 68, 68, 0.12) 45%, transparent 75%)'
          }}
        />
      )}

      {/* Vinheta sutil de contraste */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_48%,rgba(3,7,18,0.58)_100%)]" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco de Equipe Espelhado
// ---------------------------------------------------------------------------

interface TeamPanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  defaultColor: string
  defaultSide: string
  mirror: boolean
  textScale: number
}

function TeamPanel({
  team,
  seriesFormat,
  defaultColor,
  defaultSide,
  mirror,
  textScale
}: TeamPanelProps) {
  const scoreValue = safeScore(team.score)
  const accentColor = resolveTeamColor(team.color, defaultColor)
  const sideLabel = team.side?.trim() ? team.side : defaultSide
  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'
  const textAlign = mirror ? 'text-right' : 'text-left'
  const metaAlign = mirror ? 'items-end' : 'items-start'

  return (
    <div className="relative min-w-0 overflow-hidden rounded-[1cqw] border border-white/15 bg-[#0a162b]/85 px-[1.6cqw] py-[1.4cqw] shadow-[0_14px_34px_rgba(0,0,0,0.52)] backdrop-blur-sm">
      {/* Lavagem diagonal com a cor do time */}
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

      {/* Filete luminoso superior */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.28cqw]"
        style={{ backgroundColor: accentColor, opacity: 0.9 }}
      />

      <div className="relative flex min-w-0 flex-col gap-[1.1cqw]">
        {/* Linha 1: Barra de acento + Logo + Nome */}
        <div className={cn('flex min-w-0 items-center gap-[1.1cqw]', rowDir)}>
          <span
            className="h-[5.2cqw] w-[0.9cqw] shrink-0 rounded-full"
            style={{
              backgroundColor: accentColor,
              boxShadow: `0 0 14px ${accentColor}`
            }}
          />
          <TeamBadgeLogo team={{ ...team, color: accentColor }} sizeClass="h-[4.8cqw] w-[4.8cqw]" />
          <div className={cn('min-w-0 flex-1', textAlign)}>
            <p
              className={cn(
                'hud-font-display font-black uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]',
                TEAM_NAME_CLASS
              )}
              style={{ fontSize: scaledTeamFontSize(team.name, 3.6, textScale) }}
              title={team.name}
            >
              {team.name}
            </p>
          </div>
        </div>

        {/* Linha 2: Badge de lado + SeriesPips (externo) e Placar gigante (interno, junto ao relogio) */}
        <div className={cn('flex min-w-0 items-end justify-between gap-[1cqw]', rowDir)}>
          <div className={cn('flex min-w-0 flex-col gap-[0.75cqw]', metaAlign)}>
            <span
              className={cn(
                'relative inline-flex items-center gap-[0.55cqw] overflow-hidden rounded-[0.45cqw] border px-[0.95cqw] py-[0.3cqw] font-extrabold uppercase tracking-[0.18em] text-white',
                rowDir
              )}
              style={{ fontSize: FONT.label, borderColor: accentColor }}
            >
              <span
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: accentColor, opacity: 0.24 }}
              />
              <img
                src={RL_ASSETS.boost}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="relative h-[1.35cqw] w-[1.35cqw] shrink-0 object-contain"
              />
              <span className="relative">{sideLabel}</span>
            </span>

            <SeriesPips
              seriesScore={team.seriesScore}
              seriesFormat={seriesFormat}
              color={accentColor}
              mirror={mirror}
              sizeClass="h-[1.55cqw] w-[1.55cqw]"
            />
          </div>

          <span
            className="hud-font-display shrink-0 font-black leading-[0.86] tabular-nums tracking-tighter drop-shadow-[0_4px_14px_rgba(0,0,0,0.85)]"
            style={{
              fontSize: scaledScoreFontSize(scoreValue, 8.4, textScale),
              color: accentColor
            }}
          >
            {scoreValue}
          </span>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco Central: Cronometro 5:00 / Overtime + LIVE
// ---------------------------------------------------------------------------

interface CenterClockProps {
  clockSeconds: number
  clockRunning: boolean
  isOvertime: boolean
}

function CenterClock({ clockSeconds, clockRunning, isOvertime }: CenterClockProps) {
  const formattedTime = formatClock(clockSeconds)
  const displayClock = isOvertime ? `+${formattedTime}` : formattedTime

  return (
    <div
      className={cn(
        'relative flex min-w-[18.5cqw] shrink-0 flex-col items-center justify-center gap-[0.65cqw] overflow-hidden rounded-[1.1cqw] border px-[1.8cqw] py-[1.4cqw] backdrop-blur-md transition-colors duration-300',
        isOvertime
          ? 'border-amber-400/70 bg-[#1c0c0e]/90 shadow-[0_0_30px_rgba(245,158,11,0.34)]'
          : 'border-sky-300/25 bg-[#060f20]/90 shadow-[0_14px_34px_rgba(0,0,0,0.6)]'
      )}
    >
      {/* Filete superior do relogio */}
      <span
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-[0.3cqw]',
          isOvertime
            ? 'bg-gradient-to-r from-amber-400 via-red-500 to-amber-400'
            : 'bg-gradient-to-r from-[#0ea5e9] via-white/80 to-[#f97316]'
        )}
      />

      {/* Emblema da bola ou badge pulsante de Overtime */}
      <div className="flex items-center gap-[0.65cqw]">
        <img
          src={RL_ASSETS.ball}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-[2.2cqw] w-[2.2cqw] shrink-0 object-contain drop-shadow-[0_0_8px_rgba(56,189,248,0.45)]"
        />
        {isOvertime ? (
          <span
            className="animate-pulse rounded-[0.4cqw] border border-amber-400/75 bg-gradient-to-r from-amber-500/35 via-red-500/35 to-amber-500/35 px-[0.9cqw] py-[0.22cqw] font-black uppercase tracking-[0.2em] text-amber-200 shadow-[0_0_14px_rgba(245,158,11,0.4)]"
            style={{ fontSize: FONT.label }}
          >
            OVERTIME
          </span>
        ) : (
          <span
            className="font-extrabold uppercase tracking-[0.22em] text-slate-300"
            style={{ fontSize: FONT.micro }}
          >
            ARENA CLOCK
          </span>
        )}
      </div>

      {/* Leitura principal do cronometro */}
      <span
        className={cn(
          'hud-font-display font-black leading-none tabular-nums tracking-wider',
          isOvertime
            ? 'bg-gradient-to-b from-amber-200 via-amber-400 to-red-500 bg-clip-text text-transparent drop-shadow-[0_2px_14px_rgba(239,68,68,0.55)]'
            : 'text-white drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)]'
        )}
        style={{ fontSize: RL_FONT.clock }}
      >
        {displayClock}
      </span>

      {/* Indicador LIVE pulsante quando o cronometro estiver ativo */}
      {clockRunning ? (
        <span
          className="inline-flex items-center gap-[0.55cqw] rounded-full border border-emerald-400/45 bg-emerald-500/15 px-[0.95cqw] py-[0.2cqw] font-black uppercase tracking-[0.26em] text-emerald-300"
          style={{ fontSize: FONT.micro }}
        >
          <span className="h-[0.85cqw] w-[0.85cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.95)]" />
          LIVE
        </span>
      ) : (
        <span
          className="font-bold uppercase tracking-[0.24em] text-slate-500"
          style={{ fontSize: FONT.micro }}
        >
          {isOvertime ? 'GOL DE OURO' : 'PRONTO'}
        </span>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Banner Animado GOL! (overlay central nao-bloqueante)
// ---------------------------------------------------------------------------

interface GoalBannerOverlayProps {
  visible: boolean
  team: HudTeam | null
  accentColor: string
  sideLabel: string
  textScale: number
}

function GoalBannerOverlay({
  visible,
  team,
  accentColor,
  sideLabel,
  textScale
}: GoalBannerOverlayProps) {
  return (
    <div
      aria-hidden={!visible}
      className={cn(
        'pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-[5cqw] transition-all duration-300 ease-out',
        visible && team ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
      )}
    >
      {team && (
        <>
          {/* Clarão atmosferico da cor da equipe marcadora */}
          <span
            className="absolute inset-0"
            style={{
              backgroundColor: accentColor,
              opacity: 0.16
            }}
          />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_20%,rgba(4,9,20,0.62)_100%)]" />

          {/* Cartao principal GOL! */}
          <div
            className="relative flex max-w-[74cqw] items-center gap-[2.2cqw] overflow-hidden rounded-[1.3cqw] border-2 bg-[#061022]/92 px-[3.6cqw] py-[2.2cqw] shadow-[0_24px_70px_rgba(0,0,0,0.82)] backdrop-blur-md"
            style={{
              borderColor: accentColor,
              boxShadow: `0 0 42px ${accentColor}, 0 24px 70px rgba(0, 0, 0, 0.85)`
            }}
          >
            {/* Faixa diagonal energetica */}
            <span
              className="pointer-events-none absolute -left-[6cqw] inset-y-0 w-[22cqw] -skew-x-[18deg]"
              style={{ backgroundColor: accentColor, opacity: 0.2 }}
            />
            <span
              className="pointer-events-none absolute inset-x-0 top-0 h-[0.4cqw]"
              style={{ backgroundColor: accentColor }}
            />
            <span
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[0.4cqw]"
              style={{ backgroundColor: accentColor }}
            />

            {/* Icone oficial de gol */}
            <img
              src={RL_ASSETS.goal}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="relative h-[9.2cqw] w-[9.2cqw] shrink-0 object-contain drop-shadow-[0_0_20px_rgba(255,255,255,0.55)]"
            />

            {/* Texto GOL! + identificacao da equipe */}
            <div className="relative flex min-w-0 flex-col gap-[0.65cqw]">
              <span
                className="hud-font-display font-black italic uppercase leading-[0.88] tracking-[0.06em] drop-shadow-[0_4px_18px_rgba(0,0,0,0.9)]"
                style={{
                  fontSize: RL_FONT.goalHeadline,
                  color: accentColor
                }}
              >
                GOL!
              </span>

              <div className="flex min-w-0 items-center gap-[1cqw]">
                <TeamBadgeLogo
                  team={{ ...team, color: accentColor }}
                  sizeClass="h-[3.2cqw] w-[3.2cqw]"
                />
                <span
                  className={cn('hud-font-display min-w-0 font-black uppercase text-white', TEAM_NAME_CLASS)}
                  style={{ fontSize: scaledTeamFontSize(team.name, 2.3, textScale) }}
                  title={team.name}
                >
                  {team.name}
                </span>
                <span
                  className="relative shrink-0 overflow-hidden rounded-[0.4cqw] border px-[0.8cqw] py-[0.2cqw] font-extrabold uppercase tracking-[0.18em] text-white"
                  style={{ fontSize: FONT.label, borderColor: accentColor }}
                >
                  <span
                    className="pointer-events-none absolute inset-0"
                    style={{ backgroundColor: accentColor, opacity: 0.28 }}
                  />
                  <span className="relative">{sideLabel}</span>
                </span>
              </div>
            </div>

            {/* Detalhe de boost a direita */}
            <img
              src={RL_ASSETS.boost}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="relative h-[5.2cqw] w-[5.2cqw] shrink-0 object-contain opacity-90 drop-shadow-[0_0_14px_rgba(249,115,22,0.45)]"
            />
          </div>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Template Rocket League (RLCS Arena 16:9)
// ---------------------------------------------------------------------------

export default function RocketLeagueHud({ state, compact = false }: HudTemplateProps) {
  const textScale = getHudTextScale(state.extra)
  const scoreA = safeScore(state.teamA.score)
  const scoreB = safeScore(state.teamB.score)
  const rlExtra = readRlExtra(state.extra)

  const prevScoreARef = useRef<number>(scoreA)
  const prevScoreBRef = useRef<number>(scoreB)
  const lastGoalBannerAtRef = useRef<number | null>(rlExtra.goalBannerAt)
  const goalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [goalBanner, setGoalBanner] = useState<GoalBannerState | null>(null)

  // Deteccao de disparo do banner GOL! (placar A, placar B ou extra rlGoalBannerAt recente)
  useEffect(() => {
    const prevA = prevScoreARef.current
    const prevB = prevScoreBRef.current
    prevScoreARef.current = scoreA
    prevScoreBRef.current = scoreB

    let triggeredTeam: 'A' | 'B' | null = null

    if (scoreA > prevA && scoreB <= prevB) {
      triggeredTeam = 'A'
    } else if (scoreB > prevB && scoreA <= prevA) {
      triggeredTeam = 'B'
    } else if (scoreA > prevA && scoreB > prevB) {
      triggeredTeam = rlExtra.goalBannerTeam ?? 'A'
    }

    if (
      rlExtra.goalBannerTeam !== null &&
      rlExtra.goalBannerAt !== null &&
      rlExtra.goalBannerAt > (lastGoalBannerAtRef.current ?? 0)
    ) {
      lastGoalBannerAtRef.current = rlExtra.goalBannerAt
      const age = Date.now() - rlExtra.goalBannerAt
      if (age >= 0 && age < GOAL_BANNER_MAX_AGE_MS) {
        triggeredTeam = rlExtra.goalBannerTeam
      }
    }

    if (triggeredTeam !== null) {
      const winnerTeam = triggeredTeam
      setGoalBanner((prev) => ({
        visible: true,
        team: winnerTeam,
        nonce: (prev?.nonce ?? 0) + 1
      }))
    }
  }, [scoreA, scoreB, rlExtra.goalBannerTeam, rlExtra.goalBannerAt])

  // Controle de ciclo de vida do timer (limpa ao sobrescrever e ao desmontar — zero vazamentos)
  useEffect(() => {
    if (!goalBanner?.visible) return

    if (goalTimerRef.current !== null) {
      clearTimeout(goalTimerRef.current)
      goalTimerRef.current = null
    }

    goalTimerRef.current = setTimeout(() => {
      goalTimerRef.current = null
      setGoalBanner((prev) => (prev ? { ...prev, visible: false } : null))
    }, GOAL_BANNER_DURATION_MS)

    return () => {
      if (goalTimerRef.current !== null) {
        clearTimeout(goalTimerRef.current)
        goalTimerRef.current = null
      }
    }
  }, [goalBanner?.visible, goalBanner?.nonce])

  const teamAColor = resolveTeamColor(state.teamA.color, BLUE_ACCENT)
  const teamBColor = resolveTeamColor(state.teamB.color, ORANGE_ACCENT)
  const teamASide = state.teamA.side?.trim() ? state.teamA.side : 'AZUL'
  const teamBSide = state.teamB.side?.trim() ? state.teamB.side : 'LARANJA'

  const bannerTeam = goalBanner ? (goalBanner.team === 'A' ? state.teamA : state.teamB) : null
  const bannerColor = goalBanner
    ? goalBanner.team === 'A'
      ? teamAColor
      : teamBColor
    : BLUE_ACCENT
  const bannerSide = goalBanner ? (goalBanner.team === 'A' ? teamASide : teamBSide) : 'AZUL'

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#07101f]"
      background={<ArenaBackground isOvertime={state.isOvertime} />}
      footerText="Rocket League • GamerXP Arena"
    >
      {/* Faixa superior energetica azul -> laranja */}
      <div
        className={cn(
          'h-[0.38cqw] w-full shrink-0',
          state.isOvertime
            ? 'bg-gradient-to-r from-amber-400 via-red-500 to-amber-400'
            : 'bg-gradient-to-r from-[#0ea5e9] via-white/75 to-[#f97316]'
        )}
      />

      {/* Cabecalho */}
      <header className="flex shrink-0 items-center gap-[1.4cqw] border-b border-white/10 bg-[#050c19]/80 px-[3cqw] py-[1.05cqw] backdrop-blur-sm">
        <img
          src={RL_ASSETS.logo}
          alt="Rocket League"
          draggable={false}
          className="h-[4.5cqw] w-[4.5cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(14,165,233,0.4)]"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-wide text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(state.tournamentName, 2.0, textScale) }}
            title={state.tournamentName}
          >
            {state.tournamentName}
          </p>
          <div className="mt-[0.15cqw] flex min-w-0 items-center gap-[0.65cqw]">
            <img
              src={RL_ASSETS.ball}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.35cqw] w-[1.35cqw] shrink-0 object-contain opacity-90"
            />
            <p
              className="truncate font-bold uppercase leading-tight tracking-[0.2em] text-sky-200/80"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap || 'DFH Stadium'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.9cqw]">
          {state.isOvertime && (
            <span
              className="animate-pulse rounded-[0.4cqw] border border-amber-400/65 bg-amber-500/20 px-[1cqw] py-[0.3cqw] font-black uppercase tracking-[0.18em] text-amber-200"
              style={{ fontSize: FONT.label }}
            >
              OVERTIME
            </span>
          )}
          <span
            className="rounded-[0.45cqw] border border-sky-400/45 bg-sky-500/15 px-[1.1cqw] py-[0.32cqw] font-black uppercase tracking-[0.16em] text-sky-200"
            style={{ fontSize: FONT.label }}
          >
            {state.seriesFormat}
          </span>
        </div>
      </header>

      {/* Placar principal espelhado + relogio central */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[3cqw] py-[1.6cqw]">
        <div
          className="grid w-full items-center gap-[1.8cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <TeamPanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            defaultColor={BLUE_ACCENT}
            defaultSide="AZUL"
            mirror={false}
            textScale={textScale}
          />

          <CenterClock
            clockSeconds={state.clockSeconds}
            clockRunning={state.clockRunning}
            isOvertime={state.isOvertime}
          />

          <TeamPanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            defaultColor={ORANGE_ACCENT}
            defaultSide="LARANJA"
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      {/* Faixa inferior de atmosfera RLCS (oculta no modo compacto) */}
      {!compact && (
        <section className="flex shrink-0 items-center justify-between gap-[1.6cqw] border-t border-white/10 bg-[#050c19]/75 px-[3cqw] py-[0.85cqw]">
          <div className="flex min-w-0 flex-1 items-center gap-[0.8cqw]">
            <img
              src={RL_ASSETS.boost}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.8cqw] w-[1.8cqw] shrink-0 object-contain"
            />
            <span
              className="h-[0.45cqw] flex-1 rounded-full"
              style={{
                background: `linear-gradient(90deg, ${teamAColor}, transparent)`
              }}
            />
          </div>

          <div className="flex min-w-0 max-w-[40cqw] items-center gap-[0.75cqw]">
            <img
              src={RL_ASSETS.ball}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.7cqw] w-[1.7cqw] shrink-0 object-contain"
            />
            <span
              className="truncate font-extrabold uppercase tracking-[0.22em] text-slate-300"
              style={{ fontSize: FONT.micro }}
            >
              {state.currentMap || 'DFH Stadium'}
            </span>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-[0.8cqw]">
            <span
              className="h-[0.45cqw] flex-1 rounded-full"
              style={{
                background: `linear-gradient(270deg, ${teamBColor}, transparent)`
              }}
            />
            <img
              src={RL_ASSETS.boost}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.8cqw] w-[1.8cqw] shrink-0 object-contain"
            />
          </div>
        </section>
      )}

      {/* Overlay animado GOL! */}
      <GoalBannerOverlay
        visible={Boolean(goalBanner?.visible)}
        team={bannerTeam}
        accentColor={bannerColor}
        sideLabel={bannerSide}
        textScale={textScale}
      />
    </StageFrame>
  )
}
