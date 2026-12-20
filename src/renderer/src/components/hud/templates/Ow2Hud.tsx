import type { HudTeam, SeriesFormat } from '@shared/types'
import { readOw2Extra, type Ow2Mode } from '@shared/hudPresets'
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

const OW2_ASSETS = {
  logo: './assets/games/ow2/logo.svg',
  payload: './assets/games/ow2/payload.svg',
  control: './assets/games/ow2/control.svg',
  push: './assets/games/ow2/push.svg',
  attack: './assets/games/ow2/attack.svg',
  defense: './assets/games/ow2/defense.svg'
} as const

const ORANGE_ACCENT = '#f99e1a'
const CYAN_ACCENT = '#38bdf8'
const OVERTIME_ACCENT = '#ef4444'

interface ModeMeta {
  label: string
  icon: string
  accent: string
}

const OW2_MODE_META: Record<Ow2Mode, ModeMeta> = {
  CONTROL: { label: 'CONTROL', icon: OW2_ASSETS.control, accent: CYAN_ACCENT },
  ESCORT: { label: 'ESCORT', icon: OW2_ASSETS.payload, accent: ORANGE_ACCENT },
  HYBRID: { label: 'HYBRID', icon: OW2_ASSETS.payload, accent: ORANGE_ACCENT },
  PUSH: { label: 'PUSH', icon: OW2_ASSETS.push, accent: CYAN_ACCENT },
  FLASHPOINT: { label: 'FLASHPOINT', icon: OW2_ASSETS.control, accent: ORANGE_ACCENT },
  CLASH: { label: 'CLASH', icon: OW2_ASSETS.control, accent: CYAN_ACCENT }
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

interface SideMeta {
  label: string
  icon: string | null
  accent: string
}

function resolveOw2Side(side: string | undefined, teamColor: string): SideMeta | null {
  if (typeof side !== 'string') return null
  const label = side.trim()
  if (!label) return null
  const normalized = label.toUpperCase()
  if (normalized === 'ATK' || normalized === 'ATTACK' || normalized === 'ATAQUE') {
    return { label, icon: OW2_ASSETS.attack, accent: ORANGE_ACCENT }
  }
  if (normalized === 'DEF' || normalized === 'DEFENSE' || normalized === 'DEFESA') {
    return { label, icon: OW2_ASSETS.defense, accent: CYAN_ACCENT }
  }
  return { label, icon: null, accent: teamColor }
}

function formatCheckpointReadout(checkpoints: number): string {
  return checkpoints <= 3 ? `${checkpoints}/3` : String(checkpoints)
}

// ---------------------------------------------------------------------------
// Fundo OWCS — slate escuro com feixes diagonais laranja e ciano
// ---------------------------------------------------------------------------

function Ow2Background({ isOvertime }: { isOvertime: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 select-none overflow-hidden bg-[#0b111c]">
      {/* Brilhos radiais laranja (esq) e ciano (dir) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 56% 68% at 10% 34%, rgba(249, 158, 26, 0.24), transparent 62%), radial-gradient(ellipse 56% 68% at 90% 34%, rgba(56, 189, 248, 0.22), transparent 62%)'
        }}
      />

      {/* Feixes diagonais OWCS (-skew-x-12) */}
      <div
        className="absolute -left-[6cqw] inset-y-0 w-[26cqw] -skew-x-12 border-r border-[#f99e1a]/20"
        style={{
          background:
            'linear-gradient(180deg, rgba(249, 158, 26, 0.16) 0%, rgba(249, 158, 26, 0.03) 68%, transparent 100%)'
        }}
      />
      <div
        className="absolute left-[14cqw] inset-y-0 w-[1.1cqw] -skew-x-12 bg-[#f99e1a]/15"
      />
      <div
        className="absolute -right-[6cqw] inset-y-0 w-[26cqw] -skew-x-12 border-l border-[#38bdf8]/20"
        style={{
          background:
            'linear-gradient(180deg, rgba(56, 189, 248, 0.16) 0%, rgba(56, 189, 248, 0.03) 68%, transparent 100%)'
        }}
      />
      <div
        className="absolute right-[14cqw] inset-y-0 w-[1.1cqw] -skew-x-12 bg-[#38bdf8]/15"
      />

      {/* Linhas diagonais sutis para textura de transmissão */}
      <div
        className="absolute inset-0 opacity-45"
        style={{
          backgroundImage:
            'repeating-linear-gradient(-45deg, rgba(148, 163, 184, 0.04) 0px, rgba(148, 163, 184, 0.04) 1px, transparent 1px, transparent 1.2cqw)'
        }}
      />

      {/* Split central inclinado sutil */}
      <div
        className="absolute left-1/2 inset-y-0 w-[12cqw] -translate-x-1/2 -skew-x-12 border-x border-white/[0.04]"
        style={{
          background:
            'linear-gradient(180deg, rgba(255, 255, 255, 0.04) 0%, transparent 52%, rgba(255, 255, 255, 0.02) 100%)'
        }}
      />

      {/* Enfase pulsante de Overtime */}
      {isOvertime && (
        <div
          className="absolute inset-0 animate-pulse"
          style={{
            background:
              'radial-gradient(ellipse 52% 38% at 50% 8%, rgba(249, 158, 26, 0.24), rgba(239, 68, 68, 0.14) 48%, transparent 76%)'
          }}
        />
      )}

      {/* Vinheta de contraste para leitura em 1080p */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 46%, transparent 42%, rgba(5, 9, 16, 0.72) 100%)'
        }}
      />

      {/* Barra superior bipartida OWCS */}
      <div
        className={cn(
          'absolute inset-x-0 top-0 h-[0.3cqw]',
          isOvertime && 'animate-pulse'
        )}
        style={{
          background: isOvertime
            ? 'linear-gradient(90deg, #f99e1a 0%, #ef4444 50%, #f99e1a 100%)'
            : 'linear-gradient(90deg, #f99e1a 0%, rgba(248, 250, 252, 0.7) 50%, #38bdf8 100%)'
        }}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Painel de Equipe Espelhado (-skew-x-12 com texto reto skew-x-12)
// ---------------------------------------------------------------------------

interface Ow2TeamPanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  defaultColor: string
  textScale: number
  mirror: boolean
}

function Ow2TeamPanel({
  team,
  seriesFormat,
  defaultColor,
  textScale,
  mirror
}: Ow2TeamPanelProps) {
  const accentColor = resolveColor(team.color, defaultColor)
  const score = safeScore(team.score)
  const sideMeta = resolveOw2Side(team.side, accentColor)
  const rowDir = mirror ? 'flex-row-reverse' : 'flex-row'
  const textAlign = mirror ? 'text-right' : 'text-left'
  const metaAlign = mirror ? 'items-end' : 'items-start'
  const scoreAlign = mirror ? 'items-start' : 'items-end'

  return (
    <div
      className={cn(
        'relative mx-[0.6cqw] flex min-w-0 -skew-x-12 overflow-hidden border border-white/15 bg-[#101829]/88 shadow-[0_14px_34px_rgba(0,0,0,0.55)]',
        rowDir
      )}
    >
      {/* Banho suave com color-mix na cor do time */}
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          background: mirror
            ? `linear-gradient(255deg, color-mix(in srgb, ${accentColor} 18%, transparent) 0%, transparent 72%)`
            : `linear-gradient(105deg, color-mix(in srgb, ${accentColor} 18%, transparent) 0%, transparent 72%)`
        }}
      />

      {/* Filete luminoso superior */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.26cqw]"
        style={{ backgroundColor: accentColor, opacity: 0.92 }}
      />

      {/* Barra inclinada externa na cor do time */}
      <span
        className="relative w-[0.8cqw] shrink-0"
        style={{
          backgroundColor: accentColor,
          boxShadow: `0 0 16px color-mix(in srgb, ${accentColor} 55%, transparent)`
        }}
      />

      {/* Conteúdo reto (skew-x-12) com padding horizontal generoso */}
      <div className="relative flex min-w-0 flex-1 skew-x-12 flex-col justify-between gap-[1cqw] px-[2.1cqw] py-[1.35cqw]">
        {/* Linha 1: logo e nome com quebra segura em até 2 linhas */}
        <div className={cn('flex min-w-0 items-center gap-[1.1cqw]', rowDir)}>
          <TeamBadgeLogo
            team={{ ...team, color: accentColor }}
            sizeClass="h-[4.6cqw] w-[4.6cqw]"
          />
          <span
            className={cn(
              'hud-font-display min-w-0 flex-1 font-black uppercase text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]',
              TEAM_NAME_CLASS,
              textAlign
            )}
            style={{ fontSize: scaledTeamFontSize(team.name, 3.8, textScale) }}
            title={team.name}
          >
            {team.name}
          </span>
        </div>

        <div className="h-px w-full bg-white/10" />

        {/* Linha 2: lado + SeriesPips (externo) | placar grande (próximo ao centro) */}
        <div className={cn('flex min-w-0 items-end justify-between gap-[1cqw]', rowDir)}>
          <div className={cn('flex min-w-0 flex-col gap-[0.75cqw]', metaAlign)}>
            {sideMeta && (
              <div
                className="relative inline-flex shrink-0 items-center -skew-x-12 border px-[0.95cqw] py-[0.28cqw]"
                style={{
                  borderColor: `color-mix(in srgb, ${sideMeta.accent} 65%, transparent)`,
                  backgroundColor: `color-mix(in srgb, ${sideMeta.accent} 18%, transparent)`
                }}
              >
                <div className={cn('flex skew-x-12 items-center gap-[0.45cqw]', rowDir)}>
                  {sideMeta.icon && (
                    <img
                      src={sideMeta.icon}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="h-[1.55cqw] w-[1.55cqw] shrink-0 object-contain"
                    />
                  )}
                  <span
                    className="hud-font-display whitespace-nowrap font-black uppercase leading-none tracking-[0.16em] text-white"
                    style={{ fontSize: FONT.label }}
                  >
                    {sideMeta.label}
                  </span>
                </div>
              </div>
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
              className="hud-font-display font-black leading-[0.86] tabular-nums tracking-tight text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.88)]"
              style={{ fontSize: scaledScoreFontSize(score, 8.2, textScale) }}
            >
              {score}
            </span>
            <span
              className="mt-[0.4cqw] h-[0.3cqw] w-full min-w-[4.2cqw]"
              style={{ backgroundColor: accentColor }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco Central: Relógio OWCS + LIVE + Modo
// ---------------------------------------------------------------------------

interface Ow2CenterClockProps {
  clockSeconds: number
  clockRunning: boolean
  isOvertime: boolean
  modeMeta: ModeMeta
  textScale: number
}

function Ow2CenterClock({
  clockSeconds,
  clockRunning,
  isOvertime,
  modeMeta,
  textScale
}: Ow2CenterClockProps) {
  return (
    <div
      className={cn(
        'relative flex min-w-[16.5cqw] shrink-0 -skew-x-12 flex-col items-center justify-center overflow-hidden border bg-[#09101d]/92 px-[2cqw] py-[1.35cqw] shadow-[0_14px_34px_rgba(0,0,0,0.62)]',
        isOvertime ? 'border-[#f99e1a]/75' : 'border-white/15'
      )}
      style={
        isOvertime
          ? {
              boxShadow:
                '0 0 28px color-mix(in srgb, #f99e1a 32%, transparent), 0 14px 34px rgba(0,0,0,0.68)'
            }
          : undefined
      }
    >
      {/* Filete superior bipartido */}
      <span
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-[0.28cqw]',
          isOvertime && 'animate-pulse'
        )}
        style={{
          background: isOvertime
            ? 'linear-gradient(90deg, #f99e1a 0%, #ef4444 50%, #f99e1a 100%)'
            : 'linear-gradient(90deg, #f99e1a 0%, #38bdf8 100%)'
        }}
      />

      {/* Conteúdo reto */}
      <div className="relative flex skew-x-12 flex-col items-center gap-[0.6cqw]">
        {clockRunning ? (
          <span
            className="hud-font-display inline-flex items-center gap-[0.45cqw] border px-[0.85cqw] py-[0.18cqw] font-black uppercase leading-none tracking-[0.24em] text-[#fde68a]"
            style={{
              fontSize: FONT.micro,
              borderColor: 'color-mix(in srgb, #f99e1a 60%, transparent)',
              backgroundColor: 'color-mix(in srgb, #f99e1a 16%, transparent)'
            }}
          >
            <span className="h-[0.72cqw] w-[0.72cqw] shrink-0 animate-pulse rounded-full bg-[#f99e1a] shadow-[0_0_8px_rgba(249,158,26,0.95)]" />
            LIVE
          </span>
        ) : (
          <span
            className={cn(
              'hud-font-display font-bold uppercase leading-none tracking-[0.24em]',
              isOvertime ? 'animate-pulse text-[#fbbf24]' : 'text-slate-400'
            )}
            style={{ fontSize: FONT.micro }}
          >
            {isOvertime ? 'OVERTIME' : 'OWCS CLOCK'}
          </span>
        )}

        <span
          className={cn(
            'hud-font-display font-black leading-none tabular-nums tracking-[0.06em] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]',
            isOvertime ? 'text-[#fde68a]' : 'text-white'
          )}
          style={{ fontSize: scaledClockFontSize(textScale, 4.4) }}
        >
          {formatClock(clockSeconds)}
        </span>

        <div
          className={cn(
            'inline-flex items-center gap-[0.45cqw] border px-[0.85cqw] py-[0.22cqw]',
            isOvertime && 'animate-pulse'
          )}
          style={{
            borderColor: `color-mix(in srgb, ${isOvertime ? OVERTIME_ACCENT : modeMeta.accent} 55%, transparent)`,
            backgroundColor: `color-mix(in srgb, ${isOvertime ? OVERTIME_ACCENT : modeMeta.accent} 16%, transparent)`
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
    </div>
  )
}

// ---------------------------------------------------------------------------
// Telemetria inferior de objetivo (progresso + checkpoints)
// ---------------------------------------------------------------------------

interface Ow2CheckpointPipsProps {
  checkpoints: number
  accentColor: string
  mirror: boolean
  compact: boolean
}

function Ow2CheckpointPips({
  checkpoints,
  accentColor,
  mirror,
  compact
}: Ow2CheckpointPipsProps) {
  const safeCount =
    typeof checkpoints === 'number' && Number.isFinite(checkpoints)
      ? Math.max(0, Math.floor(checkpoints))
      : 0
  const totalSlots = Math.max(3, Math.min(safeCount, 6))

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-[0.7cqw]',
        mirror && 'flex-row-reverse'
      )}
    >
      <div className={cn('flex items-center gap-[0.38cqw]', mirror && 'flex-row-reverse')}>
        {Array.from({ length: totalSlots }, (_, index) => {
          const filled = index < safeCount
          return (
            <span
              key={index}
              className={cn(
                'block -skew-x-12 border',
                compact ? 'h-[1.05cqw] w-[1.65cqw]' : 'h-[1.25cqw] w-[2.1cqw]'
              )}
              style={{
                borderColor: filled
                  ? accentColor
                  : 'rgba(255, 255, 255, 0.2)',
                backgroundColor: filled
                  ? accentColor
                  : 'rgba(255, 255, 255, 0.06)',
                boxShadow: filled
                  ? `0 0 10px color-mix(in srgb, ${accentColor} 55%, transparent)`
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
  )
}

interface Ow2TelemetrySideProps {
  progress: string
  checkpoints: number
  accentColor: string
  mirror: boolean
  compact: boolean
}

function Ow2TelemetrySide({
  progress,
  checkpoints,
  accentColor,
  mirror,
  compact
}: Ow2TelemetrySideProps) {
  const displayProgress = progress.trim() || '0m'

  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-[1.1cqw]',
        mirror ? 'flex-row-reverse justify-start' : 'flex-row justify-start'
      )}
    >
      <div
        className={cn(
          'relative inline-flex shrink-0 items-center -skew-x-12 border',
          compact ? 'px-[1.1cqw] py-[0.28cqw]' : 'px-[1.35cqw] py-[0.42cqw]'
        )}
        style={{
          borderColor: `color-mix(in srgb, ${accentColor} 65%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${accentColor} 16%, transparent)`
        }}
      >
        <span
          className="hud-font-display skew-x-12 whitespace-nowrap font-black leading-none tabular-nums tracking-[0.06em] text-white"
          style={{ fontSize: compact ? FONT.label : FONT.title }}
        >
          {displayProgress}
        </span>
      </div>

      <Ow2CheckpointPips
        checkpoints={checkpoints}
        accentColor={accentColor}
        mirror={mirror}
        compact={compact}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Template principal — Overwatch 2 (OWCS Broadcast 16:9)
// ---------------------------------------------------------------------------

export default function Ow2Hud({ state, compact = false }: HudTemplateProps) {
  const textScale = getHudTextScale(state.extra)
  const extra = readOw2Extra(state.extra)
  const modeMeta = OW2_MODE_META[extra.mode]
  const teamAColor = resolveColor(state.teamA.color, ORANGE_ACCENT)
  const teamBColor = resolveColor(state.teamB.color, CYAN_ACCENT)

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#0b111c]"
      footerText="Overwatch 2 • OWCS Local"
      background={<Ow2Background isOvertime={state.isOvertime} />}
    >
      {/* Cabeçalho */}
      <header className="relative flex shrink-0 items-center gap-[1.3cqw] border-b border-white/10 bg-[#080d16]/85 px-[2.6cqw] py-[0.95cqw]">
        <img
          src={OW2_ASSETS.logo}
          alt="Overwatch 2"
          draggable={false}
          className="h-[4.2cqw] w-[4.2cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(249,158,26,0.35)]"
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
            <span className="h-[0.7cqw] w-[0.9cqw] shrink-0 -skew-x-12 bg-[#f99e1a]" />
            <p
              className="truncate font-bold uppercase leading-tight tracking-[0.2em] text-slate-300"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap || "King's Row"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.85cqw]">
          {/* Badge de modo com ícone */}
          <div
            className="inline-flex shrink-0 -skew-x-12 items-center border px-[1.1cqw] py-[0.3cqw]"
            style={{
              borderColor: `color-mix(in srgb, ${modeMeta.accent} 60%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${modeMeta.accent} 16%, transparent)`
            }}
          >
            <div className="flex skew-x-12 items-center gap-[0.48cqw]">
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
          </div>

          {/* Formato da série */}
          <div
            className="inline-flex shrink-0 -skew-x-12 items-center border px-[1cqw] py-[0.3cqw]"
            style={{
              borderColor: 'color-mix(in srgb, #38bdf8 50%, transparent)',
              backgroundColor: 'color-mix(in srgb, #38bdf8 14%, transparent)'
            }}
          >
            <span
              className="hud-font-display skew-x-12 whitespace-nowrap font-black uppercase leading-none tracking-[0.14em] text-sky-100"
              style={{ fontSize: FONT.label }}
            >
              {state.seriesFormat}
            </span>
          </div>

          {/* Selo pulsante de Overtime */}
          {state.isOvertime && (
            <div
              className="inline-flex shrink-0 animate-pulse -skew-x-12 items-center border px-[1.05cqw] py-[0.3cqw]"
              style={{
                borderColor: 'color-mix(in srgb, #f99e1a 85%, transparent)',
                backgroundColor: 'color-mix(in srgb, #ef4444 26%, transparent)',
                boxShadow: '0 0 16px color-mix(in srgb, #f99e1a 45%, transparent)'
              }}
            >
              <span
                className="hud-font-display skew-x-12 whitespace-nowrap font-black uppercase leading-none tracking-[0.16em] text-[#fde68a]"
                style={{ fontSize: FONT.label }}
              >
                OVERTIME
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Placar principal espelhado */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[3cqw] py-[1.2cqw]">
        <div
          className="grid w-full items-center gap-[2.2cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <Ow2TeamPanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            defaultColor={ORANGE_ACCENT}
            textScale={textScale}
            mirror={false}
          />
          <Ow2CenterClock
            clockSeconds={state.clockSeconds}
            clockRunning={state.clockRunning}
            isOvertime={state.isOvertime}
            modeMeta={modeMeta}
            textScale={textScale}
          />
          <Ow2TeamPanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            defaultColor={CYAN_ACCENT}
            textScale={textScale}
            mirror
          />
        </div>
      </main>

      {/* Barra inferior de telemetria de objetivo */}
      <section
        className={cn(
          'relative shrink-0 border-t border-white/10 bg-[#080d16]/88 px-[2.6cqw]',
          compact ? 'py-[0.55cqw]' : 'py-[0.95cqw]'
        )}
      >
        <div
          className="grid w-full items-center gap-[1.4cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <Ow2TelemetrySide
            progress={extra.progressA}
            checkpoints={extra.checkpointsA}
            accentColor={teamAColor}
            mirror={false}
            compact={compact}
          />

          <div className="flex shrink-0 flex-col items-center gap-[0.18cqw]">
            <div className="flex items-center gap-[0.5cqw]">
              <img
                src={modeMeta.icon}
                alt=""
                aria-hidden="true"
                draggable={false}
                className={cn(
                  'shrink-0 object-contain',
                  compact ? 'h-[1.5cqw] w-[1.5cqw]' : 'h-[1.85cqw] w-[1.85cqw]'
                )}
              />
              <span
                className="hud-font-display whitespace-nowrap font-black uppercase leading-none tracking-[0.16em] text-slate-200"
                style={{ fontSize: FONT.label }}
              >
                {modeMeta.label}
              </span>
            </div>
            {!compact && (
              <span
                className="font-bold uppercase leading-none tracking-[0.22em] text-slate-500"
                style={{ fontSize: FONT.micro }}
              >
                TELEMETRIA
              </span>
            )}
          </div>

          <Ow2TelemetrySide
            progress={extra.progressB}
            checkpoints={extra.checkpointsB}
            accentColor={teamBColor}
            mirror
            compact={compact}
          />
        </div>
      </section>
    </StageFrame>
  )
}
