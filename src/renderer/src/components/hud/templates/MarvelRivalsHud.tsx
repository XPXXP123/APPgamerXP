import type { HudTeam, SeriesFormat } from '@shared/types'
import { readMarvelRivalsExtra, type MarvelRivalsMode } from '@shared/hudPresets'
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
// Assets estritamente relativos ("./assets/..." funciona sob file:// no .exe)
// ---------------------------------------------------------------------------

const MR_ASSETS = {
  logo: './assets/games/marvel-rivals/logo.svg',
  convoy: './assets/games/marvel-rivals/convoy.svg',
  domination: './assets/games/marvel-rivals/domination.svg',
  ban: './assets/games/marvel-rivals/ban.svg'
} as const

const GOLD_ACCENT = '#facc15'
const CRIMSON_ACCENT = '#ef4444'
const CYAN_ACCENT = '#22d3ee'

interface ModeMeta {
  label: string
  icon: string
  accent: string
}

const MR_MODE_META: Record<MarvelRivalsMode, ModeMeta> = {
  CONVOY: { label: 'CONVOY', icon: MR_ASSETS.convoy, accent: GOLD_ACCENT },
  DOMINATION: { label: 'DOMINATION', icon: MR_ASSETS.domination, accent: CYAN_ACCENT },
  CONVERGENCE: { label: 'CONVERGENCE', icon: MR_ASSETS.convoy, accent: CRIMSON_ACCENT }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function safeScore(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function resolveColor(color: string, fallback: string): string {
  return typeof color === 'string' && color.trim().length > 0 ? color.trim() : fallback
}

function scaledClockFontSize(textScale: number, baseCqw = 4.4): string {
  const safeScale = Math.min(1.18, Math.max(0.65, Number.isFinite(textScale) ? textScale : 1))
  const cqw = Number((baseCqw * safeScale).toFixed(2))
  const minPx = Math.max(14, Math.round(14 * Math.min(safeScale, 1.1)))
  const maxPx = Math.max(minPx, Math.round(74 * safeScale))
  return `clamp(${minPx}px, ${cqw}cqw, ${maxPx}px)`
}

function formatCheckpointReadout(checkpoints: number): string {
  return checkpoints <= 3 ? `${checkpoints}/3` : String(checkpoints)
}

function resolveSideAccent(side: string, teamColor: string): string {
  const normalized = side.trim().toUpperCase()
  if (normalized === 'ATK' || normalized === 'ATTACK' || normalized === 'ATAQUE') {
    return GOLD_ACCENT
  }
  if (normalized === 'DEF' || normalized === 'DEFENSE' || normalized === 'DEFESA') {
    return CYAN_ACCENT
  }
  return teamColor
}

// ---------------------------------------------------------------------------
// Fundo MRC Comic-Cyber (obsidian-violet + halftone CSS + ouro/carmesim/ciano)
// ---------------------------------------------------------------------------

function MarvelRivalsBackground({ isOvertime }: { isOvertime: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 select-none overflow-hidden bg-[#0d0b16]">
      {/* Brilhos radiais: ouro (esq), ciano (dir), carmesim (base central) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 58% 68% at 10% 34%, rgba(250, 204, 21, 0.2), transparent 62%), radial-gradient(ellipse 58% 68% at 90% 34%, rgba(34, 211, 238, 0.2), transparent 62%), radial-gradient(ellipse 46% 38% at 50% 96%, rgba(239, 68, 68, 0.16), transparent 68%)'
        }}
      />

      {/* Padrão halftone comic em CSS mascarado para as bordas */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(250, 204, 21, 0.14) 0.12cqw, transparent 0.13cqw)',
          backgroundSize: '1.15cqw 1.15cqw',
          maskImage:
            'radial-gradient(ellipse 82% 76% at 50% 48%, transparent 34%, black 98%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 82% 76% at 50% 48%, transparent 34%, black 98%)'
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(34, 211, 238, 0.12) 0.1cqw, transparent 0.11cqw)',
          backgroundSize: '1.15cqw 1.15cqw',
          backgroundPosition: '0.575cqw 0.575cqw',
          maskImage:
            'linear-gradient(245deg, black 0%, transparent 44%)',
          WebkitMaskImage:
            'linear-gradient(245deg, black 0%, transparent 44%)'
        }}
      />

      {/* Cortes geométricos comic-cyber nos cantos */}
      <div
        className="absolute left-0 top-0 h-[11cqw] w-[14cqw] bg-[#facc15]/20"
        style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
      />
      <div
        className="absolute left-0 top-0 h-[5.5cqw] w-[9cqw] bg-[#ef4444]/25"
        style={{ clipPath: 'polygon(0 0, 100% 0, 32% 100%, 0 100%)' }}
      />
      <div
        className="absolute bottom-0 right-0 h-[11cqw] w-[14cqw] bg-[#22d3ee]/20"
        style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}
      />
      <div
        className="absolute bottom-0 right-0 h-[5cqw] w-[8.5cqw] bg-[#ef4444]/22"
        style={{ clipPath: 'polygon(68% 0, 100% 0, 100% 100%, 0 100%)' }}
      />

      {/* Enfase de Overtime */}
      {isOvertime && (
        <div
          className="absolute inset-0 animate-pulse"
          style={{
            background:
              'radial-gradient(ellipse 56% 42% at 50% 12%, rgba(239, 68, 68, 0.28), rgba(250, 204, 21, 0.14) 48%, transparent 78%)'
          }}
        />
      )}

      {/* Vinheta de contraste */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, transparent 44%, rgba(6, 4, 12, 0.74) 100%)'
        }}
      />

      {/* Filete superior tricolor MRC */}
      <div
        className={cn(
          'absolute inset-x-0 top-0 h-[0.3cqw]',
          isOvertime && 'animate-pulse'
        )}
        style={{
          background: isOvertime
            ? 'linear-gradient(90deg, #ef4444 0%, #facc15 50%, #ef4444 100%)'
            : 'linear-gradient(90deg, #facc15 0%, #ef4444 50%, #22d3ee 100%)'
        }}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Painel de Equipe Comic-Cyber chanfrado
// ---------------------------------------------------------------------------

interface MrTeamPanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  defaultColor: string
  textScale: number
  mirror: boolean
}

function MrTeamPanel({
  team,
  seriesFormat,
  defaultColor,
  textScale,
  mirror
}: MrTeamPanelProps) {
  const accentColor = resolveColor(team.color, defaultColor)
  const score = safeScore(team.score)
  const sideLabel = team.side?.trim() ?? ''
  const sideAccent = sideLabel ? resolveSideAccent(sideLabel, accentColor) : accentColor
  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'
  const textAlign = mirror ? 'text-right' : 'text-left'
  const metaAlign = mirror ? 'items-end' : 'items-start'
  const scoreAlign = mirror ? 'items-start' : 'items-end'

  const clipPath = mirror
    ? 'polygon(0 0, calc(100% - 1.5cqw) 0, 100% 1.5cqw, 100% 100%, 1.5cqw 100%, 0 calc(100% - 1.5cqw))'
    : 'polygon(1.5cqw 0, 100% 0, 100% calc(100% - 1.5cqw), calc(100% - 1.5cqw) 100%, 0 100%, 0 1.5cqw)'

  return (
    <div
      className={cn(
        'relative flex min-w-0 overflow-hidden border border-white/15 bg-[#141026]/88 shadow-[0_14px_34px_rgba(0,0,0,0.62)]',
        rowDir
      )}
      style={{ clipPath }}
    >
      {/* Banho na cor do time sem concatenação de hex alpha */}
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          background: mirror
            ? `linear-gradient(250deg, color-mix(in srgb, ${accentColor} 18%, transparent) 0%, transparent 74%)`
            : `linear-gradient(110deg, color-mix(in srgb, ${accentColor} 18%, transparent) 0%, transparent 74%)`
        }}
      />

      {/* Micro halftone interno */}
      <span
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage: `radial-gradient(circle, color-mix(in srgb, ${accentColor} 28%, transparent) 0.09cqw, transparent 0.1cqw)`,
          backgroundSize: '0.9cqw 0.9cqw',
          maskImage: mirror
            ? 'linear-gradient(255deg, black 0%, transparent 45%)'
            : 'linear-gradient(105deg, black 0%, transparent 45%)',
          WebkitMaskImage: mirror
            ? 'linear-gradient(255deg, black 0%, transparent 45%)'
            : 'linear-gradient(105deg, black 0%, transparent 45%)'
        }}
      />

      {/* Barra superior luminosa */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.26cqw]"
        style={{ backgroundColor: accentColor, opacity: 0.92 }}
      />

      {/* Barra vertical comic externa */}
      <span
        className="relative w-[0.8cqw] shrink-0"
        style={{
          backgroundColor: accentColor,
          boxShadow: `0 0 14px color-mix(in srgb, ${accentColor} 50%, transparent)`
        }}
      />

      <div className="relative flex min-w-0 flex-1 flex-col justify-between gap-[1cqw] px-[1.6cqw] py-[1.35cqw]">
        {/* Linha 1: logo e nome com quebra segura em até 2 linhas */}
        <div className={cn('flex min-w-0 items-center gap-[1.1cqw]', rowDir)}>
          <TeamBadgeLogo
            team={{ ...team, color: accentColor }}
            sizeClass="h-[4.6cqw] w-[4.6cqw]"
          />
          <span
            className={cn(
              'hud-font-display min-w-0 flex-1 font-black uppercase text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.88)]',
              TEAM_NAME_CLASS,
              textAlign
            )}
            style={{ fontSize: scaledTeamFontSize(team.name, 3.8, textScale) }}
            title={team.name}
          >
            {team.name}
          </span>
        </div>

        <div className="h-px w-full bg-white/12" />

        {/* Linha 2: side badge + SeriesPips (externo) | placar grande (próximo ao centro) */}
        <div className={cn('flex min-w-0 items-end justify-between gap-[1cqw]', rowDir)}>
          <div className={cn('flex min-w-0 flex-col gap-[0.75cqw]', metaAlign)}>
            {sideLabel && (
              <span
                className="hud-font-display inline-flex shrink-0 items-center gap-[0.45cqw] border px-[0.9cqw] py-[0.26cqw] font-black uppercase leading-none tracking-[0.16em] text-white"
                style={{
                  fontSize: FONT.label,
                  borderColor: `color-mix(in srgb, ${sideAccent} 70%, transparent)`,
                  backgroundColor: `color-mix(in srgb, ${sideAccent} 20%, transparent)`,
                  clipPath: 'polygon(0.35cqw 0, 100% 0, calc(100% - 0.35cqw) 100%, 0 100%)'
                }}
              >
                <span
                  className="h-[0.58cqw] w-[0.58cqw] shrink-0 rotate-45"
                  style={{ backgroundColor: sideAccent }}
                />
                {sideLabel}
              </span>
            )}

            {seriesFormat !== 'BO1' && (
              <SeriesPips
                seriesScore={team.seriesScore}
                seriesFormat={seriesFormat}
                color={accentColor}
                mirror={mirror}
                sizeClass="h-[1.45cqw] w-[1.45cqw]"
              />
            )}
          </div>

          <div className={cn('flex shrink-0 flex-col', scoreAlign)}>
            <span
              className="hud-font-display font-black leading-[0.86] tabular-nums tracking-tight text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.9)]"
              style={{ fontSize: scaledScoreFontSize(score, 8.2, textScale) }}
            >
              {score}
            </span>
            <span
              className="mt-[0.4cqw] h-[0.32cqw] w-full min-w-[4.2cqw]"
              style={{ backgroundColor: accentColor }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco Central: Relógio octogonal chanfrado MRC
// ---------------------------------------------------------------------------

interface MrCenterClockProps {
  clockSeconds: number
  clockRunning: boolean
  isOvertime: boolean
  modeMeta: ModeMeta
  textScale: number
}

function MrCenterClock({
  clockSeconds,
  clockRunning,
  isOvertime,
  modeMeta,
  textScale
}: MrCenterClockProps) {
  return (
    <div
      className={cn(
        'relative flex min-w-[16cqw] shrink-0 flex-col items-center justify-center gap-[0.6cqw] overflow-hidden border bg-[#110d20]/92 px-[1.8cqw] py-[1.25cqw] shadow-[0_14px_34px_rgba(0,0,0,0.68)]',
        isOvertime ? 'border-[#ef4444]/80' : 'border-white/15'
      )}
      style={{
        clipPath:
          'polygon(1.1cqw 0, calc(100% - 1.1cqw) 0, 100% 1.1cqw, 100% calc(100% - 1.1cqw), calc(100% - 1.1cqw) 100%, 1.1cqw 100%, 0 calc(100% - 1.1cqw), 0 1.1cqw)',
        boxShadow: isOvertime
          ? '0 0 28px color-mix(in srgb, #ef4444 35%, transparent), 0 14px 34px rgba(0,0,0,0.72)'
          : undefined
      }}
    >
      {/* Filete superior tricolor */}
      <span
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-[0.28cqw]',
          isOvertime && 'animate-pulse'
        )}
        style={{
          background: isOvertime
            ? 'linear-gradient(90deg, #ef4444 0%, #facc15 50%, #ef4444 100%)'
            : 'linear-gradient(90deg, #facc15 0%, #ef4444 50%, #22d3ee 100%)'
        }}
      />

      {clockRunning ? (
        <span
          className="hud-font-display inline-flex items-center gap-[0.45cqw] rounded-full border px-[0.85cqw] py-[0.18cqw] font-black uppercase leading-none tracking-[0.24em] text-red-100"
          style={{
            fontSize: FONT.micro,
            borderColor: 'color-mix(in srgb, #ef4444 65%, transparent)',
            backgroundColor: 'color-mix(in srgb, #ef4444 22%, transparent)'
          }}
        >
          <span className="h-[0.72cqw] w-[0.72cqw] shrink-0 animate-pulse rounded-full bg-[#ef4444] shadow-[0_0_8px_rgba(239,68,68,0.95)]" />
          LIVE
        </span>
      ) : (
        <span
          className={cn(
            'hud-font-display font-bold uppercase leading-none tracking-[0.24em]',
            isOvertime ? 'animate-pulse text-[#facc15]' : 'text-slate-400'
          )}
          style={{ fontSize: FONT.micro }}
        >
          {isOvertime ? 'OVERTIME' : 'MRC CLOCK'}
        </span>
      )}

      <span
        className={cn(
          'hud-font-display font-black leading-none tabular-nums tracking-[0.06em] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]',
          isOvertime ? 'text-[#fde047]' : 'text-white'
        )}
        style={{ fontSize: scaledClockFontSize(textScale, 4.4) }}
      >
        {formatClock(clockSeconds)}
      </span>

      <div
        className={cn(
          'inline-flex items-center gap-[0.45cqw] border px-[0.8cqw] py-[0.22cqw]',
          isOvertime && 'animate-pulse'
        )}
        style={{
          borderColor: `color-mix(in srgb, ${isOvertime ? CRIMSON_ACCENT : modeMeta.accent} 58%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${isOvertime ? CRIMSON_ACCENT : modeMeta.accent} 18%, transparent)`
        }}
      >
        <img
          src={modeMeta.icon}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="h-[1.35cqw] w-[1.35cqw] shrink-0 object-contain"
        />
        <span
          className="hud-font-display whitespace-nowrap font-black uppercase leading-none tracking-[0.16em] text-slate-100"
          style={{ fontSize: FONT.micro }}
        >
          {isOvertime ? 'OVERTIME' : modeMeta.label}
        </span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Barra inferior: progresso, checkpoints e hero bans
// ---------------------------------------------------------------------------

interface MrTelemetrySideProps {
  progress: string
  checkpoints: number
  accentColor: string
  mirror: boolean
  compact: boolean
}

function MrTelemetrySide({
  progress,
  checkpoints,
  accentColor,
  mirror,
  compact
}: MrTelemetrySideProps) {
  const displayProgress = progress.trim() || '0%'
  const safeCount =
    typeof checkpoints === 'number' && Number.isFinite(checkpoints)
      ? Math.max(0, Math.floor(checkpoints))
      : 0
  const totalSlots = Math.max(3, Math.min(safeCount, 6))

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-[1.1cqw]',
        mirror ? 'flex-row-reverse justify-start' : 'flex-row justify-start'
      )}
    >
      <span
        className={cn(
          'hud-font-display inline-flex shrink-0 items-center border font-black leading-none tabular-nums tracking-[0.06em] text-white',
          compact ? 'px-[1.1cqw] py-[0.26cqw]' : 'px-[1.3cqw] py-[0.38cqw]'
        )}
        style={{
          fontSize: compact ? FONT.label : FONT.title,
          borderColor: `color-mix(in srgb, ${accentColor} 65%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${accentColor} 16%, transparent)`,
          clipPath: 'polygon(0.5cqw 0, 100% 0, calc(100% - 0.5cqw) 100%, 0 100%)'
        }}
      >
        {displayProgress}
      </span>

      <div
        className={cn(
          'flex shrink-0 items-center gap-[0.65cqw]',
          mirror && 'flex-row-reverse'
        )}
      >
        <div className={cn('flex items-center gap-[0.55cqw]', mirror && 'flex-row-reverse')}>
          {Array.from({ length: totalSlots }, (_, index) => {
            const filled = index < safeCount
            return (
              <span
                key={index}
                className={cn(
                  'block rotate-45 border',
                  compact ? 'h-[0.95cqw] w-[0.95cqw]' : 'h-[1.15cqw] w-[1.15cqw]'
                )}
                style={{
                  borderColor: filled ? accentColor : 'rgba(255, 255, 255, 0.24)',
                  backgroundColor: filled ? accentColor : 'rgba(255, 255, 255, 0.06)',
                  boxShadow: filled
                    ? `0 0 10px color-mix(in srgb, ${accentColor} 58%, transparent)`
                    : undefined
                }}
              />
            )
          })}
        </div>

        <span
          className="hud-font-display whitespace-nowrap font-black uppercase leading-none tabular-nums tracking-[0.12em] text-slate-200"
          style={{ fontSize: FONT.micro }}
        >
          CP {formatCheckpointReadout(safeCount)}
        </span>
      </div>
    </div>
  )
}

interface MrBanStripProps {
  bans: string[]
  mirror: boolean
}

function MrBanStrip({ bans, mirror }: MrBanStripProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-[0.5cqw]',
        mirror ? 'justify-end' : 'justify-start'
      )}
    >
      {bans.length === 0 ? (
        <span
          className="inline-flex items-center gap-[0.38cqw] font-semibold uppercase tracking-[0.14em] text-slate-500"
          style={{ fontSize: FONT.micro }}
        >
          <img
            src={MR_ASSETS.ban}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-[1.25cqw] w-[1.25cqw] shrink-0 object-contain opacity-45"
          />
          Sem bans
        </span>
      ) : (
        bans.map((hero, index) => (
          <span
            key={`${hero}-${index}`}
            className="inline-flex max-w-[14cqw] items-center gap-[0.38cqw] border px-[0.7cqw] py-[0.22cqw] text-slate-100"
            style={{
              fontSize: FONT.micro,
              borderColor: 'color-mix(in srgb, #ef4444 55%, transparent)',
              backgroundColor: 'color-mix(in srgb, #ef4444 16%, transparent)',
              clipPath: 'polygon(0.3cqw 0, 100% 0, calc(100% - 0.3cqw) 100%, 0 100%)'
            }}
            title={hero}
          >
            <img
              src={MR_ASSETS.ban}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.2cqw] w-[1.2cqw] shrink-0 object-contain"
            />
            <span className="hud-font-display truncate font-bold uppercase leading-none tracking-[0.08em]">
              {hero}
            </span>
          </span>
        ))
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Template principal — Marvel Rivals (MRC Comic-Cyber 16:9)
// ---------------------------------------------------------------------------

export default function MarvelRivalsHud({ state, compact = false }: HudTemplateProps) {
  const textScale = getHudTextScale(state.extra)
  const extra = readMarvelRivalsExtra(state.extra)
  const modeMeta = MR_MODE_META[extra.mode]
  const teamAColor = resolveColor(state.teamA.color, GOLD_ACCENT)
  const teamBColor = resolveColor(state.teamB.color, CYAN_ACCENT)
  const showBanRow = extra.bansA.length > 0 || extra.bansB.length > 0 || !compact

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#0d0b16]"
      footerText="Marvel Rivals • MRC Local"
      background={<MarvelRivalsBackground isOvertime={state.isOvertime} />}
    >
      {/* Cabeçalho */}
      <header className="relative flex shrink-0 items-center gap-[1.3cqw] border-b border-white/12 bg-[#090712]/88 px-[2.6cqw] py-[0.95cqw]">
        <img
          src={MR_ASSETS.logo}
          alt="Marvel Rivals"
          draggable={false}
          className="h-[4.3cqw] w-[4.3cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(250,204,21,0.38)]"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-[0.05em] text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(state.tournamentName, 2.2, textScale) }}
          >
            {state.tournamentName}
          </p>
          <div className="mt-[0.12cqw] flex min-w-0 items-center gap-[0.55cqw]">
            <span className="h-[0.65cqw] w-[0.65cqw] shrink-0 rotate-45 bg-[#facc15] ring-1 ring-[#ef4444]/70" />
            <p
              className="truncate font-bold uppercase leading-tight tracking-[0.2em] text-slate-300"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap || 'Tokyo 2099: Shin-Shibuya'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.8cqw]">
          {/* Badge de modo com ícone */}
          <div
            className="inline-flex shrink-0 items-center gap-[0.48cqw] border px-[1.05cqw] py-[0.3cqw]"
            style={{
              borderColor: `color-mix(in srgb, ${modeMeta.accent} 62%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${modeMeta.accent} 16%, transparent)`,
              clipPath: 'polygon(0.45cqw 0, 100% 0, calc(100% - 0.45cqw) 100%, 0 100%)'
            }}
          >
            <img
              src={modeMeta.icon}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="h-[1.55cqw] w-[1.55cqw] shrink-0 object-contain"
            />
            <span
              className="hud-font-display whitespace-nowrap font-black uppercase leading-none tracking-[0.14em] text-white"
              style={{ fontSize: FONT.label }}
            >
              {modeMeta.label}
            </span>
          </div>

          {/* Formato da série */}
          <span
            className="hud-font-display shrink-0 border px-[0.95cqw] py-[0.3cqw] font-black uppercase leading-none tracking-[0.14em] text-cyan-100"
            style={{
              fontSize: FONT.label,
              borderColor: 'color-mix(in srgb, #22d3ee 52%, transparent)',
              backgroundColor: 'color-mix(in srgb, #22d3ee 14%, transparent)',
              clipPath: 'polygon(0.4cqw 0, 100% 0, calc(100% - 0.4cqw) 100%, 0 100%)'
            }}
          >
            {state.seriesFormat}
          </span>

          {/* Selo pulsante de Overtime */}
          {state.isOvertime && (
            <span
              className="hud-font-display shrink-0 animate-pulse border px-[1.05cqw] py-[0.3cqw] font-black uppercase leading-none tracking-[0.16em] text-[#facc15]"
              style={{
                fontSize: FONT.label,
                borderColor: 'color-mix(in srgb, #ef4444 82%, transparent)',
                backgroundColor: 'color-mix(in srgb, #ef4444 26%, transparent)',
                boxShadow: '0 0 16px color-mix(in srgb, #ef4444 48%, transparent)',
                clipPath: 'polygon(0.4cqw 0, 100% 0, calc(100% - 0.4cqw) 100%, 0 100%)'
              }}
            >
              OVERTIME
            </span>
          )}
        </div>
      </header>

      {/* Placar principal espelhado */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[2.6cqw] py-[1.1cqw]">
        <div
          className="grid w-full items-center gap-[1.7cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <MrTeamPanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            defaultColor={GOLD_ACCENT}
            textScale={textScale}
            mirror={false}
          />
          <MrCenterClock
            clockSeconds={state.clockSeconds}
            clockRunning={state.clockRunning}
            isOvertime={state.isOvertime}
            modeMeta={modeMeta}
            textScale={textScale}
          />
          <MrTeamPanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            defaultColor={CYAN_ACCENT}
            textScale={textScale}
            mirror
          />
        </div>
      </main>

      {/* Barra inferior: progresso, checkpoints e hero bans */}
      <section
        className={cn(
          'relative shrink-0 border-t border-white/12 bg-[#090712]/90 px-[2.6cqw]',
          compact ? 'py-[0.55cqw]' : 'py-[0.85cqw]'
        )}
      >
        <div
          className="grid w-full items-center gap-[1.3cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <MrTelemetrySide
            progress={extra.progressA}
            checkpoints={extra.checkpointsA}
            accentColor={teamAColor}
            mirror={false}
            compact={compact}
          />

          <div className="flex shrink-0 items-center gap-[0.48cqw]">
            <img
              src={modeMeta.icon}
              alt=""
              aria-hidden="true"
              draggable={false}
              className={cn(
                'shrink-0 object-contain',
                compact ? 'h-[1.5cqw] w-[1.5cqw]' : 'h-[1.8cqw] w-[1.8cqw]'
              )}
            />
            <span
              className="hud-font-display whitespace-nowrap font-black uppercase leading-none tracking-[0.16em] text-slate-200"
              style={{ fontSize: FONT.label }}
            >
              {modeMeta.label}
            </span>
          </div>

          <MrTelemetrySide
            progress={extra.progressB}
            checkpoints={extra.checkpointsB}
            accentColor={teamBColor}
            mirror
            compact={compact}
          />
        </div>

        {showBanRow && (
          <div
            className="mt-[0.55cqw] grid w-full items-center gap-[1.2cqw] border-t border-white/10 pt-[0.55cqw]"
            style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
          >
            <MrBanStrip bans={extra.bansA} mirror={false} />

            <div className="flex shrink-0 items-center gap-[0.4cqw]">
              <img
                src={MR_ASSETS.ban}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="h-[1.25cqw] w-[1.25cqw] shrink-0 object-contain"
              />
              <span
                className="hud-font-display whitespace-nowrap font-black uppercase leading-none tracking-[0.18em] text-red-300/90"
                style={{ fontSize: FONT.micro }}
              >
                HERO BANS
              </span>
            </div>

            <MrBanStrip bans={extra.bansB} mirror />
          </div>
        )}
      </section>
    </StageFrame>
  )
}
