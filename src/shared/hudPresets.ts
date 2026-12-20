// Contratos de presets, mapas e leitores defensivos de extras por jogo para o HUD do GamerXP.
// Todos os caminhos de assets são estritamente relativos ("./assets/...") para funcionar sob file://.
import type { GameTemplateId, HudState } from './types'

// ---------------------------------------------------------------------------
// Mapas
// ---------------------------------------------------------------------------

export interface ValorantMapEntry {
  slug: string
  name: string
  image: string
}

export const VALORANT_MAPS: ReadonlyArray<ValorantMapEntry> = [
  { slug: 'abyss', name: 'Abyss', image: './assets/games/valorant/maps/abyss.png' },
  { slug: 'ascent', name: 'Ascent', image: './assets/games/valorant/maps/ascent.png' },
  { slug: 'bind', name: 'Bind', image: './assets/games/valorant/maps/bind.png' },
  { slug: 'breeze', name: 'Breeze', image: './assets/games/valorant/maps/breeze.png' },
  { slug: 'corrode', name: 'Corrode', image: './assets/games/valorant/maps/corrode.png' },
  { slug: 'fracture', name: 'Fracture', image: './assets/games/valorant/maps/fracture.png' },
  { slug: 'haven', name: 'Haven', image: './assets/games/valorant/maps/haven.png' },
  { slug: 'icebox', name: 'Icebox', image: './assets/games/valorant/maps/icebox.png' },
  { slug: 'lotus', name: 'Lotus', image: './assets/games/valorant/maps/lotus.png' },
  { slug: 'pearl', name: 'Pearl', image: './assets/games/valorant/maps/pearl.png' },
  { slug: 'split', name: 'Split', image: './assets/games/valorant/maps/split.png' },
  { slug: 'summit', name: 'Summit', image: './assets/games/valorant/maps/summit.png' },
  { slug: 'sunset', name: 'Sunset', image: './assets/games/valorant/maps/sunset.png' }
]

export function findValorantMapImage(mapName: string): string | null {
  if (typeof mapName !== 'string') return null
  const normalized = mapName.trim().toLowerCase()
  if (!normalized) return null
  const match = VALORANT_MAPS.find(
    (entry) => entry.slug === normalized || entry.name.toLowerCase() === normalized
  )
  return match ? match.image : null
}

export const CS2_MAPS: ReadonlyArray<string> = [
  'Mirage',
  'Inferno',
  'Dust2',
  'Nuke',
  'Ancient',
  'Anubis',
  'Train',
  'Vertigo',
  'Overpass'
]

export const R6_MAPS: ReadonlyArray<string> = [
  'Oregon',
  'Clubhouse',
  'Kafe Dostoyevsky',
  'Bank',
  'Border',
  'Chalet',
  'Consulate',
  'Nighthaven Labs',
  'Lair'
]

export const OW2_MAPS: ReadonlyArray<string> = [
  "King's Row",
  'Lijiang Tower',
  'Ilios',
  'Nepal',
  'Oasis',
  'Busan',
  'Dorado',
  'Route 66',
  'Watchpoint: Gibraltar',
  'Hollywood',
  'Eichenwalde',
  'Numbani',
  'Midtown',
  'Colosseo',
  'Esperança',
  'Samoa'
]

export const MARVEL_RIVALS_MAPS: ReadonlyArray<string> = [
  'Tokyo 2099: Shin-Shibuya',
  'Tokyo 2099: Spider-Islands',
  'Yggsgard: Yggdrasill Path',
  'Yggsgard: Royal Palace',
  'Klyntar: Symbiotic Surface',
  "Wakanda: Birnin T'Challa",
  'Wakanda: Hall of Djalia',
  'Midtown',
  'Hydra Charteris Base',
  'Krakoa',
  'Central Park'
]

export const FORTNITE_MAPS: ReadonlyArray<string> = [
  'Ilha Battle Royale',
  'Zero Build',
  'Reload Oasis',
  'Reload Venture',
  'OG Chapter 1',
  'Creative Box Fight',
  'Creative Zone Wars'
]

export const BRAWLHALLA_MAPS: ReadonlyArray<string> = [
  'Small Brawlhaven',
  'Small Mammoth Fortress',
  'Shipwreck Falls',
  "Demon Island",
  'Crystal Temple',
  'Miami Dome',
  'Small Enigma',
  'Small Fangwild',
  'Fortress of Lions',
  'Small Great Hall'
]

// ---------------------------------------------------------------------------
// Helpers defensivos internos
// ---------------------------------------------------------------------------

function safeRecord(extra: unknown): Record<string, unknown> {
  if (typeof extra === 'object' && extra !== null && !Array.isArray(extra)) {
    return extra as Record<string, unknown>
  }
  return {}
}

function readNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(0, Math.floor(value))
}

function readNonNegativeNumber(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return value <= 0 ? 0 : value
}

function readTeamSide(value: unknown): 'A' | 'B' | null {
  return value === 'A' || value === 'B' ? value : null
}

// ---------------------------------------------------------------------------
// Extras por jogo
// ---------------------------------------------------------------------------

export type LolDragonType =
  | 'infernal'
  | 'ocean'
  | 'mountain'
  | 'cloud'
  | 'hextech'
  | 'chemtech'
  | 'elder'

export const LOL_DRAGON_TYPES: ReadonlyArray<LolDragonType> = [
  'infernal',
  'ocean',
  'mountain',
  'cloud',
  'hextech',
  'chemtech',
  'elder'
]

const LOL_DRAGON_SET: ReadonlySet<string> = new Set(LOL_DRAGON_TYPES)

function readDragonList(value: unknown): LolDragonType[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is LolDragonType => typeof item === 'string' && LOL_DRAGON_SET.has(item)
  )
}

export interface LolExtra {
  towersA: number
  towersB: number
  goldA: number
  goldB: number
  dragonsA: LolDragonType[]
  dragonsB: LolDragonType[]
  baronTeam: 'A' | 'B' | null
  heraldA: number
  heraldB: number
  grubsA: number
  grubsB: number
}

export function readLolExtra(extra: Record<string, unknown> | null | undefined = {}): LolExtra {
  const src = safeRecord(extra)
  return {
    towersA: readNonNegativeInt(src.lolTowersA),
    towersB: readNonNegativeInt(src.lolTowersB),
    goldA: readNonNegativeNumber(src.lolGoldA),
    goldB: readNonNegativeNumber(src.lolGoldB),
    dragonsA: readDragonList(src.lolDragonsA),
    dragonsB: readDragonList(src.lolDragonsB),
    baronTeam: readTeamSide(src.lolBaronTeam),
    heraldA: readNonNegativeInt(src.lolHeraldA),
    heraldB: readNonNegativeInt(src.lolHeraldB),
    grubsA: readNonNegativeInt(src.lolGrubsA),
    grubsB: readNonNegativeInt(src.lolGrubsB)
  }
}

export interface RocketLeagueExtra {
  goalBannerTeam: 'A' | 'B' | null
  goalBannerAt: number | null
}

export function readRlExtra(
  extra: Record<string, unknown> | null | undefined = {}
): RocketLeagueExtra {
  const src = safeRecord(extra)
  const rawAt = src.rlGoalBannerAt
  return {
    goalBannerTeam: readTeamSide(src.rlGoalBannerTeam),
    goalBannerAt: typeof rawAt === 'number' && Number.isFinite(rawAt) && rawAt >= 0 ? rawAt : null
  }
}

export type EaFcPeriod = '1T' | 'INT' | '2T' | 'PRO' | 'PEN'

export const EAFC_PERIODS: ReadonlyArray<EaFcPeriod> = ['1T', 'INT', '2T', 'PRO', 'PEN']

const EAFC_PERIOD_SET: ReadonlySet<string> = new Set(EAFC_PERIODS)

export interface EaFcExtra {
  period: EaFcPeriod
  penaltiesA: number
  penaltiesB: number
  yellowA: number
  yellowB: number
  redA: number
  redB: number
}

export function readEaFcExtra(extra: Record<string, unknown> | null | undefined = {}): EaFcExtra {
  const src = safeRecord(extra)
  const rawPeriod = src.eafcPeriod
  return {
    period:
      typeof rawPeriod === 'string' && EAFC_PERIOD_SET.has(rawPeriod)
        ? (rawPeriod as EaFcPeriod)
        : '1T',
    penaltiesA: readNonNegativeInt(src.eafcPenaltiesA),
    penaltiesB: readNonNegativeInt(src.eafcPenaltiesB),
    yellowA: readNonNegativeInt(src.eafcYellowA),
    yellowB: readNonNegativeInt(src.eafcYellowB),
    redA: readNonNegativeInt(src.eafcRedA),
    redB: readNonNegativeInt(src.eafcRedB)
  }
}

export type FightingBracket = 'WINNERS' | 'LOSERS' | 'GRAND FINALS' | 'POOLS'

export const FIGHTING_BRACKETS: ReadonlyArray<FightingBracket> = [
  'WINNERS',
  'LOSERS',
  'GRAND FINALS',
  'POOLS'
]

const FIGHTING_BRACKET_SET: ReadonlySet<string> = new Set(FIGHTING_BRACKETS)

export type FightingFinish = 'KO' | 'PERFECT' | null

export interface FightingExtra {
  bracket: FightingBracket
  roundsA: number
  roundsB: number
  lastFinish: FightingFinish
  lastWinner: 'A' | 'B' | null
}

export function readFightingExtra(
  extra: Record<string, unknown> | null | undefined = {}
): FightingExtra {
  const src = safeRecord(extra)
  const rawBracket = src.fightingBracket
  const rawFinish = src.fightingLastFinish
  return {
    bracket:
      typeof rawBracket === 'string' && FIGHTING_BRACKET_SET.has(rawBracket)
        ? (rawBracket as FightingBracket)
        : 'WINNERS',
    roundsA: readNonNegativeInt(src.fightingRoundsA),
    roundsB: readNonNegativeInt(src.fightingRoundsB),
    lastFinish: rawFinish === 'KO' || rawFinish === 'PERFECT' ? rawFinish : null,
    lastWinner: readTeamSide(src.fightingLastWinner)
  }
}

export type GenericIconId = 'trophy' | 'kart-flag' | 'vr-headset' | 'gamepad' | 'pc-station'

export const GENERIC_ICON_PATHS: Record<GenericIconId, string> = {
  trophy: './assets/games/generic/trophy.svg',
  'kart-flag': './assets/games/generic/kart-flag.svg',
  'vr-headset': './assets/games/generic/vr-headset.svg',
  gamepad: './assets/games/generic/gamepad.svg',
  'pc-station': './assets/games/generic/pc-station.svg'
}

export interface GenericExtra {
  icon: GenericIconId
  unit: string
  counterLabel: string
  counterValue: number
  showClock: boolean
}

export function readGenericExtra(
  extra: Record<string, unknown> | null | undefined = {}
): GenericExtra {
  const src = safeRecord(extra)
  const rawIcon = src.genericIcon
  const icon: GenericIconId =
    typeof rawIcon === 'string' &&
    Object.prototype.hasOwnProperty.call(GENERIC_ICON_PATHS, rawIcon)
      ? (rawIcon as GenericIconId)
      : 'trophy'
  return {
    icon,
    unit: typeof src.genericUnit === 'string' ? src.genericUnit : 'PONTOS',
    counterLabel: typeof src.genericCounterLabel === 'string' ? src.genericCounterLabel : 'RODADA',
    counterValue: readNonNegativeInt(src.genericCounterValue, 1),
    showClock: typeof src.genericShowClock === 'boolean' ? src.genericShowClock : true
  }
}

// ---------------------------------------------------------------------------
// Overwatch 2 (OWCS)
// ---------------------------------------------------------------------------

export const OW2_MODES = ['CONTROL', 'ESCORT', 'HYBRID', 'PUSH', 'FLASHPOINT', 'CLASH'] as const
export type Ow2Mode = (typeof OW2_MODES)[number]
const OW2_MODE_SET: ReadonlySet<string> = new Set(OW2_MODES)

export interface Ow2Extra {
  mode: Ow2Mode
  progressA: string
  progressB: string
  checkpointsA: number
  checkpointsB: number
}

export function readOw2Extra(
  extra: Record<string, unknown> | null | undefined = {}
): Ow2Extra {
  const src = safeRecord(extra)
  const rawMode = src.ow2Mode
  return {
    mode:
      typeof rawMode === 'string' && OW2_MODE_SET.has(rawMode)
        ? (rawMode as Ow2Mode)
        : 'HYBRID',
    progressA: typeof src.ow2ProgressA === 'string' ? src.ow2ProgressA : '0m',
    progressB: typeof src.ow2ProgressB === 'string' ? src.ow2ProgressB : '0m',
    checkpointsA: readNonNegativeInt(src.ow2CheckpointsA, 0),
    checkpointsB: readNonNegativeInt(src.ow2CheckpointsB, 0)
  }
}

// ---------------------------------------------------------------------------
// Marvel Rivals (MRC)
// ---------------------------------------------------------------------------

export const MR_MODES = ['CONVOY', 'DOMINATION', 'CONVERGENCE'] as const
export type MarvelRivalsMode = (typeof MR_MODES)[number]
const MR_MODE_SET: ReadonlySet<string> = new Set(MR_MODES)

export interface MarvelRivalsExtra {
  mode: MarvelRivalsMode
  progressA: string
  progressB: string
  checkpointsA: number
  checkpointsB: number
  bansA: string[]
  bansB: string[]
}

function readBanList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .slice(0, 4)
}

export function readMarvelRivalsExtra(
  extra: Record<string, unknown> | null | undefined = {}
): MarvelRivalsExtra {
  const src = safeRecord(extra)
  const rawMode = src.mrMode
  return {
    mode:
      typeof rawMode === 'string' && MR_MODE_SET.has(rawMode)
        ? (rawMode as MarvelRivalsMode)
        : 'CONVOY',
    progressA: typeof src.mrProgressA === 'string' ? src.mrProgressA : '0%',
    progressB: typeof src.mrProgressB === 'string' ? src.mrProgressB : '0%',
    checkpointsA: readNonNegativeInt(src.mrCheckpointsA, 0),
    checkpointsB: readNonNegativeInt(src.mrCheckpointsB, 0),
    bansA: readBanList(src.mrBansA),
    bansB: readBanList(src.mrBansB)
  }
}

// ---------------------------------------------------------------------------
// Fortnite (FNCS — 1 ou 2 esquadrões com kills & assistências individuais)
// ---------------------------------------------------------------------------

export type FortniteSquadMode = 'single' | 'versus'

export interface FortnitePlayer {
  name: string
  kills: number
  assists: number
  alive: boolean
}

export const DEFAULT_FORTNITE_PLAYERS_A: ReadonlyArray<FortnitePlayer> = [
  { name: 'Player 1', kills: 0, assists: 0, alive: true },
  { name: 'Player 2', kills: 0, assists: 0, alive: true },
  { name: 'Player 3', kills: 0, assists: 0, alive: true },
  { name: 'Player 4', kills: 0, assists: 0, alive: true }
]

export const DEFAULT_FORTNITE_PLAYERS_B: ReadonlyArray<FortnitePlayer> = [
  { name: 'Rival 1', kills: 0, assists: 0, alive: true },
  { name: 'Rival 2', kills: 0, assists: 0, alive: true },
  { name: 'Rival 3', kills: 0, assists: 0, alive: true },
  { name: 'Rival 4', kills: 0, assists: 0, alive: true }
]

export interface FortniteExtra {
  squadMode: FortniteSquadMode
  squadSize: 1 | 2 | 3 | 4
  matchNumber: number
  stormPhase: number
  aliveRemaining: number
  placementA: number
  placementB: number
  pointsA: number
  pointsB: number
  playersA: FortnitePlayer[]
  playersB: FortnitePlayer[]
}

function readFortnitePlayers(
  raw: unknown,
  fallback: ReadonlyArray<FortnitePlayer>,
  targetSize: number
): FortnitePlayer[] {
  const source = Array.isArray(raw) ? raw : []
  const result: FortnitePlayer[] = []
  for (let i = 0; i < targetSize; i++) {
    const entry = source[i]
    const def = fallback[i] ?? { name: `Player ${i + 1}`, kills: 0, assists: 0, alive: true }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>
      result.push({
        name: typeof rec.name === 'string' && rec.name.trim().length > 0 ? rec.name : def.name,
        kills: readNonNegativeInt(rec.kills, 0),
        assists: readNonNegativeInt(rec.assists, 0),
        alive: typeof rec.alive === 'boolean' ? rec.alive : true
      })
    } else {
      result.push({ ...def })
    }
  }
  return result
}

export function readFortniteExtra(
  extra: Record<string, unknown> | null | undefined = {}
): FortniteExtra {
  const src = safeRecord(extra)
  const squadMode: FortniteSquadMode = src.fnSquadMode === 'versus' ? 'versus' : 'single'
  const rawSize = readNonNegativeInt(src.fnSquadSize, 4)
  const squadSize = (rawSize >= 1 && rawSize <= 4 ? rawSize : 4) as 1 | 2 | 3 | 4
  return {
    squadMode,
    squadSize,
    matchNumber: Math.max(1, readNonNegativeInt(src.fnMatchNumber, 1)),
    stormPhase: readNonNegativeInt(src.fnStormPhase, 1),
    aliveRemaining: Math.min(100, readNonNegativeInt(src.fnAliveRemaining, 100)),
    placementA: Math.min(100, Math.max(0, readNonNegativeInt(src.fnPlacementA, 0))),
    placementB: Math.min(100, Math.max(0, readNonNegativeInt(src.fnPlacementB, 0))),
    pointsA: readNonNegativeInt(src.fnPointsA, 0),
    pointsB: readNonNegativeInt(src.fnPointsB, 0),
    playersA: readFortnitePlayers(src.fnPlayersA, DEFAULT_FORTNITE_PLAYERS_A, squadSize),
    playersB: readFortnitePlayers(src.fnPlayersB, DEFAULT_FORTNITE_PLAYERS_B, squadSize)
  }
}

// ---------------------------------------------------------------------------
// Brawlhalla (BCX)
// ---------------------------------------------------------------------------

export const BRAWLHALLA_BRACKETS = ['WINNERS', 'LOSERS', 'GRAND FINALS', 'POOLS'] as const
export type BrawlhallaBracket = (typeof BRAWLHALLA_BRACKETS)[number]
const BRAWLHALLA_BRACKET_SET: ReadonlySet<string> = new Set(BRAWLHALLA_BRACKETS)

export type BrawlhallaMode = '1v1' | '2v2'

export interface BrawlhallaExtra {
  mode: BrawlhallaMode
  bracket: BrawlhallaBracket
  maxStocks: number
  stocksA: number
  stocksB: number
  legendA: string
  legendB: string
}

export function readBrawlhallaExtra(
  extra: Record<string, unknown> | null | undefined = {}
): BrawlhallaExtra {
  const src = safeRecord(extra)
  const rawBracket = src.bhBracket
  const maxStocks = Math.min(6, Math.max(1, readNonNegativeInt(src.bhMaxStocks, 3)))
  return {
    mode: src.bhMode === '2v2' ? '2v2' : '1v1',
    bracket:
      typeof rawBracket === 'string' && BRAWLHALLA_BRACKET_SET.has(rawBracket)
        ? (rawBracket as BrawlhallaBracket)
        : 'WINNERS',
    maxStocks,
    stocksA: Math.min(6, readNonNegativeInt(src.bhStocksA, maxStocks)),
    stocksB: Math.min(6, readNonNegativeInt(src.bhStocksB, maxStocks)),
    legendA: typeof src.bhLegendA === 'string' ? src.bhLegendA : 'Bodvar',
    legendB: typeof src.bhLegendB === 'string' ? src.bhLegendB : 'Val'
  }
}

// ---------------------------------------------------------------------------
// Presets embutidos (1 por GameTemplateId)
// ---------------------------------------------------------------------------

export interface BuiltInHudPreset {
  id: string
  name: string
  description: string
  templateId: GameTemplateId
  state: HudState
}

export const BUILT_IN_PRESETS: ReadonlyArray<BuiltInHudPreset> = [
  {
    id: 'builtin-valorant',
    name: 'Valorant — MD3 Padrão',
    description: 'Partida tática 5v5 em Ascent com lados ATK/DEF e histórico de rounds.',
    templateId: 'valorant',
    state: {
      templateId: 'valorant',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO3',
      currentMap: 'Ascent',
      teamA: {
        name: 'Time A',
        tag: 'TMA',
        color: '#17e2b6',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'ATK'
      },
      teamB: {
        name: 'Time B',
        tag: 'TMB',
        color: '#ff4655',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'DEF'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {},
      updatedAt: 0
    }
  },
  {
    id: 'builtin-cs2',
    name: 'CS2 — MD3 Padrão',
    description: 'Partida competitiva em Mirage com lados CT/TR e troca automática de half.',
    templateId: 'cs2',
    state: {
      templateId: 'cs2',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO3',
      currentMap: 'Mirage',
      teamA: {
        name: 'Time A',
        tag: 'TMA',
        color: '#3b82f6',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'CT'
      },
      teamB: {
        name: 'Time B',
        tag: 'TMB',
        color: '#f59e0b',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'TR'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {},
      updatedAt: 0
    }
  },
  {
    id: 'builtin-lol',
    name: 'League of Legends — MD3',
    description: "Summoner's Rift com controle de abates, torres, ouro, dragões, Arauto, Vastilarvas e Barão.",
    templateId: 'lol',
    state: {
      templateId: 'lol',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO3',
      currentMap: "Summoner's Rift",
      teamA: {
        name: 'Time Azul',
        tag: 'AZL',
        color: '#0ea5e9',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'AZUL'
      },
      teamB: {
        name: 'Time Vermelho',
        tag: 'VRM',
        color: '#ef4444',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'VERM'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {
        lolTowersA: 0,
        lolTowersB: 0,
        lolGoldA: 0,
        lolGoldB: 0,
        lolDragonsA: [],
        lolDragonsB: [],
        lolBaronTeam: null,
        lolHeraldA: 0,
        lolHeraldB: 0,
        lolGrubsA: 0,
        lolGrubsB: 0
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-rocket-league',
    name: 'Rocket League — MD5',
    description: 'Arena DFH Stadium com cronômetro regressivo de 5 minutos e banner de gol.',
    templateId: 'rocket-league',
    state: {
      templateId: 'rocket-league',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO5',
      currentMap: 'DFH Stadium',
      teamA: {
        name: 'Time Azul',
        tag: 'AZL',
        color: '#0ea5e9',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'AZUL'
      },
      teamB: {
        name: 'Time Laranja',
        tag: 'LRJ',
        color: '#f97316',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'LARANJA'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 300,
      clockRunning: false,
      extra: {
        rlGoalBannerTeam: null,
        rlGoalBannerAt: null
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-r6',
    name: 'Rainbow Six Siege — MD3',
    description: 'Partida tática em Oregon com lados ATK/DEF e ícones de desarmador.',
    templateId: 'r6',
    state: {
      templateId: 'r6',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO3',
      currentMap: 'Oregon',
      teamA: {
        name: 'Time A',
        tag: 'TMA',
        color: '#38bdf8',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'ATK'
      },
      teamB: {
        name: 'Time B',
        tag: 'TMB',
        color: '#f59e0b',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'DEF'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {},
      updatedAt: 0
    }
  },
  {
    id: 'builtin-eafc',
    name: 'EA FC — Jogo Único',
    description: 'Placar de futebol com período (1T/INT/2T/PRO/PEN), cartões e pênaltis.',
    templateId: 'eafc',
    state: {
      templateId: 'eafc',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO1',
      currentMap: 'Estádio Principal',
      teamA: {
        name: 'Casa',
        tag: 'CAS',
        color: '#10b981',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'CASA'
      },
      teamB: {
        name: 'Fora',
        tag: 'FOR',
        color: '#ef4444',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'FORA'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {
        eafcPeriod: '1T',
        eafcPenaltiesA: 0,
        eafcPenaltiesB: 0,
        eafcYellowA: 0,
        eafcYellowB: 0,
        eafcRedA: 0,
        eafcRedB: 0
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-fighting',
    name: 'Jogos de Luta — FT3',
    description: 'Formato First to 3 com chaveamento Winners/Losers, rounds e selo KO/Perfect.',
    templateId: 'fighting',
    state: {
      templateId: 'fighting',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'FT3',
      currentMap: 'Arena',
      teamA: {
        name: 'Player 1',
        tag: 'P1',
        color: '#f59e0b',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'P1'
      },
      teamB: {
        name: 'Player 2',
        tag: 'P2',
        color: '#ef4444',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'P2'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {
        fightingBracket: 'WINNERS',
        fightingRoundsA: 0,
        fightingRoundsB: 0,
        fightingLastFinish: null,
        fightingLastWinner: null
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-ow2',
    name: 'Overwatch 2 — OWCS',
    description: 'Layout OWCS com modos Control/Escort/Hybrid/Push, progresso e checkpoints.',
    templateId: 'ow2',
    state: {
      templateId: 'ow2',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO5',
      currentMap: "King's Row",
      teamA: {
        name: 'Team A',
        tag: 'TMA',
        color: '#f99e1a',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'ATK'
      },
      teamB: {
        name: 'Team B',
        tag: 'TMB',
        color: '#38bdf8',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'DEF'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 240,
      clockRunning: false,
      extra: {
        ow2Mode: 'HYBRID',
        ow2ProgressA: '0m',
        ow2ProgressB: '0m',
        ow2CheckpointsA: 0,
        ow2CheckpointsB: 0
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-marvel-rivals',
    name: 'Marvel Rivals — MRC',
    description: 'Layout MRC comic-cyber com Convoy/Domination/Convergence e hero bans.',
    templateId: 'marvel-rivals',
    state: {
      templateId: 'marvel-rivals',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO3',
      currentMap: 'Tokyo 2099: Shin-Shibuya',
      teamA: {
        name: 'Vanguard Squad',
        tag: 'VGD',
        color: '#facc15',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'ATK'
      },
      teamB: {
        name: 'Sentinel Force',
        tag: 'SNT',
        color: '#22d3ee',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'DEF'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 240,
      clockRunning: false,
      extra: {
        mrMode: 'CONVOY',
        mrProgressA: '0%',
        mrProgressB: '0%',
        mrCheckpointsA: 0,
        mrCheckpointsB: 0,
        mrBansA: [],
        mrBansB: []
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-fortnite',
    name: 'Fortnite — FNCS (2 Esquadrões)',
    description: 'Placar exclusivo para 1 ou 2 esquadrões com kills, assistências e status vivo/elim.',
    templateId: 'fortnite',
    state: {
      templateId: 'fortnite',
      tournamentName: 'Corujão FNCS GamerXP',
      seriesFormat: 'BO3',
      currentMap: 'Ilha Battle Royale',
      teamA: {
        name: 'Esquadrão Alpha',
        tag: 'ALP',
        color: '#38bdf8',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'SQ1'
      },
      teamB: {
        name: 'Esquadrão Omega',
        tag: 'OMG',
        color: '#a855f7',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'SQ2'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {
        fnSquadMode: 'versus',
        fnSquadSize: 4,
        fnMatchNumber: 1,
        fnStormPhase: 1,
        fnAliveRemaining: 100,
        fnPlacementA: 0,
        fnPlacementB: 0,
        fnPointsA: 0,
        fnPointsB: 0,
        fnPlayersA: DEFAULT_FORTNITE_PLAYERS_A.map((p) => ({ ...p })),
        fnPlayersB: DEFAULT_FORTNITE_PLAYERS_B.map((p) => ({ ...p }))
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-brawlhalla',
    name: 'Brawlhalla — BCX',
    description: 'Layout BCX 1v1/2v2 com stocks visuais, Legends, mapa e chaveamento.',
    templateId: 'brawlhalla',
    state: {
      templateId: 'brawlhalla',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO5',
      currentMap: 'Small Brawlhaven',
      teamA: {
        name: 'Player 1',
        tag: 'P1',
        color: '#facc15',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'P1'
      },
      teamB: {
        name: 'Player 2',
        tag: 'P2',
        color: '#f43f5e',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'P2'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 480,
      clockRunning: false,
      extra: {
        bhMode: '1v1',
        bhBracket: 'WINNERS',
        bhMaxStocks: 3,
        bhStocksA: 3,
        bhStocksB: 3,
        bhLegendA: 'Bodvar',
        bhLegendB: 'Val'
      },
      updatedAt: 0
    }
  },
  {
    id: 'builtin-generic',
    name: 'Corujão Genérico — Kart / VR',
    description: 'Template flexível para Corujão, Kart/Corrida, VR, consoles e torneios livres.',
    templateId: 'generic',
    state: {
      templateId: 'generic',
      tournamentName: 'Corujão GamerXP',
      seriesFormat: 'BO1',
      currentMap: 'Arena GamerXP',
      teamA: {
        name: 'Time A',
        tag: 'TMA',
        color: '#10b981',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'A'
      },
      teamB: {
        name: 'Time B',
        tag: 'TMB',
        color: '#38bdf8',
        logoUrl: null,
        score: 0,
        seriesScore: 0,
        side: 'B'
      },
      rounds: [],
      currentRound: 1,
      isOvertime: false,
      clockSeconds: 0,
      clockRunning: false,
      extra: {
        genericIcon: 'kart-flag',
        genericUnit: 'VOLTAS',
        genericCounterLabel: 'VOLTA',
        genericCounterValue: 1,
        genericShowClock: true
      },
      updatedAt: 0
    }
  }
]
