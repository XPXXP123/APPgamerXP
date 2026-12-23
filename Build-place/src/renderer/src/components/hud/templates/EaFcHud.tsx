import type { HudTeam, SeriesFormat } from '@shared/types'
import { readEaFcExtra, type EaFcPeriod } from '@shared/hudPresets'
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
// Assets estritamente relativos (compatível com file:// no pacote Electron)
// ---------------------------------------------------------------------------

const EAFC_ASSETS = {
  logo: './assets/games/eafc/logo.svg',
  ball: './assets/games/eafc/ball.svg',
  whistle: './assets/games/eafc/whistle.svg',
  cardYellow: './assets/games/eafc/card-yellow.svg',
  cardRed: './assets/games/eafc/card-red.svg'
} as const

const DEFAULT_HOME_COLOR = '#10b981'
const DEFAULT_AWAY_COLOR = '#ef4444'

const EAFC_PERIOD_LABELS: Record<EaFcPeriod, string> = {
  '1T': '1º TEMPO',
  INT: 'INTERVALO',
  '2T': '2º TEMPO',
  PRO: 'PRORROGAÇÃO',
  PEN: 'PÊNALTIS'
}

const EAFC_FONT = {
  clock: 'clamp(13px, 3.6cqw, 58px)',
  cardCount: 'clamp(9px, 1.85cqw, 26px)',
  penaltyScore: 'clamp(11px, 2.2cqw, 32px)',
  tagBadge: 'clamp(7px, 1.2cqw, 16px)'
} as const

function safeScore(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(0, Math.floor(value))
}

function resolveTeamColor(color: string, fallback: string): string {
  return typeof color === 'string' && color.trim().length > 0 ? color.trim() : fallback
}

function getPeriodBadgeClass(period: EaFcPeriod): string {
  switch (period) {
    case '1T':
    case '2T':
      return 'border-emerald-400/50 bg-emerald-500/18 text-emerald-100 shadow-[0_0_12px_rgba(16,185,129,0.22)]'
    case 'INT':
      return 'border-slate-300/40 bg-slate-500/20 text-slate-100'
    case 'PRO':
      return 'border-amber-400/60 bg-amber-500/20 text-amber-100 shadow-[0_0_14px_rgba(245,158,11,0.28)]'
    case 'PEN':
      return 'border-amber-300/75 bg-gradient-to-r from-amber-500/30 via-emerald-500/25 to-amber-500/30 text-amber-100 shadow-[0_0_18px_rgba(250,204,21,0.36)]'
  }
}

// ---------------------------------------------------------------------------
// Fundo Estádio / Gramado Noturno 16:9
// ---------------------------------------------------------------------------

interface StadiumPitchBackgroundProps {
  teamAColor: string
  teamBColor: string
}

function StadiumPitchBackground({ teamAColor, teamBColor }: StadiumPitchBackgroundProps) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Base de estádio com toque esmeralda */}
      <div className="absolute inset-0 bg-[#06120e]" />

      {/* Refletores superiores e brilho de gramado */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 42% at 50% -6%, rgba(16, 185, 129, 0.24), transparent 68%)'
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 60% 45% at 50% 108%, rgba(6, 95, 70, 0.26), transparent 65%)'
        }}
      />

      {/* Brilho lateral nas cores dos uniformes */}
      <span
        className="absolute inset-0"
        style={{
          backgroundColor: teamAColor,
          opacity: 0.14,
          maskImage: 'radial-gradient(ellipse 46% 62% at 4% 52%, black 0%, transparent 72%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 46% 62% at 4% 52%, black 0%, transparent 72%)'
        }}
      />
      <span
        className="absolute inset-0"
        style={{
          backgroundColor: teamBColor,
          opacity: 0.14,
          maskImage: 'radial-gradient(ellipse 46% 62% at 96% 52%, black 0%, transparent 72%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 46% 62% at 96% 52%, black 0%, transparent 72%)'
        }}
      />

      {/* Linhas geométricas discretas do campo */}
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full"
      >
        {/* Faixas sutis de gramado cortado */}
        <g fill="rgba(16, 185, 129, 0.032)">
          <rect x="80" y="60" width="144" height="780" />
          <rect x="368" y="60" width="144" height="780" />
          <rect x="656" y="60" width="144" height="780" />
          <rect x="944" y="60" width="144" height="780" />
          <rect x="1232" y="60" width="144" height="780" />
        </g>

        {/* Marcações do campo */}
        <g fill="none" stroke="rgba(52, 211, 153, 0.13)" strokeWidth="2">
          {/* Linhas laterais e de fundo */}
          <rect x="80" y="60" width="1440" height="780" />
          {/* Linha do meio-campo */}
          <line x1="800" y1="60" x2="800" y2="840" />
          {/* Círculo central */}
          <circle cx="800" cy="450" r="118" />
          <circle cx="800" cy="450" r="6" fill="rgba(52, 211, 153, 0.18)" stroke="none" />

          {/* Grande área, pequena área e arco — esquerda */}
          <rect x="80" y="210" width="210" height="480" />
          <rect x="80" y="328" width="76" height="244" />
          <path d="M 290 368 A 104 104 0 0 1 290 532" />
          <circle cx="222" cy="450" r="4.5" fill="rgba(52, 211, 153, 0.18)" stroke="none" />

          {/* Grande área, pequena área e arco — direita */}
          <rect x="1310" y="210" width="210" height="480" />
          <rect x="1444" y="328" width="76" height="244" />
          <path d="M 1310 368 A 104 104 0 0 0 1310 532" />
          <circle cx="1378" cy="450" r="4.5" fill="rgba(52, 211, 153, 0.18)" stroke="none" />

          {/* Arcos de escanteio */}
          <path d="M 80 86 A 26 26 0 0 0 106 60" />
          <path d="M 1494 60 A 26 26 0 0 0 1520 86" />
          <path d="M 80 814 A 26 26 0 0 1 106 840" />
          <path d="M 1494 840 A 26 26 0 0 1 1520 814" />
        </g>
      </svg>

      {/* Vinheta suave para contraste de leitura em TV 1080p */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_44%,rgba(2,9,7,0.62)_100%)]" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco de Equipe (Faixa de Uniforme + Escudo + Nome/Tag + Pips)
// ---------------------------------------------------------------------------

interface TeamBroadcastCardProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  defaultColor: string
  defaultSide: 'CASA' | 'FORA'
  mirror: boolean
  textScale: number
}

function TeamBroadcastCard({
  team,
  seriesFormat,
  defaultColor,
  defaultSide,
  mirror,
  textScale
}: TeamBroadcastCardProps) {
  const accentColor = resolveTeamColor(team.color, defaultColor)
  const displayName = team.name || (mirror ? 'Fora' : 'Casa')
  const sideLabel = team.side?.trim() ? team.side.trim() : defaultSide
  const tagLabel = team.tag?.trim() ? team.tag.trim().toUpperCase() : ''
  const showSeriesPips = seriesFormat !== 'BO1'

  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'
  const textAlign = mirror ? 'items-end text-right' : 'items-start text-left'

  return (
    <div className="relative min-w-0 overflow-hidden rounded-[0.95cqw] border border-white/15 bg-[#05120d]/88 shadow-[0_12px_32px_rgba(0,0,0,0.58)] backdrop-blur-sm">
      {/* Lavagem sutil da cor do uniforme */}
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundColor: accentColor,
          opacity: 0.13,
          maskImage: mirror
            ? 'linear-gradient(252deg, black 0%, transparent 72%)'
            : 'linear-gradient(108deg, black 0%, transparent 72%)',
          WebkitMaskImage: mirror
            ? 'linear-gradient(252deg, black 0%, transparent 72%)'
            : 'linear-gradient(108deg, black 0%, transparent 72%)'
        }}
      />

      {/* Filete superior na cor do uniforme */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.26cqw]"
        style={{ backgroundColor: accentColor, opacity: 0.92 }}
      />

      <div className={cn('relative flex min-w-0 items-center gap-[1.2cqw]', rowDir)}>
        {/* Faixa vertical de uniforme */}
        <span
          className="w-[0.95cqw] shrink-0 self-stretch"
          style={{
            backgroundColor: accentColor,
            boxShadow: `0 0 16px ${accentColor}`
          }}
        />

        {/* Conteúdo da equipe */}
        <div
          className={cn(
            'flex min-w-0 flex-1 items-center gap-[1.1cqw] py-[1.4cqw]',
            mirror ? 'pl-[1.35cqw]' : 'pr-[1.35cqw]',
            rowDir
          )}
        >
          {/* Escudo */}
          <div
            className="flex shrink-0 items-center justify-center rounded-[0.75cqw] border bg-[#030b08]/80 p-[0.45cqw] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            style={{ borderColor: accentColor }}
          >
            <TeamBadgeLogo
              team={{ ...team, color: accentColor }}
              sizeClass="h-[5.2cqw] w-[5.2cqw]"
            />
          </div>

          {/* Nome + metadados */}
          <div className={cn('flex min-w-0 flex-1 flex-col gap-[0.58cqw]', textAlign)}>
            <span
              className={cn(
                'hud-font-display w-full font-black uppercase text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]',
                TEAM_NAME_CLASS
              )}
              style={{ fontSize: scaledTeamFontSize(displayName, 4.0, textScale) }}
              title={displayName}
            >
              {displayName}
            </span>

            <div className={cn('flex min-w-0 flex-wrap items-center gap-[0.6cqw]', rowDir)}>
              <span
                className="relative inline-flex shrink-0 items-center overflow-hidden rounded-[0.35cqw] border px-[0.75cqw] py-[0.18cqw] font-black uppercase tracking-[0.16em] text-white"
                style={{ fontSize: FONT.micro, borderColor: accentColor }}
              >
                <span
                  className="pointer-events-none absolute inset-0"
                  style={{ backgroundColor: accentColor, opacity: 0.25 }}
                />
                <span className="relative">{sideLabel}</span>
              </span>

              {tagLabel && (
                <span
                  className="shrink-0 rounded-[0.35cqw] border border-white/20 bg-white/8 px-[0.65cqw] py-[0.14cqw] font-black uppercase tracking-[0.14em] text-emerald-100/90"
                  style={{ fontSize: EAFC_FONT.tagBadge }}
                >
                  {tagLabel}
                </span>
              )}

              {showSeriesPips && (
                <SeriesPips
                  seriesScore={team.seriesScore}
                  seriesFormat={seriesFormat}
                  color={accentColor}
                  mirror={mirror}
                  sizeClass="h-[1.4cqw] w-[1.4cqw]"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Placa Central de Transmissão (Placar + Bola + Cronômetro + AO VIVO)
// ---------------------------------------------------------------------------

interface CenterScorePlateProps {
  scoreA: number
  scoreB: number
  teamAColor: string
  teamBColor: string
  clockSeconds: number
  clockRunning: boolean
  period: EaFcPeriod
  textScale: number
}

function CenterScorePlate({
  scoreA,
  scoreB,
  teamAColor,
  teamBColor,
  clockSeconds,
  clockRunning,
  period,
  textScale
}: CenterScorePlateProps) {
  return (
    <div className="relative flex shrink-0 flex-col overflow-hidden rounded-[1cqw] border border-emerald-300/30 bg-[#05110d]/95 shadow-[0_14px_38px_rgba(0,0,0,0.72)] backdrop-blur-md">
      {/* Barra bipartida nas cores dos dois uniformes */}
      <span
        className="pointer-events-none h-[0.38cqw] w-full shrink-0"
        style={{
          background: `linear-gradient(90deg, ${teamAColor} 0%, ${teamAColor} 48%, #34d399 50%, ${teamBColor} 52%, ${teamBColor} 100%)`
        }}
      />

      {/* Linha de placar */}
      <div className="flex items-center justify-center gap-[1.35cqw] px-[1.9cqw] pb-[0.85cqw] pt-[1.15cqw]">
        {/* Gols Time A */}
        <div className="flex items-center gap-[0.85cqw]">
          <span
            className="h-[5.4cqw] w-[0.5cqw] shrink-0 rounded-full"
            style={{ backgroundColor: teamAColor }}
          />
          <span
            className="hud-font-display min-w-[1.15ch] text-center font-black leading-[0.88] tabular-nums tracking-tighter text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.88)]"
            style={{ fontSize: scaledScoreFontSize(scoreA, 7.6, textScale) }}
          >
            {scoreA}
          </span>
        </div>

        {/* Separador central com bola */}
        <div className="flex shrink-0 flex-col items-center gap-[0.45cqw]">
          <span className="h-[1.2cqw] w-px bg-emerald-300/30" />
          <img
            src={EAFC_ASSETS.ball}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-[3.2cqw] w-[3.2cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(248,250,252,0.35)]"
          />
          <span className="h-[1.2cqw] w-px bg-emerald-300/30" />
        </div>

        {/* Gols Time B */}
        <div className="flex items-center gap-[0.85cqw]">
          <span
            className="hud-font-display min-w-[1.15ch] text-center font-black leading-[0.88] tabular-nums tracking-tighter text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.88)]"
            style={{ fontSize: scaledScoreFontSize(scoreB, 7.6, textScale) }}
          >
            {scoreB}
          </span>
          <span
            className="h-[5.4cqw] w-[0.5cqw] shrink-0 rounded-full"
            style={{ backgroundColor: teamBColor }}
          />
        </div>
      </div>

      {/* Gaveta inferior de cronômetro */}
      <div className="flex items-center justify-center gap-[1cqw] border-t border-emerald-400/25 bg-[#030b08]/95 px-[1.6cqw] py-[0.65cqw]">
        <span
          className="shrink-0 rounded-[0.35cqw] border border-emerald-400/35 bg-emerald-500/15 px-[0.65cqw] py-[0.14cqw] font-black uppercase tracking-[0.14em] text-emerald-200"
          style={{ fontSize: FONT.micro }}
        >
          {period}
        </span>

        <span
          className="hud-font-display font-black leading-none tabular-nums tracking-wider text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]"
          style={{ fontSize: EAFC_FONT.clock }}
        >
          {formatClock(clockSeconds)}
        </span>

        {clockRunning && (
          <span
            className="inline-flex shrink-0 items-center gap-[0.45cqw] rounded-full border border-emerald-400/50 bg-emerald-500/20 px-[0.78cqw] py-[0.16cqw] font-black uppercase tracking-[0.2em] text-emerald-300"
            style={{ fontSize: FONT.micro }}
          >
            <span className="h-[0.68cqw] w-[0.68cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.95)]" />
            AO VIVO
          </span>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Disciplina (Cartões Amarelos e Vermelhos)
// ---------------------------------------------------------------------------

interface TeamDisciplineGroupProps {
  yellow: number
  red: number
  color: string
  mirror: boolean
  compact: boolean
}

function TeamDisciplineGroup({ yellow, red, color, mirror, compact }: TeamDisciplineGroupProps) {
  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'

  return (
    <div className={cn('flex min-w-0 items-center gap-[0.9cqw]', rowDir)}>
      <span
        className="h-[1cqw] w-[1cqw] shrink-0 rounded-full ring-1 ring-white/30"
        style={{ backgroundColor: color }}
      />

      {!compact && (
        <span
          className="shrink-0 font-bold uppercase tracking-[0.16em] text-emerald-200/70"
          style={{ fontSize: FONT.micro }}
        >
          CARTÕES
        </span>
      )}

      {/* Amarelos */}
      <div
        className={cn(
          'flex shrink-0 items-center gap-[0.48cqw] rounded-[0.45cqw] border px-[0.72cqw] py-[0.28cqw]',
          yellow > 0
            ? 'border-yellow-400/50 bg-yellow-400/12'
            : 'border-white/12 bg-white/[0.03]'
        )}
      >
        <img
          src={EAFC_ASSETS.cardYellow}
          alt="Cartões amarelos"
          draggable={false}
          className="h-[2.1cqw] w-[2.1cqw] shrink-0 object-contain"
        />
        <span
          className={cn(
            'min-w-[1.2ch] text-center font-black leading-none tabular-nums',
            yellow > 0 ? 'text-yellow-200' : 'text-slate-400'
          )}
          style={{ fontSize: EAFC_FONT.cardCount }}
        >
          {yellow}
        </span>
      </div>

      {/* Vermelhos */}
      <div
        className={cn(
          'flex shrink-0 items-center gap-[0.48cqw] rounded-[0.45cqw] border px-[0.72cqw] py-[0.28cqw]',
          red > 0 ? 'border-red-400/55 bg-red-500/14' : 'border-white/12 bg-white/[0.03]'
        )}
      >
        <img
          src={EAFC_ASSETS.cardRed}
          alt="Cartões vermelhos"
          draggable={false}
          className="h-[2.1cqw] w-[2.1cqw] shrink-0 object-contain"
        />
        <span
          className={cn(
            'min-w-[1.2ch] text-center font-black leading-none tabular-nums',
            red > 0 ? 'text-red-200' : 'text-slate-400'
          )}
          style={{ fontSize: EAFC_FONT.cardCount }}
        >
          {red}
        </span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Template EA FC (Transmissão de TV de Futebol 16:9)
// ---------------------------------------------------------------------------

export default function EaFcHud({ state, compact = false }: HudTemplateProps) {
  const extra = readEaFcExtra(state.extra)
  const textScale = getHudTextScale(state.extra)
  const tournamentTitle = state.tournamentName || 'Corujão GamerXP'
  const teamAColor = resolveTeamColor(state.teamA.color, DEFAULT_HOME_COLOR)
  const teamBColor = resolveTeamColor(state.teamB.color, DEFAULT_AWAY_COLOR)
  const scoreA = safeScore(state.teamA.score)
  const scoreB = safeScore(state.teamB.score)
  const periodLabel = EAFC_PERIOD_LABELS[extra.period]
  const showPenalties = extra.period === 'PEN' || extra.penaltiesA + extra.penaltiesB > 0

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#06120e] ring-emerald-400/20"
      background={<StadiumPitchBackground teamAColor={teamAColor} teamBColor={teamBColor} />}
      footerText="EA FC • GamerXP Arena"
    >
      {/* Faixa superior nas cores da transmissão */}
      <div
        className="h-[0.35cqw] w-full shrink-0"
        style={{
          background: `linear-gradient(90deg, ${teamAColor} 0%, #10b981 50%, ${teamBColor} 100%)`
        }}
      />

      {/* Cabeçalho estilo placar de TV */}
      <header className="flex shrink-0 items-center gap-[1.35cqw] border-b border-emerald-400/25 bg-[#040e0b]/85 px-[3cqw] py-[0.95cqw] backdrop-blur-sm">
        <img
          src={EAFC_ASSETS.logo}
          alt="EA FC"
          draggable={false}
          className="h-[4.2cqw] w-[4.2cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]"
        />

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
          <div className="mt-[0.12cqw] flex min-w-0 items-center gap-[0.55cqw]">
            <span className="h-[0.65cqw] w-[0.65cqw] shrink-0 rounded-full bg-emerald-400" />
            <p
              className="truncate font-bold uppercase leading-tight tracking-[0.18em] text-emerald-200/80"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap || 'Estádio Principal'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.85cqw]">
          <span
            className="shrink-0 rounded-[0.4cqw] border border-white/20 bg-white/8 px-[0.95cqw] py-[0.28cqw] font-black uppercase tracking-[0.14em] text-slate-100"
            style={{ fontSize: FONT.label }}
          >
            {state.seriesFormat}
          </span>

          <div
            className={cn(
              'flex shrink-0 items-center gap-[0.65cqw] rounded-full border px-[1.1cqw] py-[0.3cqw]',
              getPeriodBadgeClass(extra.period)
            )}
          >
            <img
              src={EAFC_ASSETS.whistle}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.8cqw] w-[1.8cqw] shrink-0 object-contain"
            />
            <span
              className="whitespace-nowrap font-black uppercase tracking-[0.16em]"
              style={{ fontSize: FONT.label }}
            >
              {periodLabel}
            </span>
          </div>
        </div>
      </header>

      {/* Placar principal */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[3cqw] py-[1.2cqw]">
        <div
          className="grid w-full items-center gap-[1.4cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <TeamBroadcastCard
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            defaultColor={DEFAULT_HOME_COLOR}
            defaultSide="CASA"
            mirror={false}
            textScale={textScale}
          />

          <CenterScorePlate
            scoreA={scoreA}
            scoreB={scoreB}
            teamAColor={teamAColor}
            teamBColor={teamBColor}
            clockSeconds={state.clockSeconds}
            clockRunning={state.clockRunning}
            period={extra.period}
            textScale={textScale}
          />

          <TeamBroadcastCard
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            defaultColor={DEFAULT_AWAY_COLOR}
            defaultSide="FORA"
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      {/* Painel inferior de disciplina (cartões) e disputa de pênaltis */}
      <section
        className={cn(
          'shrink-0 border-t border-emerald-400/25 bg-[#040e0b]/92 px-[3cqw]',
          compact ? 'py-[0.75cqw]' : 'py-[0.95cqw]'
        )}
      >
        <div
          className="grid w-full items-center gap-[1.4cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <TeamDisciplineGroup
            yellow={extra.yellowA}
            red={extra.redA}
            color={teamAColor}
            mirror={false}
            compact={compact}
          />

          {showPenalties ? (
            <div className="relative flex shrink-0 flex-col overflow-hidden rounded-[0.65cqw] border border-amber-300/60 bg-[#071813]/95 shadow-[0_0_24px_rgba(250,204,21,0.2)]">
              <span
                className="pointer-events-none h-[0.28cqw] w-full"
                style={{
                  background: `linear-gradient(90deg, ${teamAColor}, #facc15, ${teamBColor})`
                }}
              />
              <div className="relative flex items-center justify-center gap-[0.9cqw] px-[1.5cqw] py-[0.42cqw]">
                <span
                  className="whitespace-nowrap font-black uppercase tracking-[0.14em] text-amber-200"
                  style={{ fontSize: FONT.label }}
                >
                  DISPUTA DE PÊNALTIS:
                </span>

                <div className="flex items-center gap-[0.55cqw]">
                  <span
                    className="h-[1.2cqw] w-[0.5cqw] shrink-0 rounded-full"
                    style={{ backgroundColor: teamAColor }}
                  />
                  <span
                    className="hud-font-display min-w-[1ch] text-center font-black leading-none tabular-nums"
                    style={{ fontSize: EAFC_FONT.penaltyScore, color: teamAColor }}
                  >
                    {extra.penaltiesA}
                  </span>
                  <span
                    className="font-black leading-none text-slate-300"
                    style={{ fontSize: EAFC_FONT.penaltyScore }}
                  >
                    ×
                  </span>
                  <span
                    className="hud-font-display min-w-[1ch] text-center font-black leading-none tabular-nums"
                    style={{ fontSize: EAFC_FONT.penaltyScore, color: teamBColor }}
                  >
                    {extra.penaltiesB}
                  </span>
                  <span
                    className="h-[1.2cqw] w-[0.5cqw] shrink-0 rounded-full"
                    style={{ backgroundColor: teamBColor }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 items-center justify-center gap-[0.55cqw] opacity-80">
              <img
                src={EAFC_ASSETS.whistle}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="h-[1.6cqw] w-[1.6cqw] shrink-0 object-contain opacity-75"
              />
              <span
                className="font-bold uppercase tracking-[0.2em] text-emerald-200/65"
                style={{ fontSize: FONT.micro }}
              >
                DISCIPLINA
              </span>
            </div>
          )}

          <TeamDisciplineGroup
            yellow={extra.yellowB}
            red={extra.redB}
            color={teamBColor}
            mirror
            compact={compact}
          />
        </div>
      </section>
    </StageFrame>
  )
}
