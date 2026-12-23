import type { HudTeam } from '@shared/types'
import { readFortniteExtra, type FortnitePlayer } from '@shared/hudPresets'
import { cn } from '../../../lib/cn'
import {
  FONT,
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

const FORTNITE_ASSETS = {
  logo: './assets/games/fortnite/logo.svg',
  elim: './assets/games/fortnite/elim.svg',
  assist: './assets/games/fortnite/assist.svg',
  crown: './assets/games/fortnite/crown.svg',
  storm: './assets/games/fortnite/storm.svg'
} as const

const SQUAD_SIZE_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: 'SOLO',
  2: 'DUO',
  3: 'TRIO',
  4: 'SQUAD'
}

const DEFAULT_COLOR_A = '#38bdf8'
const DEFAULT_COLOR_B = '#a855f7'

function resolveColor(color: string | undefined, fallback: string): string {
  return typeof color === 'string' && color.trim().length > 0 ? color.trim() : fallback
}

function safeNonNegativeInt(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
}

interface SquadStats {
  kills: number
  assists: number
  alive: number
  totalKA: number
}

function computeSquadStats(players: FortnitePlayer[]): SquadStats {
  const kills = players.reduce((s, p) => s + safeNonNegativeInt(p.kills), 0)
  const assists = players.reduce((s, p) => s + safeNonNegativeInt(p.assists), 0)
  const alive = players.filter((p) => p.alive).length
  return { kills, assists, alive, totalKA: kills + assists }
}

// ---------------------------------------------------------------------------
// Fundo FNCS (índigo profundo + ciano elétrico + ouro Victory + roxo storm)
// ---------------------------------------------------------------------------

function FncsBackground({ hasVictoryRoyale }: { hasVictoryRoyale: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Base índigo FNCS */}
      <div className="absolute inset-0 bg-[#080c1f]" />

      {/* Grade tática ciano sutil */}
      <div
        className="absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(56,189,248,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.22) 1px, transparent 1px)',
          backgroundSize: '3.2cqw 3.2cqw'
        }}
      />

      {/* Feixes radiais ciano, roxo storm e ouro */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 52% 62% at 12% 28%, rgba(56,189,248,0.24), transparent 64%), radial-gradient(ellipse 52% 62% at 88% 30%, rgba(168,85,247,0.24), transparent 64%), radial-gradient(ellipse 58% 34% at 50% 0%, rgba(251,191,36,0.14), transparent 68%)'
        }}
      />

      {/* Feixes diagonais FNCS */}
      <div
        className="absolute -left-[8cqw] inset-y-0 w-[26cqw] -skew-x-12 border-r border-sky-400/18"
        style={{
          background:
            'linear-gradient(180deg, rgba(56,189,248,0.15) 0%, rgba(56,189,248,0.02) 72%, transparent 100%)'
        }}
      />
      <div
        className="absolute -right-[8cqw] inset-y-0 w-[26cqw] -skew-x-12 border-l border-purple-400/18"
        style={{
          background:
            'linear-gradient(180deg, rgba(168,85,247,0.15) 0%, rgba(168,85,247,0.02) 72%, transparent 100%)'
        }}
      />
      <div
        className="absolute left-1/2 inset-y-0 w-[18cqw] -translate-x-1/2 -skew-x-12 border-x border-amber-300/[0.06]"
        style={{
          background:
            'linear-gradient(180deg, rgba(251,191,36,0.08) 0%, rgba(56,189,248,0.02) 55%, rgba(168,85,247,0.05) 100%)'
        }}
      />

      {/* Radiância dourada extra quando há Victory Royale (#1) */}
      {hasVictoryRoyale && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 48% at 50% 22%, rgba(251,191,36,0.22), rgba(245,158,11,0.06) 46%, transparent 74%)'
          }}
        />
      )}

      {/* Vinheta de contraste */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,transparent_44%,rgba(4,6,18,0.72)_100%)]" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Badge de Colocação (Placement)
// ---------------------------------------------------------------------------

function PlacementBadge({
  placement,
  compact = false,
  textScale
}: {
  placement: number
  compact?: boolean
  textScale: number
}) {
  const safePlacement = safeNonNegativeInt(placement)
  const isVictory = safePlacement === 1

  if (isVictory) {
    return (
      <div
        className={cn(
          'flex shrink-0 items-center gap-[0.55cqw] rounded-[0.55cqw] border border-amber-300/90 shadow-[0_0_22px_rgba(251,191,36,0.45)]',
          compact ? 'px-[0.75cqw] py-[0.3cqw]' : 'px-[1.05cqw] py-[0.45cqw]'
        )}
        style={{
          background:
            'linear-gradient(135deg, rgba(251,191,36,0.30) 0%, rgba(245,158,11,0.16) 100%)'
        }}
      >
        <img
          src={FORTNITE_ASSETS.crown}
          alt="Victory Royale"
          draggable={false}
          className={cn(
            'shrink-0 object-contain drop-shadow-[0_0_10px_rgba(251,191,36,0.85)]',
            compact ? 'h-[1.9cqw] w-[1.9cqw]' : 'h-[2.7cqw] w-[2.7cqw]'
          )}
        />
        <div className="flex flex-col leading-none">
          <span
            className="hud-font-display font-black tabular-nums text-amber-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]"
            style={{
              fontSize: compact
                ? scaledScoreFontSize('#1', 1.85, textScale)
                : scaledScoreFontSize('#1', 2.45, textScale)
            }}
          >
            #1
          </span>
          {!compact && (
            <span
              className="hud-font-display whitespace-nowrap font-black uppercase tracking-[0.14em] text-amber-100"
              style={{ fontSize: FONT.micro }}
            >
              VICTORY ROYALE!
            </span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex shrink-0 flex-col items-center justify-center rounded-[0.5cqw] border border-white/15 bg-white/[0.06] leading-none',
        compact ? 'min-w-[3.4cqw] px-[0.6cqw] py-[0.3cqw]' : 'min-w-[5.2cqw] px-[0.9cqw] py-[0.45cqw]'
      )}
    >
      <span
        className="font-bold uppercase tracking-[0.16em] text-slate-400"
        style={{ fontSize: FONT.micro }}
      >
        POS
      </span>
      <span
        className="hud-font-display font-black tabular-nums text-white"
        style={{
          fontSize: compact
            ? scaledScoreFontSize(safePlacement > 0 ? `#${safePlacement}` : '—', 1.75, textScale)
            : scaledScoreFontSize(safePlacement > 0 ? `#${safePlacement}` : '—', 2.4, textScale)
        }}
      >
        {safePlacement > 0 ? `#${safePlacement}` : '—'}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Modo 1 Esquadrão (single)
// ---------------------------------------------------------------------------

interface SingleSquadViewProps {
  team: HudTeam
  squadSize: 1 | 2 | 3 | 4
  players: FortnitePlayer[]
  placement: number
  points: number
  stats: SquadStats
  textScale: number
}

function SingleSquadView({
  team,
  squadSize,
  players,
  placement,
  points,
  stats,
  textScale
}: SingleSquadViewProps) {
  const colorA = resolveColor(team.color, DEFAULT_COLOR_A)
  const isVictory = safeNonNegativeInt(placement) === 1
  const safePoints = safeNonNegativeInt(points)
  const tagText = team.tag?.trim() ?? ''
  const showTag = tagText.length > 0 && tagText.toUpperCase() !== team.name.trim().toUpperCase()

  const gridColsClass =
    squadSize === 1
      ? 'grid-cols-1 mx-auto w-full max-w-[56cqw]'
      : squadSize === 2
        ? 'grid-cols-2 mx-auto w-full max-w-[84cqw]'
        : squadSize === 3
          ? 'grid-cols-3 w-full'
          : 'grid-cols-4 w-full'

  const playerNameBaseCqw = squadSize === 1 ? 2.9 : squadSize === 2 ? 2.3 : 1.85
  const playerStatBaseCqw = squadSize === 1 ? 4.4 : squadSize === 2 ? 3.7 : squadSize === 3 ? 3.2 : 2.8

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-[1.15cqw] px-[2.6cqw] py-[1.1cqw]">
      {/* Hero card do esquadrão */}
      <section
        className={cn(
          'relative flex shrink-0 items-center justify-between gap-[1.5cqw] overflow-hidden rounded-[0.9cqw] border bg-[#0d1430]/90 px-[1.8cqw] py-[1.15cqw] shadow-[0_14px_34px_rgba(0,0,0,0.58)] backdrop-blur-sm',
          isVictory && 'shadow-[0_0_32px_rgba(251,191,36,0.32)]'
        )}
        style={{
          borderColor: isVictory
            ? 'rgba(251,191,36,0.85)'
            : `color-mix(in srgb, ${colorA} 45%, rgba(255,255,255,0.16))`
        }}
      >
        <span
          className="pointer-events-none absolute inset-0"
          style={{
            background: `linear-gradient(100deg, color-mix(in srgb, ${colorA} 18%, transparent) 0%, transparent 55%, ${isVictory ? 'rgba(251,191,36,0.14)' : 'rgba(168,85,247,0.08)'} 100%)`
          }}
        />
        <span
          className="pointer-events-none absolute inset-x-0 top-0 h-[0.28cqw]"
          style={{
            background: isVictory
              ? 'linear-gradient(90deg, #fbbf24 0%, #fef08a 50%, #fbbf24 100%)'
              : `linear-gradient(90deg, ${colorA} 0%, #fbbf24 65%, #a855f7 100%)`
          }}
        />

        <div className="relative flex min-w-0 flex-1 items-center gap-[1.3cqw]">
          <span
            className="h-[5.4cqw] w-[0.8cqw] shrink-0 rounded-full"
            style={{
              backgroundColor: colorA,
              boxShadow: `0 0 16px color-mix(in srgb, ${colorA} 75%, transparent)`
            }}
          />
          <TeamBadgeLogo team={{ ...team, color: colorA }} sizeClass="h-[5cqw] w-[5cqw]" />
          <div className="flex min-w-0 flex-1 flex-col gap-[0.3cqw]">
            <div className="flex min-w-0 items-center gap-[0.7cqw]">
              <span
                className="font-extrabold uppercase tracking-[0.18em] text-sky-300/90"
                style={{ fontSize: FONT.micro }}
              >
                ESQUADRÃO EM DESTAQUE
              </span>
              {showTag && (
                <span
                  className="hud-font-display shrink-0 rounded-[0.3cqw] border border-white/15 bg-white/[0.06] px-[0.55cqw] py-[0.08cqw] font-bold uppercase tracking-[0.16em] text-slate-200"
                  style={{ fontSize: FONT.micro }}
                >
                  {tagText}
                </span>
              )}
            </div>
            <h2
              className={cn(
                'hud-font-display font-black uppercase text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]',
                TEAM_NAME_CLASS
              )}
              style={{ fontSize: scaledTeamFontSize(team.name, 3.5, textScale) }}
              title={team.name}
            >
              {team.name}
            </h2>
          </div>
        </div>

        <div className="relative flex shrink-0 items-center gap-[1cqw]">
          <PlacementBadge placement={placement} textScale={textScale} />

          <div
            className="flex shrink-0 flex-col items-end justify-center rounded-[0.55cqw] border px-[1.2cqw] py-[0.45cqw] leading-none"
            style={{
              borderColor: 'color-mix(in srgb, #fbbf24 55%, rgba(255,255,255,0.16))',
              backgroundColor: 'rgba(251,191,36,0.10)'
            }}
          >
            <span
              className="font-extrabold uppercase tracking-[0.18em] text-amber-200/85"
              style={{ fontSize: FONT.micro }}
            >
              PONTOS
            </span>
            <div className="flex items-baseline gap-[0.35cqw]">
              <span
                className="hud-font-display font-black tabular-nums text-amber-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]"
                style={{ fontSize: scaledScoreFontSize(safePoints, 3.0, textScale) }}
              >
                {safePoints}
              </span>
              <span
                className="hud-font-display font-black uppercase tracking-[0.12em] text-amber-200/90"
                style={{ fontSize: FONT.label }}
              >
                PTS
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Faixa KPI de resumo do esquadrão */}
      <section className="grid shrink-0 grid-cols-4 gap-[1.05cqw]">
        <div
          className="flex min-w-0 items-center justify-between gap-[0.8cqw] rounded-[0.7cqw] border bg-[#0c1533]/85 px-[1.3cqw] py-[0.7cqw]"
          style={{ borderColor: 'color-mix(in srgb, #38bdf8 40%, transparent)' }}
        >
          <div className="flex min-w-0 items-center gap-[0.7cqw]">
            <img
              src={FORTNITE_ASSETS.elim}
              alt="Eliminações"
              draggable={false}
              className="h-[2.3cqw] w-[2.3cqw] shrink-0 object-contain"
            />
            <span
              className="hud-font-display truncate font-extrabold uppercase tracking-[0.16em] text-sky-200"
              style={{ fontSize: FONT.label }}
            >
              ELIMS
            </span>
          </div>
          <span
            className="hud-font-display shrink-0 font-black leading-none tabular-nums text-sky-300"
            style={{ fontSize: scaledScoreFontSize(stats.kills, 3.2, textScale) }}
          >
            {stats.kills}
          </span>
        </div>

        <div
          className="flex min-w-0 items-center justify-between gap-[0.8cqw] rounded-[0.7cqw] border bg-[#0c1533]/85 px-[1.3cqw] py-[0.7cqw]"
          style={{ borderColor: 'color-mix(in srgb, #a855f7 42%, transparent)' }}
        >
          <div className="flex min-w-0 items-center gap-[0.7cqw]">
            <img
              src={FORTNITE_ASSETS.assist}
              alt="Assistências"
              draggable={false}
              className="h-[2.3cqw] w-[2.3cqw] shrink-0 object-contain"
            />
            <span
              className="hud-font-display truncate font-extrabold uppercase tracking-[0.14em] text-purple-200"
              style={{ fontSize: FONT.label }}
            >
              ASSISTÊNCIAS
            </span>
          </div>
          <span
            className="hud-font-display shrink-0 font-black leading-none tabular-nums text-purple-300"
            style={{ fontSize: scaledScoreFontSize(stats.assists, 3.2, textScale) }}
          >
            {stats.assists}
          </span>
        </div>

        <div
          className="flex min-w-0 items-center justify-between gap-[0.8cqw] rounded-[0.7cqw] border bg-[#0c1533]/85 px-[1.3cqw] py-[0.7cqw]"
          style={{ borderColor: 'color-mix(in srgb, #fbbf24 45%, transparent)' }}
        >
          <div className="flex min-w-0 items-center gap-[0.7cqw]">
            <img
              src={FORTNITE_ASSETS.crown}
              alt="K + A"
              draggable={false}
              className="h-[2.3cqw] w-[2.3cqw] shrink-0 object-contain"
            />
            <span
              className="hud-font-display truncate font-extrabold uppercase tracking-[0.16em] text-amber-200"
              style={{ fontSize: FONT.label }}
            >
              K + A
            </span>
          </div>
          <span
            className="hud-font-display shrink-0 font-black leading-none tabular-nums text-amber-300"
            style={{ fontSize: scaledScoreFontSize(stats.totalKA, 3.2, textScale) }}
          >
            {stats.totalKA}
          </span>
        </div>

        <div
          className="flex min-w-0 items-center justify-between gap-[0.8cqw] rounded-[0.7cqw] border bg-[#0c1533]/85 px-[1.3cqw] py-[0.7cqw]"
          style={{
            borderColor:
              stats.alive > 0
                ? 'color-mix(in srgb, #10b981 42%, transparent)'
                : 'color-mix(in srgb, #f43f5e 42%, transparent)'
          }}
        >
          <div className="flex min-w-0 items-center gap-[0.7cqw]">
            <span
              className={cn(
                'h-[1.25cqw] w-[1.25cqw] shrink-0 rounded-full',
                stats.alive > 0
                  ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)]'
                  : 'bg-rose-400/80'
              )}
            />
            <span
              className={cn(
                'hud-font-display truncate font-extrabold uppercase tracking-[0.16em]',
                stats.alive > 0 ? 'text-emerald-200' : 'text-rose-200'
              )}
              style={{ fontSize: FONT.label }}
            >
              VIVOS
            </span>
          </div>
          <span
            className={cn(
              'hud-font-display shrink-0 font-black leading-none tabular-nums',
              stats.alive > 0 ? 'text-emerald-300' : 'text-rose-300'
            )}
            style={{ fontSize: scaledScoreFontSize(`${stats.alive}/${squadSize}`, 3.0, textScale) }}
          >
            {stats.alive} / {squadSize}
          </span>
        </div>
      </section>

      {/* Grade de jogadores do esquadrão */}
      <section className={cn('grid min-h-0 flex-1 gap-[1.05cqw]', gridColsClass)}>
        {players.map((player, index) => {
          const kills = safeNonNegativeInt(player.kills)
          const assists = safeNonNegativeInt(player.assists)
          const ka = kills + assists
          const isAlive = player.alive

          return (
            <article
              key={`${index}-${player.name}`}
              className={cn(
                'relative flex min-h-0 min-w-0 flex-col justify-between overflow-hidden rounded-[0.85cqw] border bg-[#0c1430]/88 p-[1.25cqw] shadow-[0_12px_28px_rgba(0,0,0,0.5)] backdrop-blur-sm transition-opacity',
                !isAlive && 'opacity-65'
              )}
              style={{
                borderColor: isAlive
                  ? `color-mix(in srgb, ${colorA} 45%, rgba(255,255,255,0.14))`
                  : 'color-mix(in srgb, #f43f5e 38%, rgba(255,255,255,0.08))'
              }}
            >
              <span
                className="pointer-events-none absolute inset-x-0 top-0 h-[0.28cqw]"
                style={{
                  backgroundColor: isAlive ? colorA : '#f43f5e',
                  opacity: isAlive ? 0.92 : 0.45
                }}
              />

              {/* Cabeçalho do card: Nome + Status */}
              <div className="flex min-w-0 items-start justify-between gap-[0.65cqw]">
                <div className="flex min-w-0 flex-1 flex-col gap-[0.25cqw]">
                  <span
                    className="font-bold uppercase tracking-[0.16em] text-slate-400"
                    style={{ fontSize: FONT.micro }}
                  >
                    JOGADOR {index + 1}
                  </span>
                  <h3
                    className={cn(
                      'hud-font-display font-black uppercase text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]',
                      TEAM_NAME_CLASS
                    )}
                    style={{ fontSize: scaledTeamFontSize(player.name, playerNameBaseCqw, textScale) }}
                    title={player.name}
                  >
                    {player.name}
                  </h3>
                </div>

                <span
                  className={cn(
                    'hud-font-display inline-flex shrink-0 items-center gap-[0.4cqw] rounded-full border px-[0.65cqw] py-[0.2cqw] font-black uppercase leading-none tracking-[0.14em]',
                    isAlive
                      ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                      : 'border-rose-400/45 bg-rose-500/15 text-rose-300'
                  )}
                  style={{ fontSize: FONT.micro }}
                >
                  <span
                    className={cn(
                      'h-[0.6cqw] w-[0.6cqw] shrink-0 rounded-full',
                      isAlive
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                        : 'bg-rose-400/75'
                    )}
                  />
                  {isAlive ? 'VIVO' : 'ELIM'}
                </span>
              </div>

              {/* Kills & Assistências */}
              <div className="my-[0.6cqw] grid min-h-0 flex-1 grid-cols-2 items-center gap-[0.8cqw]">
                <div className="flex min-w-0 flex-col items-center justify-center gap-[0.4cqw] rounded-[0.6cqw] border border-sky-400/25 bg-sky-500/[0.08] px-[0.7cqw] py-[0.8cqw]">
                  <div className="flex items-center gap-[0.45cqw]">
                    <img
                      src={FORTNITE_ASSETS.elim}
                      alt="Kills"
                      draggable={false}
                      className="h-[1.65cqw] w-[1.65cqw] shrink-0 object-contain"
                    />
                    <span
                      className="font-bold uppercase tracking-[0.14em] text-sky-200"
                      style={{ fontSize: FONT.micro }}
                    >
                      KILLS
                    </span>
                  </div>
                  <span
                    className="hud-font-display font-black leading-none tabular-nums text-white"
                    style={{ fontSize: scaledScoreFontSize(kills, playerStatBaseCqw, textScale) }}
                  >
                    {kills}
                  </span>
                </div>

                <div className="flex min-w-0 flex-col items-center justify-center gap-[0.4cqw] rounded-[0.6cqw] border border-purple-400/25 bg-purple-500/[0.08] px-[0.7cqw] py-[0.8cqw]">
                  <div className="flex items-center gap-[0.45cqw]">
                    <img
                      src={FORTNITE_ASSETS.assist}
                      alt="Assistências"
                      draggable={false}
                      className="h-[1.65cqw] w-[1.65cqw] shrink-0 object-contain"
                    />
                    <span
                      className="font-bold uppercase tracking-[0.12em] text-purple-200"
                      style={{ fontSize: FONT.micro }}
                    >
                      ASSIST
                    </span>
                  </div>
                  <span
                    className="hud-font-display font-black leading-none tabular-nums text-white"
                    style={{ fontSize: scaledScoreFontSize(assists, playerStatBaseCqw, textScale) }}
                  >
                    {assists}
                  </span>
                </div>
              </div>

              {/* Barra inferior K + A */}
              <div className="flex shrink-0 items-center justify-between border-t border-white/10 pt-[0.65cqw]">
                <span
                  className="font-extrabold uppercase tracking-[0.18em] text-amber-200/85"
                  style={{ fontSize: FONT.micro }}
                >
                  K + A
                </span>
                <span
                  className="hud-font-display font-black leading-none tabular-nums text-amber-300"
                  style={{
                    fontSize: scaledScoreFontSize(ka, squadSize === 1 ? 2.6 : 2.1, textScale)
                  }}
                >
                  {ka}
                </span>
              </div>
            </article>
          )
        })}
      </section>
    </main>
  )
}

// ---------------------------------------------------------------------------
// Modo 2 Esquadrões (versus)
// ---------------------------------------------------------------------------

interface VersusSquadPanelProps {
  team: HudTeam
  squadSize: 1 | 2 | 3 | 4
  players: FortnitePlayer[]
  placement: number
  points: number
  stats: SquadStats
  defaultColor: string
  isLeader: boolean
  textScale: number
}

function VersusSquadPanel({
  team,
  squadSize,
  players,
  placement,
  points,
  stats,
  defaultColor,
  isLeader,
  textScale
}: VersusSquadPanelProps) {
  const accentColor = resolveColor(team.color, defaultColor)
  const safePoints = safeNonNegativeInt(points)
  const isVictory = safeNonNegativeInt(placement) === 1
  const playerNameBaseCqw = squadSize <= 2 ? 1.9 : 1.48

  return (
    <section
      className={cn(
        'relative flex min-h-0 min-w-0 flex-col gap-[0.7cqw] overflow-hidden rounded-[0.85cqw] border bg-[#0c1330]/90 p-[1.05cqw] backdrop-blur-sm',
        isLeader || isVictory
          ? 'border-amber-400/70 shadow-[0_0_24px_rgba(251,191,36,0.22)]'
          : 'shadow-[0_12px_30px_rgba(0,0,0,0.55)]'
      )}
      style={
        isLeader || isVictory
          ? undefined
          : { borderColor: `color-mix(in srgb, ${accentColor} 42%, rgba(255,255,255,0.12))` }
      }
    >
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(155deg, color-mix(in srgb, ${accentColor} 14%, transparent) 0%, transparent 52%)`
        }}
      />
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.28cqw]"
        style={{
          background:
            isLeader || isVictory
              ? `linear-gradient(90deg, ${accentColor} 0%, #fbbf24 55%, #fde68a 100%)`
              : accentColor
        }}
      />

      {/* Cabeçalho do esquadrão */}
      <div className="relative flex shrink-0 items-center justify-between gap-[0.75cqw]">
        <div className="flex min-w-0 flex-1 items-center gap-[0.75cqw]">
          <span
            className="h-[4.2cqw] w-[0.65cqw] shrink-0 rounded-full"
            style={{
              backgroundColor: accentColor,
              boxShadow: `0 0 12px color-mix(in srgb, ${accentColor} 75%, transparent)`
            }}
          />
          <TeamBadgeLogo team={{ ...team, color: accentColor }} sizeClass="h-[4cqw] w-[4cqw]" />
          <div className="flex min-w-0 flex-1 flex-col gap-[0.18cqw]">
            {isLeader && (
              <span
                className="hud-font-display inline-flex w-fit items-center gap-[0.3cqw] rounded-full border border-amber-300/75 bg-amber-500/20 px-[0.55cqw] py-[0.06cqw] font-black uppercase leading-none tracking-[0.14em] text-amber-200"
                style={{ fontSize: 'clamp(6px, 0.9cqw, 12px)' }}
              >
                <img
                  src={FORTNITE_ASSETS.crown}
                  alt=""
                  draggable={false}
                  className="h-[0.95cqw] w-[0.95cqw] shrink-0 object-contain"
                />
                LÍDER
              </span>
            )}
            <h2
              className={cn(
                'hud-font-display font-black uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]',
                TEAM_NAME_CLASS
              )}
              style={{ fontSize: scaledTeamFontSize(team.name, 2.45, textScale) }}
              title={team.name}
            >
              {team.name}
            </h2>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-[0.55cqw]">
          <PlacementBadge placement={placement} compact textScale={textScale} />
          <div className="flex shrink-0 flex-col items-end justify-center rounded-[0.45cqw] border border-amber-400/40 bg-amber-500/[0.10] px-[0.7cqw] py-[0.28cqw] leading-none">
            <span
              className="font-bold uppercase tracking-[0.14em] text-amber-200/80"
              style={{ fontSize: 'clamp(6px, 0.85cqw, 11px)' }}
            >
              PTS
            </span>
            <span
              className="hud-font-display font-black tabular-nums text-amber-300"
              style={{ fontSize: scaledScoreFontSize(safePoints, 2.0, textScale) }}
            >
              {safePoints}
            </span>
          </div>
        </div>
      </div>

      {/* Totais compactos do esquadrão */}
      <div className="relative grid shrink-0 grid-cols-4 gap-[0.55cqw]">
        <div className="flex min-w-0 flex-col items-center justify-center rounded-[0.45cqw] border border-sky-400/30 bg-sky-500/[0.08] px-[0.4cqw] py-[0.38cqw]">
          <div className="flex items-center gap-[0.3cqw]">
            <img
              src={FORTNITE_ASSETS.elim}
              alt=""
              draggable={false}
              className="h-[1.15cqw] w-[1.15cqw] shrink-0 object-contain"
            />
            <span
              className="font-bold uppercase tracking-[0.12em] text-sky-200"
              style={{ fontSize: 'clamp(6px, 0.85cqw, 11px)' }}
            >
              ELIMS
            </span>
          </div>
          <span
            className="hud-font-display font-black leading-none tabular-nums text-sky-300"
            style={{ fontSize: scaledScoreFontSize(stats.kills, 2.25, textScale) }}
          >
            {stats.kills}
          </span>
        </div>

        <div className="flex min-w-0 flex-col items-center justify-center rounded-[0.45cqw] border border-purple-400/30 bg-purple-500/[0.08] px-[0.4cqw] py-[0.38cqw]">
          <div className="flex items-center gap-[0.3cqw]">
            <img
              src={FORTNITE_ASSETS.assist}
              alt=""
              draggable={false}
              className="h-[1.15cqw] w-[1.15cqw] shrink-0 object-contain"
            />
            <span
              className="font-bold uppercase tracking-[0.12em] text-purple-200"
              style={{ fontSize: 'clamp(6px, 0.85cqw, 11px)' }}
            >
              ASSIST
            </span>
          </div>
          <span
            className="hud-font-display font-black leading-none tabular-nums text-purple-300"
            style={{ fontSize: scaledScoreFontSize(stats.assists, 2.25, textScale) }}
          >
            {stats.assists}
          </span>
        </div>

        <div className="flex min-w-0 flex-col items-center justify-center rounded-[0.45cqw] border border-amber-400/35 bg-amber-500/[0.10] px-[0.4cqw] py-[0.38cqw]">
          <span
            className="font-bold uppercase tracking-[0.12em] text-amber-200"
            style={{ fontSize: 'clamp(6px, 0.85cqw, 11px)' }}
          >
            K+A
          </span>
          <span
            className="hud-font-display font-black leading-none tabular-nums text-amber-300"
            style={{ fontSize: scaledScoreFontSize(stats.totalKA, 2.25, textScale) }}
          >
            {stats.totalKA}
          </span>
        </div>

        <div
          className={cn(
            'flex min-w-0 flex-col items-center justify-center rounded-[0.45cqw] border px-[0.4cqw] py-[0.38cqw]',
            stats.alive > 0
              ? 'border-emerald-400/30 bg-emerald-500/[0.08]'
              : 'border-rose-400/30 bg-rose-500/[0.08]'
          )}
        >
          <span
            className={cn(
              'font-bold uppercase tracking-[0.12em]',
              stats.alive > 0 ? 'text-emerald-200' : 'text-rose-200'
            )}
            style={{ fontSize: 'clamp(6px, 0.85cqw, 11px)' }}
          >
            VIVOS
          </span>
          <span
            className={cn(
              'hud-font-display font-black leading-none tabular-nums',
              stats.alive > 0 ? 'text-emerald-300' : 'text-rose-300'
            )}
            style={{ fontSize: scaledScoreFontSize(`${stats.alive}/${squadSize}`, 2.1, textScale) }}
          >
            {stats.alive}/{squadSize}
          </span>
        </div>
      </div>

      {/* Cabeçalho das colunas de jogadores */}
      <div
        className="relative grid shrink-0 items-center gap-[0.55cqw] border-b border-white/10 px-[0.7cqw] pb-[0.25cqw] font-bold uppercase tracking-[0.14em] text-slate-400"
        style={{
          fontSize: 'clamp(6px, 0.88cqw, 11px)',
          gridTemplateColumns: 'minmax(0,1fr) 4.4cqw 4.4cqw 3.8cqw'
        }}
      >
        <span>JOGADOR</span>
        <span className="text-center text-sky-300/80">ELIMS</span>
        <span className="text-center text-purple-300/80">ASSIST</span>
        <span className="text-center text-amber-300/80">K+A</span>
      </div>

      {/* Lista empilhada com TODOS os jogadores do esquadrão (1..4) */}
      <div className="relative flex min-h-0 flex-1 flex-col gap-[0.45cqw]">
        {players.map((player, index) => {
          const kills = safeNonNegativeInt(player.kills)
          const assists = safeNonNegativeInt(player.assists)
          const ka = kills + assists
          const isAlive = player.alive

          return (
            <div
              key={`${index}-${player.name}`}
              className={cn(
                'grid min-h-0 flex-1 items-center gap-[0.55cqw] rounded-[0.5cqw] border px-[0.7cqw] py-[0.35cqw]',
                isAlive
                  ? 'border-white/10 bg-white/[0.04]'
                  : 'border-rose-400/20 bg-rose-950/20 opacity-65'
              )}
              style={{
                gridTemplateColumns: 'minmax(0,1fr) 4.4cqw 4.4cqw 3.8cqw'
              }}
            >
              <div className="flex min-w-0 items-center gap-[0.55cqw]">
                <span
                  className={cn(
                    'h-[0.85cqw] w-[0.85cqw] shrink-0 rounded-full',
                    isAlive
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                      : 'bg-rose-400/75'
                  )}
                  title={isAlive ? 'Vivo' : 'Eliminado'}
                />
                <span
                  className={cn(
                    'hud-font-display min-w-0 flex-1 font-extrabold uppercase text-white',
                    TEAM_NAME_CLASS
                  )}
                  style={{ fontSize: scaledTeamFontSize(player.name, playerNameBaseCqw, textScale) }}
                  title={player.name}
                >
                  {player.name}
                </span>
              </div>

              <div className="flex items-center justify-center gap-[0.3cqw]">
                <img
                  src={FORTNITE_ASSETS.elim}
                  alt="Elims"
                  draggable={false}
                  className="h-[1.2cqw] w-[1.2cqw] shrink-0 object-contain"
                />
                <span
                  className="hud-font-display font-black leading-none tabular-nums text-sky-200"
                  style={{ fontSize: scaledScoreFontSize(kills, 1.85, textScale) }}
                >
                  {kills}
                </span>
              </div>

              <div className="flex items-center justify-center gap-[0.3cqw]">
                <img
                  src={FORTNITE_ASSETS.assist}
                  alt="Assists"
                  draggable={false}
                  className="h-[1.2cqw] w-[1.2cqw] shrink-0 object-contain"
                />
                <span
                  className="hud-font-display font-black leading-none tabular-nums text-purple-200"
                  style={{ fontSize: scaledScoreFontSize(assists, 1.85, textScale) }}
                >
                  {assists}
                </span>
              </div>

              <div className="flex items-center justify-center rounded-[0.35cqw] border border-amber-400/35 bg-amber-500/[0.12] px-[0.35cqw] py-[0.22cqw]">
                <span
                  className="hud-font-display font-black leading-none tabular-nums text-amber-300"
                  style={{ fontSize: scaledScoreFontSize(ka, 1.85, textScale) }}
                >
                  {ka}
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

interface VersusDividerProps {
  matchNumber: number
  stormPhase: number
  aliveRemaining: number
  statsA: SquadStats
  statsB: SquadStats
  colorA: string
  colorB: string
  showClock: boolean
  clockSeconds: number
  clockRunning: boolean
  textScale: number
}

function VersusDivider({
  matchNumber,
  stormPhase,
  aliveRemaining,
  statsA,
  statsB,
  colorA,
  colorB,
  showClock,
  clockSeconds,
  clockRunning,
  textScale
}: VersusDividerProps) {
  const sumKA = statsA.totalKA + statsB.totalKA
  const pctA = sumKA > 0 ? Math.round((statsA.totalKA / sumKA) * 100) : 50

  return (
    <aside className="relative flex w-[9.6cqw] shrink-0 flex-col items-center justify-center gap-[0.8cqw] overflow-hidden rounded-[0.85cqw] border border-white/15 bg-[#0a1026]/92 px-[0.7cqw] py-[1cqw] shadow-[0_14px_30px_rgba(0,0,0,0.65)] backdrop-blur-md">
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.28cqw]"
        style={{
          background: 'linear-gradient(90deg, #38bdf8 0%, #fbbf24 50%, #a855f7 100%)'
        }}
      />

      <span
        className="hud-font-display font-black uppercase tracking-[0.14em] text-slate-300 tabular-nums"
        style={{ fontSize: FONT.micro }}
      >
        #{matchNumber}
      </span>

      <span
        className="hud-font-display bg-gradient-to-b from-sky-300 via-amber-200 to-purple-300 bg-clip-text font-black italic leading-none tracking-[0.06em] text-transparent drop-shadow-[0_3px_12px_rgba(56,189,248,0.4)]"
        style={{ fontSize: scaledTitleFontSize('VS', 3.4, textScale) }}
      >
        VS
      </span>

      <div className="flex w-full items-center gap-[0.35cqw]">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-sky-400/70" />
        <span className="h-[0.45cqw] w-[0.45cqw] shrink-0 rotate-45 bg-amber-300" />
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-purple-400/70" />
      </div>

      {/* Storm & Vivos */}
      <div className="flex w-full flex-col items-center gap-[0.5cqw]">
        <div className="flex w-full items-center justify-center gap-[0.35cqw] rounded-[0.4cqw] border border-purple-400/40 bg-purple-500/15 px-[0.45cqw] py-[0.26cqw]">
          <img
            src={FORTNITE_ASSETS.storm}
            alt="Storm"
            draggable={false}
            className="h-[1.35cqw] w-[1.35cqw] shrink-0 object-contain"
          />
          <span
            className="hud-font-display whitespace-nowrap font-black leading-none tabular-nums text-purple-200"
            style={{ fontSize: FONT.micro }}
          >
            F{stormPhase}
          </span>
        </div>

        <div className="flex w-full flex-col items-center rounded-[0.4cqw] border border-emerald-400/30 bg-emerald-500/10 px-[0.45cqw] py-[0.28cqw] leading-none">
          <span
            className="font-bold uppercase tracking-[0.14em] text-emerald-200/80"
            style={{ fontSize: 'clamp(6px, 0.8cqw, 10px)' }}
          >
            VIVOS
          </span>
          <span
            className="hud-font-display mt-[0.12cqw] font-black tabular-nums text-emerald-300"
            style={{ fontSize: scaledScoreFontSize(aliveRemaining, 1.9, textScale) }}
          >
            {aliveRemaining}
          </span>
        </div>
      </div>

      {/* Barra comparativa K + A */}
      <div className="flex w-full flex-col gap-[0.25cqw]">
        <div
          className="hud-font-display flex items-center justify-between font-black tabular-nums text-white"
          style={{ fontSize: FONT.micro }}
        >
          <span className="text-sky-300">{statsA.totalKA}</span>
          <span className="text-slate-400">K+A</span>
          <span className="text-purple-300">{statsB.totalKA}</span>
        </div>
        <div className="flex h-[0.55cqw] w-full overflow-hidden rounded-full bg-white/10">
          <span
            className="h-full transition-all"
            style={{ width: `${pctA}%`, backgroundColor: colorA }}
          />
          <span
            className="h-full transition-all"
            style={{ width: `${100 - pctA}%`, backgroundColor: colorB }}
          />
        </div>
      </div>

      {showClock && (
        <div className="flex w-full flex-col items-center gap-[0.18cqw] border-t border-white/10 pt-[0.5cqw]">
          <span
            className="hud-font-display font-black leading-none tabular-nums text-white"
            style={{ fontSize: FONT.label }}
          >
            {formatClock(clockSeconds)}
          </span>
          {clockRunning && (
            <span
              className="inline-flex items-center gap-[0.28cqw] font-black uppercase tracking-[0.18em] text-emerald-300"
              style={{ fontSize: 'clamp(6px, 0.78cqw, 10px)' }}
            >
              <span className="h-[0.48cqw] w-[0.48cqw] animate-pulse rounded-full bg-emerald-400" />
              LIVE
            </span>
          )}
        </div>
      )}
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Template principal — Fortnite FNCS (1 ou 2 esquadrões)
// ---------------------------------------------------------------------------

export default function FortniteHud({ state, compact = false }: HudTemplateProps) {
  const extra = readFortniteExtra(state.extra)
  const textScale = getHudTextScale(state.extra)

  const statsA = computeSquadStats(extra.playersA)
  const statsB = computeSquadStats(extra.playersB)

  const colorA = resolveColor(state.teamA.color, DEFAULT_COLOR_A)
  const colorB = resolveColor(state.teamB.color, DEFAULT_COLOR_B)

  const showClock =
    state.clockRunning ||
    (typeof state.clockSeconds === 'number' &&
      Number.isFinite(state.clockSeconds) &&
      state.clockSeconds > 0)

  const hasVictoryRoyale =
    extra.placementA === 1 || (extra.squadMode === 'versus' && extra.placementB === 1)

  const leader: 'A' | 'B' | null =
    extra.squadMode === 'versus'
      ? (extra.pointsA > 0 || extra.pointsB > 0) && extra.pointsA !== extra.pointsB
        ? extra.pointsA > extra.pointsB
          ? 'A'
          : 'B'
        : statsA.totalKA !== statsB.totalKA
          ? statsA.totalKA > statsB.totalKA
            ? 'A'
            : 'B'
          : null
      : null

  const modeBadgeLabel = `${SQUAD_SIZE_LABELS[extra.squadSize]} · ${
    extra.squadMode === 'single' ? '1 ESQUADRÃO' : '2 ESQUADRÕES'
  }`

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#080c1f] ring-sky-400/20"
      background={<FncsBackground hasVictoryRoyale={hasVictoryRoyale} />}
      footerText="Fortnite FNCS • GamerXP Arena"
    >
      {/* Filete tricolor superior */}
      <div
        className="h-[0.35cqw] w-full shrink-0"
        style={{
          background: 'linear-gradient(90deg, #38bdf8 0%, #fbbf24 50%, #a855f7 100%)'
        }}
      />

      {/* Broadcast Header Bar */}
      <header className="relative flex shrink-0 items-center gap-[1.15cqw] border-b border-sky-400/20 bg-[#060919]/88 px-[2.6cqw] py-[0.85cqw] backdrop-blur-sm">
        <div className="flex min-w-0 flex-1 items-center gap-[1cqw]">
          <img
            src={FORTNITE_ASSETS.logo}
            alt="Fortnite"
            draggable={false}
            className="h-[3.8cqw] w-[3.8cqw] shrink-0 object-contain drop-shadow-[0_0_12px_rgba(56,189,248,0.45)]"
          />
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                'hud-font-display font-black uppercase text-white',
                TITLE_TEXT_CLASS
              )}
              style={{
                fontSize: scaledTitleFontSize(state.tournamentName || 'FNCS', 1.9, textScale)
              }}
            >
              {state.tournamentName || 'FNCS'}
            </p>
            <p
              className={cn(
                'font-bold uppercase tracking-[0.2em] text-sky-300/85',
                TITLE_TEXT_CLASS
              )}
              style={{ fontSize: FONT.micro }}
            >
              {state.currentMap || 'Ilha Battle Royale'}
            </p>
          </div>
        </div>

        {/* Center pill: Partida + Storm + Vivos */}
        <div className="flex shrink-0 items-center gap-[0.8cqw] rounded-full border border-white/15 bg-[#0c1330]/92 px-[1.1cqw] py-[0.38cqw] shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
          <span
            className="hud-font-display whitespace-nowrap font-black uppercase tabular-nums tracking-[0.12em] text-amber-300"
            style={{ fontSize: FONT.label }}
          >
            PARTIDA #{extra.matchNumber}
          </span>

          <span className="h-[1.3cqw] w-px shrink-0 bg-white/15" />

          <span
            className="hud-font-display inline-flex shrink-0 items-center gap-[0.38cqw] whitespace-nowrap font-black uppercase tabular-nums tracking-[0.1em] text-purple-200"
            style={{ fontSize: FONT.label }}
          >
            <img
              src={FORTNITE_ASSETS.storm}
              alt="Fase da tempestade"
              draggable={false}
              className="h-[1.5cqw] w-[1.5cqw] shrink-0 object-contain"
            />
            FASE {extra.stormPhase}
          </span>

          <span className="h-[1.3cqw] w-px shrink-0 bg-white/15" />

          <span
            className="hud-font-display inline-flex shrink-0 items-center gap-[0.38cqw] whitespace-nowrap font-black uppercase tabular-nums tracking-[0.1em] text-emerald-200"
            style={{ fontSize: FONT.label }}
          >
            <span className="h-[0.65cqw] w-[0.65cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            VIVOS: {extra.aliveRemaining}
          </span>
        </div>

        {/* Right: Squad mode badge + optional clock */}
        <div className="flex shrink-0 items-center gap-[0.7cqw]">
          <span
            className="hud-font-display whitespace-nowrap rounded-[0.4cqw] border border-sky-400/45 bg-sky-500/15 px-[0.9cqw] py-[0.32cqw] font-black uppercase tracking-[0.14em] text-sky-100"
            style={{ fontSize: FONT.label }}
          >
            {modeBadgeLabel}
          </span>

          {showClock && (
            <span
              className="hud-font-display inline-flex shrink-0 items-center gap-[0.4cqw] whitespace-nowrap rounded-[0.4cqw] border border-amber-400/45 bg-amber-500/15 px-[0.85cqw] py-[0.32cqw] font-black tabular-nums tracking-wider text-amber-100"
              style={{ fontSize: FONT.label }}
            >
              {state.clockRunning && (
                <span className="h-[0.6cqw] w-[0.6cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.95)]" />
              )}
              {formatClock(state.clockSeconds)}
            </span>
          )}
        </div>
      </header>

      {/* Corpo principal: single ou versus */}
      {extra.squadMode === 'single' ? (
        <SingleSquadView
          team={state.teamA}
          squadSize={extra.squadSize}
          players={extra.playersA}
          placement={extra.placementA}
          points={extra.pointsA}
          stats={statsA}
          textScale={textScale}
        />
      ) : (
        <main className="flex min-h-0 flex-1 px-[2.2cqw] py-[0.95cqw]">
          <div
            className="grid min-h-0 w-full gap-[1.1cqw]"
            style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
          >
            <VersusSquadPanel
              team={state.teamA}
              squadSize={extra.squadSize}
              players={extra.playersA}
              placement={extra.placementA}
              points={extra.pointsA}
              stats={statsA}
              defaultColor={DEFAULT_COLOR_A}
              isLeader={leader === 'A'}
              textScale={textScale}
            />

            <VersusDivider
              matchNumber={extra.matchNumber}
              stormPhase={extra.stormPhase}
              aliveRemaining={extra.aliveRemaining}
              statsA={statsA}
              statsB={statsB}
              colorA={colorA}
              colorB={colorB}
              showClock={showClock}
              clockSeconds={state.clockSeconds}
              clockRunning={state.clockRunning}
              textScale={textScale}
            />

            <VersusSquadPanel
              team={state.teamB}
              squadSize={extra.squadSize}
              players={extra.playersB}
              placement={extra.placementB}
              points={extra.pointsB}
              stats={statsB}
              defaultColor={DEFAULT_COLOR_B}
              isLeader={leader === 'B'}
              textScale={textScale}
            />
          </div>
        </main>
      )}
    </StageFrame>
  )
}
