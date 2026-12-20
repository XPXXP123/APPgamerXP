// Store autoritativo do HUD de transmissão: puro Node/TS, sem imports de Electron.
import type {
  GameTemplateId,
  HudAction,
  HudState,
  HudTeam,
  RoundHistoryEntry,
  SeriesFormat
} from '../shared/types'
import type { GamerXpDatabase } from './db'

export const HUD_STATE_SETTING_KEY = 'hud:currentState'
export const UNDO_HISTORY_LIMIT = 100
export const UNDO_COALESCE_MS = 1200

export interface TemplateDefaults {
  map: string
  sideA: string
  sideB: string
  format: SeriesFormat
  clockSeconds: number
  colorA: string
  colorB: string
}

export const TEMPLATE_DEFAULTS: Record<GameTemplateId, TemplateDefaults> = {
  valorant: {
    map: 'Ascent',
    sideA: 'ATK',
    sideB: 'DEF',
    format: 'BO3',
    clockSeconds: 0,
    colorA: '#17e2b6',
    colorB: '#ff4655'
  },
  cs2: {
    map: 'Mirage',
    sideA: 'CT',
    sideB: 'TR',
    format: 'BO3',
    clockSeconds: 0,
    colorA: '#3b82f6',
    colorB: '#f59e0b'
  },
  lol: {
    map: "Summoner's Rift",
    sideA: 'AZUL',
    sideB: 'VERM',
    format: 'BO3',
    clockSeconds: 0,
    colorA: '#0ea5e9',
    colorB: '#ef4444'
  },
  'rocket-league': {
    map: 'DFH Stadium',
    sideA: 'AZUL',
    sideB: 'LARANJA',
    format: 'BO5',
    clockSeconds: 300,
    colorA: '#0ea5e9',
    colorB: '#f97316'
  },
  r6: {
    map: 'Oregon',
    sideA: 'ATK',
    sideB: 'DEF',
    format: 'BO3',
    clockSeconds: 0,
    colorA: '#38bdf8',
    colorB: '#f59e0b'
  },
  eafc: {
    map: 'Estádio Principal',
    sideA: 'CASA',
    sideB: 'FORA',
    format: 'BO1',
    clockSeconds: 0,
    colorA: '#10b981',
    colorB: '#ef4444'
  },
  fighting: {
    map: 'Arena',
    sideA: 'P1',
    sideB: 'P2',
    format: 'FT3',
    clockSeconds: 0,
    colorA: '#f59e0b',
    colorB: '#ef4444'
  },
  ow2: {
    map: "King's Row",
    sideA: 'ATK',
    sideB: 'DEF',
    format: 'BO5',
    clockSeconds: 240,
    colorA: '#f99e1a',
    colorB: '#38bdf8'
  },
  'marvel-rivals': {
    map: 'Tokyo 2099: Shin-Shibuya',
    sideA: 'ATK',
    sideB: 'DEF',
    format: 'BO3',
    clockSeconds: 240,
    colorA: '#facc15',
    colorB: '#22d3ee'
  },
  fortnite: {
    map: 'Ilha Battle Royale',
    sideA: 'SQ1',
    sideB: 'SQ2',
    format: 'BO3',
    clockSeconds: 0,
    colorA: '#38bdf8',
    colorB: '#a855f7'
  },
  brawlhalla: {
    map: 'Small Brawlhaven',
    sideA: 'P1',
    sideB: 'P2',
    format: 'BO5',
    clockSeconds: 480,
    colorA: '#facc15',
    colorB: '#f43f5e'
  },
  generic: {
    map: 'Arena GamerXP',
    sideA: 'A',
    sideB: 'B',
    format: 'BO1',
    clockSeconds: 0,
    colorA: '#10b981',
    colorB: '#38bdf8'
  }
}

export interface HudStoreOptions {
  db: GamerXpDatabase
  now?: () => number
  onStateChange?: (state: HudState) => void
}

const DEFAULT_TEMPLATE_ID: GameTemplateId = 'valorant'
const SERIES_FORMATS: ReadonlyArray<SeriesFormat> = ['BO1', 'BO3', 'BO5', 'FT2', 'FT3']

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTemplateId(value: string): value is GameTemplateId {
  return Object.prototype.hasOwnProperty.call(TEMPLATE_DEFAULTS, value)
}

function isSeriesFormat(value: unknown): value is SeriesFormat {
  return typeof value === 'string' && (SERIES_FORMATS as ReadonlyArray<string>).includes(value)
}

function isRoundBasedTemplate(templateId: GameTemplateId): boolean {
  return templateId === 'valorant' || templateId === 'cs2' || templateId === 'r6'
}

// Regra única usada por ADD_ROUND e UNDO_ROUND para manter a simetria da troca de lados.
export function shouldSwapSidesOnRoundEnd(
  roundNumber: number,
  templateId: GameTemplateId = 'valorant'
): boolean {
  if (templateId === 'r6') {
    return roundNumber === 6 || roundNumber >= 12
  }
  if (templateId === 'cs2') {
    return roundNumber === 12 || (roundNumber >= 24 && (roundNumber - 24) % 3 === 0)
  }
  return roundNumber === 12 || roundNumber >= 24
}

export function isRoundOvertime(
  templateId: GameTemplateId,
  roundsCount: number,
  scoreA: number,
  scoreB: number
): boolean {
  if (templateId === 'r6') {
    return roundsCount > 12 || (scoreA === 6 && scoreB === 6)
  }
  return roundsCount > 24 || (scoreA === 12 && scoreB === 12)
}

function sanitizeNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.max(0, Math.floor(value))
}

function copyDefinedKeys(
  source: Record<string, unknown>,
  target: Record<string, unknown>,
  keys: ReadonlyArray<string>
): void {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      target[key] = source[key]
    }
  }
}

const TYPOGRAPHY_EXTRA_KEYS = ['hudFontPreset', 'hudCustomFont', 'hudTextScale'] as const

const GENERIC_LAYOUT_EXTRA_KEYS = [
  'genericIcon',
  'genericUnit',
  'genericCounterLabel',
  'genericShowClock'
] as const

const FORTNITE_PRESERVED_EXTRA_KEYS = ['fnSquadMode', 'fnSquadSize', 'fnMatchNumber'] as const

const BRAWLHALLA_PRESERVED_EXTRA_KEYS = [
  'bhMode',
  'bhBracket',
  'bhMaxStocks',
  'bhLegendA',
  'bhLegendB'
] as const

function resetFortnitePlayers(
  raw: unknown,
  defaultPrefix: string
): Array<{ name: string; kills: number; assists: number; alive: boolean }> | undefined {
  if (!Array.isArray(raw)) {
    return undefined
  }
  return raw.map((entry, index) => ({
    name:
      isRecord(entry) && typeof entry.name === 'string' && entry.name.trim().length > 0
        ? entry.name
        : `${defaultPrefix} ${index + 1}`,
    kills: 0,
    assists: 0,
    alive: true
  }))
}

function resetExtraForTemplate(
  templateId: GameTemplateId,
  extra: Record<string, unknown>
): Record<string, unknown> {
  const preserved: Record<string, unknown> = {}
  copyDefinedKeys(extra, preserved, TYPOGRAPHY_EXTRA_KEYS)

  if (templateId === 'generic') {
    copyDefinedKeys(extra, preserved, GENERIC_LAYOUT_EXTRA_KEYS)
    preserved.genericCounterValue = 1
    return preserved
  }

  if (templateId === 'fortnite') {
    copyDefinedKeys(extra, preserved, FORTNITE_PRESERVED_EXTRA_KEYS)
    const playersA = resetFortnitePlayers(extra.fnPlayersA, 'Player')
    if (playersA !== undefined) {
      preserved.fnPlayersA = playersA
    }
    const playersB = resetFortnitePlayers(extra.fnPlayersB, 'Rival')
    if (playersB !== undefined) {
      preserved.fnPlayersB = playersB
    }
    preserved.fnPlacementA = 0
    preserved.fnPlacementB = 0
    preserved.fnPointsA = 0
    preserved.fnPointsB = 0
    preserved.fnStormPhase = 1
    preserved.fnAliveRemaining = 100
    return preserved
  }

  if (templateId === 'brawlhalla') {
    copyDefinedKeys(extra, preserved, BRAWLHALLA_PRESERVED_EXTRA_KEYS)
    const rawMaxStocks = extra.bhMaxStocks
    const maxStocks =
      typeof rawMaxStocks === 'number' && Number.isFinite(rawMaxStocks)
        ? Math.min(6, Math.max(1, Math.floor(rawMaxStocks)))
        : 3
    if (Object.prototype.hasOwnProperty.call(preserved, 'bhMaxStocks')) {
      preserved.bhMaxStocks = maxStocks
    }
    preserved.bhStocksA = maxStocks
    preserved.bhStocksB = maxStocks
    return preserved
  }

  return preserved
}

function swapSides(state: HudState): HudState {
  return {
    ...state,
    teamA: { ...state.teamA, side: state.teamB.side },
    teamB: { ...state.teamB, side: state.teamA.side }
  }
}

function countRoundWins(rounds: RoundHistoryEntry[]): { a: number; b: number } {
  let a = 0
  let b = 0
  for (const round of rounds) {
    if (round.winner === 'A') {
      a += 1
    } else if (round.winner === 'B') {
      b += 1
    }
  }
  return { a, b }
}

function defaultWinnerSide(state: HudState, winner: 'A' | 'B'): string {
  return winner === 'A' ? state.teamA.side ?? '' : state.teamB.side ?? ''
}

function resolveUpdatedWinnerSide(
  state: HudState,
  round: RoundHistoryEntry,
  nextWinner: 'A' | 'B'
): string {
  if (nextWinner === round.winner) {
    return round.winnerSide || defaultWinnerSide(state, nextWinner)
  }
  const sideA = state.teamA.side ?? ''
  const sideB = state.teamB.side ?? ''
  if (round.winnerSide && sideA && sideB) {
    if (round.winnerSide === sideA) return sideB
    if (round.winnerSide === sideB) return sideA
  }
  const def = TEMPLATE_DEFAULTS[state.templateId]
  if (round.winnerSide === def.sideA) return def.sideB
  if (round.winnerSide === def.sideB) return def.sideA
  return defaultWinnerSide(state, nextWinner)
}

function cloneExtra(extra: Record<string, unknown>): Record<string, unknown> {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(extra)
    } catch {
      // Fallback abaixo caso algum valor não seja clonável.
    }
  }
  try {
    return JSON.parse(JSON.stringify(extra)) as Record<string, unknown>
  } catch {
    return { ...extra }
  }
}

function mergeTeam(team: HudTeam, patch?: Partial<HudTeam>): HudTeam {
  if (!patch) return team
  const merged: HudTeam = { ...team, ...patch }
  merged.score = sanitizeNonNegativeInt(patch.score, team.score)
  merged.seriesScore = sanitizeNonNegativeInt(patch.seriesScore, team.seriesScore)
  return merged
}

function normalizeTeam(
  raw: Record<string, unknown>,
  fallback: HudTeam,
  color: string,
  side: string
): HudTeam {
  return {
    name: typeof raw.name === 'string' ? raw.name : fallback.name,
    tag: typeof raw.tag === 'string' ? raw.tag : fallback.tag,
    color: typeof raw.color === 'string' ? raw.color : color,
    logoUrl: typeof raw.logoUrl === 'string' ? raw.logoUrl : null,
    score: sanitizeNonNegativeInt(raw.score, 0),
    seriesScore: sanitizeNonNegativeInt(raw.seriesScore, 0),
    side: typeof raw.side === 'string' ? raw.side : side
  }
}

function normalizeHudState(value: unknown, now: number): HudState | null {
  if (!isRecord(value)) return null
  if (typeof value.templateId !== 'string' || !isTemplateId(value.templateId)) return null
  if (!isRecord(value.teamA) || !isRecord(value.teamB) || !Array.isArray(value.rounds)) return null

  const templateId = value.templateId
  const def = TEMPLATE_DEFAULTS[templateId]
  const defaults = createDefaultHudState(now)
  const rounds = value.rounds
    .filter((entry): entry is Record<string, unknown> => isRecord(entry))
    .filter(
      (entry) =>
        typeof entry.roundNumber === 'number' &&
        Number.isFinite(entry.roundNumber) &&
        (entry.winner === 'A' || entry.winner === 'B') &&
        typeof entry.winType === 'string'
    )
    .map((entry) => ({
      roundNumber: Math.max(1, Math.floor(entry.roundNumber as number)),
      winner: entry.winner as 'A' | 'B',
      winnerSide: typeof entry.winnerSide === 'string' ? entry.winnerSide : '',
      winType: entry.winType as string
    }))

  return {
    templateId,
    tournamentName:
      typeof value.tournamentName === 'string' ? value.tournamentName : defaults.tournamentName,
    seriesFormat: isSeriesFormat(value.seriesFormat) ? value.seriesFormat : def.format,
    currentMap: typeof value.currentMap === 'string' ? value.currentMap : def.map,
    teamA: normalizeTeam(value.teamA, defaults.teamA, def.colorA, def.sideA),
    teamB: normalizeTeam(value.teamB, defaults.teamB, def.colorB, def.sideB),
    rounds,
    currentRound: isRoundBasedTemplate(templateId)
      ? Math.max(1, rounds.length + 1)
      : typeof value.currentRound === 'number' && Number.isFinite(value.currentRound)
        ? Math.max(1, Math.floor(value.currentRound))
        : 1,
    isOvertime: value.isOvertime === true,
    clockSeconds: sanitizeNonNegativeInt(value.clockSeconds, def.clockSeconds),
    clockRunning: value.clockRunning === true,
    extra: isRecord(value.extra) ? cloneExtra(value.extra) : {},
    updatedAt: typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? value.updatedAt : now
  }
}

// ---------------------------------------------------------------------------
// Estado inicial e reducer
// ---------------------------------------------------------------------------

export function createDefaultHudState(now: number = Date.now()): HudState {
  const templateId = DEFAULT_TEMPLATE_ID
  const def = TEMPLATE_DEFAULTS[templateId]
  return {
    templateId,
    tournamentName: 'GamerXP',
    seriesFormat: def.format,
    currentMap: def.map,
    teamA: {
      name: 'Time A',
      tag: 'TMA',
      color: def.colorA,
      logoUrl: null,
      score: 0,
      seriesScore: 0,
      side: def.sideA
    },
    teamB: {
      name: 'Time B',
      tag: 'TMB',
      color: def.colorB,
      logoUrl: null,
      score: 0,
      seriesScore: 0,
      side: def.sideB
    },
    rounds: [],
    currentRound: 1,
    isOvertime: false,
    clockSeconds: def.clockSeconds,
    clockRunning: false,
    extra: {},
    updatedAt: now
  }
}

export function reduceHudState(
  state: HudState,
  action: HudAction,
  now: number = Date.now()
): HudState {
  switch (action.type) {
    case 'SET_TEMPLATE': {
      if (!isTemplateId(action.templateId)) {
        return state
      }
      const def = TEMPLATE_DEFAULTS[action.templateId]
      const preservedExtra: Record<string, unknown> = {}
      if (
        Object.prototype.hasOwnProperty.call(state.extra, 'hudTextScale') &&
        state.extra.hudTextScale !== undefined
      ) {
        preservedExtra.hudTextScale = state.extra.hudTextScale
      }
      return {
        ...state,
        templateId: action.templateId,
        currentMap: action.currentMap ?? def.map,
        seriesFormat: def.format,
        teamA: { ...state.teamA, side: def.sideA, color: def.colorA, score: 0 },
        teamB: { ...state.teamB, side: def.sideB, color: def.colorB, score: 0 },
        rounds: [],
        currentRound: 1,
        isOvertime: false,
        clockSeconds: def.clockSeconds,
        clockRunning: false,
        extra: preservedExtra,
        updatedAt: now
      }
    }

    case 'UPDATE_TEAMS': {
      return {
        ...state,
        teamA: mergeTeam(state.teamA, action.teamA),
        teamB: mergeTeam(state.teamB, action.teamB),
        updatedAt: now
      }
    }

    case 'UPDATE_MATCH': {
      return {
        ...state,
        tournamentName: action.tournamentName ?? state.tournamentName,
        seriesFormat: action.seriesFormat ?? state.seriesFormat,
        currentMap: action.currentMap ?? state.currentMap,
        isOvertime: action.isOvertime ?? state.isOvertime,
        clockSeconds: sanitizeNonNegativeInt(action.clockSeconds, state.clockSeconds),
        clockRunning: action.clockRunning ?? state.clockRunning,
        extra: action.extra ? cloneExtra({ ...state.extra, ...action.extra }) : state.extra,
        updatedAt: now
      }
    }

    case 'ADD_ROUND': {
      const roundNumber = state.rounds.length + 1
      const entry: RoundHistoryEntry = {
        roundNumber,
        winner: action.winner,
        winnerSide: action.winnerSide ?? defaultWinnerSide(state, action.winner),
        winType: action.winType
      }
      const rounds = [...state.rounds, entry]
      const teamA: HudTeam = {
        ...state.teamA,
        score: state.teamA.score + (action.winner === 'A' ? 1 : 0)
      }
      const teamB: HudTeam = {
        ...state.teamB,
        score: state.teamB.score + (action.winner === 'B' ? 1 : 0)
      }

      let next: HudState = {
        ...state,
        teamA,
        teamB,
        rounds,
        currentRound: rounds.length + 1,
        updatedAt: now
      }

      if (isRoundBasedTemplate(state.templateId)) {
        next = {
          ...next,
          isOvertime: isRoundOvertime(state.templateId, rounds.length, teamA.score, teamB.score)
        }
        if (shouldSwapSidesOnRoundEnd(entry.roundNumber, state.templateId)) {
          next = swapSides(next)
        }
      }
      return next
    }

    case 'UPDATE_ROUND': {
      const index = state.rounds.findIndex((round) => round.roundNumber === action.roundNumber)
      if (index === -1) return state

      const rounds = state.rounds.map((round, roundIndex) =>
        roundIndex === index
          ? {
              ...round,
              winner: action.winner,
              winnerSide: action.winnerSide ?? resolveUpdatedWinnerSide(state, round, action.winner),
              winType: action.winType
            }
          : round
      )
      const { a, b } = countRoundWins(rounds)

      let next: HudState = {
        ...state,
        teamA: { ...state.teamA, score: a },
        teamB: { ...state.teamB, score: b },
        rounds,
        updatedAt: now
      }
      if (isRoundBasedTemplate(state.templateId)) {
        next = {
          ...next,
          isOvertime: isRoundOvertime(state.templateId, rounds.length, a, b)
        }
      }
      return next
    }

    case 'UNDO_ROUND': {
      if (state.rounds.length === 0) return state

      const removed = state.rounds[state.rounds.length - 1]
      const rounds = state.rounds.slice(0, -1)
      const { a, b } = countRoundWins(rounds)

      let next: HudState = {
        ...state,
        teamA: { ...state.teamA, score: a },
        teamB: { ...state.teamB, score: b },
        rounds,
        currentRound: Math.max(1, rounds.length + 1),
        updatedAt: now
      }
      if (isRoundBasedTemplate(state.templateId)) {
        next = {
          ...next,
          isOvertime: isRoundOvertime(state.templateId, rounds.length, a, b)
        }
        if (shouldSwapSidesOnRoundEnd(removed.roundNumber, state.templateId)) {
          next = swapSides(next)
        }
      }
      return next
    }

    case 'ADJUST_SCORE': {
      if (typeof action.delta !== 'number' || !Number.isFinite(action.delta)) {
        return state
      }
      const delta = Math.trunc(action.delta)
      const target = action.target ?? 'score'
      const team = action.team === 'A' ? state.teamA : state.teamB
      const adjusted: HudTeam =
        target === 'score'
          ? { ...team, score: Math.max(0, Math.floor(team.score + delta)) }
          : { ...team, seriesScore: Math.max(0, Math.floor(team.seriesScore + delta)) }
      return {
        ...state,
        teamA: action.team === 'A' ? adjusted : state.teamA,
        teamB: action.team === 'B' ? adjusted : state.teamB,
        updatedAt: now
      }
    }

    case 'SWAP_SIDES': {
      return { ...swapSides(state), updatedAt: now }
    }

    case 'RESET_MATCH': {
      const resetSeries = action.resetSeries === true
      return {
        ...state,
        teamA: {
          ...state.teamA,
          score: 0,
          seriesScore: resetSeries ? 0 : state.teamA.seriesScore
        },
        teamB: {
          ...state.teamB,
          score: 0,
          seriesScore: resetSeries ? 0 : state.teamB.seriesScore
        },
        rounds: [],
        currentRound: 1,
        isOvertime: false,
        clockRunning: false,
        clockSeconds: TEMPLATE_DEFAULTS[state.templateId].clockSeconds,
        extra: resetExtraForTemplate(state.templateId, state.extra),
        updatedAt: now
      }
    }

    case 'LOAD_STATE': {
      const normalized = normalizeHudState(action.state, now)
      if (!normalized) return state
      return {
        ...normalized,
        teamA: { ...normalized.teamA },
        teamB: { ...normalized.teamB },
        rounds: normalized.rounds.map((round) => ({ ...round })),
        extra: cloneExtra(normalized.extra),
        updatedAt: now
      }
    }

    default:
      return state
  }
}

// ---------------------------------------------------------------------------
// HudStore
// ---------------------------------------------------------------------------

export class HudStore {
  private readonly db: GamerXpDatabase
  private readonly now: () => number
  private readonly onStateChange: ((state: HudState) => void) | undefined
  private state: HudState
  private readonly undoStack: HudState[] = []
  private readonly redoStack: HudState[] = []
  private clockTimer: ReturnType<typeof setInterval> | null = null
  private lastUndoActionType: HudAction['type'] | null = null
  private lastUndoAt = 0

  constructor(options: HudStoreOptions) {
    this.db = options.db
    this.now = options.now ?? (() => Date.now())
    this.onStateChange = options.onStateChange
    this.state = this.loadPersistedState() ?? createDefaultHudState(this.now())
  }

  getState(): HudState {
    return this.state
  }

  dispatch(action: HudAction): HudState {
    const currentNow = this.now()
    const next = reduceHudState(this.state, action, currentNow)
    if (next === this.state) {
      return this.state
    }
    const isCoalesceable = action.type === 'UPDATE_TEAMS' || action.type === 'UPDATE_MATCH'
    const shouldCoalesce =
      isCoalesceable &&
      this.undoStack.length > 0 &&
      this.lastUndoActionType === action.type &&
      currentNow - this.lastUndoAt <= UNDO_COALESCE_MS

    if (!shouldCoalesce) {
      this.pushUndo(this.state)
    }
    this.lastUndoActionType = isCoalesceable ? action.type : null
    this.lastUndoAt = currentNow
    this.redoStack.length = 0
    this.state = next
    this.persistState()
    this.onStateChange?.(next)
    return next
  }

  undo(): HudState {
    const previous = this.undoStack.pop()
    if (!previous) return this.state
    this.lastUndoActionType = null
    this.redoStack.push(this.state)
    this.state = { ...previous, updatedAt: this.now() }
    this.persistState()
    this.onStateChange?.(this.state)
    return this.state
  }

  redo(): HudState {
    const next = this.redoStack.pop()
    if (!next) return this.state
    this.lastUndoActionType = null
    this.pushUndo(this.state)
    this.state = { ...next, updatedAt: this.now() }
    this.persistState()
    this.onStateChange?.(this.state)
    return this.state
  }

  canUndo(): boolean {
    return this.undoStack.length > 0
  }

  canRedo(): boolean {
    return this.redoStack.length > 0
  }

  tickClock(): HudState | null {
    if (!this.state.clockRunning) return null

    const current = this.state
    let next: HudState
    const isCountdownTemplate =
      current.templateId === 'rocket-league' ||
      current.templateId === 'ow2' ||
      current.templateId === 'marvel-rivals' ||
      current.templateId === 'brawlhalla'

    if (isCountdownTemplate && !current.isOvertime) {
      const remaining = Math.max(0, current.clockSeconds - 1)
      if (remaining === 0) {
        if (current.templateId === 'rocket-league' && current.teamA.score === current.teamB.score) {
          next = { ...current, clockSeconds: 0, isOvertime: true, updatedAt: this.now() }
        } else {
          next = { ...current, clockSeconds: 0, clockRunning: false, updatedAt: this.now() }
        }
      } else {
        next = { ...current, clockSeconds: remaining, updatedAt: this.now() }
      }
    } else {
      next = { ...current, clockSeconds: current.clockSeconds + 1, updatedAt: this.now() }
    }

    const stateTransition =
      next.isOvertime !== current.isOvertime || next.clockRunning !== current.clockRunning
    this.state = next
    if (stateTransition) {
      this.persistState()
    }
    this.onStateChange?.(next)
    return next
  }

  startClock(): void {
    if (this.clockTimer !== null) return
    try {
      this.clockTimer = setInterval(() => {
        try {
          this.tickClock()
        } catch (error) {
          console.error('[hudStore] Erro no tick do relógio:', error)
        }
      }, 1000)
    } catch {
      this.clockTimer = null
    }
  }

  stopClock(): void {
    if (this.clockTimer === null) return
    clearInterval(this.clockTimer)
    this.clockTimer = null
    if (this.state.clockRunning) {
      this.persistState()
    }
  }

  private pushUndo(state: HudState): void {
    this.undoStack.push(state)
    if (this.undoStack.length > UNDO_HISTORY_LIMIT) {
      this.undoStack.shift()
    }
  }

  private loadPersistedState(): HudState | null {
    let raw: string | null
    try {
      raw = this.db.getSetting(HUD_STATE_SETTING_KEY)
    } catch {
      return null
    }
    if (!raw) return null

    try {
      return normalizeHudState(JSON.parse(raw) as unknown, this.now())
    } catch {
      return null
    }
  }

  private persistState(): void {
    try {
      this.db.setSetting(HUD_STATE_SETTING_KEY, JSON.stringify(this.state))
    } catch {
      // Falha de persistência não pode derrubar o HUD em produção.
    }
  }
}
