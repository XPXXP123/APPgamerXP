import { useEffect, useState } from 'react'
import type { HudAction, HudState, RoundHistoryEntry } from '@shared/types'
import {
  EAFC_PERIODS,
  FIGHTING_BRACKETS,
  GENERIC_ICON_PATHS,
  LOL_DRAGON_TYPES,
  readEaFcExtra,
  readFightingExtra,
  readGenericExtra,
  readLolExtra,
  type EaFcPeriod,
  type GenericIconId,
  type LolDragonType
} from '@shared/hudPresets'
import { cn } from '../../lib/cn'

export interface GameExtraControlsProps {
  hud: HudState
  selectedRoundNumber: number | null
  onSelectRound: (roundNumber: number | null) => void
  onDispatch: (action: HudAction) => void
  onUpdateExtra: (patch: Record<string, unknown>) => void
}

// ---------------------------------------------------------------------------
// Estilos compartilhados (alinhados ao tema escuro de CorujaoTab)
// ---------------------------------------------------------------------------

const BTN =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40'
const BTN_SOFT =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1 text-[11px] font-medium text-slate-400 transition hover:border-slate-600 hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-40'
const BTN_ACTIVE = 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200 hover:text-emerald-100'
const INPUT =
  'w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/30 disabled:opacity-50'

// ---------------------------------------------------------------------------
// Round correction (valorant / cs2 / r6) — caminhos estritamente relativos
// ---------------------------------------------------------------------------

type RoundGameId = 'valorant' | 'cs2' | 'r6'

interface RoundWinOption {
  winType: string
  label: string
  icon: string
}

const ROUND_WIN_OPTIONS: Record<RoundGameId, ReadonlyArray<RoundWinOption>> = {
  valorant: [
    {
      winType: 'elimination',
      label: 'Eliminação',
      icon: './assets/games/valorant/round-elimination.svg'
    },
    {
      winType: 'spike_detonated',
      label: 'Spike explodiu',
      icon: './assets/games/valorant/round-spike-detonated.svg'
    },
    {
      winType: 'spike_defused',
      label: 'Spike desarmado',
      icon: './assets/games/valorant/round-spike-defused.svg'
    },
    {
      winType: 'time_expired',
      label: 'Tempo esgotado',
      icon: './assets/games/valorant/round-time-expired.svg'
    }
  ],
  cs2: [
    {
      winType: 'elimination',
      label: 'Eliminação',
      icon: './assets/games/cs2/round-elimination.svg'
    },
    {
      winType: 'bomb_exploded',
      label: 'Bomba explodiu',
      icon: './assets/games/cs2/round-bomb-exploded.svg'
    },
    {
      winType: 'bomb_defused',
      label: 'Bomba desarmada',
      icon: './assets/games/cs2/round-bomb-defused.svg'
    },
    {
      winType: 'time_expired',
      label: 'Tempo esgotado',
      icon: './assets/games/cs2/round-time-expired.svg'
    }
  ],
  r6: [
    {
      winType: 'elimination',
      label: 'Eliminação',
      icon: './assets/games/r6/round-elimination.svg'
    },
    {
      winType: 'defuser_planted',
      label: 'Desarmador plantado',
      icon: './assets/games/r6/round-defuser-planted.svg'
    },
    {
      winType: 'defuser_disabled',
      label: 'Desarmador inutilizado',
      icon: './assets/games/r6/round-defuser-disabled.svg'
    },
    {
      winType: 'time_expired',
      label: 'Tempo esgotado',
      icon: './assets/games/r6/round-time-expired.svg'
    }
  ]
}

function getRoundIcon(templateId: RoundGameId, winType: string): string {
  const options = ROUND_WIN_OPTIONS[templateId]
  return options.find((opt) => opt.winType === winType)?.icon ?? options[0].icon
}

function resolveCorrectedWinnerSide(
  hud: HudState,
  round: RoundHistoryEntry,
  newWinner: 'A' | 'B'
): string {
  if (newWinner === round.winner && round.winnerSide) {
    return round.winnerSide
  }
  const sideA = hud.teamA.side ?? ''
  const sideB = hud.teamB.side ?? ''
  if (newWinner !== round.winner && round.winnerSide) {
    if (sideA && sideB && sideA !== sideB) {
      if (round.winnerSide === sideA) return sideB
      if (round.winnerSide === sideB) return sideA
    }
    const upper = round.winnerSide.toUpperCase()
    if (upper === 'ATK') return 'DEF'
    if (upper === 'DEF') return 'ATK'
    if (upper === 'CT') return 'TR'
    if (upper === 'TR' || upper === 'T') return 'CT'
  }
  return newWinner === 'A' ? sideA : sideB
}

function RoundCorrectionControls({
  templateId,
  hud,
  selectedRoundNumber,
  onSelectRound,
  onDispatch
}: {
  templateId: RoundGameId
  hud: HudState
  selectedRoundNumber: number | null
  onSelectRound: (roundNumber: number | null) => void
  onDispatch: (action: HudAction) => void
}) {
  const options = ROUND_WIN_OPTIONS[templateId]
  const selectedRound =
    selectedRoundNumber !== null
      ? (hud.rounds.find((round) => round.roundNumber === selectedRoundNumber) ?? null)
      : null

  const [draftWinner, setDraftWinner] = useState<'A' | 'B'>('A')
  const [draftWinType, setDraftWinType] = useState<string>(options[0].winType)

  useEffect(() => {
    if (!selectedRound) return
    setDraftWinner(selectedRound.winner)
    const validOption = options.some((opt) => opt.winType === selectedRound.winType)
    setDraftWinType(validOption ? selectedRound.winType : options[0].winType)
  }, [selectedRound?.roundNumber, selectedRound?.winner, selectedRound?.winType, options])

  return (
    <div className="gx-card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="gx-section-title">Corrigir Round Antigo</p>
        {hud.rounds.length > 0 && (
          <span className="text-[11px] text-slate-500">
            {hud.rounds.length} {hud.rounds.length === 1 ? 'round registrado' : 'rounds registrados'}
          </span>
        )}
      </div>

      {hud.rounds.length === 0 ? (
        <p className="text-xs text-slate-500">
          Registre rounds acima; depois clique em qualquer round aqui ou na prévia para corrigir.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {hud.rounds.map((round) => {
            const team = round.winner === 'A' ? hud.teamA : hud.teamB
            const isSelected = selectedRound?.roundNumber === round.roundNumber
            return (
              <button
                key={round.roundNumber}
                type="button"
                onClick={() => onSelectRound(isSelected ? null : round.roundNumber)}
                title={`R${round.roundNumber}: ${team.name} (${round.winnerSide || round.winner}) — ${round.winType}`}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition',
                  isSelected
                    ? 'ring-2 ring-emerald-400 ring-offset-1 ring-offset-slate-900'
                    : 'hover:brightness-125'
                )}
                style={{
                  borderColor: team.color,
                  backgroundColor: `color-mix(in srgb, ${team.color} 15%, transparent)`,
                  color: '#f8fafc'
                }}
              >
                <span className="tabular-nums">R{round.roundNumber}</span>
                <img
                  src={getRoundIcon(templateId, round.winType)}
                  alt=""
                  draggable={false}
                  className="h-3.5 w-3.5 shrink-0 object-contain"
                />
              </button>
            )
          })}
        </div>
      )}

      {selectedRound && (
        <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-slate-950/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-emerald-300">
              Corrigindo R{selectedRound.roundNumber}
            </p>
            <span className="text-[11px] text-slate-500">
              Atual: {selectedRound.winner === 'A' ? hud.teamA.name : hud.teamB.name} ·{' '}
              {options.find((opt) => opt.winType === selectedRound.winType)?.label ??
                selectedRound.winType}
            </span>
          </div>

          <div className="space-y-1.5">
            <p className="gx-section-title">Vencedor</p>
            <div className="grid grid-cols-2 gap-2">
              {(['A', 'B'] as const).map((side) => {
                const team = side === 'A' ? hud.teamA : hud.teamB
                const active = draftWinner === side
                return (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setDraftWinner(side)}
                    className={cn(
                      'inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition',
                      active
                        ? 'border-white/70 bg-slate-800 text-white'
                        : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                    )}
                    style={active ? { borderColor: team.color } : undefined}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: team.color }}
                    />
                    <span className="truncate">
                      Equipe {side} ({team.name})
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="gx-section-title">Tipo de vitória</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {options.map((opt) => {
                const active = draftWinType === opt.winType
                return (
                  <button
                    key={opt.winType}
                    type="button"
                    onClick={() => setDraftWinType(opt.winType)}
                    className={cn(
                      'flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[11px] transition',
                      active
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-slate-500'
                    )}
                  >
                    <img
                      src={opt.icon}
                      alt=""
                      draggable={false}
                      className="h-5 w-5 object-contain"
                    />
                    <span className="text-center leading-tight">{opt.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
              onClick={() => {
                onDispatch({
                  type: 'UPDATE_ROUND',
                  roundNumber: selectedRound.roundNumber,
                  winner: draftWinner,
                  winType: draftWinType,
                  winnerSide: resolveCorrectedWinnerSide(hud, selectedRound, draftWinner)
                })
                onSelectRound(null)
              }}
            >
              Salvar Correção
            </button>
            <button type="button" className={BTN_SOFT} onClick={() => onSelectRound(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// League of Legends — Objetivos & Telemetria
// ---------------------------------------------------------------------------

const LOL_DRAGON_LABELS: Record<LolDragonType, string> = {
  infernal: 'Infernal',
  ocean: 'Oceano',
  mountain: 'Montanha',
  cloud: 'Nuvens',
  hextech: 'Hextec',
  chemtech: 'Quimtec',
  elder: 'Ancião'
}

const LOL_ASSETS = {
  tower: './assets/games/lol/tower.svg',
  herald: './assets/games/lol/herald.svg',
  voidgrubs: './assets/games/lol/voidgrubs.svg',
  baron: './assets/games/lol/baron.svg'
} as const

function dragonIcon(type: LolDragonType): string {
  return `./assets/games/lol/dragon-${type}.svg`
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function roundGold(value: number): number {
  return Math.max(0, Math.round(value * 10) / 10)
}

function LolExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const lol = readLolExtra(hud.extra)

  const renderTeamObjectives = (team: 'A' | 'B') => {
    const isA = team === 'A'
    const hudTeam = isA ? hud.teamA : hud.teamB
    const towers = isA ? lol.towersA : lol.towersB
    const gold = isA ? lol.goldA : lol.goldB
    const herald = isA ? lol.heraldA : lol.heraldB
    const grubs = isA ? lol.grubsA : lol.grubsB
    const dragons = isA ? lol.dragonsA : lol.dragonsB

    const towersKey = isA ? 'lolTowersA' : 'lolTowersB'
    const goldKey = isA ? 'lolGoldA' : 'lolGoldB'
    const heraldKey = isA ? 'lolHeraldA' : 'lolHeraldB'
    const grubsKey = isA ? 'lolGrubsA' : 'lolGrubsB'
    const dragonsKey = isA ? 'lolDragonsA' : 'lolDragonsB'

    return (
      <div key={team} className="gx-card min-w-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-semibold" style={{ color: hudTeam.color }}>
            Equipe {team} · {hudTeam.name}
          </p>
          <span className="gx-section-title">Objetivos</span>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {/* Torres */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
              <img src={LOL_ASSETS.tower} alt="" draggable={false} className="h-4 w-4 object-contain" />
              Torres
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={towers <= 0}
                onClick={() => onUpdateExtra({ [towersKey]: clamp(towers - 1, 0, 11) })}
              >
                −1
              </button>
              <span className="min-w-6 text-center text-xs font-bold tabular-nums">{towers}</span>
              <button
                type="button"
                className={BTN_SOFT}
                disabled={towers >= 11}
                onClick={() => onUpdateExtra({ [towersKey]: clamp(towers + 1, 0, 11) })}
              >
                +1
              </button>
            </div>
          </div>

          {/* Arauto */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
              <img src={LOL_ASSETS.herald} alt="" draggable={false} className="h-4 w-4 object-contain" />
              Arauto
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={herald <= 0}
                onClick={() => onUpdateExtra({ [heraldKey]: clamp(herald - 1, 0, 2) })}
              >
                −1
              </button>
              <span className="min-w-6 text-center text-xs font-bold tabular-nums">{herald}</span>
              <button
                type="button"
                className={BTN_SOFT}
                disabled={herald >= 2}
                onClick={() => onUpdateExtra({ [heraldKey]: clamp(herald + 1, 0, 2) })}
              >
                +1
              </button>
            </div>
          </div>

          {/* Vastilarvas */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
              <img src={LOL_ASSETS.voidgrubs} alt="" draggable={false} className="h-4 w-4 object-contain" />
              Vastilarvas
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={grubs <= 0}
                onClick={() => onUpdateExtra({ [grubsKey]: clamp(grubs - 1, 0, 6) })}
              >
                −1
              </button>
              <span className="min-w-6 text-center text-xs font-bold tabular-nums">{grubs}</span>
              <button
                type="button"
                className={BTN_SOFT}
                disabled={grubs >= 6}
                onClick={() => onUpdateExtra({ [grubsKey]: clamp(grubs + 1, 0, 6) })}
              >
                +1
              </button>
            </div>
          </div>

          {/* Ouro (k) */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="text-[11px] text-amber-300">
              Ouro: <strong className="tabular-nums">{gold.toFixed(1)}k</strong>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={gold <= 0}
                onClick={() => onUpdateExtra({ [goldKey]: roundGold(gold - 0.5) })}
              >
                −0.5
              </button>
              <button
                type="button"
                className={BTN_SOFT}
                onClick={() => onUpdateExtra({ [goldKey]: roundGold(gold + 0.5) })}
              >
                +0.5
              </button>
              <button
                type="button"
                className={BTN_SOFT}
                onClick={() => onUpdateExtra({ [goldKey]: roundGold(gold + 1) })}
              >
                +1
              </button>
            </div>
          </div>
        </div>

        {/* Fila de Dragões */}
        <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/50 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="gx-section-title">Dragões ({dragons.length}/8)</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={dragons.length === 0}
                onClick={() => onUpdateExtra({ [dragonsKey]: dragons.slice(0, -1) })}
              >
                Desfazer último
              </button>
              <button
                type="button"
                className={BTN_SOFT}
                disabled={dragons.length === 0}
                onClick={() => onUpdateExtra({ [dragonsKey]: [] })}
              >
                Limpar
              </button>
            </div>
          </div>

          <div className="flex min-h-6 flex-wrap items-center gap-1">
            {dragons.length === 0 ? (
              <span className="text-[11px] text-slate-500">Nenhum dragão registrado.</span>
            ) : (
              dragons.map((dragon, index) => (
                <span
                  key={`${dragon}-${index}`}
                  title={LOL_DRAGON_LABELS[dragon]}
                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-700 bg-slate-900"
                >
                  <img
                    src={dragonIcon(dragon)}
                    alt={LOL_DRAGON_LABELS[dragon]}
                    draggable={false}
                    className="h-4 w-4 object-contain"
                  />
                </span>
              ))
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {LOL_DRAGON_TYPES.map((dragon) => (
              <button
                key={dragon}
                type="button"
                disabled={dragons.length >= 8}
                title={`Adicionar dragão ${LOL_DRAGON_LABELS[dragon]}`}
                onClick={() => onUpdateExtra({ [dragonsKey]: [...dragons, dragon] })}
                className={cn(BTN_SOFT, 'gap-1 px-2 py-1 text-slate-200')}
              >
                <img
                  src={dragonIcon(dragon)}
                  alt=""
                  draggable={false}
                  className="h-4 w-4 shrink-0 object-contain"
                />
                <span>{LOL_DRAGON_LABELS[dragon]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <p className="gx-section-title">Objetivos &amp; Telemetria</p>
      <div className="grid gap-3 lg:grid-cols-2">
        {renderTeamObjectives('A')}
        {renderTeamObjectives('B')}
      </div>

      {/* Controle global de Barão */}
      <div className="gx-card flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-purple-200">
          <img src={LOL_ASSETS.baron} alt="" draggable={false} className="h-5 w-5 object-contain" />
          Buff de Barão
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={cn(BTN, lol.baronTeam === null && BTN_ACTIVE)}
            onClick={() => onUpdateExtra({ lolBaronTeam: null })}
          >
            Nenhum
          </button>
          <button
            type="button"
            className={cn(
              BTN,
              lol.baronTeam === 'A' &&
                'border-purple-400/70 bg-purple-500/20 text-purple-100 hover:text-white'
            )}
            onClick={() => onUpdateExtra({ lolBaronTeam: 'A' })}
          >
            <img src={LOL_ASSETS.baron} alt="" draggable={false} className="h-4 w-4 object-contain" />
            Barão Equipe A
          </button>
          <button
            type="button"
            className={cn(
              BTN,
              lol.baronTeam === 'B' &&
                'border-purple-400/70 bg-purple-500/20 text-purple-100 hover:text-white'
            )}
            onClick={() => onUpdateExtra({ lolBaronTeam: 'B' })}
          >
            <img src={LOL_ASSETS.baron} alt="" draggable={false} className="h-4 w-4 object-contain" />
            Barão Equipe B
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Rocket League — Banner GOL!
// ---------------------------------------------------------------------------

function RocketLeagueExtraControls({
  hud,
  onDispatch,
  onUpdateExtra
}: {
  hud: HudState
  onDispatch: (action: HudAction) => void
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const triggerGoalWithScore = (team: 'A' | 'B') => {
    onDispatch({ type: 'ADJUST_SCORE', team, delta: 1 })
  }

  const triggerBannerOnly = (team: 'A' | 'B') => {
    onUpdateExtra({ rlGoalBannerTeam: team, rlGoalBannerAt: Date.now() })
  }

  return (
    <div className="gx-card space-y-3">
      <div className="flex items-center gap-2">
        <img
          src="./assets/games/rocket-league/goal.svg"
          alt=""
          draggable={false}
          className="h-5 w-5 object-contain"
        />
        <p className="gx-section-title">Banner GOL!</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          className={BTN}
          style={{ borderColor: `color-mix(in srgb, ${hud.teamA.color} 45%, transparent)` }}
          onClick={() => triggerGoalWithScore('A')}
        >
          Gol Equipe A (+1 e Banner)
        </button>
        <button
          type="button"
          className={BTN}
          style={{ borderColor: `color-mix(in srgb, ${hud.teamB.color} 45%, transparent)` }}
          onClick={() => triggerGoalWithScore('B')}
        >
          Gol Equipe B (+1 e Banner)
        </button>
        <button type="button" className={BTN_SOFT} onClick={() => triggerBannerOnly('A')}>
          Apenas Banner GOL! (A)
        </button>
        <button type="button" className={BTN_SOFT} onClick={() => triggerBannerOnly('B')}>
          Apenas Banner GOL! (B)
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// EA FC — Período, Pênaltis e Cartões
// ---------------------------------------------------------------------------

const EAFC_PERIOD_LABELS: Record<EaFcPeriod, string> = {
  '1T': '1º Tempo',
  INT: 'Intervalo',
  '2T': '2º Tempo',
  PRO: 'Prorrogação',
  PEN: 'Pênaltis'
}

function EaFcExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const eafc = readEaFcExtra(hud.extra)

  const renderTeamCards = (team: 'A' | 'B') => {
    const isA = team === 'A'
    const hudTeam = isA ? hud.teamA : hud.teamB
    const penalties = isA ? eafc.penaltiesA : eafc.penaltiesB
    const yellow = isA ? eafc.yellowA : eafc.yellowB
    const red = isA ? eafc.redA : eafc.redB

    const penKey = isA ? 'eafcPenaltiesA' : 'eafcPenaltiesB'
    const yellowKey = isA ? 'eafcYellowA' : 'eafcYellowB'
    const redKey = isA ? 'eafcRedA' : 'eafcRedB'

    return (
      <div key={team} className="gx-card space-y-2.5">
        <p className="truncate text-xs font-semibold" style={{ color: hudTeam.color }}>
          Equipe {team} · {hudTeam.name}
        </p>

        <div className="grid gap-2 sm:grid-cols-3">
          {/* Pênaltis */}
          <div className="flex flex-col items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/50 px-2 py-2">
            <span className="text-[11px] text-slate-300">Pênaltis</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={penalties <= 0}
                onClick={() => onUpdateExtra({ [penKey]: Math.max(0, penalties - 1) })}
              >
                −1
              </button>
              <span className="min-w-5 text-center text-xs font-bold tabular-nums">{penalties}</span>
              <button
                type="button"
                className={BTN_SOFT}
                onClick={() => onUpdateExtra({ [penKey]: penalties + 1 })}
              >
                +1
              </button>
            </div>
          </div>

          {/* Cartões Amarelos */}
          <div className="flex flex-col items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/50 px-2 py-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-amber-200">
              <img
                src="./assets/games/eafc/card-yellow.svg"
                alt=""
                draggable={false}
                className="h-3.5 w-3.5 object-contain"
              />
              Amarelos
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={yellow <= 0}
                onClick={() => onUpdateExtra({ [yellowKey]: Math.max(0, yellow - 1) })}
              >
                −1
              </button>
              <span className="min-w-5 text-center text-xs font-bold tabular-nums">{yellow}</span>
              <button
                type="button"
                className={BTN_SOFT}
                onClick={() => onUpdateExtra({ [yellowKey]: yellow + 1 })}
              >
                +1
              </button>
            </div>
          </div>

          {/* Cartões Vermelhos */}
          <div className="flex flex-col items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/50 px-2 py-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-rose-200">
              <img
                src="./assets/games/eafc/card-red.svg"
                alt=""
                draggable={false}
                className="h-3.5 w-3.5 object-contain"
              />
              Vermelhos
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={red <= 0}
                onClick={() => onUpdateExtra({ [redKey]: Math.max(0, red - 1) })}
              >
                −1
              </button>
              <span className="min-w-5 text-center text-xs font-bold tabular-nums">{red}</span>
              <button
                type="button"
                className={BTN_SOFT}
                onClick={() => onUpdateExtra({ [redKey]: red + 1 })}
              >
                +1
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="gx-card space-y-2">
        <p className="gx-section-title">Período da Partida</p>
        <div className="flex flex-wrap gap-2">
          {EAFC_PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              title={EAFC_PERIOD_LABELS[period]}
              onClick={() => onUpdateExtra({ eafcPeriod: period })}
              className={cn(BTN, eafc.period === period && BTN_ACTIVE)}
            >
              {period}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {renderTeamCards('A')}
        {renderTeamCards('B')}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fighting — Chave, Rounds e Finalização
// ---------------------------------------------------------------------------

function FightingExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const fighting = readFightingExtra(hud.extra)
  const isFinishActive = (finish: 'KO' | 'PERFECT', winner: 'A' | 'B') =>
    fighting.lastFinish === finish && fighting.lastWinner === winner

  return (
    <div className="space-y-3">
      <div className="gx-card space-y-2">
        <p className="gx-section-title">Chaveamento</p>
        <div className="flex flex-wrap gap-2">
          {FIGHTING_BRACKETS.map((bracket) => (
            <button
              key={bracket}
              type="button"
              onClick={() => onUpdateExtra({ fightingBracket: bracket })}
              className={cn(BTN, fighting.bracket === bracket && BTN_ACTIVE)}
            >
              {bracket}
            </button>
          ))}
        </div>
      </div>

      <div className="gx-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 gx-section-title">
            <img
              src="./assets/games/fighting/round-win.svg"
              alt=""
              draggable={false}
              className="h-3.5 w-3.5 object-contain"
            />
            Rounds do Game Atual
          </span>
          <button
            type="button"
            className={BTN_SOFT}
            onClick={() => onUpdateExtra({ fightingRoundsA: 0, fightingRoundsB: 0 })}
          >
            Zerar rounds
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              { team: 'A', label: `P1 · ${hud.teamA.name}`, value: fighting.roundsA, key: 'fightingRoundsA' },
              { team: 'B', label: `P2 · ${hud.teamB.name}`, value: fighting.roundsB, key: 'fightingRoundsB' }
            ] as const
          ).map((player) => (
            <div
              key={player.team}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2"
            >
              <span className="truncate text-xs font-medium text-slate-200">{player.label}</span>
              <div className="flex items-center gap-1">
                {[0, 1, 2, 3].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => onUpdateExtra({ [player.key]: count })}
                    className={cn(
                      BTN_SOFT,
                      'min-w-7 px-2 py-1 tabular-nums',
                      player.value === count && BTN_ACTIVE
                    )}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="gx-card space-y-2">
        <p className="gx-section-title">Selo de Finalização</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={cn(BTN, isFinishActive('KO', 'A') && BTN_ACTIVE)}
            onClick={() => onUpdateExtra({ fightingLastFinish: 'KO', fightingLastWinner: 'A' })}
          >
            <img src="./assets/games/fighting/ko.svg" alt="" draggable={false} className="h-4 w-4 object-contain" />
            K.O. P1
          </button>
          <button
            type="button"
            className={cn(BTN, isFinishActive('PERFECT', 'A') && BTN_ACTIVE)}
            onClick={() => onUpdateExtra({ fightingLastFinish: 'PERFECT', fightingLastWinner: 'A' })}
          >
            <img
              src="./assets/games/fighting/perfect.svg"
              alt=""
              draggable={false}
              className="h-4 w-4 object-contain"
            />
            PERFECT P1
          </button>
          <button
            type="button"
            className={cn(BTN, isFinishActive('KO', 'B') && BTN_ACTIVE)}
            onClick={() => onUpdateExtra({ fightingLastFinish: 'KO', fightingLastWinner: 'B' })}
          >
            <img src="./assets/games/fighting/ko.svg" alt="" draggable={false} className="h-4 w-4 object-contain" />
            K.O. P2
          </button>
          <button
            type="button"
            className={cn(BTN, isFinishActive('PERFECT', 'B') && BTN_ACTIVE)}
            onClick={() => onUpdateExtra({ fightingLastFinish: 'PERFECT', fightingLastWinner: 'B' })}
          >
            <img
              src="./assets/games/fighting/perfect.svg"
              alt=""
              draggable={false}
              className="h-4 w-4 object-contain"
            />
            PERFECT P2
          </button>
          <button
            type="button"
            className={BTN_SOFT}
            disabled={fighting.lastFinish === null && fighting.lastWinner === null}
            onClick={() => onUpdateExtra({ fightingLastFinish: null, fightingLastWinner: null })}
          >
            Limpar selo
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Generic — Modalidade, Ícone, Unidade e Contador
// ---------------------------------------------------------------------------

interface GenericPresetMode {
  label: string
  icon: GenericIconId
  unit: string
  counterLabel: string
}

const GENERIC_MODES: ReadonlyArray<GenericPresetMode> = [
  { label: 'Torneio', icon: 'trophy', unit: 'PONTOS', counterLabel: 'RODADA' },
  { label: 'Kart / Voltas', icon: 'kart-flag', unit: 'VOLTAS', counterLabel: 'VOLTA' },
  { label: 'VR', icon: 'vr-headset', unit: 'PONTOS', counterLabel: 'FASE' },
  { label: 'Console', icon: 'gamepad', unit: 'PONTOS', counterLabel: 'PARTIDA' },
  { label: 'PC', icon: 'pc-station', unit: 'PONTOS', counterLabel: 'ROUND' }
]

const GENERIC_ICON_LABELS: Record<GenericIconId, string> = {
  trophy: 'Troféu',
  'kart-flag': 'Kart',
  'vr-headset': 'VR',
  gamepad: 'Console',
  'pc-station': 'PC'
}

const GENERIC_ICON_IDS = Object.keys(GENERIC_ICON_PATHS) as GenericIconId[]

function GenericExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const generic = readGenericExtra(hud.extra)

  return (
    <div className="gx-card space-y-3">
      <div className="space-y-2">
        <p className="gx-section-title">Atalhos rápidos de modalidade</p>
        <div className="flex flex-wrap gap-2">
          {GENERIC_MODES.map((mode) => {
            const active =
              generic.icon === mode.icon &&
              generic.unit === mode.unit &&
              generic.counterLabel === mode.counterLabel
            return (
              <button
                key={mode.label}
                type="button"
                className={cn(BTN, active && BTN_ACTIVE)}
                onClick={() =>
                  onUpdateExtra({
                    genericIcon: mode.icon,
                    genericUnit: mode.unit,
                    genericCounterLabel: mode.counterLabel
                  })
                }
              >
                <img
                  src={GENERIC_ICON_PATHS[mode.icon]}
                  alt=""
                  draggable={false}
                  className="h-4 w-4 object-contain"
                />
                {mode.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-800 pt-3">
        <p className="gx-section-title">Ícone do placar</p>
        <div className="flex flex-wrap gap-2">
          {GENERIC_ICON_IDS.map((iconId) => (
            <button
              key={iconId}
              type="button"
              onClick={() => onUpdateExtra({ genericIcon: iconId })}
              className={cn(BTN_SOFT, 'gap-1.5 text-slate-200', generic.icon === iconId && BTN_ACTIVE)}
            >
              <img
                src={GENERIC_ICON_PATHS[iconId]}
                alt=""
                draggable={false}
                className="h-4 w-4 object-contain"
              />
              {GENERIC_ICON_LABELS[iconId]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 border-t border-slate-800 pt-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
        <label className="space-y-1">
          <span className="gx-section-title">Unidade</span>
          <input
            className={INPUT}
            maxLength={16}
            value={generic.unit}
            onChange={(event) => onUpdateExtra({ genericUnit: event.target.value })}
          />
        </label>

        <label className="space-y-1">
          <span className="gx-section-title">Rótulo do contador</span>
          <input
            className={INPUT}
            maxLength={16}
            value={generic.counterLabel}
            onChange={(event) => onUpdateExtra({ genericCounterLabel: event.target.value })}
          />
        </label>

        <div className="space-y-1">
          <span className="gx-section-title">Valor do contador</span>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-1">
            <button
              type="button"
              className={BTN_SOFT}
              disabled={generic.counterValue <= 0}
              onClick={() =>
                onUpdateExtra({ genericCounterValue: Math.max(0, generic.counterValue - 1) })
              }
            >
              −1
            </button>
            <span className="min-w-6 text-center text-xs font-bold tabular-nums">
              {generic.counterValue}
            </span>
            <button
              type="button"
              className={BTN_SOFT}
              onClick={() => onUpdateExtra({ genericCounterValue: generic.counterValue + 1 })}
            >
              +1
            </button>
          </div>
        </div>

        <label className="flex h-[34px] cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 text-xs text-slate-200">
          <input
            type="checkbox"
            className="accent-emerald-500"
            checked={generic.showClock}
            onChange={(event) => onUpdateExtra({ genericShowClock: event.target.checked })}
          />
          Exibir cronômetro
        </label>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

export default function GameExtraControls({
  hud,
  selectedRoundNumber,
  onSelectRound,
  onDispatch,
  onUpdateExtra
}: GameExtraControlsProps) {
  switch (hud.templateId) {
    case 'valorant':
    case 'cs2':
    case 'r6':
      return (
        <RoundCorrectionControls
          templateId={hud.templateId}
          hud={hud}
          selectedRoundNumber={selectedRoundNumber}
          onSelectRound={onSelectRound}
          onDispatch={onDispatch}
        />
      )
    case 'lol':
      return <LolExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
    case 'rocket-league':
      return (
        <RocketLeagueExtraControls
          hud={hud}
          onDispatch={onDispatch}
          onUpdateExtra={onUpdateExtra}
        />
      )
    case 'eafc':
      return <EaFcExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
    case 'fighting':
      return <FightingExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
    case 'generic':
    default:
      return <GenericExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
  }
}
