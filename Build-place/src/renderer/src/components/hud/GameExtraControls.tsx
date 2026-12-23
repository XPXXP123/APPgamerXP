import { useEffect, useState } from 'react'
import type { HudAction, HudState, RoundHistoryEntry } from '@shared/types'
import {
  BRAWLHALLA_BRACKETS,
  DEFAULT_FORTNITE_PLAYERS_A,
  DEFAULT_FORTNITE_PLAYERS_B,
  EAFC_PERIODS,
  FIGHTING_BRACKETS,
  GENERIC_ICON_PATHS,
  LOL_DRAGON_TYPES,
  MR_MODES,
  OW2_MODES,
  readBrawlhallaExtra,
  readEaFcExtra,
  readFightingExtra,
  readFortniteExtra,
  readGenericExtra,
  readLolExtra,
  readMarvelRivalsExtra,
  readOw2Extra,
  type BrawlhallaMode,
  type EaFcPeriod,
  type FortnitePlayer,
  type FortniteSquadMode,
  type GenericIconId,
  type LolDragonType,
  type MarvelRivalsMode,
  type Ow2Mode
} from '@shared/hudPresets'
import { HUD_FONT_PRESETS, readHudTypographyExtra } from '@shared/hudFonts'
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

interface EditableNumberStepperProps {
  value: number
  min?: number
  max?: number
  step?: number
  inputStep?: number | 'any'
  onChange: (next: number) => void
  disabled?: boolean
  ariaLabel?: string
  inputWidthClass?: string
  suffix?: string
  decLabel?: string
  incLabel?: string
  extraButtons?: ReadonlyArray<{ label: string; delta: number }>
}

function EditableNumberStepper({
  value,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  step = 1,
  inputStep,
  onChange,
  disabled = false,
  ariaLabel,
  inputWidthClass = 'w-12',
  suffix,
  decLabel = '−',
  incLabel = '+',
  extraButtons
}: EditableNumberStepperProps) {
  const isDecimal = step < 1
  const normalize = (raw: number): number => {
    const safe = Number.isFinite(raw) ? raw : min
    const clamped = clamp(safe, min, max)
    return isDecimal ? Math.round(clamped * 10) / 10 : Math.round(clamped)
  }

  const safeValue = normalize(value)
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState(() => String(safeValue))

  const displayed = focused ? draft : String(safeValue)

  const commitDraft = () => {
    setFocused(false)
    const trimmed = draft.trim()
    if (trimmed === '') {
      setDraft(String(safeValue))
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed)) {
      setDraft(String(safeValue))
      return
    }
    const next = normalize(parsed)
    setDraft(String(next))
    if (next !== safeValue) {
      onChange(next)
    }
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-1">
      <button
        type="button"
        className={cn(BTN_SOFT, 'px-2 py-1')}
        disabled={disabled || safeValue <= min}
        onClick={() => onChange(normalize(safeValue - step))}
      >
        {decLabel}
      </button>
      <div className="inline-flex items-center gap-0.5">
        <input
          type="number"
          min={min}
          max={max}
          step={inputStep ?? (isDecimal ? 'any' : step)}
          aria-label={ariaLabel}
          disabled={disabled}
          value={displayed}
          onFocus={(event) => {
            setFocused(true)
            setDraft(String(safeValue))
            event.currentTarget.select()
          }}
          onChange={(event) => {
            const raw = event.target.value
            setDraft(raw)
            if (raw.trim() === '') return
            const parsed = Number(raw)
            if (!Number.isFinite(parsed)) return
            if (parsed >= min) {
              onChange(normalize(parsed))
            }
          }}
          onBlur={commitDraft}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur()
            }
          }}
          className={cn(
            'rounded-md border border-slate-700 bg-slate-950/80 px-1.5 py-1 text-center text-xs font-bold tabular-nums text-slate-100 outline-none transition focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/30 disabled:opacity-50',
            inputWidthClass
          )}
        />
        {suffix && <span className="text-[11px] font-semibold text-slate-400">{suffix}</span>}
      </div>
      <button
        type="button"
        className={cn(BTN_SOFT, 'px-2 py-1')}
        disabled={disabled || safeValue >= max}
        onClick={() => onChange(normalize(safeValue + step))}
      >
        {incLabel}
      </button>
      {extraButtons?.map((btn) => (
        <button
          key={btn.label}
          type="button"
          className={cn(BTN_SOFT, 'px-2 py-1')}
          disabled={
            disabled || (btn.delta < 0 && safeValue <= min) || (btn.delta > 0 && safeValue >= max)
          }
          onClick={() => onChange(normalize(safeValue + btn.delta))}
        >
          {btn.label}
        </button>
      ))}
    </div>
  )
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
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
              <img src={LOL_ASSETS.tower} alt="" draggable={false} className="h-4 w-4 object-contain" />
              Torres
            </span>
            <EditableNumberStepper
              value={towers}
              min={0}
              max={11}
              step={1}
              decLabel="−1"
              incLabel="+1"
              inputWidthClass="w-12"
              ariaLabel={`Torres Equipe ${team}`}
              onChange={(next) => onUpdateExtra({ [towersKey]: next })}
            />
          </div>

          {/* Arauto */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
              <img src={LOL_ASSETS.herald} alt="" draggable={false} className="h-4 w-4 object-contain" />
              Arauto
            </span>
            <EditableNumberStepper
              value={herald}
              min={0}
              max={2}
              step={1}
              decLabel="−1"
              incLabel="+1"
              inputWidthClass="w-12"
              ariaLabel={`Arauto Equipe ${team}`}
              onChange={(next) => onUpdateExtra({ [heraldKey]: next })}
            />
          </div>

          {/* Vastilarvas */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
              <img src={LOL_ASSETS.voidgrubs} alt="" draggable={false} className="h-4 w-4 object-contain" />
              Vastilarvas
            </span>
            <EditableNumberStepper
              value={grubs}
              min={0}
              max={6}
              step={1}
              decLabel="−1"
              incLabel="+1"
              inputWidthClass="w-12"
              ariaLabel={`Vastilarvas Equipe ${team}`}
              onChange={(next) => onUpdateExtra({ [grubsKey]: next })}
            />
          </div>

          {/* Ouro (k) */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="text-[11px] text-amber-300">Ouro</span>
            <EditableNumberStepper
              value={gold}
              min={0}
              max={999}
              step={0.5}
              inputStep={0.1}
              decLabel="−0.5"
              incLabel="+0.5"
              suffix="k"
              inputWidthClass="w-16"
              ariaLabel={`Ouro (k) Equipe ${team}`}
              extraButtons={[{ label: '+1', delta: 1 }]}
              onChange={(next) => onUpdateExtra({ [goldKey]: roundGold(next) })}
            />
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
            <EditableNumberStepper
              value={penalties}
              min={0}
              max={99}
              decLabel="−1"
              incLabel="+1"
              inputWidthClass="w-12"
              ariaLabel={`Pênaltis Equipe ${team}`}
              onChange={(next) => onUpdateExtra({ [penKey]: next })}
            />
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
            <EditableNumberStepper
              value={yellow}
              min={0}
              max={20}
              decLabel="−1"
              incLabel="+1"
              inputWidthClass="w-12"
              ariaLabel={`Cartões amarelos Equipe ${team}`}
              onChange={(next) => onUpdateExtra({ [yellowKey]: next })}
            />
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
            <EditableNumberStepper
              value={red}
              min={0}
              max={11}
              decLabel="−1"
              incLabel="+1"
              inputWidthClass="w-12"
              ariaLabel={`Cartões vermelhos Equipe ${team}`}
              onChange={(next) => onUpdateExtra({ [redKey]: next })}
            />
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
              <div className="flex flex-wrap items-center gap-2">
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
                <EditableNumberStepper
                  value={player.value}
                  min={0}
                  max={20}
                  inputWidthClass="w-12"
                  ariaLabel={`Rounds ${player.label}`}
                  onChange={(next) => onUpdateExtra({ [player.key]: next })}
                />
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
// Overwatch 2 (OWCS) — Modo, progresso e checkpoints
// ---------------------------------------------------------------------------

const OW2_MODE_ICONS: Record<Ow2Mode, string> = {
  CONTROL: './assets/games/ow2/control.svg',
  ESCORT: './assets/games/ow2/payload.svg',
  HYBRID: './assets/games/ow2/payload.svg',
  PUSH: './assets/games/ow2/push.svg',
  FLASHPOINT: './assets/games/ow2/control.svg',
  CLASH: './assets/games/ow2/control.svg'
}

function Ow2ExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const ow2 = readOw2Extra(hud.extra)

  return (
    <div className="space-y-3">
      <div className="gx-card space-y-2">
        <p className="gx-section-title">Modo de Jogo (OWCS)</p>
        <div className="flex flex-wrap gap-2">
          {OW2_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onUpdateExtra({ ow2Mode: mode })}
              className={cn(BTN, ow2.mode === mode && BTN_ACTIVE)}
            >
              <img
                src={OW2_MODE_ICONS[mode]}
                alt=""
                draggable={false}
                className="h-4 w-4 object-contain"
              />
              {mode}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {(['A', 'B'] as const).map((team) => {
          const isA = team === 'A'
          const hudTeam = isA ? hud.teamA : hud.teamB
          const progress = isA ? ow2.progressA : ow2.progressB
          const checkpoints = isA ? ow2.checkpointsA : ow2.checkpointsB
          const progressKey = isA ? 'ow2ProgressA' : 'ow2ProgressB'
          const checkpointsKey = isA ? 'ow2CheckpointsA' : 'ow2CheckpointsB'

          return (
            <div key={team} className="gx-card space-y-3">
              <p className="truncate text-xs font-semibold" style={{ color: hudTeam.color }}>
                Equipe {team} · {hudTeam.name}
              </p>

              <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                <label className="space-y-1">
                  <span className="gx-section-title">Progresso</span>
                  <input
                    className={INPUT}
                    maxLength={24}
                    placeholder="Ex: 72.4m ou 99%"
                    value={progress}
                    onChange={(event) => onUpdateExtra({ [progressKey]: event.target.value })}
                  />
                </label>

                <div className="space-y-1">
                  <span className="gx-section-title">Checkpoints</span>
                  <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-1">
                    <EditableNumberStepper
                      value={checkpoints}
                      min={0}
                      max={6}
                      inputWidthClass="w-14"
                      ariaLabel={`Checkpoints Equipe ${team}`}
                      onChange={(next) => onUpdateExtra({ [checkpointsKey]: next })}
                    />
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Marvel Rivals (MRC) — Modo, progresso, checkpoints e hero bans
// ---------------------------------------------------------------------------

const MR_MODE_ICONS: Record<MarvelRivalsMode, string> = {
  CONVOY: './assets/games/marvel-rivals/convoy.svg',
  DOMINATION: './assets/games/marvel-rivals/domination.svg',
  CONVERGENCE: './assets/games/marvel-rivals/convoy.svg'
}

function MarvelRivalsExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const mr = readMarvelRivalsExtra(hud.extra)
  const [banDraftA, setBanDraftA] = useState('')
  const [banDraftB, setBanDraftB] = useState('')

  const addBans = (team: 'A' | 'B') => {
    const isA = team === 'A'
    const current = isA ? mr.bansA : mr.bansB
    const draft = isA ? banDraftA : banDraftB
    const key = isA ? 'mrBansA' : 'mrBansB'
    const setDraft = isA ? setBanDraftA : setBanDraftB

    const parsed = draft
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)

    if (parsed.length === 0 || current.length >= 4) return
    const next = [...current, ...parsed].slice(0, 4)
    onUpdateExtra({ [key]: next })
    setDraft('')
  }

  return (
    <div className="space-y-3">
      <div className="gx-card space-y-2">
        <p className="gx-section-title">Modo de Jogo (MRC)</p>
        <div className="flex flex-wrap gap-2">
          {MR_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onUpdateExtra({ mrMode: mode })}
              className={cn(BTN, mr.mode === mode && BTN_ACTIVE)}
            >
              <img
                src={MR_MODE_ICONS[mode]}
                alt=""
                draggable={false}
                className="h-4 w-4 object-contain"
              />
              {mode}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {(['A', 'B'] as const).map((team) => {
          const isA = team === 'A'
          const hudTeam = isA ? hud.teamA : hud.teamB
          const progress = isA ? mr.progressA : mr.progressB
          const checkpoints = isA ? mr.checkpointsA : mr.checkpointsB
          const bans = isA ? mr.bansA : mr.bansB
          const draft = isA ? banDraftA : banDraftB
          const setDraft = isA ? setBanDraftA : setBanDraftB
          const progressKey = isA ? 'mrProgressA' : 'mrProgressB'
          const checkpointsKey = isA ? 'mrCheckpointsA' : 'mrCheckpointsB'
          const bansKey = isA ? 'mrBansA' : 'mrBansB'

          return (
            <div key={team} className="gx-card space-y-3">
              <p className="truncate text-xs font-semibold" style={{ color: hudTeam.color }}>
                Equipe {team} · {hudTeam.name}
              </p>

              <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                <label className="space-y-1">
                  <span className="gx-section-title">Progresso</span>
                  <input
                    className={INPUT}
                    maxLength={24}
                    placeholder="Ex: 64% ou 82.5m"
                    value={progress}
                    onChange={(event) => onUpdateExtra({ [progressKey]: event.target.value })}
                  />
                </label>

                <div className="space-y-1">
                  <span className="gx-section-title">Checkpoints</span>
                  <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-1">
                    <EditableNumberStepper
                      value={checkpoints}
                      min={0}
                      max={6}
                      inputWidthClass="w-14"
                      ariaLabel={`Checkpoints Equipe ${team}`}
                      onChange={(next) => onUpdateExtra({ [checkpointsKey]: next })}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 gx-section-title">
                    <img
                      src="./assets/games/marvel-rivals/ban.svg"
                      alt=""
                      draggable={false}
                      className="h-3.5 w-3.5 object-contain"
                    />
                    Hero Bans ({bans.length}/4)
                  </span>
                  <button
                    type="button"
                    className={BTN_SOFT}
                    disabled={bans.length === 0}
                    onClick={() => onUpdateExtra({ [bansKey]: [] })}
                  >
                    Limpar
                  </button>
                </div>

                {bans.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {bans.map((hero, index) => (
                      <span
                        key={`${hero}-${index}`}
                        className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-200"
                      >
                        <img
                          src="./assets/games/marvel-rivals/ban.svg"
                          alt=""
                          draggable={false}
                          className="h-3 w-3 shrink-0 object-contain"
                        />
                        <span>{hero}</span>
                        <button
                          type="button"
                          title={`Remover ${hero}`}
                          className="ml-0.5 rounded-full px-1 text-rose-300 transition hover:bg-rose-500/20 hover:text-white"
                          onClick={() =>
                            onUpdateExtra({
                              [bansKey]: bans.filter((_, idx) => idx !== index)
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">Nenhum herói banido.</p>
                )}

                <div className="flex gap-2">
                  <input
                    className={INPUT}
                    maxLength={80}
                    disabled={bans.length >= 4}
                    placeholder={
                      bans.length >= 4
                        ? 'Limite de 4 bans atingido'
                        : 'Ex: Luna Snow, Hela (vírgula para vários)'
                    }
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        addBans(team)
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={BTN}
                    disabled={bans.length >= 4 || draft.trim().length === 0}
                    onClick={() => addBans(team)}
                  >
                    Adicionar
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fortnite (FNCS) — 1 ou 2 esquadrões com kills & assistências por jogador
// ---------------------------------------------------------------------------

const FORTNITE_SQUAD_SIZES: ReadonlyArray<{ size: 1 | 2 | 3 | 4; label: string }> = [
  { size: 1, label: 'Solo (1)' },
  { size: 2, label: 'Duo (2)' },
  { size: 3, label: 'Trio (3)' },
  { size: 4, label: 'Squad (4)' }
]

function buildClonedFortnitePlayers(
  extra: Record<string, unknown> | null | undefined,
  key: 'fnPlayersA' | 'fnPlayersB',
  defaults: ReadonlyArray<FortnitePlayer>,
  targetSize: number
): FortnitePlayer[] {
  const raw =
    extra && typeof extra === 'object' && !Array.isArray(extra) && Array.isArray(extra[key])
      ? (extra[key] as unknown[])
      : []
  const count = Math.max(targetSize, Math.min(4, raw.length))
  const next: FortnitePlayer[] = []
  for (let i = 0; i < count; i++) {
    const entry = raw[i]
    const def = defaults[i] ?? { name: `Player ${i + 1}`, kills: 0, assists: 0, alive: true }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>
      next.push({
        name: typeof rec.name === 'string' ? rec.name : def.name,
        kills:
          typeof rec.kills === 'number' && Number.isFinite(rec.kills)
            ? Math.max(0, Math.floor(rec.kills))
            : 0,
        assists:
          typeof rec.assists === 'number' && Number.isFinite(rec.assists)
            ? Math.max(0, Math.floor(rec.assists))
            : 0,
        alive: typeof rec.alive === 'boolean' ? rec.alive : true
      })
    } else {
      next.push({ ...def })
    }
  }
  return next
}

function readRawFortnitePlayerName(
  extra: Record<string, unknown> | null | undefined,
  key: 'fnPlayersA' | 'fnPlayersB',
  index: number,
  fallbackName: string
): string {
  if (extra && typeof extra === 'object' && !Array.isArray(extra) && Array.isArray(extra[key])) {
    const entry = (extra[key] as unknown[])[index]
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>
      if (typeof rec.name === 'string') return rec.name
    }
  }
  return fallbackName
}

function FortniteExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const fn = readFortniteExtra(hud.extra)

  const handleModeChange = (mode: FortniteSquadMode) => {
    onUpdateExtra({ fnSquadMode: mode })
  }

  const handleSquadSizeChange = (size: 1 | 2 | 3 | 4) => {
    onUpdateExtra({
      fnSquadSize: size,
      fnPlayersA: buildClonedFortnitePlayers(hud.extra, 'fnPlayersA', DEFAULT_FORTNITE_PLAYERS_A, size),
      fnPlayersB: buildClonedFortnitePlayers(hud.extra, 'fnPlayersB', DEFAULT_FORTNITE_PLAYERS_B, size)
    })
  }

  const updatePlayer = (
    team: 'A' | 'B',
    index: number,
    patch: Partial<FortnitePlayer>
  ) => {
    const key = team === 'A' ? 'fnPlayersA' : 'fnPlayersB'
    const defaults = team === 'A' ? DEFAULT_FORTNITE_PLAYERS_A : DEFAULT_FORTNITE_PLAYERS_B
    const cloned = buildClonedFortnitePlayers(hud.extra, key, defaults, fn.squadSize)
    cloned[index] = { ...cloned[index], ...patch }
    onUpdateExtra({ [key]: cloned })
  }

  const renderSquadCard = (team: 'A' | 'B') => {
    const isA = team === 'A'
    const hudTeam = isA ? hud.teamA : hud.teamB
    const players = isA ? fn.playersA : fn.playersB
    const playersKey = isA ? 'fnPlayersA' : 'fnPlayersB'
    const defaults = isA ? DEFAULT_FORTNITE_PLAYERS_A : DEFAULT_FORTNITE_PLAYERS_B
    const placement = isA ? fn.placementA : fn.placementB
    const points = isA ? fn.pointsA : fn.pointsB
    const placementKey = isA ? 'fnPlacementA' : 'fnPlacementB'
    const pointsKey = isA ? 'fnPointsA' : 'fnPointsB'

    const totalKills = players.reduce((acc, p) => acc + p.kills, 0)
    const totalAssists = players.reduce((acc, p) => acc + p.assists, 0)
    const aliveCount = players.filter((p) => p.alive).length

    return (
      <div key={team} className="gx-card min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="truncate text-xs font-semibold" style={{ color: hudTeam.color }}>
            Squad {team} · {hudTeam.name}
          </p>
          <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900/70 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-300">
            Vivos: {aliveCount}/{players.length}
          </span>
        </div>

        {/* KPIs do esquadrão */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-center">
            <p className="inline-flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
              <img src="./assets/games/fortnite/elim.svg" alt="" draggable={false} className="h-3 w-3 object-contain" />
              Elims
            </p>
            <p className="text-sm font-bold tabular-nums text-slate-100">{totalKills}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-center">
            <p className="inline-flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
              <img src="./assets/games/fortnite/assist.svg" alt="" draggable={false} className="h-3 w-3 object-contain" />
              Assistências
            </p>
            <p className="text-sm font-bold tabular-nums text-slate-100">{totalAssists}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-center">
            <p className="text-[10px] uppercase tracking-wider text-sky-300">K+A</p>
            <p className="text-sm font-bold tabular-nums text-sky-200">{totalKills + totalAssists}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-center">
            <p className="text-[10px] uppercase tracking-wider text-emerald-300">Vivos</p>
            <p className="text-sm font-bold tabular-nums text-emerald-200">
              {aliveCount}/{players.length}
            </p>
          </div>
        </div>

        {/* Colocação & Pontos */}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <div className="leading-tight">
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-200">
                <img src="./assets/games/fortnite/crown.svg" alt="" draggable={false} className="h-3.5 w-3.5 object-contain" />
                Colocação (#)
              </span>
              <span className="block text-[10px] text-slate-500">0 = —</span>
            </div>
            <EditableNumberStepper
              value={placement}
              min={0}
              max={100}
              inputWidthClass="w-14"
              ariaLabel={`Colocação Squad ${team}`}
              onChange={(next) => onUpdateExtra({ [placementKey]: next })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="text-[11px] text-slate-300">Pontos</span>
            <EditableNumberStepper
              value={points}
              min={0}
              max={9999}
              inputWidthClass="w-16"
              ariaLabel={`Pontos Squad ${team}`}
              onChange={(next) => onUpdateExtra({ [pointsKey]: next })}
            />
          </div>
        </div>

        {/* Jogadores */}
        <div className="space-y-2">
          {players.map((player, index) => {
            const rawName = readRawFortnitePlayerName(
              hud.extra,
              playersKey,
              index,
              defaults[index]?.name ?? `Player ${index + 1}`
            )
            return (
              <div
                key={index}
                className={cn(
                  'space-y-2 rounded-lg border p-2.5 transition',
                  player.alive
                    ? 'border-slate-800 bg-slate-950/60'
                    : 'border-rose-900/50 bg-rose-950/20'
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold tabular-nums text-slate-500">
                    #{index + 1}
                  </span>
                  <input
                    className={cn(INPUT, 'min-w-[120px] flex-1')}
                    maxLength={24}
                    placeholder={defaults[index]?.name ?? `Player ${index + 1}`}
                    value={rawName}
                    onChange={(event) => updatePlayer(team, index, { name: event.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => updatePlayer(team, index, { alive: !player.alive })}
                    className={cn(
                      'inline-flex min-w-[60px] items-center justify-center rounded-md border px-2 py-1 text-[11px] font-bold tracking-wide transition',
                      player.alive
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                        : 'border-rose-500/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                    )}
                  >
                    {player.alive ? 'VIVO' : 'ELIM'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-400">Kills</span>
                      <EditableNumberStepper
                        value={player.kills}
                        min={0}
                        max={99}
                        inputWidthClass="w-12"
                        ariaLabel={`Kills Squad ${team} Jogador ${index + 1}`}
                        onChange={(next) => updatePlayer(team, index, { kills: next })}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-400">Assistências</span>
                      <EditableNumberStepper
                        value={player.assists}
                        min={0}
                        max={99}
                        inputWidthClass="w-12"
                        ariaLabel={`Assistências Squad ${team} Jogador ${index + 1}`}
                        onChange={(next) => updatePlayer(team, index, { assists: next })}
                      />
                    </div>
                  </div>
                  <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-bold tabular-nums text-sky-200">
                    K+A: {player.kills + player.assists}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="gx-card space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <p className="gx-section-title">Modo de Esquadrões</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={cn(BTN, fn.squadMode === 'single' && BTN_ACTIVE)}
                onClick={() => handleModeChange('single')}
              >
                1 Esquadrão
              </button>
              <button
                type="button"
                className={cn(BTN, fn.squadMode === 'versus' && BTN_ACTIVE)}
                onClick={() => handleModeChange('versus')}
              >
                2 Esquadrões (VS)
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="gx-section-title">Tamanho do Esquadrão</p>
            <div className="flex flex-wrap gap-2">
              {FORTNITE_SQUAD_SIZES.map(({ size, label }) => (
                <button
                  key={size}
                  type="button"
                  className={cn(BTN, fn.squadSize === size && BTN_ACTIVE)}
                  onClick={() => handleSquadSizeChange(size)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-2 border-t border-slate-800 pt-3 sm:grid-cols-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="text-[11px] text-slate-300">Partida #</span>
            <EditableNumberStepper
              value={fn.matchNumber}
              min={1}
              max={99}
              inputWidthClass="w-12"
              ariaLabel="Número da partida"
              onChange={(next) => onUpdateExtra({ fnMatchNumber: next })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-violet-200">
              <img src="./assets/games/fortnite/storm.svg" alt="" draggable={false} className="h-3.5 w-3.5 object-contain" />
              Fase da Tempestade
            </span>
            <EditableNumberStepper
              value={fn.stormPhase}
              min={0}
              max={12}
              inputWidthClass="w-12"
              ariaLabel="Fase da Tempestade"
              onChange={(next) => onUpdateExtra({ fnStormPhase: next })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2">
            <span className="text-[11px] text-emerald-200">Vivos na partida</span>
            <EditableNumberStepper
              value={fn.aliveRemaining}
              min={0}
              max={100}
              inputWidthClass="w-14"
              ariaLabel="Vivos na partida"
              onChange={(next) => onUpdateExtra({ fnAliveRemaining: next })}
            />
          </div>
        </div>
      </div>

      <div className={cn('grid gap-3', fn.squadMode === 'versus' ? 'lg:grid-cols-2' : 'grid-cols-1')}>
        {renderSquadCard('A')}
        {fn.squadMode === 'versus' && renderSquadCard('B')}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Brawlhalla (BCX) — Modo, chaveamento, stocks e Legends
// ---------------------------------------------------------------------------

function BrawlhallaExtraControls({
  hud,
  onUpdateExtra
}: {
  hud: HudState
  onUpdateExtra: (patch: Record<string, unknown>) => void
}) {
  const bh = readBrawlhallaExtra(hud.extra)
  const modes: ReadonlyArray<BrawlhallaMode> = ['1v1', '2v2']

  return (
    <div className="space-y-3">
      <div className="gx-card space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <p className="gx-section-title">Modo</p>
            <div className="flex flex-wrap gap-2">
              {modes.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdateExtra({ bhMode: mode })}
                  className={cn(BTN, bh.mode === mode && BTN_ACTIVE)}
                >
                  <img
                    src="./assets/games/brawlhalla/swords.svg"
                    alt=""
                    draggable={false}
                    className="h-4 w-4 object-contain"
                  />
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="gx-section-title">Chaveamento</p>
            <div className="flex flex-wrap gap-2">
              {BRAWLHALLA_BRACKETS.map((bracket) => (
                <button
                  key={bracket}
                  type="button"
                  onClick={() => onUpdateExtra({ bhBracket: bracket })}
                  className={cn(BTN, bh.bracket === bracket && BTN_ACTIVE)}
                >
                  {bracket}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-300">Stocks Máximos</span>
            <EditableNumberStepper
              value={bh.maxStocks}
              min={1}
              max={6}
              inputWidthClass="w-12"
              ariaLabel="Stocks Máximos"
              onChange={(next) => onUpdateExtra({ bhMaxStocks: next })}
            />
          </div>
          <button
            type="button"
            className={BTN_SOFT}
            onClick={() => onUpdateExtra({ bhStocksA: bh.maxStocks, bhStocksB: bh.maxStocks })}
          >
            Resetar Stocks
          </button>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {(['A', 'B'] as const).map((team) => {
          const isA = team === 'A'
          const hudTeam = isA ? hud.teamA : hud.teamB
          const stocks = isA ? bh.stocksA : bh.stocksB
          const legend = isA ? bh.legendA : bh.legendB
          const stocksKey = isA ? 'bhStocksA' : 'bhStocksB'
          const legendKey = isA ? 'bhLegendA' : 'bhLegendB'

          return (
            <div key={team} className="gx-card space-y-3">
              <p className="truncate text-xs font-semibold" style={{ color: hudTeam.color }}>
                Equipe {team} · {hudTeam.name}
              </p>

              <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1 gx-section-title">
                    <img
                      src="./assets/games/brawlhalla/stock.svg"
                      alt=""
                      draggable={false}
                      className="h-3.5 w-3.5 object-contain"
                    />
                    Stocks
                  </span>
                  <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-1">
                    <EditableNumberStepper
                      value={stocks}
                      min={0}
                      max={6}
                      inputWidthClass="w-12"
                      ariaLabel={`Stocks Equipe ${team}`}
                      onChange={(next) => onUpdateExtra({ [stocksKey]: next })}
                    />
                  </div>
                </div>

                <label className="space-y-1">
                  <span className="gx-section-title">{isA ? 'Legend A' : 'Legend B'}</span>
                  <input
                    className={INPUT}
                    maxLength={32}
                    placeholder={isA ? 'Bodvar' : 'Val'}
                    value={legend}
                    onChange={(event) => onUpdateExtra({ [legendKey]: event.target.value })}
                  />
                </label>
              </div>
            </div>
          )
        })}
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
  const typography = readHudTypographyExtra(hud.extra)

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
          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-1">
            <EditableNumberStepper
              value={generic.counterValue}
              min={0}
              max={9999}
              decLabel="−1"
              incLabel="+1"
              inputWidthClass="w-16"
              ariaLabel="Valor do contador"
              onChange={(next) => onUpdateExtra({ genericCounterValue: next })}
            />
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

      <div className="space-y-2 border-t border-slate-800 pt-3">
        <p className="gx-section-title">Fonte do HUD</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {HUD_FONT_PRESETS.map((preset) => {
            const active = typography.fontPreset === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateExtra({ hudFontPreset: preset.id, hudCustomFont: '' })}
                className={cn(
                  'flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition',
                  active
                    ? BTN_ACTIVE
                    : 'border-slate-800 bg-slate-950/50 text-slate-300 hover:border-slate-600 hover:text-slate-100'
                )}
              >
                <span
                  className="w-full truncate text-sm font-semibold leading-tight"
                  style={preset.displayFamily ? { fontFamily: preset.displayFamily } : undefined}
                >
                  {preset.label}
                </span>
                <span className="w-full truncate text-[10px] text-slate-500">
                  {preset.reference}
                </span>
              </button>
            )
          })}
        </div>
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
    case 'ow2':
      return <Ow2ExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
    case 'marvel-rivals':
      return <MarvelRivalsExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
    case 'fortnite':
      return <FortniteExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
    case 'brawlhalla':
      return <BrawlhallaExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
    case 'generic':
    default:
      return <GenericExtraControls hud={hud} onUpdateExtra={onUpdateExtra} />
  }
}
