// Tipografia oficial dos campeonatos (100% offline, com fallback embutido .woff2).
import type { GameTemplateId } from './types'

export type HudFontPresetId =
  | 'auto'
  | 'teko'
  | 'barlow-condensed'
  | 'rajdhani'
  | 'chakra-petch'
  | 'cinzel'
  | 'montserrat'
  | 'exo2'
  | 'oswald'
  | 'kanit'
  | 'russo-one'
  | 'bebas-neue'
  | 'anton'
  | 'orbitron'
  | 'lilita-one'
  | 'bungee'

export interface OfficialGameFontInfo {
  championship: string
  officialName: string
  displayFamily: string
  uiFamily: string
}

export const GAME_OFFICIAL_FONT_INFO: Record<GameTemplateId, OfficialGameFontInfo> = {
  valorant: {
    championship: 'VCT',
    officialName: 'Tungsten / DIN Next (fallback: Teko + Barlow Condensed)',
    displayFamily: "'Tungsten', 'Teko', 'Barlow Condensed', sans-serif",
    uiFamily: "'DIN Next', 'Barlow Condensed', sans-serif"
  },
  cs2: {
    championship: 'ESL / BLAST Major',
    officialName: 'Stratum2 (fallback: Rajdhani + Chakra Petch)',
    displayFamily: "'Stratum2', 'Rajdhani', 'Chakra Petch', sans-serif",
    uiFamily: "'Rajdhani', 'Chakra Petch', sans-serif"
  },
  lol: {
    championship: 'Worlds / LTA',
    officialName: 'Beaufort for LOL / Fraktion (fallback: Cinzel + Barlow Condensed)',
    displayFamily: "'Beaufort for LOL', 'Cinzel', Georgia, serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  'rocket-league': {
    championship: 'RLCS',
    officialName: 'Futura Extra Bold (fallback: Montserrat + Exo 2)',
    displayFamily: "'Futura', 'Montserrat', 'Exo 2', sans-serif",
    uiFamily: "'Exo 2', 'Montserrat', sans-serif"
  },
  r6: {
    championship: 'Six Invitational',
    officialName: 'Scout Condensed (fallback: Oswald + Chakra Petch)',
    displayFamily: "'Scout Condensed', 'Oswald', 'Chakra Petch', sans-serif",
    uiFamily: "'Chakra Petch', 'Oswald', sans-serif"
  },
  eafc: {
    championship: 'FC Pro',
    officialName: 'Cruyff Sans Heavy Italic (fallback: Kanit)',
    displayFamily: "'Cruyff Sans', 'Kanit', sans-serif",
    uiFamily: "'Kanit', sans-serif"
  },
  fighting: {
    championship: 'EVO',
    officialName: 'Geometric Heavy (fallback: Russo One + Barlow Condensed)',
    displayFamily: "'Russo One', 'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  ow2: {
    championship: 'OWCS',
    officialName: 'BigNoodleTooOblique (fallback: Bebas Neue + Exo 2)',
    displayFamily: "'BigNoodleTooOblique', 'BigNoodleTitling', 'Bebas Neue', 'Exo 2', sans-serif",
    uiFamily: "'Exo 2', 'Barlow Condensed', sans-serif"
  },
  'marvel-rivals': {
    championship: 'MRC',
    officialName: 'Refrigerator Deluxe (fallback: Anton + Orbitron)',
    displayFamily: "'Refrigerator Deluxe', 'Anton', 'Orbitron', sans-serif",
    uiFamily: "'Orbitron', 'Rajdhani', sans-serif"
  },
  fortnite: {
    championship: 'FNCS',
    officialName: 'Burbank Big Condensed (fallback: Lilita One + Barlow Condensed)',
    displayFamily: "'Burbank Big Condensed', 'Lilita One', 'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  brawlhalla: {
    championship: 'BCX',
    officialName: 'BCX Arcade Display (fallback: Bungee + Exo 2)',
    displayFamily: "'Bungee', 'Exo 2', sans-serif",
    uiFamily: "'Exo 2', sans-serif"
  },
  generic: {
    championship: 'GamerXP',
    officialName: 'Personalizável (padrão: Barlow Condensed)',
    displayFamily: "'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  }
}

export interface HudFontOption {
  id: HudFontPresetId
  label: string
  reference: string
  displayFamily?: string
  uiFamily?: string
}

export const HUD_FONT_PRESETS: ReadonlyArray<HudFontOption> = [
  { id: 'auto', label: 'Automática (oficial do jogo)', reference: 'Usa a fonte do campeonato' },
  {
    id: 'barlow-condensed',
    label: 'Barlow Condensed',
    reference: 'Esports / UI clean',
    displayFamily: "'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  {
    id: 'teko',
    label: 'Teko (estilo VCT)',
    reference: 'Valorant / Tungsten',
    displayFamily: "'Teko', 'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  {
    id: 'rajdhani',
    label: 'Rajdhani (estilo CS2)',
    reference: 'ESL / BLAST Major',
    displayFamily: "'Rajdhani', 'Chakra Petch', sans-serif",
    uiFamily: "'Rajdhani', sans-serif"
  },
  {
    id: 'chakra-petch',
    label: 'Chakra Petch (tático)',
    reference: 'FPS futurista / R6 / CS2',
    displayFamily: "'Chakra Petch', sans-serif",
    uiFamily: "'Chakra Petch', sans-serif"
  },
  {
    id: 'cinzel',
    label: 'Cinzel (estilo Worlds)',
    reference: 'League of Legends / Beaufort',
    displayFamily: "'Cinzel', Georgia, serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  {
    id: 'montserrat',
    label: 'Montserrat (estilo RLCS)',
    reference: 'Rocket League / Futura',
    displayFamily: "'Montserrat', 'Exo 2', sans-serif",
    uiFamily: "'Exo 2', sans-serif"
  },
  {
    id: 'exo2',
    label: 'Exo 2 (sci-fi dinâmico)',
    reference: 'OWCS / RLCS / Arena',
    displayFamily: "'Exo 2', sans-serif",
    uiFamily: "'Exo 2', sans-serif"
  },
  {
    id: 'oswald',
    label: 'Oswald (estilo R6)',
    reference: 'Six Invitational / Scout',
    displayFamily: "'Oswald', 'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  {
    id: 'kanit',
    label: 'Kanit (estilo FC Pro)',
    reference: 'EA FC / Cruyff Sans',
    displayFamily: "'Kanit', sans-serif",
    uiFamily: "'Kanit', sans-serif"
  },
  {
    id: 'russo-one',
    label: 'Russo One (estilo EVO)',
    reference: 'Fighting Games / Arcade',
    displayFamily: "'Russo One', 'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  {
    id: 'bebas-neue',
    label: 'Bebas Neue (estilo OWCS)',
    reference: 'Overwatch 2 / BigNoodle',
    displayFamily: "'Bebas Neue', 'Exo 2', sans-serif",
    uiFamily: "'Exo 2', sans-serif"
  },
  {
    id: 'anton',
    label: 'Anton (estilo MRC)',
    reference: 'Marvel Rivals / Impact',
    displayFamily: "'Anton', 'Orbitron', sans-serif",
    uiFamily: "'Rajdhani', sans-serif"
  },
  {
    id: 'orbitron',
    label: 'Orbitron (cyber)',
    reference: 'Marvel Rivals / VR / Tech',
    displayFamily: "'Orbitron', 'Rajdhani', sans-serif",
    uiFamily: "'Rajdhani', sans-serif"
  },
  {
    id: 'lilita-one',
    label: 'Lilita One (estilo FNCS)',
    reference: 'Fortnite / Burbank',
    displayFamily: "'Lilita One', 'Barlow Condensed', sans-serif",
    uiFamily: "'Barlow Condensed', sans-serif"
  },
  {
    id: 'bungee',
    label: 'Bungee (estilo BCX)',
    reference: 'Brawlhalla / Kart / Arcade',
    displayFamily: "'Bungee', 'Exo 2', sans-serif",
    uiFamily: "'Exo 2', sans-serif"
  }
]

const FONT_PRESET_MAP = new Map<HudFontPresetId, HudFontOption>(
  HUD_FONT_PRESETS.map((opt) => [opt.id, opt])
)

export interface HudTypographyExtra {
  fontPreset: HudFontPresetId
  customFont: string
  textScale: number
}

export const HUD_TEXT_SCALE_MIN = 65
export const HUD_TEXT_SCALE_MAX = 140

export function sanitizeCustomFontName(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\x00-\x1f\x7f;{}\"'\\<>]/g, '').trim().slice(0, 64)
}

export function clampHudTextScale(value: unknown, fallback = 100): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(HUD_TEXT_SCALE_MAX, Math.max(HUD_TEXT_SCALE_MIN, Math.round(value)))
}

export function readHudTypographyExtra(
  extra: Record<string, unknown> | null | undefined = {}
): HudTypographyExtra {
  const src =
    typeof extra === 'object' && extra !== null && !Array.isArray(extra)
      ? (extra as Record<string, unknown>)
      : {}
  const rawPreset = src.hudFontPreset
  const fontPreset: HudFontPresetId =
    typeof rawPreset === 'string' && FONT_PRESET_MAP.has(rawPreset as HudFontPresetId)
      ? (rawPreset as HudFontPresetId)
      : 'auto'
  return {
    fontPreset,
    customFont: sanitizeCustomFontName(src.hudCustomFont),
    textScale: clampHudTextScale(src.hudTextScale, 100)
  }
}

export interface ResolvedHudTypography {
  displayFamily: string
  uiFamily: string
  textScale: number
  officialReference: string
  championship: string
}

export function resolveHudTypography(
  templateId: GameTemplateId,
  extra: Record<string, unknown> | null | undefined = {}
): ResolvedHudTypography {
  const official = GAME_OFFICIAL_FONT_INFO[templateId] ?? GAME_OFFICIAL_FONT_INFO.generic
  const parsed = readHudTypographyExtra(extra)
  const preset = FONT_PRESET_MAP.get(parsed.fontPreset)

  let displayFamily = official.displayFamily
  let uiFamily = official.uiFamily

  if (parsed.fontPreset !== 'auto' && preset?.displayFamily) {
    displayFamily = preset.displayFamily
    uiFamily = preset.uiFamily ?? preset.displayFamily
  }

  if (parsed.customFont) {
    displayFamily = `'${parsed.customFont}', ${displayFamily}`
  }

  return {
    displayFamily,
    uiFamily,
    textScale: parsed.textScale,
    officialReference: official.officialName,
    championship: official.championship
  }
}
