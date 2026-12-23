import type { HudTeam, SeriesFormat } from '@shared/types'
import { GENERIC_ICON_PATHS, readGenericExtra, type GenericIconId } from '@shared/hudPresets'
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
// Constantes e helpers defensivos
// ---------------------------------------------------------------------------

const DEFAULT_TEAM_A_COLOR = '#10b981'
const DEFAULT_TEAM_B_COLOR = '#38bdf8'

const GENERIC_FONT = {
  clock: 'clamp(16px, 4.9cqw, 78px)',
  unit: 'clamp(7px, 1.25cqw, 16px)',
  counterBadge: 'clamp(8px, 1.45cqw, 20px)'
} as const

const ICON_LABELS: Record<GenericIconId, string> = {
  trophy: 'Torneio',
  'kart-flag': 'Corrida / Kart',
  'vr-headset': 'Realidade Virtual',
  gamepad: 'Console',
  'pc-station': 'Estação PC'
}

function safeScore(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function safeSeriesScore(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

function resolveTeamColor(color: string, fallback: string): string {
  return typeof color === 'string' && color.trim().length > 0 ? color.trim() : fallback
}

// ---------------------------------------------------------------------------
// Fundo dinâmico 16:9 GamerXP
// ---------------------------------------------------------------------------

interface GenericBackgroundProps {
  teamAColor: string
  teamBColor: string
  iconSrc: string
  isOvertime: boolean
}

function GenericBackground({
  teamAColor,
  teamBColor,
  iconSrc,
  isOvertime
}: GenericBackgroundProps) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Base escura de alto contraste */}
      <div className="absolute inset-0 bg-[#070c14]" />

      {/* Glow radial esquerdo com a cor da equipe A */}
      <div
        className="absolute inset-0 opacity-[0.22]"
        style={{
          background: `radial-gradient(ellipse 56% 68% at 10% 35%, ${teamAColor}, transparent 68%)`
        }}
      />

      {/* Glow radial direito com a cor da equipe B */}
      <div
        className="absolute inset-0 opacity-[0.22]"
        style={{
          background: `radial-gradient(ellipse 56% 68% at 90% 35%, ${teamBColor}, transparent 68%)`
        }}
      />

      {/* Painéis diagonais sutis nas laterais */}
      <div
        className="absolute -left-[8cqw] top-0 h-full w-[26cqw] -skew-x-[18deg] opacity-[0.09]"
        style={{
          background: `linear-gradient(180deg, ${teamAColor} 0%, transparent 90%)`
        }}
      />
      <div
        className="absolute -right-[8cqw] top-0 h-full w-[26cqw] skew-x-[18deg] opacity-[0.09]"
        style={{
          background: `linear-gradient(180deg, ${teamBColor} 0%, transparent 90%)`
        }}
      />

      {/* Grade técnica sutil */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.045) 1px, transparent 1px)',
          backgroundSize: '2.8cqw 2.8cqw'
        }}
      />

      {/* Eixo e anel central discretos + marca d'água do ícone dinâmico */}
      <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-white/10 to-transparent" />
      <div className="absolute left-1/2 top-1/2 h-[32cqw] w-[32cqw] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.06]" />
      <img
        src={iconSrc}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="absolute left-1/2 top-1/2 h-[20cqw] w-[20cqw] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.05]"
      />

      {/* Reforço visual em Overtime */}
      {isOvertime && (
        <div
          className="absolute inset-0 animate-pulse"
          style={{
            background:
              'radial-gradient(ellipse 50% 38% at 50% 8%, rgba(245, 158, 11, 0.24), rgba(244, 63, 94, 0.14) 48%, transparent 76%)'
          }}
        />
      )}

      {/* Vinheta de contraste para TV 1080p */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_48%,rgba(3,7,18,0.62)_100%)]" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Painel Espelhado de Equipe / Participante
// ---------------------------------------------------------------------------

interface TeamPanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  defaultColor: string
  unitLabel: string
  mirror: boolean
  textScale: number
}

function TeamPanel({
  team,
  seriesFormat,
  defaultColor,
  unitLabel,
  mirror,
  textScale
}: TeamPanelProps) {
  const accentColor = resolveTeamColor(team.color, defaultColor)
  const sideLabel = team.side?.trim() ?? ''
  const scoreValue = safeScore(team.score)
  const seriesWins = safeSeriesScore(team.seriesScore)
  const showSeriesPips = seriesFormat !== 'BO1' || seriesWins > 0

  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'
  const textAlign = mirror ? 'text-right' : 'text-left'
  const metaAlign = mirror ? 'items-end' : 'items-start'
  const scoreAlign = mirror ? 'items-start' : 'items-end'

  return (
    <div className="relative min-w-0 overflow-hidden rounded-[1cqw] border border-white/15 bg-[#0b1322]/85 px-[1.6cqw] py-[1.4cqw] shadow-[0_14px_34px_rgba(0,0,0,0.52)] backdrop-blur-sm">
      {/* Lavagem direcional com a cor customizada da equipe */}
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
            className="h-[5cqw] w-[0.85cqw] shrink-0 rounded-full"
            style={{
              backgroundColor: accentColor,
              boxShadow: `0 0 14px ${accentColor}`
            }}
          />
          <TeamBadgeLogo
            team={{ ...team, color: accentColor }}
            sizeClass="h-[4.8cqw] w-[4.8cqw]"
          />
          <div className={cn('min-w-0 flex-1', textAlign)}>
            <p
              className={cn(
                'hud-font-display font-black uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]',
                TEAM_NAME_CLASS
              )}
              style={{ fontSize: scaledTeamFontSize(team.name, 4.2, textScale) }}
              title={team.name}
            >
              {team.name}
            </p>
          </div>
        </div>

        {/* Linha 2: Badge opcional de lado + SeriesPips (externo) e Placar + Unidade (interno) */}
        <div className={cn('flex min-w-0 items-end justify-between gap-[1.1cqw]', rowDir)}>
          <div className={cn('flex min-w-0 flex-col gap-[0.75cqw]', metaAlign)}>
            {sideLabel.length > 0 && (
              <span
                className="relative inline-flex items-center overflow-hidden rounded-[0.45cqw] border px-[0.95cqw] py-[0.28cqw] font-extrabold uppercase tracking-[0.18em] text-white"
                style={{ fontSize: FONT.label, borderColor: accentColor }}
              >
                <span
                  className="pointer-events-none absolute inset-0"
                  style={{ backgroundColor: accentColor, opacity: 0.24 }}
                />
                <span className="relative">{sideLabel}</span>
              </span>
            )}

            {showSeriesPips && (
              <SeriesPips
                seriesScore={seriesWins}
                seriesFormat={seriesFormat}
                color={accentColor}
                mirror={mirror}
                sizeClass="h-[1.55cqw] w-[1.55cqw]"
              />
            )}
          </div>

          <div className={cn('flex shrink-0 flex-col', scoreAlign)}>
            <span
              className="hud-font-display font-black leading-[0.86] tabular-nums tracking-tighter drop-shadow-[0_4px_14px_rgba(0,0,0,0.85)]"
              style={{
                fontSize: scaledScoreFontSize(scoreValue, 8.6, textScale),
                color: accentColor
              }}
            >
              {scoreValue}
            </span>
            <span
              className="mt-[0.35cqw] max-w-[14cqw] truncate font-extrabold uppercase tracking-[0.22em] text-slate-300/90"
              style={{ fontSize: GENERIC_FONT.unit }}
            >
              {unitLabel}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco Central Customizável (Cronômetro opcional + Contador configurável)
// ---------------------------------------------------------------------------

interface CenterHubProps {
  clockSeconds: number
  clockRunning: boolean
  isOvertime: boolean
  showClock: boolean
  counterLabel: string
  counterValue: number
  iconSrc: string
  teamAColor: string
  teamBColor: string
  textScale: number
}

function CenterHub({
  clockSeconds,
  clockRunning,
  isOvertime,
  showClock,
  counterLabel,
  counterValue,
  iconSrc,
  teamAColor,
  teamBColor,
  textScale
}: CenterHubProps) {
  const counterBadgeText = `${counterLabel} ${counterValue}`

  return (
    <div
      className={cn(
        'relative flex min-w-[19cqw] shrink-0 flex-col items-center justify-center gap-[0.7cqw] overflow-hidden rounded-[1.1cqw] border px-[1.8cqw] py-[1.4cqw] backdrop-blur-md transition-colors duration-300',
        isOvertime
          ? 'border-amber-400/70 bg-[#1a0d12]/90 shadow-[0_0_30px_rgba(245,158,11,0.3)]'
          : 'border-white/20 bg-[#080f1d]/90 shadow-[0_14px_34px_rgba(0,0,0,0.62)]'
      )}
    >
      {/* Filete superior dinâmico */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.3cqw]"
        style={{
          background: isOvertime
            ? 'linear-gradient(90deg, #f59e0b, #f43f5e, #f59e0b)'
            : `linear-gradient(90deg, ${teamAColor}, rgba(255,255,255,0.75), ${teamBColor})`
        }}
      />

      {showClock ? (
        <>
          {/* Leitura principal do cronômetro */}
          <span
            className={cn(
              'hud-font-display font-black leading-none tabular-nums tracking-wider',
              isOvertime
                ? 'bg-gradient-to-b from-amber-200 via-amber-400 to-rose-500 bg-clip-text text-transparent drop-shadow-[0_2px_14px_rgba(244,63,94,0.5)]'
                : 'text-white drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)]'
            )}
            style={{ fontSize: GENERIC_FONT.clock }}
          >
            {formatClock(clockSeconds)}
          </span>

          {/* Indicador LIVE pulsante ou estado */}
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
              className={cn(
                'font-bold uppercase tracking-[0.24em]',
                isOvertime ? 'text-amber-300' : 'text-slate-400'
              )}
              style={{ fontSize: FONT.micro }}
            >
              {isOvertime ? 'OVERTIME' : 'CRONÔMETRO'}
            </span>
          )}

          {/* Badge do contador configurável */}
          <span
            className="max-w-[24cqw] truncate whitespace-nowrap rounded-full border border-white/20 bg-white/10 px-[1.2cqw] py-[0.35cqw] font-black uppercase tracking-[0.16em] text-white"
            style={{ fontSize: GENERIC_FONT.counterBadge }}
          >
            {counterBadgeText}
          </span>
        </>
      ) : (
        <div
          className="flex flex-col items-center justify-center gap-[0.55cqw] py-[0.25cqw]"
          aria-label={counterBadgeText}
        >
          <img
            src={iconSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-[2.8cqw] w-[2.8cqw] shrink-0 object-contain drop-shadow-[0_0_10px_rgba(255,255,255,0.2)]"
          />

          <span
            className="font-extrabold uppercase tracking-[0.22em] text-slate-300"
            style={{ fontSize: FONT.label }}
          >
            {counterLabel}
          </span>

          <span
            className={cn(
              'hud-font-display font-black leading-[0.88] tabular-nums tracking-tight',
              isOvertime
                ? 'bg-gradient-to-b from-amber-200 via-amber-400 to-rose-500 bg-clip-text text-transparent'
                : 'text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.85)]'
            )}
            style={{ fontSize: scaledScoreFontSize(counterValue, 5.8, textScale) }}
          >
            {counterValue}
          </span>

          <span
            className={cn(
              'mt-[0.1cqw] rounded-full border px-[1cqw] py-[0.2cqw] font-black uppercase tracking-[0.2em]',
              isOvertime
                ? 'animate-pulse border-amber-400/70 bg-amber-500/20 text-amber-200'
                : 'border-white/15 bg-white/10 text-slate-200'
            )}
            style={{ fontSize: FONT.micro }}
          >
            {isOvertime ? 'OVERTIME' : 'EM ANDAMENTO'}
          </span>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Template Genérico GamerXP (Kart / VR / Console / Evento Livre)
// ---------------------------------------------------------------------------

export default function GenericHud({ state, compact = false }: HudTemplateProps) {
  const extra = readGenericExtra(state.extra)
  const textScale = getHudTextScale(state.extra)

  const iconSrc = GENERIC_ICON_PATHS[extra.icon]
  const iconLabel = ICON_LABELS[extra.icon]
  const unitLabel = extra.unit.trim() || 'PONTOS'
  const counterLabel = extra.counterLabel.trim() || 'RODADA'
  const tournamentTitle = state.tournamentName.trim() || 'Corujão GamerXP'
  const arenaName = state.currentMap.trim() || 'Arena GamerXP'

  const teamAColor = resolveTeamColor(state.teamA.color, DEFAULT_TEAM_A_COLOR)
  const teamBColor = resolveTeamColor(state.teamB.color, DEFAULT_TEAM_B_COLOR)

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#070c14]"
      background={
        <GenericBackground
          teamAColor={teamAColor}
          teamBColor={teamBColor}
          iconSrc={iconSrc}
          isOvertime={state.isOvertime}
        />
      }
      footerText="GamerXP • GamerXP Arena"
    >
      {/* Faixa superior dinâmica com as cores das equipes */}
      <div
        className="h-[0.35cqw] w-full shrink-0"
        style={{
          background: state.isOvertime
            ? 'linear-gradient(90deg, #f59e0b, #f43f5e, #f59e0b)'
            : `linear-gradient(90deg, ${teamAColor}, rgba(255,255,255,0.65), ${teamBColor})`
        }}
      />

      {/* Cabeçalho */}
      <header className="flex shrink-0 items-center gap-[1.4cqw] border-b border-white/10 bg-[#050911]/85 px-[3cqw] py-[1.05cqw] backdrop-blur-sm">
        <div className="flex h-[4.6cqw] w-[4.6cqw] shrink-0 items-center justify-center rounded-[0.75cqw] border border-white/15 bg-white/[0.06] p-[0.65cqw] shadow-[0_0_16px_rgba(0,0,0,0.45)]">
          <img
            src={iconSrc}
            alt={iconLabel}
            draggable={false}
            className="h-full w-full object-contain"
          />
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-wide text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(tournamentTitle, 2.1, textScale) }}
            title={tournamentTitle}
          >
            {tournamentTitle}
          </p>
          <p
            className="mt-[0.12cqw] truncate font-bold uppercase leading-tight tracking-[0.2em] text-slate-300/80"
            style={{ fontSize: FONT.label }}
          >
            {arenaName}
          </p>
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
            className="rounded-[0.45cqw] border border-white/25 bg-white/10 px-[1.1cqw] py-[0.32cqw] font-black uppercase tracking-[0.16em] text-white"
            style={{ fontSize: FONT.label }}
          >
            {state.seriesFormat}
          </span>
        </div>
      </header>

      {/* Placar principal espelhado + Bloco central customizável */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[3cqw] py-[1.4cqw]">
        <div
          className="grid w-full items-center gap-[1.8cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <TeamPanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            defaultColor={DEFAULT_TEAM_A_COLOR}
            unitLabel={unitLabel}
            mirror={false}
            textScale={textScale}
          />

          <CenterHub
            clockSeconds={state.clockSeconds}
            clockRunning={state.clockRunning}
            isOvertime={state.isOvertime}
            showClock={extra.showClock}
            counterLabel={counterLabel}
            counterValue={extra.counterValue}
            iconSrc={iconSrc}
            teamAColor={teamAColor}
            teamBColor={teamBColor}
            textScale={textScale}
          />

          <TeamPanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            defaultColor={DEFAULT_TEAM_B_COLOR}
            unitLabel={unitLabel}
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      {/* Faixa inferior de contexto (oculta no modo compacto) */}
      {!compact && (
        <section className="flex shrink-0 items-center justify-between gap-[1.6cqw] border-t border-white/10 bg-[#050911]/80 px-[3cqw] py-[0.8cqw]">
          <span
            className="h-[0.35cqw] flex-1 rounded-full"
            style={{
              background: `linear-gradient(90deg, ${teamAColor}, transparent)`
            }}
          />

          <div className="flex min-w-0 max-w-[70cqw] items-center gap-[0.85cqw]">
            <img
              src={iconSrc}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.7cqw] w-[1.7cqw] shrink-0 object-contain"
            />
            <span
              className="shrink-0 font-extrabold uppercase tracking-[0.2em] text-slate-200"
              style={{ fontSize: FONT.micro }}
            >
              {iconLabel}
            </span>
            <span className="h-[0.8cqw] w-px shrink-0 bg-white/20" />
            <span
              className="max-w-[16cqw] truncate font-bold uppercase tracking-[0.2em] text-slate-400"
              style={{ fontSize: FONT.micro }}
            >
              {unitLabel}
            </span>
            <span className="h-[0.8cqw] w-px shrink-0 bg-white/20" />
            <span
              className="min-w-0 max-w-[36cqw] truncate font-bold uppercase tracking-[0.18em] text-slate-400"
              style={{ fontSize: FONT.micro }}
            >
              {arenaName}
            </span>
          </div>

          <span
            className="h-[0.35cqw] flex-1 rounded-full"
            style={{
              background: `linear-gradient(270deg, ${teamBColor}, transparent)`
            }}
          />
        </section>
      )}
    </StageFrame>
  )
}
