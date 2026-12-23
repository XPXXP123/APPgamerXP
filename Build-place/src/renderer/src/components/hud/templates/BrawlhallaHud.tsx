import type { HudTeam, SeriesFormat } from '@shared/types'
import { readBrawlhallaExtra, type BrawlhallaBracket } from '@shared/hudPresets'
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

const BRAWLHALLA_ASSETS = {
  logo: './assets/games/brawlhalla/logo.svg',
  stock: './assets/games/brawlhalla/stock.svg',
  ko: './assets/games/brawlhalla/ko.svg',
  swords: './assets/games/brawlhalla/swords.svg'
} as const

const DEFAULT_COLOR_A = '#facc15'
const DEFAULT_COLOR_B = '#f43f5e'

const BRACKET_STYLES: Record<
  BrawlhallaBracket,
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
    badge: 'border-amber-300/90 shadow-[0_0_22px_rgba(250,204,21,0.45)]',
    text: 'text-amber-100',
    dot: 'bg-amber-300 shadow-[0_0_10px_rgba(253,224,71,0.95)]',
    skewBg: 'bg-gradient-to-r from-amber-500/35 via-yellow-400/25 to-amber-500/35'
  },
  POOLS: {
    badge: 'border-sky-400/75 shadow-[0_0_16px_rgba(56,189,248,0.28)]',
    text: 'text-sky-200',
    dot: 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]',
    skewBg: 'bg-sky-500/20'
  }
}

function resolveColor(color: string | undefined, fallback: string): string {
  return typeof color === 'string' && color.trim().length > 0 ? color.trim() : fallback
}

function safeNonNegativeInt(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

// ---------------------------------------------------------------------------
// Fundo BCX (navy profundo + banners angulares ouro / sky / crimson)
// ---------------------------------------------------------------------------

function BcxBackground() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Base navy BCX */}
      <div className="absolute inset-0 bg-[#091326]" />

      {/* Luzes radiais de arena */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 54% 66% at 10% 34%, rgba(250,204,21,0.22), transparent 64%), radial-gradient(ellipse 54% 66% at 90% 34%, rgba(244,63,94,0.24), transparent 64%), radial-gradient(ellipse 64% 38% at 50% 0%, rgba(56,189,248,0.18), transparent 68%)'
        }}
      />

      {/* Banners angulares BCX (-skew-x-12) */}
      <div
        className="absolute -left-[9cqw] inset-y-0 w-[28cqw] -skew-x-12 border-r border-yellow-400/22"
        style={{
          background:
            'linear-gradient(180deg, rgba(250,204,21,0.18) 0%, rgba(56,189,248,0.06) 55%, transparent 100%)'
        }}
      />
      <div
        className="absolute -right-[9cqw] inset-y-0 w-[28cqw] -skew-x-12 border-l border-rose-500/22"
        style={{
          background:
            'linear-gradient(180deg, rgba(244,63,94,0.18) 0%, rgba(56,189,248,0.05) 55%, transparent 100%)'
        }}
      />

      {/* Asas diagonais decorativas */}
      <div
        className="absolute left-0 top-0 h-[12cqw] w-[14cqw]"
        style={{
          clipPath: 'polygon(0 0, 100% 0, 0 100%)',
          background: 'linear-gradient(135deg, rgba(250,204,21,0.22), rgba(56,189,248,0.04))'
        }}
      />
      <div
        className="absolute right-0 bottom-0 h-[12cqw] w-[14cqw]"
        style={{
          clipPath: 'polygon(100% 0, 100% 100%, 0 100%)',
          background: 'linear-gradient(315deg, rgba(244,63,94,0.22), rgba(56,189,248,0.04))'
        }}
      />

      {/* Split vertical central */}
      <div
        className="absolute left-1/2 inset-y-0 w-[16cqw] -translate-x-1/2 -skew-x-12 border-x border-sky-400/[0.08]"
        style={{
          background:
            'linear-gradient(180deg, rgba(56,189,248,0.08) 0%, rgba(250,204,21,0.02) 50%, rgba(244,63,94,0.06) 100%)'
        }}
      />
      <div className="absolute left-1/2 inset-y-0 w-px -translate-x-1/2 -skew-x-12 bg-gradient-to-b from-transparent via-sky-300/25 to-transparent" />

      {/* Vinheta de contraste */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,transparent_44%,rgba(4,9,20,0.72)_100%)]" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Painel de Fighter / Dupla (lado A ou B)
// ---------------------------------------------------------------------------

interface FighterCardProps {
  team: HudTeam
  legend: string
  stocks: number
  maxStocks: number
  opponentScore: number
  hasSeriesScore: boolean
  seriesFormat: SeriesFormat
  defaultColor: string
  defaultSide: string
  mirror: boolean
  textScale: number
}

function FighterCard({
  team,
  legend,
  stocks,
  maxStocks,
  opponentScore,
  hasSeriesScore,
  seriesFormat,
  defaultColor,
  defaultSide,
  mirror,
  textScale
}: FighterCardProps) {
  const accentColor = resolveColor(team.color, defaultColor)
  const sideLabel = team.side?.trim() ? team.side.trim() : defaultSide
  const legendText = legend.trim()

  const score = safeNonNegativeInt(team.score)
  const seriesScore = safeNonNegativeInt(team.seriesScore)
  const safeMaxStocks = Math.max(1, safeNonNegativeInt(maxStocks))
  const safeStocks = safeNonNegativeInt(stocks)
  const extraStocks = Math.max(0, safeStocks - safeMaxStocks)

  const target = SERIES_TARGETS[seriesFormat] ?? 2
  const isSetWon = score >= target
  const isMatchPoint = target > 1 && score === target - 1 && opponentScore < target

  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'
  const metaAlign = mirror ? 'items-end text-right' : 'items-start text-left'
  const slotSizeClass = safeMaxStocks >= 5 ? 'h-[3.3cqw] w-[3.3cqw]' : 'h-[4cqw] w-[4cqw]'
  const slotIconClass = safeMaxStocks >= 5 ? 'h-[2.3cqw] w-[2.3cqw]' : 'h-[2.85cqw] w-[2.85cqw]'
  const koIconClass = safeMaxStocks >= 5 ? 'h-[1.85cqw] w-[1.85cqw]' : 'h-[2.3cqw] w-[2.3cqw]'

  return (
    <section
      className="relative flex min-w-0 flex-col gap-[1.15cqw] overflow-hidden rounded-[0.9cqw] border bg-[#0d1c36]/90 px-[1.55cqw] py-[1.3cqw] shadow-[0_14px_34px_rgba(0,0,0,0.62)] backdrop-blur-sm"
      style={{
        borderColor: `color-mix(in srgb, ${accentColor} 42%, rgba(255,255,255,0.14))`
      }}
    >
      {/* Lavagem direcional com a cor do jogador */}
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          background: mirror
            ? `linear-gradient(250deg, color-mix(in srgb, ${accentColor} 16%, transparent) 0%, transparent 72%)`
            : `linear-gradient(110deg, color-mix(in srgb, ${accentColor} 16%, transparent) 0%, transparent 72%)`
        }}
      />

      {/* Faixa superior de energia */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.3cqw]"
        style={{ backgroundColor: accentColor }}
      />

      {/* Linha 1: Accent bar + TeamBadgeLogo + Nome + Legend */}
      <div className={cn('relative flex min-w-0 items-center gap-[1.05cqw]', rowDir)}>
        <span
          className="h-[5.2cqw] w-[0.8cqw] shrink-0 rounded-full"
          style={{
            backgroundColor: accentColor,
            boxShadow: `0 0 14px color-mix(in srgb, ${accentColor} 78%, transparent)`
          }}
        />
        <TeamBadgeLogo
          team={{ ...team, color: accentColor }}
          sizeClass="h-[4.6cqw] w-[4.6cqw]"
        />
        <div className={cn('flex min-w-0 flex-1 flex-col gap-[0.35cqw]', metaAlign)}>
          <h2
            className={cn(
              'hud-font-display w-full font-black uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.88)]',
              TEAM_NAME_CLASS
            )}
            style={{ fontSize: scaledTeamFontSize(team.name, 3.1, textScale) }}
            title={team.name}
          >
            {team.name}
          </h2>

          {legendText.length > 0 && (
            <div
              className={cn(
                'inline-flex max-w-full items-center gap-[0.42cqw] rounded-[0.35cqw] border border-sky-400/35 bg-sky-500/12 px-[0.65cqw] py-[0.16cqw]',
                rowDir
              )}
            >
              <img
                src={BRAWLHALLA_ASSETS.swords}
                alt=""
                draggable={false}
                className="h-[1.2cqw] w-[1.2cqw] shrink-0 object-contain"
              />
              <span
                className="shrink-0 font-bold uppercase tracking-[0.14em] text-sky-300/85"
                style={{ fontSize: 'clamp(6px, 0.88cqw, 11px)' }}
              >
                LEGEND
              </span>
              <span
                className={cn(
                  'hud-font-display min-w-0 font-extrabold uppercase text-white',
                  TITLE_TEXT_CLASS
                )}
                style={{ fontSize: FONT.label }}
              >
                {legendText}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Linha 2: Side badge + SeriesPips + Score grande */}
      <div className={cn('relative flex min-w-0 items-end justify-between gap-[1cqw]', rowDir)}>
        <div className={cn('flex min-w-0 flex-col gap-[0.55cqw]', metaAlign)}>
          <div className={cn('flex items-center gap-[0.55cqw]', rowDir)}>
            <span
              className="hud-font-display inline-flex shrink-0 items-center justify-center rounded-[0.38cqw] border px-[0.8cqw] py-[0.22cqw] font-black uppercase leading-none tracking-[0.16em] text-white"
              style={{
                fontSize: FONT.label,
                borderColor: accentColor,
                backgroundColor: `color-mix(in srgb, ${accentColor} 24%, transparent)`
              }}
            >
              {sideLabel}
            </span>

            {isSetWon ? (
              <span
                className="hud-font-display rounded-[0.32cqw] border border-amber-300/85 bg-amber-500/25 px-[0.55cqw] py-[0.14cqw] font-black uppercase leading-none tracking-[0.14em] text-amber-200"
                style={{ fontSize: FONT.micro }}
              >
                SET
              </span>
            ) : isMatchPoint ? (
              <span
                className="hud-font-display animate-pulse rounded-[0.32cqw] border border-rose-400/75 bg-rose-500/20 px-[0.55cqw] py-[0.14cqw] font-black uppercase leading-none tracking-[0.14em] text-rose-200"
                style={{ fontSize: FONT.micro }}
              >
                MATCH POINT
              </span>
            ) : null}
          </div>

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
              sizeClass="h-[1.4cqw] w-[1.4cqw]"
            />
          </div>

          <span
            className="hud-font-display font-bold uppercase tracking-[0.14em] text-slate-300 tabular-nums"
            style={{ fontSize: FONT.micro }}
          >
            GAMES · {score}/{target}
          </span>
        </div>

        <span
          className="hud-font-display shrink-0 font-black leading-[0.84] tabular-nums tracking-tighter drop-shadow-[0_4px_14px_rgba(0,0,0,0.9)]"
          style={{
            fontSize: scaledScoreFontSize(score, 7.2, textScale),
            color: accentColor
          }}
        >
          {score}
        </span>
      </div>

      {/* Linha 3: Faixa visual proeminente de STOCKS */}
      <div className="relative flex flex-col gap-[0.6cqw] border-t border-white/12 pt-[0.85cqw]">
        <div className={cn('flex items-center justify-between gap-[0.6cqw]', rowDir)}>
          <div className={cn('flex items-center gap-[0.55cqw]', rowDir)}>
            <span
              className="hud-font-display font-black uppercase tracking-[0.18em] text-yellow-200"
              style={{ fontSize: FONT.label }}
            >
              STOCKS
            </span>
            <span
              className="hud-font-display font-black tabular-nums text-white"
              style={{ fontSize: FONT.label }}
            >
              {safeStocks}/{safeMaxStocks}
            </span>
          </div>

          {safeStocks === 0 ? (
            <span
              className="hud-font-display rounded-[0.3cqw] border border-rose-400/75 bg-rose-500/22 px-[0.55cqw] py-[0.12cqw] font-black uppercase leading-none tracking-[0.14em] text-rose-200"
              style={{ fontSize: FONT.micro }}
            >
              ELIMINADO
            </span>
          ) : safeStocks === 1 ? (
            <span
              className="hud-font-display animate-pulse rounded-[0.3cqw] border border-amber-300/80 bg-amber-500/20 px-[0.55cqw] py-[0.12cqw] font-black uppercase leading-none tracking-[0.14em] text-amber-200"
              style={{ fontSize: FONT.micro }}
            >
              ÚLTIMO STOCK
            </span>
          ) : null}
        </div>

        <div
          className={cn('flex flex-wrap items-center gap-[0.65cqw]', mirror && 'flex-row-reverse')}
          aria-label={`${team.name}: ${safeStocks} de ${safeMaxStocks} stocks restantes`}
        >
          {Array.from({ length: safeMaxStocks }, (_, index) => {
            const active = index < safeStocks
            return (
              <div
                key={index}
                className={cn(
                  'relative flex shrink-0 items-center justify-center overflow-hidden rounded-[0.55cqw] border transition',
                  slotSizeClass,
                  active
                    ? 'shadow-[0_0_16px_rgba(250,204,21,0.34)]'
                    : 'border-rose-500/35 bg-rose-950/35'
                )}
                style={
                  active
                    ? {
                        borderColor: `color-mix(in srgb, ${accentColor} 80%, #facc15)`,
                        backgroundColor: `color-mix(in srgb, ${accentColor} 22%, rgba(9,19,38,0.85))`
                      }
                    : undefined
                }
              >
                <img
                  src={BRAWLHALLA_ASSETS.stock}
                  alt={active ? 'Stock ativo' : 'Stock perdido'}
                  draggable={false}
                  className={cn(
                    slotIconClass,
                    'object-contain',
                    active
                      ? 'drop-shadow-[0_0_10px_rgba(250,204,21,0.6)]'
                      : 'opacity-20 grayscale'
                  )}
                />
                {!active && (
                  <img
                    src={BRAWLHALLA_ASSETS.ko}
                    alt="K.O."
                    draggable={false}
                    className={cn(
                      'pointer-events-none absolute object-contain opacity-85 drop-shadow-[0_0_6px_rgba(244,63,94,0.65)]',
                      koIconClass
                    )}
                  />
                )}
              </div>
            )
          })}

          {extraStocks > 0 && (
            <span
              className="hud-font-display inline-flex shrink-0 items-center justify-center rounded-[0.45cqw] border border-sky-300/80 bg-gradient-to-br from-amber-400/30 to-sky-500/30 px-[0.75cqw] py-[0.3cqw] font-black leading-none tabular-nums text-amber-100 shadow-[0_0_14px_rgba(56,189,248,0.35)]"
              style={{ fontSize: FONT.label }}
            >
              +{extraStocks}
            </span>
          )}
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Hub Central: VS + Cronômetro + LIVE
// ---------------------------------------------------------------------------

interface CenterArenaHubProps {
  clockSeconds: number
  clockRunning: boolean
  isOvertime: boolean
  textScale: number
}

function CenterArenaHub({
  clockSeconds,
  clockRunning,
  isOvertime,
  textScale
}: CenterArenaHubProps) {
  const clockLabel = formatClock(clockSeconds)

  return (
    <aside className="relative flex min-w-[14.2cqw] shrink-0 flex-col items-center justify-center gap-[0.6cqw] overflow-hidden rounded-[0.95cqw] border border-sky-400/35 bg-[#0a152c]/92 px-[1.3cqw] py-[1.25cqw] shadow-[0_14px_34px_rgba(0,0,0,0.72)] backdrop-blur-md">
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.3cqw]"
        style={{
          background: 'linear-gradient(90deg, #facc15 0%, #38bdf8 50%, #f43f5e 100%)'
        }}
      />

      <img
        src={BRAWLHALLA_ASSETS.swords}
        alt=""
        draggable={false}
        className="h-[2.4cqw] w-[2.4cqw] shrink-0 object-contain opacity-85 drop-shadow-[0_0_10px_rgba(56,189,248,0.45)]"
      />

      <span
        className="hud-font-display bg-gradient-to-b from-yellow-200 via-sky-200 to-rose-400 bg-clip-text font-black italic leading-none tracking-[0.06em] text-transparent drop-shadow-[0_3px_12px_rgba(56,189,248,0.35)]"
        style={{ fontSize: scaledTitleFontSize('VS', 3.6, textScale) }}
      >
        VS
      </span>

      <div className="flex w-full items-center gap-[0.4cqw]">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-yellow-400/75" />
        <span className="h-[0.5cqw] w-[0.5cqw] shrink-0 rotate-45 bg-sky-300" />
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-rose-400/75" />
      </div>

      <span
        className="hud-font-display font-black leading-none tabular-nums tracking-wider text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.88)]"
        style={{ fontSize: scaledTitleFontSize(clockLabel, 3.4, textScale) }}
      >
        {clockLabel}
      </span>

      {clockRunning ? (
        <span
          className="hud-font-display inline-flex items-center gap-[0.45cqw] rounded-full border border-emerald-400/45 bg-emerald-500/15 px-[0.8cqw] py-[0.18cqw] font-black uppercase tracking-[0.22em] text-emerald-300"
          style={{ fontSize: FONT.micro }}
        >
          <span className="h-[0.7cqw] w-[0.7cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.95)]" />
          LIVE
        </span>
      ) : (
        <span
          className={cn(
            'hud-font-display whitespace-nowrap font-bold uppercase tracking-[0.18em]',
            isOvertime ? 'animate-pulse text-amber-300' : 'text-slate-400'
          )}
          style={{ fontSize: FONT.micro }}
        >
          {isOvertime ? 'SUDDEN DEATH' : 'PRONTO'}
        </span>
      )}
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Template principal — Brawlhalla BCX
// ---------------------------------------------------------------------------

export default function BrawlhallaHud({ state, compact = false }: HudTemplateProps) {
  const extra = readBrawlhallaExtra(state.extra)
  const textScale = getHudTextScale(state.extra)
  const bracketStyle = BRACKET_STYLES[extra.bracket]

  const colorA = resolveColor(state.teamA.color, DEFAULT_COLOR_A)
  const colorB = resolveColor(state.teamB.color, DEFAULT_COLOR_B)
  const scoreA = safeNonNegativeInt(state.teamA.score)
  const scoreB = safeNonNegativeInt(state.teamB.score)
  const hasSeriesScore =
    safeNonNegativeInt(state.teamA.seriesScore) > 0 ||
    safeNonNegativeInt(state.teamB.seriesScore) > 0

  const stageName = state.currentMap || 'Small Brawlhaven'
  const legendA = extra.legendA.trim() || '—'
  const legendB = extra.legendB.trim() || '—'

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#091326] ring-yellow-400/20"
      background={<BcxBackground />}
      footerText="Brawlhalla BCX • GamerXP Arena"
    >
      {/* Filete superior de energia */}
      <div
        className="h-[0.38cqw] w-full shrink-0"
        style={{
          background: `linear-gradient(90deg, ${colorA} 0%, #38bdf8 50%, ${colorB} 100%)`
        }}
      />

      {/* Cabeçalho BCX */}
      <header className="relative flex shrink-0 items-center gap-[1.2cqw] border-b border-sky-400/22 bg-[#071021]/88 px-[2.6cqw] py-[0.9cqw] backdrop-blur-sm">
        <img
          src={BRAWLHALLA_ASSETS.logo}
          alt="Brawlhalla"
          draggable={false}
          className="h-[4cqw] w-[4cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(250,204,21,0.45)]"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn('hud-font-display font-black uppercase text-white', TITLE_TEXT_CLASS)}
            style={{
              fontSize: scaledTitleFontSize(state.tournamentName || 'BCX', 1.75, textScale)
            }}
          >
            {state.tournamentName || 'BCX'}
          </p>
          <div className="flex min-w-0 items-center gap-[0.55cqw]">
            <span className="h-[0.6cqw] w-[0.6cqw] shrink-0 rotate-45 bg-sky-400" />
            <p
              className={cn(
                'hud-font-display font-bold uppercase tracking-[0.16em] text-sky-200/90',
                TITLE_TEXT_CLASS
              )}
              style={{ fontSize: FONT.label }}
            >
              {stageName}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.9cqw]">
          {/* Modo 1v1 / 2v2 */}
          <div className="relative inline-flex shrink-0 items-center px-[1cqw] py-[0.3cqw]">
            <span className="pointer-events-none absolute inset-0 -skew-x-12 rounded-[0.36cqw] border border-sky-400/55 bg-sky-500/16" />
            <span className="relative flex items-center gap-[0.45cqw]">
              <img
                src={BRAWLHALLA_ASSETS.swords}
                alt=""
                draggable={false}
                className="h-[1.65cqw] w-[1.65cqw] shrink-0 object-contain"
              />
              <span
                className="hud-font-display whitespace-nowrap font-black uppercase tracking-[0.12em] text-sky-100"
                style={{ fontSize: FONT.label }}
              >
                {extra.mode}
              </span>
            </span>
          </div>

          {/* Bracket badge */}
          <div className="relative inline-flex shrink-0 items-center px-[1.15cqw] py-[0.3cqw]">
            <span
              className={cn(
                'pointer-events-none absolute inset-0 -skew-x-12 rounded-[0.36cqw] border',
                bracketStyle.badge,
                bracketStyle.skewBg
              )}
            />
            <span className="relative flex items-center gap-[0.5cqw]">
              <span
                className={cn('h-[0.7cqw] w-[0.7cqw] shrink-0 rounded-full', bracketStyle.dot)}
              />
              <span
                className={cn(
                  'hud-font-display whitespace-nowrap font-black uppercase tracking-[0.14em]',
                  bracketStyle.text
                )}
                style={{ fontSize: FONT.label }}
              >
                {extra.bracket}
              </span>
            </span>
          </div>

          {/* Series format */}
          <div className="relative inline-flex shrink-0 items-center px-[1cqw] py-[0.3cqw]">
            <span className="pointer-events-none absolute inset-0 -skew-x-12 rounded-[0.36cqw] border border-yellow-400/55 bg-yellow-500/15" />
            <span
              className="hud-font-display relative whitespace-nowrap font-black uppercase tracking-[0.14em] text-yellow-100"
              style={{ fontSize: FONT.label }}
            >
              {state.seriesFormat}
            </span>
          </div>
        </div>
      </header>

      {/* Placar principal de arena */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[2.6cqw] py-[1.1cqw]">
        <div
          className="grid w-full items-center gap-[1.4cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <FighterCard
            team={state.teamA}
            legend={extra.legendA}
            stocks={extra.stocksA}
            maxStocks={extra.maxStocks}
            opponentScore={scoreB}
            hasSeriesScore={hasSeriesScore}
            seriesFormat={state.seriesFormat}
            defaultColor={DEFAULT_COLOR_A}
            defaultSide="P1"
            mirror={false}
            textScale={textScale}
          />

          <CenterArenaHub
            clockSeconds={state.clockSeconds}
            clockRunning={state.clockRunning}
            isOvertime={state.isOvertime}
            textScale={textScale}
          />

          <FighterCard
            team={state.teamB}
            legend={extra.legendB}
            stocks={extra.stocksB}
            maxStocks={extra.maxStocks}
            opponentScore={scoreA}
            hasSeriesScore={hasSeriesScore}
            seriesFormat={state.seriesFormat}
            defaultColor={DEFAULT_COLOR_B}
            defaultSide="P2"
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      {/* Faixa inferior BCX Arena */}
      <section className="flex h-[3.6cqw] shrink-0 items-center justify-between gap-[1.2cqw] border-t border-sky-400/22 bg-[#071021]/90 px-[2.6cqw] backdrop-blur-sm">
        <div className="flex min-w-0 flex-1 items-center gap-[0.65cqw]">
          <span
            className="h-[0.8cqw] w-[0.8cqw] shrink-0 rounded-full"
            style={{ backgroundColor: colorA }}
          />
          <span
            className={cn(
              'hud-font-display min-w-0 font-black uppercase text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: FONT.micro }}
          >
            {legendA}
          </span>
          <span
            className="hud-font-display shrink-0 font-bold tabular-nums text-yellow-200/90"
            style={{ fontSize: FONT.micro }}
          >
            · {extra.stocksA} STOCKS
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-[0.55cqw]">
          <img
            src={BRAWLHALLA_ASSETS.swords}
            alt=""
            draggable={false}
            className="h-[1.4cqw] w-[1.4cqw] shrink-0 object-contain"
          />
          <span
            className="hud-font-display whitespace-nowrap font-black uppercase tracking-[0.14em] text-sky-200/90"
            style={{ fontSize: FONT.micro }}
          >
            {extra.mode} · {stageName} · {extra.maxStocks} STOCKS
          </span>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-[0.65cqw]">
          <span
            className="hud-font-display shrink-0 font-bold tabular-nums text-rose-200/90"
            style={{ fontSize: FONT.micro }}
          >
            {extra.stocksB} STOCKS ·
          </span>
          <span
            className={cn(
              'hud-font-display min-w-0 font-black uppercase text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: FONT.micro }}
          >
            {legendB}
          </span>
          <span
            className="h-[0.8cqw] w-[0.8cqw] shrink-0 rounded-full"
            style={{ backgroundColor: colorB }}
          />
        </div>
      </section>
    </StageFrame>
  )
}
