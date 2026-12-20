import type { ReactNode } from 'react'
import type { HudTeam, SeriesFormat } from '@shared/types'
import { readLolExtra, type LolDragonType } from '@shared/hudPresets'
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

const LOL_ASSETS = {
  logo: './assets/games/lol/logo.svg',
  kill: './assets/games/lol/kill.svg',
  tower: './assets/games/lol/tower.svg',
  baron: './assets/games/lol/baron.svg',
  herald: './assets/games/lol/herald.svg',
  voidgrubs: './assets/games/lol/voidgrubs.svg'
} as const

const DRAGON_ICONS: Record<LolDragonType, string> = {
  infernal: './assets/games/lol/dragon-infernal.svg',
  ocean: './assets/games/lol/dragon-ocean.svg',
  mountain: './assets/games/lol/dragon-mountain.svg',
  cloud: './assets/games/lol/dragon-cloud.svg',
  hextech: './assets/games/lol/dragon-hextech.svg',
  chemtech: './assets/games/lol/dragon-chemtech.svg',
  elder: './assets/games/lol/dragon-elder.svg'
}

const DRAGON_LABELS: Record<LolDragonType, string> = {
  infernal: 'Infernal',
  ocean: 'Oceano',
  mountain: 'Montanha',
  cloud: 'Nuvens',
  hextech: 'Hextec',
  chemtech: 'Quimtec',
  elder: 'Ancião'
}

function formatGold(gold: number): string {
  if (typeof gold !== 'number' || !Number.isFinite(gold) || gold <= 0) {
    return '—'
  }
  if (gold >= 1000) {
    return `${(gold / 1000).toFixed(1)}k`
  }
  return `${gold.toFixed(1)}k`
}

function GoldCoinIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="h-[1.6cqw] w-[1.6cqw] shrink-0"
    >
      <circle cx="12" cy="12" r="9.5" fill="#d97706" stroke="#fde047" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="6" fill="#f59e0b" stroke="#fef3c7" strokeWidth="1" opacity="0.9" />
      <path d="M12 8.2v7.6M9.6 12h4.8" stroke="#fef3c7" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

interface TeamScorePanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  mirror: boolean
  hasBaron: boolean
  textScale: number
}

function TeamScorePanel({ team, seriesFormat, mirror, hasBaron, textScale }: TeamScorePanelProps) {
  const sideLabel = team.side || (mirror ? 'VERM' : 'AZUL')
  const normalizedSide = sideLabel.trim().toUpperCase()
  const isRedSide = normalizedSide.startsWith('VERM') || normalizedSide === 'RED' || (mirror && !normalizedSide.startsWith('AZUL'))
  const rowDirection = mirror ? 'flex-row-reverse' : 'flex-row'
  const alignment = mirror ? 'items-end text-right' : 'items-start text-left'

  return (
    <div className={cn('flex min-w-0 flex-col gap-[0.9cqw]', alignment)}>
      {/* Linha 1: identidade da equipe */}
      <div className={cn('flex w-full min-w-0 items-center gap-[1.1cqw]', rowDirection)}>
        <span
          className="h-[4.8cqw] w-[0.75cqw] shrink-0 rounded-full shadow-[0_0_12px_rgba(0,0,0,0.75)]"
          style={{ backgroundColor: team.color }}
        />
        <TeamBadgeLogo team={team} sizeClass="h-[4.4cqw] w-[4.4cqw]" />
        <span
          className={cn(
            'hud-font-display min-w-0 font-black uppercase text-[#f8fafc] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]',
            TEAM_NAME_CLASS,
            mirror ? 'text-right' : 'text-left'
          )}
          style={{ fontSize: scaledTeamFontSize(team.name, 3.5, textScale) }}
          title={team.name}
        >
          {team.name}
        </span>
        {hasBaron && (
          <span
            className="flex shrink-0 items-center justify-center rounded-full border border-purple-400/70 bg-purple-900/70 p-[0.35cqw] shadow-[0_0_12px_rgba(168,85,247,0.55)]"
            title="Barão ativo"
          >
            <img
              src={LOL_ASSETS.baron}
              alt="Barão"
              draggable={false}
              className="h-[1.6cqw] w-[1.6cqw] animate-pulse object-contain"
            />
          </span>
        )}
      </div>

      {/* Linha 2: lado, pips de série e kills */}
      <div className={cn('flex w-full min-w-0 items-center gap-[1.1cqw]', rowDirection)}>
        <span
          className={cn(
            'shrink-0 rounded-[0.35cqw] border px-[0.85cqw] py-[0.22cqw] font-black uppercase tracking-[0.16em]',
            isRedSide
              ? 'border-red-400/45 bg-red-500/15 text-red-200'
              : 'border-sky-400/45 bg-sky-500/15 text-sky-200'
          )}
          style={{ fontSize: FONT.label }}
        >
          {sideLabel}
        </span>

        <SeriesPips
          seriesScore={team.seriesScore}
          seriesFormat={seriesFormat}
          color={team.color}
          mirror={mirror}
        />

        <div
          className={cn(
            'flex shrink-0 items-center gap-[0.65cqw]',
            mirror && 'flex-row-reverse'
          )}
        >
          <img
            src={LOL_ASSETS.kill}
            alt="Abates"
            draggable={false}
            className="h-[2.6cqw] w-[2.6cqw] shrink-0 object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]"
          />
          <span
            className="hud-font-display font-black leading-none tabular-nums tracking-tighter drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]"
            style={{ fontSize: scaledScoreFontSize(team.score, 8.0, textScale), color: team.color }}
          >
            {team.score}
          </span>
        </div>
      </div>
    </div>
  )
}

interface CenterClockProps {
  clockSeconds: number
  clockRunning: boolean
}

function CenterClock({ clockSeconds, clockRunning }: CenterClockProps) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-[0.6cqw] rounded-[0.8cqw] border border-[#c8aa6e]/30 bg-[#081224]/70 px-[1.6cqw] py-[0.9cqw] shadow-[inset_0_1px_0_rgba(200,170,110,0.2)]">
      <span
        className="hud-font-display font-black leading-none tabular-nums tracking-wider text-[#f8fafc] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]"
        style={{ fontSize: FONT.clock }}
      >
        {formatClock(clockSeconds)}
      </span>

      <div className="flex w-full items-center justify-center gap-[0.55cqw]">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#c8aa6e]/65" />
        <span className="h-[0.55cqw] w-[0.55cqw] shrink-0 rotate-45 bg-[#c8aa6e]" />
        <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#c8aa6e]/65" />
      </div>

      {clockRunning && (
        <div
          className="flex items-center gap-[0.45cqw] rounded-full border border-emerald-400/40 bg-emerald-500/15 px-[0.8cqw] py-[0.18cqw] font-black uppercase tracking-[0.26em] text-emerald-300"
          style={{ fontSize: FONT.micro }}
        >
          <span className="h-[0.65cqw] w-[0.65cqw] shrink-0 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
          LIVE
        </div>
      )}
    </div>
  )
}

interface StatItem {
  key: string
  label: string
  value: string | number
  icon: ReactNode
  valueClassName?: string
}

interface TeamObjectivesColumnProps {
  towers: number
  gold: number
  herald: number
  grubs: number
  dragons: LolDragonType[]
  mirror: boolean
}

function TeamObjectivesColumn({
  towers,
  gold,
  herald,
  grubs,
  dragons,
  mirror
}: TeamObjectivesColumnProps) {
  const elementalCount = dragons.filter((dragon) => dragon !== 'elder').length
  const hasSoul = elementalCount >= 4
  const hasElder = dragons.includes('elder')

  const baseStats: StatItem[] = [
    {
      key: 'towers',
      label: 'TORRES',
      value: towers,
      icon: (
        <img
          src={LOL_ASSETS.tower}
          alt="Torres"
          draggable={false}
          className="h-[1.65cqw] w-[1.65cqw] shrink-0 object-contain"
        />
      )
    },
    {
      key: 'gold',
      label: 'OURO',
      value: formatGold(gold),
      icon: <GoldCoinIcon />,
      valueClassName: 'text-amber-300'
    },
    {
      key: 'herald',
      label: 'ARAUTO',
      value: herald,
      icon: (
        <img
          src={LOL_ASSETS.herald}
          alt="Arauto"
          draggable={false}
          className="h-[1.65cqw] w-[1.65cqw] shrink-0 object-contain"
        />
      )
    },
    {
      key: 'grubs',
      label: 'VASTILARVAS',
      value: grubs,
      icon: (
        <img
          src={LOL_ASSETS.voidgrubs}
          alt="Vastilarvas"
          draggable={false}
          className="h-[1.65cqw] w-[1.65cqw] shrink-0 object-contain"
        />
      )
    }
  ]

  const stats = mirror ? [...baseStats].reverse() : baseStats

  return (
    <div className="flex min-w-0 flex-col gap-[0.65cqw]">
      {/* Linha 1: Torres, Ouro, Arauto, Vastilarvas */}
      <div className="grid grid-cols-4 gap-[0.65cqw]">
        {stats.map((item) => (
          <div
            key={item.key}
            className={cn(
              'flex min-w-0 flex-col gap-[0.22cqw] rounded-[0.45cqw] border border-[#c8aa6e]/20 bg-white/[0.03] px-[0.75cqw] py-[0.42cqw]',
              mirror ? 'items-end text-right' : 'items-start text-left'
            )}
          >
            <span
              className="w-full truncate font-bold uppercase tracking-[0.14em] text-slate-400"
              style={{ fontSize: FONT.micro }}
            >
              {item.label}
            </span>
            <div
              className={cn(
                'flex items-center gap-[0.4cqw]',
                mirror && 'flex-row-reverse'
              )}
            >
              {item.icon}
              <span
                className={cn(
                  'font-black leading-none tabular-nums text-[#f8fafc]',
                  item.valueClassName
                )}
                style={{ fontSize: 'clamp(9px, 1.65cqw, 23px)' }}
              >
                {item.value}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Linha 2: Fila de Dragões + selos ALMA / ANCIÃO */}
      <div
        className={cn(
          'flex min-h-[3.1cqw] items-center gap-[0.65cqw] rounded-[0.45cqw] border px-[0.8cqw] py-[0.36cqw]',
          hasElder
            ? 'border-amber-400/60 bg-amber-500/12 shadow-[0_0_12px_rgba(251,191,36,0.2)]'
            : 'border-[#c8aa6e]/20 bg-white/[0.03]',
          mirror && 'flex-row-reverse'
        )}
      >
        <span
          className="shrink-0 font-bold uppercase tracking-[0.16em] text-[#c8aa6e]/80"
          style={{ fontSize: FONT.micro }}
        >
          DRAGÕES
        </span>

        <div
          className={cn(
            'flex min-w-0 flex-1 flex-wrap items-center gap-[0.35cqw]',
            mirror && 'flex-row-reverse'
          )}
        >
          {dragons.length === 0 ? (
            <span className="text-slate-600" style={{ fontSize: FONT.micro }}>
              —
            </span>
          ) : (
            dragons.map((dragon, index) => {
              const isElder = dragon === 'elder'
              const label = DRAGON_LABELS[dragon]
              return (
                <div
                  key={`${dragon}-${index}`}
                  title={label}
                  className={cn(
                    'flex h-[2.3cqw] w-[2.3cqw] shrink-0 items-center justify-center rounded-[0.38cqw] border',
                    isElder
                      ? 'border-amber-300/85 bg-gradient-to-br from-amber-500/30 to-purple-700/35 shadow-[0_0_10px_rgba(251,191,36,0.45)]'
                      : 'border-[#c8aa6e]/35 bg-[#091428]/90'
                  )}
                >
                  <img
                    src={DRAGON_ICONS[dragon]}
                    alt={label}
                    draggable={false}
                    className="h-[1.7cqw] w-[1.7cqw] object-contain"
                  />
                </div>
              )
            })
          )}
        </div>

        <div
          className={cn(
            'flex shrink-0 items-center gap-[0.4cqw]',
            mirror && 'flex-row-reverse'
          )}
        >
          {hasSoul && (
            <span
              className="rounded-[0.35cqw] border border-[#c8aa6e] bg-[#c8aa6e]/25 px-[0.7cqw] py-[0.15cqw] font-black uppercase tracking-[0.16em] text-[#fef3c7] shadow-[0_0_10px_rgba(200,170,110,0.45)]"
              style={{ fontSize: FONT.micro }}
            >
              ALMA
            </span>
          )}
          {hasElder && (
            <span
              className="rounded-[0.35cqw] border border-amber-300 bg-gradient-to-r from-amber-400/30 via-yellow-300/25 to-purple-500/30 px-[0.7cqw] py-[0.15cqw] font-black uppercase tracking-[0.16em] text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.5)]"
              style={{ fontSize: FONT.micro }}
            >
              ANCIÃO
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export default function LolHud({ state, compact = false }: HudTemplateProps) {
  const textScale = getHudTextScale(state.extra)
  const extra = readLolExtra(state.extra)
  const baronTeamObj =
    extra.baronTeam === 'A' ? state.teamA : extra.baronTeam === 'B' ? state.teamB : null

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#060b14] ring-[#c8aa6e]/30"
      background={
        <>
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_45%,rgba(14,165,233,0.24),transparent_52%)]" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_45%,rgba(239,68,68,0.24),transparent_52%)]" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(200,170,110,0.16),transparent_55%)]" />
          {extra.baronTeam === 'A' && (
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_28%,rgba(168,85,247,0.14),transparent_42%)]" />
          )}
          {extra.baronTeam === 'B' && (
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_82%_28%,rgba(168,85,247,0.14),transparent_42%)]" />
          )}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[0.18cqw] bg-gradient-to-r from-transparent via-[#c8aa6e]/70 to-transparent" />
        </>
      }
    >
      {/* Cabeçalho */}
      <header className="flex shrink-0 items-center gap-[1.3cqw] border-b border-[#c8aa6e]/30 bg-[#040811]/80 px-[2.8cqw] py-[0.95cqw]">
        <img
          src={LOL_ASSETS.logo}
          alt="League of Legends"
          draggable={false}
          className="h-[4cqw] w-[4cqw] shrink-0 object-contain"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-wide text-[#f5efe2]',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(state.tournamentName, 1.9, textScale) }}
            title={state.tournamentName}
          >
            {state.tournamentName}
          </p>
          <p
            className="truncate font-semibold uppercase leading-tight tracking-[0.2em] text-[#c8aa6e]/85"
            style={{ fontSize: FONT.label }}
          >
            {state.currentMap || "Summoner's Rift"}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-[0.9cqw]">
          {baronTeamObj && (
            <div
              className="flex shrink-0 items-center gap-[0.65cqw] rounded-full border border-purple-400/75 bg-gradient-to-r from-purple-950/90 via-purple-800/75 to-amber-500/25 px-[1.05cqw] py-[0.3cqw] shadow-[0_0_16px_rgba(168,85,247,0.45)]"
              style={{ fontSize: FONT.label }}
            >
              <img
                src={LOL_ASSETS.baron}
                alt="Barão"
                draggable={false}
                className="h-[1.8cqw] w-[1.8cqw] shrink-0 animate-pulse object-contain"
              />
              <span className="whitespace-nowrap font-black uppercase tracking-[0.14em] text-[#fef3c7]">
                BARÃO ATIVO
              </span>
              <span className="h-[0.95cqw] w-px shrink-0 bg-[#c8aa6e]/50" />
              <span className="flex min-w-0 items-center gap-[0.38cqw]">
                <span
                  className="h-[0.8cqw] w-[0.8cqw] shrink-0 rounded-full ring-1 ring-white/40"
                  style={{ backgroundColor: baronTeamObj.color }}
                />
                <span className="max-w-[14cqw] truncate font-bold uppercase tracking-wider text-purple-100">
                  {baronTeamObj.tag || baronTeamObj.name}
                </span>
              </span>
            </div>
          )}

          <span
            className="shrink-0 rounded-[0.4cqw] border border-[#c8aa6e]/45 bg-[#c8aa6e]/10 px-[1cqw] py-[0.28cqw] font-black tracking-wider text-[#f0e6d2]"
            style={{ fontSize: FONT.label }}
          >
            {state.seriesFormat}
          </span>
        </div>
      </header>

      {/* Placar principal espelhado */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[2.8cqw] py-[0.8cqw]">
        <div
          className="grid w-full items-center gap-[1.8cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <TeamScorePanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            mirror={false}
            hasBaron={extra.baronTeam === 'A'}
            textScale={textScale}
          />

          <CenterClock clockSeconds={state.clockSeconds} clockRunning={state.clockRunning} />

          <TeamScorePanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            mirror
            hasBaron={extra.baronTeam === 'B'}
            textScale={textScale}
          />
        </div>
      </main>

      {/* Painel inferior simétrico de objetivos e dragões */}
      <section className="shrink-0 border-t border-[#c8aa6e]/35 bg-[#040811]/88 px-[2.8cqw] py-[0.9cqw]">
        <div
          className="grid w-full items-stretch gap-[1.6cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <TeamObjectivesColumn
            towers={extra.towersA}
            gold={extra.goldA}
            herald={extra.heraldA}
            grubs={extra.grubsA}
            dragons={extra.dragonsA}
            mirror={false}
          />

          <div className="relative flex w-[1.2cqw] shrink-0 items-center justify-center">
            <span className="h-full w-px bg-gradient-to-b from-transparent via-[#c8aa6e]/65 to-transparent" />
            <span className="absolute h-[0.75cqw] w-[0.75cqw] rotate-45 border border-[#c8aa6e]/80 bg-[#091428]" />
          </div>

          <TeamObjectivesColumn
            towers={extra.towersB}
            gold={extra.goldB}
            herald={extra.heraldB}
            grubs={extra.grubsB}
            dragons={extra.dragonsB}
            mirror
          />
        </div>
      </section>
    </StageFrame>
  )
}
