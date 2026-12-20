import { useEffect, useState } from 'react'
import type {
  HudTeam,
  RoundHistoryEntry,
  SeriesFormat,
  ValorantRoundWinType
} from '@shared/types'
import { findValorantMapImage } from '@shared/hudPresets'
import { cn } from '../../../lib/cn'
import type { HudTemplateProps } from './types'
import {
  FONT,
  RoundSlotButton,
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

// ---------------------------------------------------------------------------
// Assets e mapeamentos (caminhos estritamente relativos)
// ---------------------------------------------------------------------------

const VALORANT_LOGO = './assets/games/valorant/logo.svg'

const VALORANT_ROUND_ICONS: Record<ValorantRoundWinType, string> = {
  elimination: './assets/games/valorant/round-elimination.svg',
  spike_detonated: './assets/games/valorant/round-spike-detonated.svg',
  spike_defused: './assets/games/valorant/round-spike-defused.svg',
  time_expired: './assets/games/valorant/round-time-expired.svg'
}

const ROUND_LEGEND: ReadonlyArray<{
  type: ValorantRoundWinType
  label: string
  icon: string
}> = [
  {
    type: 'elimination',
    label: 'Eliminação',
    icon: VALORANT_ROUND_ICONS.elimination
  },
  {
    type: 'spike_detonated',
    label: 'Spike Detonada',
    icon: VALORANT_ROUND_ICONS.spike_detonated
  },
  {
    type: 'spike_defused',
    label: 'Spike Defusada',
    icon: VALORANT_ROUND_ICONS.spike_defused
  },
  {
    type: 'time_expired',
    label: 'Tempo',
    icon: VALORANT_ROUND_ICONS.time_expired
  }
]

const ROUND_LABELS: Record<ValorantRoundWinType, string> = {
  elimination: 'Eliminação',
  spike_detonated: 'Spike Detonada',
  spike_defused: 'Spike Defusada',
  time_expired: 'Tempo'
}

const FIRST_HALF_SLOTS = Array.from({ length: 12 }, (_, index) => index + 1)
const SECOND_HALF_SLOTS = Array.from({ length: 12 }, (_, index) => index + 13)

function resolveRoundIcon(winType: string): string {
  if (Object.prototype.hasOwnProperty.call(VALORANT_ROUND_ICONS, winType)) {
    return VALORANT_ROUND_ICONS[winType as ValorantRoundWinType]
  }
  return VALORANT_ROUND_ICONS.elimination
}

function resolveRoundLabel(winType: string): string {
  if (Object.prototype.hasOwnProperty.call(ROUND_LABELS, winType)) {
    return ROUND_LABELS[winType as ValorantRoundWinType]
  }
  return winType || 'Eliminação'
}

interface SideBadgeStyle {
  badge: string
  dot: string
}

function getSideBadgeStyle(side: string): SideBadgeStyle {
  const normalized = side.trim().toUpperCase()
  if (normalized === 'ATK') {
    return {
      badge: 'border-[#17e2b6]/60 bg-[#17e2b6]/15 text-[#7af7dc]',
      dot: 'bg-[#17e2b6]'
    }
  }
  if (normalized === 'DEF') {
    return {
      badge: 'border-[#ff4655]/60 bg-[#ff4655]/18 text-[#ff9aa2]',
      dot: 'bg-[#ff4655]'
    }
  }
  return {
    badge: 'border-white/25 bg-white/10 text-slate-200',
    dot: 'bg-slate-300'
  }
}

function safeScore(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

// ---------------------------------------------------------------------------
// Fundo VCT com imagem do mapa e detalhes geométricos
// ---------------------------------------------------------------------------

interface ValorantBackgroundProps {
  mapImage: string | null
  mapImageFailed: boolean
  onMapImageError: () => void
}

function ValorantBackground({
  mapImage,
  mapImageFailed,
  onMapImageError
}: ValorantBackgroundProps) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#0a1019]">
      {mapImage && !mapImageFailed && (
        <img
          src={mapImage}
          alt=""
          draggable={false}
          onError={onMapImageError}
          className="h-full w-full scale-[1.03] object-cover opacity-25 blur-[1px]"
        />
      )}

      {/* Scrim vertical escuro para contraste elevado em TV 1080p */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(10,16,25,0.88) 0%, rgba(10,16,25,0.68) 42%, rgba(10,16,25,0.93) 100%)'
        }}
      />

      {/* Vinheta radial */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 42%, rgba(10,16,25,0.12) 0%, rgba(6,10,16,0.84) 88%)'
        }}
      />

      {/* Brilhos assimétricos VCT (verde-água à esquerda, vermelho Valorant à direita) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 12% 38%, rgba(23,226,182,0.13) 0%, transparent 48%), radial-gradient(circle at 88% 38%, rgba(255,70,85,0.15) 0%, transparent 48%)'
        }}
      />

      {/* Chanfros geométricos sutis nos cantos */}
      <div
        className="absolute left-0 top-0 h-[10cqw] w-[10cqw] bg-[#17e2b6]/30"
        style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
      />
      <div
        className="absolute bottom-0 right-0 h-[10cqw] w-[10cqw] bg-[#ff4655]/30"
        style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}
      />

      {/* Linha superior bicolor VCT */}
      <div
        className="absolute inset-x-0 top-0 h-[0.22cqw]"
        style={{
          background:
            'linear-gradient(90deg, #17e2b6 0%, rgba(23,226,182,0.55) 44%, rgba(255,70,85,0.55) 56%, #ff4655 100%)'
        }}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Painel de equipe espelhado
// ---------------------------------------------------------------------------

interface ValorantTeamPanelProps {
  team: HudTeam
  seriesFormat: SeriesFormat
  mirror: boolean
  textScale: number
}

function ValorantTeamPanel({ team, seriesFormat, mirror, textScale }: ValorantTeamPanelProps) {
  const scoreValue = safeScore(team.score)
  const side = team.side?.trim() ?? ''
  const sideStyle = side ? getSideBadgeStyle(side) : null
  const rowDirection = mirror ? 'flex-row-reverse' : 'flex-row'
  const sideStackAlign = mirror ? 'items-end' : 'items-start'
  const clipPath = mirror
    ? 'polygon(0 0, calc(100% - 1.4cqw) 0, 100% 1.4cqw, 100% 100%, 1.4cqw 100%, 0 calc(100% - 1.4cqw))'
    : 'polygon(1.4cqw 0, 100% 0, 100% calc(100% - 1.4cqw), calc(100% - 1.4cqw) 100%, 0 100%, 0 1.4cqw)'

  return (
    <div
      className={cn(
        'relative flex min-w-0 overflow-hidden border border-white/12 bg-[#0d1624]/82 shadow-[0_12px_32px_rgba(0,0,0,0.45)]',
        rowDirection
      )}
      style={{ clipPath }}
    >
      {/* Leve banho na cor da equipe sem concatenar alpha em string de cor */}
      <span
        className="pointer-events-none absolute inset-0 opacity-[0.08]"
        style={{ backgroundColor: team.color }}
      />

      {/* Barra de acento vertical externa */}
      <span
        className="relative w-[0.75cqw] shrink-0"
        style={{ backgroundColor: team.color }}
      />

      {/* Conteúdo principal em duas linhas */}
      <div className="relative flex min-w-0 flex-1 flex-col gap-[1.1cqw] px-[1.6cqw] py-[1.5cqw]">
        {/* Linha 1: logo e nome completo */}
        <div className={cn('flex w-full min-w-0 items-center gap-[1.1cqw]', rowDirection)}>
          <TeamBadgeLogo team={team} sizeClass="h-[4.4cqw] w-[4.4cqw]" />
          <span
            className={cn(
              'hud-font-display min-w-0 flex-1 font-black uppercase text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]',
              TEAM_NAME_CLASS,
              mirror ? 'text-right' : 'text-left'
            )}
            style={{ fontSize: scaledTeamFontSize(team.name, 4.0, textScale) }}
            title={team.name}
          >
            {team.name}
          </span>
        </div>

        {/* Linha 2: lado + pips (externo) | placar gigante (próximo ao centro) */}
        <div className={cn('flex w-full min-w-0 items-end justify-between gap-[1cqw]', rowDirection)}>
          <div className={cn('flex min-w-0 flex-col gap-[0.8cqw]', sideStackAlign)}>
            {side && sideStyle && (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-[0.45cqw] rounded-[0.3cqw] border px-[0.85cqw] py-[0.28cqw] font-black uppercase leading-none tracking-[0.18em]',
                  sideStyle.badge
                )}
                style={{ fontSize: FONT.label }}
              >
                <span className={cn('h-[0.65cqw] w-[0.65cqw] rounded-full', sideStyle.dot)} />
                {side}
              </span>
            )}
            <SeriesPips
              seriesScore={team.seriesScore}
              seriesFormat={seriesFormat}
              color={team.color}
              mirror={mirror}
            />
          </div>

          <div
            className={cn(
              'flex shrink-0 flex-col',
              mirror ? 'items-start' : 'items-end'
            )}
          >
            <span
              className="hud-font-display font-black leading-[0.88] tabular-nums tracking-tighter text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.85)]"
              style={{ fontSize: scaledScoreFontSize(scoreValue, 8.4, textScale) }}
            >
              {scoreValue}
            </span>
            <span
              className="mt-[0.45cqw] h-[0.3cqw] w-full min-w-[4cqw] rounded-full"
              style={{ backgroundColor: team.color }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bloco central (cronômetro, LIVE e round)
// ---------------------------------------------------------------------------

function ValorantCenterBlock({ state }: { state: HudTemplateProps['state'] }) {
  const roundLabel = state.isOvertime
    ? `OVERTIME · R${state.currentRound}`
    : `ROUND ${state.currentRound}`

  return (
    <div
      className="relative flex shrink-0 flex-col items-center justify-center gap-[0.7cqw] overflow-hidden border border-white/15 bg-[#0b1320]/90 px-[1.9cqw] py-[1.3cqw] shadow-[0_12px_32px_rgba(0,0,0,0.55)]"
      style={{
        clipPath:
          'polygon(1cqw 0, calc(100% - 1cqw) 0, 100% 1cqw, 100% calc(100% - 1cqw), calc(100% - 1cqw) 100%, 1cqw 100%, 0 calc(100% - 1cqw), 0 1cqw)'
      }}
    >
      {/* Filete superior bicolor VCT */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[0.22cqw]"
        style={{ background: 'linear-gradient(90deg, #17e2b6 0%, #ff4655 100%)' }}
      />

      {state.clockRunning && (
        <span
          className="inline-flex items-center gap-[0.45cqw] rounded-full border border-[#17e2b6]/45 bg-[#17e2b6]/12 px-[0.8cqw] py-[0.18cqw] font-black uppercase leading-none tracking-[0.26em] text-[#7af7dc]"
          style={{ fontSize: FONT.micro }}
        >
          <span className="h-[0.7cqw] w-[0.7cqw] shrink-0 animate-pulse rounded-full bg-[#17e2b6] shadow-[0_0_8px_rgba(23,226,182,0.95)]" />
          LIVE
        </span>
      )}

      <span
        className="hud-font-display font-black leading-none tabular-nums tracking-[0.06em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
        style={{ fontSize: FONT.clock }}
      >
        {formatClock(state.clockSeconds)}
      </span>

      <span
        className={cn(
          'whitespace-nowrap rounded-[0.3cqw] border px-[1cqw] py-[0.28cqw] font-black uppercase leading-none tracking-[0.18em]',
          state.isOvertime
            ? 'animate-pulse border-[#ff4655]/65 bg-[#ff4655]/20 text-[#ffadb4]'
            : 'border-[#17e2b6]/40 bg-[#17e2b6]/10 text-[#9df8e4]'
        )}
        style={{ fontSize: FONT.label }}
      >
        {roundLabel}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Histórico de rounds (1º Half | INT | 2º Half | OT)
// ---------------------------------------------------------------------------

interface RoundSlotStripProps {
  label: string
  slots: number[]
  roundMap: Map<number, RoundHistoryEntry>
  state: HudTemplateProps['state']
  selectedRoundNumber: number | null
  onRoundClick?: (roundNumber: number) => void
  labelClassName?: string
  showPlaceholderWhenEmpty?: boolean
}

function RoundSlotStrip({
  label,
  slots,
  roundMap,
  state,
  selectedRoundNumber,
  onRoundClick,
  labelClassName,
  showPlaceholderWhenEmpty = false
}: RoundSlotStripProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[0.4cqw]">
      <span
        className={cn(
          'truncate font-black uppercase leading-none tracking-[0.18em] text-slate-400',
          labelClassName
        )}
        style={{ fontSize: FONT.roundLabel }}
      >
        {label}
      </span>

      <div className="flex min-h-[2.3cqw] flex-wrap items-center gap-[0.3cqw]">
        {slots.length === 0 && showPlaceholderWhenEmpty ? (
          <span className="text-slate-600" style={{ fontSize: FONT.micro }}>
            —
          </span>
        ) : (
          slots.map((slotNumber) => {
            const round = roundMap.get(slotNumber)
            if (round) {
              const team = round.winner === 'A' ? state.teamA : state.teamB
              return (
                <RoundSlotButton
                  key={slotNumber}
                  round={round}
                  team={team}
                  iconSrc={resolveRoundIcon(round.winType)}
                  iconAlt={resolveRoundLabel(round.winType)}
                  selected={selectedRoundNumber === round.roundNumber}
                  onClick={onRoundClick}
                />
              )
            }

            const isCurrent = slotNumber === state.currentRound
            return (
              <div
                key={slotNumber}
                aria-hidden="true"
                className={cn(
                  'flex h-[2.2cqw] w-[2.2cqw] shrink-0 items-center justify-center rounded-[0.35cqw] border font-bold tabular-nums leading-none',
                  isCurrent
                    ? 'border-[#17e2b6]/55 bg-[#17e2b6]/10 text-[#9df8e4]'
                    : 'border-white/10 bg-white/[0.03] text-slate-600'
                )}
                style={{ fontSize: FONT.micro }}
              >
                {slotNumber}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

interface ValorantRoundHistoryProps {
  state: HudTemplateProps['state']
  compact: boolean
  selectedRoundNumber: number | null
  onRoundClick?: (roundNumber: number) => void
}

function ValorantRoundHistory({
  state,
  compact,
  selectedRoundNumber,
  onRoundClick
}: ValorantRoundHistoryProps) {
  const roundMap = new Map<number, RoundHistoryEntry>()
  for (const round of state.rounds) {
    roundMap.set(round.roundNumber, round)
  }

  const overtimeRounds = state.rounds
    .filter((round) => round.roundNumber > 24)
    .sort((a, b) => a.roundNumber - b.roundNumber)
  const showOvertime = overtimeRounds.length > 0 || state.isOvertime
  const overtimeSlots = overtimeRounds.map((round) => round.roundNumber)
  if (state.isOvertime) {
    const activeOtSlot = Math.max(25, state.currentRound)
    if (!roundMap.has(activeOtSlot) && !overtimeSlots.includes(activeOtSlot)) {
      overtimeSlots.push(activeOtSlot)
      overtimeSlots.sort((a, b) => a - b)
    }
  }

  return (
    <section className="relative shrink-0 border-t border-white/12 bg-[#080d16]/88 px-[2.8cqw] py-[1cqw]">
      <div className="flex items-stretch gap-[1.1cqw]">
        <RoundSlotStrip
          label="1º HALF (1–12)"
          slots={FIRST_HALF_SLOTS}
          roundMap={roundMap}
          state={state}
          selectedRoundNumber={selectedRoundNumber}
          onRoundClick={onRoundClick}
        />

        {/* Divisor de intervalo */}
        <div className="flex shrink-0 flex-col items-center justify-center gap-[0.3cqw] px-[0.25cqw]">
          <span className="h-full w-px bg-white/12" />
          <span
            className="rounded-[0.25cqw] border border-white/15 bg-white/[0.05] px-[0.55cqw] py-[0.18cqw] font-black uppercase leading-none tracking-[0.18em] text-slate-400"
            style={{ fontSize: FONT.label }}
          >
            INT
          </span>
          <span className="h-full w-px bg-white/12" />
        </div>

        <RoundSlotStrip
          label="2º HALF (13–24)"
          slots={SECOND_HALF_SLOTS}
          roundMap={roundMap}
          state={state}
          selectedRoundNumber={selectedRoundNumber}
          onRoundClick={onRoundClick}
        />

        {showOvertime && (
          <>
            <div className="flex shrink-0 items-center">
              <span className="h-[75%] w-px bg-[#ff4655]/45" />
            </div>
            <div className="flex min-w-0 shrink flex-col gap-[0.4cqw]">
              <span
                className="truncate font-black uppercase leading-none tracking-[0.18em] text-[#ff8b94]"
                style={{ fontSize: FONT.roundLabel }}
              >
                OT
              </span>
              <div className="flex min-h-[2.3cqw] flex-wrap items-center gap-[0.3cqw]">
                {overtimeSlots.length === 0 ? (
                  <span className="text-slate-600" style={{ fontSize: FONT.micro }}>
                    —
                  </span>
                ) : (
                  overtimeSlots.map((slotNumber) => {
                    const round = roundMap.get(slotNumber)
                    if (round) {
                      const team = round.winner === 'A' ? state.teamA : state.teamB
                      return (
                        <RoundSlotButton
                          key={slotNumber}
                          round={round}
                          team={team}
                          iconSrc={resolveRoundIcon(round.winType)}
                          iconAlt={resolveRoundLabel(round.winType)}
                          selected={selectedRoundNumber === round.roundNumber}
                          onClick={onRoundClick}
                        />
                      )
                    }

                    return (
                      <div
                        key={slotNumber}
                        aria-hidden="true"
                        className="flex h-[2.2cqw] w-[2.2cqw] shrink-0 items-center justify-center rounded-[0.35cqw] border border-[#ff4655]/55 bg-[#ff4655]/12 font-bold tabular-nums leading-none text-[#ffadb4]"
                        style={{ fontSize: FONT.micro }}
                      >
                        {slotNumber}
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {!compact && (
        <div className="mt-[0.75cqw] flex flex-wrap items-center justify-between gap-[1cqw] border-t border-white/8 pt-[0.55cqw]">
          <div className="flex flex-wrap items-center gap-[1.4cqw]">
            {ROUND_LEGEND.map((item) => (
              <div
                key={item.type}
                className="flex shrink-0 items-center gap-[0.4cqw] text-slate-400"
                style={{ fontSize: FONT.micro }}
              >
                <img
                  src={item.icon}
                  alt=""
                  draggable={false}
                  className="h-[1.25cqw] w-[1.25cqw] shrink-0 object-contain opacity-90"
                />
                <span className="font-semibold uppercase tracking-[0.12em]">{item.label}</span>
              </div>
            ))}
          </div>
          {onRoundClick && (
            <span
              className="font-semibold uppercase tracking-[0.14em] text-slate-500"
              style={{ fontSize: FONT.micro }}
            >
              Clique em um round para editar
            </span>
          )}
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Template principal — Valorant Broadcast (VCT)
// ---------------------------------------------------------------------------

export default function ValorantHud({
  state,
  compact = false,
  onRoundClick,
  selectedRoundNumber = null
}: HudTemplateProps) {
  const textScale = getHudTextScale(state.extra)
  const mapImage = findValorantMapImage(state.currentMap)
  const [mapImageFailed, setMapImageFailed] = useState(false)

  useEffect(() => {
    setMapImageFailed(false)
  }, [mapImage])

  return (
    <StageFrame
      compact={compact}
      templateId={state.templateId}
      extra={state.extra}
      className="bg-[#0a1019]"
      background={
        <ValorantBackground
          mapImage={mapImage}
          mapImageFailed={mapImageFailed}
          onMapImageError={() => setMapImageFailed(true)}
        />
      }
    >
      {/* Cabeçalho */}
      <header className="relative flex shrink-0 items-center gap-[1.3cqw] border-b border-white/10 bg-[#0b121d]/80 px-[2.8cqw] py-[1cqw]">
        <img
          src={VALORANT_LOGO}
          alt="Valorant"
          draggable={false}
          className="h-[4.2cqw] w-[4.2cqw] shrink-0 object-contain drop-shadow-[0_0_10px_rgba(255,70,85,0.35)]"
        />

        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'hud-font-display font-black uppercase tracking-[0.06em] text-white',
              TITLE_TEXT_CLASS
            )}
            style={{ fontSize: scaledTitleFontSize(state.tournamentName, 2.1, textScale) }}
            title={state.tournamentName}
          >
            {state.tournamentName}
          </p>
          <div className="flex min-w-0 items-center gap-[0.6cqw]">
            <span className="h-[0.65cqw] w-[0.65cqw] shrink-0 rotate-45 bg-[#ff4655]" />
            <p
              className="truncate font-bold uppercase leading-tight tracking-[0.22em] text-slate-300"
              style={{ fontSize: FONT.label }}
            >
              {state.currentMap}
            </p>
          </div>
        </div>

        <span
          className="shrink-0 rounded-[0.3cqw] border border-[#17e2b6]/45 bg-[#17e2b6]/12 px-[1cqw] py-[0.3cqw] font-black uppercase tracking-[0.14em] text-[#7af7dc]"
          style={{ fontSize: FONT.label }}
        >
          {state.seriesFormat}
        </span>

        {state.isOvertime && (
          <span
            className="shrink-0 animate-pulse rounded-[0.3cqw] border border-[#ff4655]/65 bg-[#ff4655]/22 px-[1cqw] py-[0.3cqw] font-black uppercase tracking-[0.16em] text-[#ffadb4] shadow-[0_0_14px_rgba(255,70,85,0.45)]"
            style={{ fontSize: FONT.label }}
          >
            OVERTIME
          </span>
        )}
      </header>

      {/* Placar principal espelhado */}
      <main className="flex min-h-0 flex-1 items-center justify-center px-[2.8cqw] py-[1.2cqw]">
        <div
          className="grid w-full items-center gap-[1.6cqw]"
          style={{ gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)' }}
        >
          <ValorantTeamPanel
            team={state.teamA}
            seriesFormat={state.seriesFormat}
            mirror={false}
            textScale={textScale}
          />
          <ValorantCenterBlock state={state} />
          <ValorantTeamPanel
            team={state.teamB}
            seriesFormat={state.seriesFormat}
            mirror
            textScale={textScale}
          />
        </div>
      </main>

      {/* Barra prioritária de histórico de rounds */}
      <ValorantRoundHistory
        state={state}
        compact={compact}
        selectedRoundNumber={selectedRoundNumber}
        onRoundClick={onRoundClick}
      />
    </StageFrame>
  )
}
