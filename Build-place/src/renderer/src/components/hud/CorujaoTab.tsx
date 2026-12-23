import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  MonitorPlay,
  Pause,
  Play,
  Power,
  Radio,
  Redo2,
  RefreshCw,
  Save,
  Trash2,
  Type,
  Undo2,
  Upload,
  X
} from 'lucide-react'
import type {
  DisplayInfo,
  GameTemplateId,
  HudAction,
  HudPreset,
  HudState,
  HudTeam,
  HudWindowStatus,
  ObsServerStatus,
  SeriesFormat,
  TeamLogoAsset
} from '@shared/types'
import {
  BRAWLHALLA_MAPS,
  BUILT_IN_PRESETS,
  CS2_MAPS,
  FORTNITE_MAPS,
  MARVEL_RIVALS_MAPS,
  OW2_MAPS,
  R6_MAPS,
  VALORANT_MAPS,
  readFortniteExtra
} from '@shared/hudPresets'
import {
  HUD_FONT_PRESETS,
  HUD_TEXT_SCALE_MAX,
  HUD_TEXT_SCALE_MIN,
  clampHudTextScale,
  readHudTypographyExtra,
  resolveHudTypography,
  sanitizeCustomFontName,
  type HudFontPresetId
} from '@shared/hudFonts'
import HudStage from './HudStage'
import GameExtraControls from './GameExtraControls'
import { cn } from '../../lib/cn'

export interface CorujaoTabProps {
  displays: DisplayInfo[]
  onRefreshDisplays: () => void
}

// ---------------------------------------------------------------------------
// Constantes (assets SEMPRE relativos: "./assets/..." — funciona sob file://)
// ---------------------------------------------------------------------------

const TEMPLATES: ReadonlyArray<{ id: GameTemplateId; name: string; icon: string }> = [
  { id: 'valorant', name: 'Valorant', icon: './assets/games/valorant/logo.svg' },
  { id: 'cs2', name: 'CS2', icon: './assets/games/cs2/logo.svg' },
  { id: 'lol', name: 'League of Legends', icon: './assets/games/lol/logo.svg' },
  { id: 'rocket-league', name: 'Rocket League', icon: './assets/games/rocket-league/logo.svg' },
  { id: 'r6', name: 'Rainbow Six', icon: './assets/games/r6/logo.svg' },
  { id: 'eafc', name: 'EA FC', icon: './assets/games/eafc/logo.svg' },
  { id: 'fighting', name: 'Jogos de Luta', icon: './assets/games/fighting/logo.svg' },
  { id: 'ow2', name: 'Overwatch 2', icon: './assets/games/ow2/logo.svg' },
  { id: 'marvel-rivals', name: 'Marvel Rivals', icon: './assets/games/marvel-rivals/logo.svg' },
  { id: 'fortnite', name: 'Fortnite', icon: './assets/games/fortnite/logo.svg' },
  { id: 'brawlhalla', name: 'Brawlhalla', icon: './assets/games/brawlhalla/logo.svg' },
  { id: 'generic', name: 'Genérico', icon: './assets/games/generic/trophy.svg' }
]

const ROUND_GAMES: ReadonlySet<GameTemplateId> = new Set(['valorant', 'cs2', 'r6'])

interface RoundAction {
  winType: string
  label: string
  icon: string
}

const ROUND_ACTIONS: Partial<Record<GameTemplateId, ReadonlyArray<RoundAction>>> = {
  valorant: [
    { winType: 'elimination', label: 'Eliminação', icon: './assets/games/valorant/round-elimination.svg' },
    { winType: 'spike_detonated', label: 'Spike explodiu', icon: './assets/games/valorant/round-spike-detonated.svg' },
    { winType: 'spike_defused', label: 'Spike desarmado', icon: './assets/games/valorant/round-spike-defused.svg' },
    { winType: 'time_expired', label: 'Tempo esgotado', icon: './assets/games/valorant/round-time-expired.svg' }
  ],
  cs2: [
    { winType: 'elimination', label: 'Eliminação', icon: './assets/games/cs2/round-elimination.svg' },
    { winType: 'bomb_exploded', label: 'Bomba explodiu', icon: './assets/games/cs2/round-bomb-exploded.svg' },
    { winType: 'bomb_defused', label: 'Bomba desarmada', icon: './assets/games/cs2/round-bomb-defused.svg' },
    { winType: 'time_expired', label: 'Tempo esgotado', icon: './assets/games/cs2/round-time-expired.svg' }
  ],
  r6: [
    { winType: 'elimination', label: 'Eliminação', icon: './assets/games/r6/round-elimination.svg' },
    { winType: 'defuser_planted', label: 'Desarmador plantado', icon: './assets/games/r6/round-defuser-planted.svg' },
    { winType: 'defuser_disabled', label: 'Desarmador inutilizado', icon: './assets/games/r6/round-defuser-disabled.svg' },
    { winType: 'time_expired', label: 'Tempo esgotado', icon: './assets/games/r6/round-time-expired.svg' }
  ]
}

interface MapChip {
  name: string
  image?: string
}

const MAP_CHIPS: Partial<Record<GameTemplateId, ReadonlyArray<MapChip>>> = {
  valorant: VALORANT_MAPS.map((entry) => ({ name: entry.name, image: entry.image })),
  cs2: CS2_MAPS.map((name) => ({ name })),
  r6: R6_MAPS.map((name) => ({ name })),
  ow2: OW2_MAPS.map((name) => ({ name })),
  'marvel-rivals': MARVEL_RIVALS_MAPS.map((name) => ({ name })),
  fortnite: FORTNITE_MAPS.map((name) => ({ name })),
  brawlhalla: BRAWLHALLA_MAPS.map((name) => ({ name }))
}

function cloneHudState(state: HudState): HudState {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(state)
    } catch {
      // Fallback para ambientes ou payloads não clonáveis via structuredClone.
    }
  }
  return JSON.parse(JSON.stringify(state)) as HudState
}

const HUD_TEXT_SCALE_QUICK_PRESETS: ReadonlyArray<number> = [85, 100, 115]

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, Math.round(value)))
}

function NumericField({
  value,
  min = 0,
  max = 9999,
  padTwo = false,
  disabled = false,
  ariaLabel,
  className,
  onChange
}: {
  value: number
  min?: number
  max?: number
  padTwo?: boolean
  disabled?: boolean
  ariaLabel?: string
  className?: string
  onChange: (next: number) => void
}) {
  const safeValue = clampInt(value, min, max)
  const format = (num: number) => (padTwo ? String(num).padStart(2, '0') : String(num))
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState(() => format(safeValue))
  const dirtyRef = useRef(false)

  const commit = () => {
    setFocused(false)
    if (!dirtyRef.current) {
      setDraft(format(safeValue))
      return
    }
    dirtyRef.current = false
    const trimmed = draft.trim()
    if (trimmed === '') {
      setDraft(format(safeValue))
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed)) {
      setDraft(format(safeValue))
      return
    }
    const next = clampInt(parsed, min, max)
    setDraft(format(next))
    if (next !== safeValue) {
      onChange(next)
    }
  }

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={1}
      disabled={disabled}
      aria-label={ariaLabel}
      value={focused ? draft : format(safeValue)}
      onFocus={(event) => {
        dirtyRef.current = false
        setFocused(true)
        setDraft(format(safeValue))
        event.currentTarget.select()
      }}
      onChange={(event) => {
        const raw = event.target.value
        dirtyRef.current = true
        setDraft(raw)
        if (raw.trim() === '') return
        const parsed = Number(raw)
        if (!Number.isFinite(parsed)) return
        if (parsed >= min) {
          dirtyRef.current = false
          onChange(clampInt(parsed, min, max))
        }
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur()
        }
      }}
      className={cn(
        'w-14 rounded-control border border-ink-700 bg-ink-950/80 px-1.5 py-1 text-center font-display text-sm font-bold tabular-nums text-ink-100 outline-none transition focus:border-brand-400 focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50',
        className
      )}
    />
  )
}

const SERIES_FORMATS: ReadonlyArray<SeriesFormat> = ['BO1', 'BO3', 'BO5', 'FT2', 'FT3']
const COLOR_SWATCHES = ['#10b981', '#38bdf8', '#a855f7', '#f59e0b', '#ef4444', '#f8fafc']

const BTN = 'gx-btn'
const BTN_SOFT = 'gx-btn gx-btn-ghost min-h-8 px-2.5 text-xs'
const INPUT = 'gx-field'
const SECTION_TITLE = 'gx-section-title mb-3'

// ---------------------------------------------------------------------------
// Helpers de estado imutável
// ---------------------------------------------------------------------------

type MatchPatch = Partial<
  Pick<HudState, 'tournamentName' | 'seriesFormat' | 'currentMap' | 'isOvertime' | 'clockSeconds' | 'clockRunning' | 'extra'>
>

function patchTeam(state: HudState, team: 'A' | 'B', patch: Partial<HudTeam>): HudState {
  return team === 'A'
    ? { ...state, teamA: { ...state.teamA, ...patch } }
    : { ...state, teamB: { ...state.teamB, ...patch } }
}

function Section({
  title,
  caption,
  badge,
  children
}: {
  title: string
  caption: string
  badge?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="gx-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-800 px-4 py-3">
        <div className="min-w-0">
          <h2 className="gx-title text-base">{title}</h2>
          <p className="text-xs text-ink-400">{caption}</p>
        </div>
        {badge}
      </div>
      <div className="p-4">{children}</div>
    </section>
  )
}

/** Ação ao vivo do placar: número grande entre botões − / + de 36px. */
function ScoreStep({
  label,
  value,
  disabled,
  onChange,
  tone
}: {
  label: string
  value: number
  disabled: boolean
  onChange: (next: number) => void
  tone?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-16 shrink-0 truncate text-xs text-ink-400" title={label}>
        {label}
      </span>
      <button
        type="button"
        className="gx-btn h-9 w-9 p-0 text-lg"
        disabled={disabled || value <= 0}
        aria-label={`Diminuir ${label}`}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <span
        className={cn(
          'gx-clock min-w-10 text-center text-2xl text-ink-50',
          tone
        )}
      >
        {value}
      </span>
      <button
        type="button"
        className="gx-btn h-9 w-9 p-0 text-lg"
        disabled={disabled}
        aria-label={`Aumentar ${label}`}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

export default function CorujaoTab({ displays, onRefreshDisplays }: CorujaoTabProps) {
  const [hud, setHud] = useState<HudState | null>(null)
  const [status, setStatus] = useState<HudWindowStatus | null>(null)
  const [presets, setPresets] = useState<HudPreset[]>([])
  const [logos, setLogos] = useState<TeamLogoAsset[]>([])
  const [error, setError] = useState<string | null>(null)
  const [selectedDisplayId, setSelectedDisplayId] = useState<number | null>(null)
  const [presetName, setPresetName] = useState('')
  const [resetArmed, setResetArmed] = useState(false)
  const [resetSeries, setResetSeries] = useState(false)
  const [endCorujaoArmed, setEndCorujaoArmed] = useState(false)
  const [customFontFocused, setCustomFontFocused] = useState(false)
  const [customFontDraft, setCustomFontDraft] = useState('')
  const [selectedRoundNumber, setSelectedRoundNumber] = useState<number | null>(null)
  const [obsStatus, setObsStatus] = useState<ObsServerStatus | null>(null)
  const [obsBusy, setObsBusy] = useState(false)
  const [copiedObsUrl, setCopiedObsUrl] = useState(false)
  const mountedRef = useRef(true)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingMutationsRef = useRef(0)
  const mutationSeqRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  const fail = useCallback((err: unknown, fallback: string) => {
    setError(err instanceof Error && err.message ? err.message : fallback)
  }, [])

  const refreshLogos = useCallback(() => {
    if (!window.gamerxp) return
    window.gamerxp.listTeamLogos().then(setLogos).catch((err) => fail(err, 'Falha ao recarregar logos.'))
  }, [fail])

  const refreshPresets = useCallback(() => {
    if (!window.gamerxp) return
    window.gamerxp.listPresets().then(setPresets).catch((err) => fail(err, 'Falha ao recarregar presets.'))
  }, [fail])

  // Sync inicial + assinaturas push com guardas anti-race.
  useEffect(() => {
    if (!window.gamerxp) {
      setError('API local indisponível — abra o app pelo Electron para controlar o HUD.')
      return
    }

    const api = window.gamerxp
    let cancelled = false
    let receivedHudPush = false
    let receivedStatusPush = false
    let receivedObsPush = false

    api
      .getHudState()
      .then((state) => {
        if (!cancelled && !receivedHudPush) setHud(state)
      })
      .catch((err) => {
        if (!cancelled) fail(err, 'Falha ao carregar o estado do HUD.')
      })

    api
      .getHudWindowStatus()
      .then((next) => {
        if (!cancelled && !receivedStatusPush) setStatus(next)
      })
      .catch((err) => {
        if (!cancelled) fail(err, 'Falha ao carregar o status da janela HUD.')
      })

    api
      .getObsStatus()
      .then((next) => {
        if (!cancelled && !receivedObsPush) setObsStatus(next)
      })
      .catch((err) => {
        if (!cancelled) fail(err, 'Falha ao carregar o status do servidor OBS.')
      })

    api
      .listPresets()
      .then((list) => {
        if (!cancelled) setPresets(list)
      })
      .catch((err) => {
        if (!cancelled) fail(err, 'Falha ao carregar os presets.')
      })

    api
      .listTeamLogos()
      .then((list) => {
        if (!cancelled) setLogos(list)
      })
      .catch((err) => {
        if (!cancelled) fail(err, 'Falha ao carregar as logos salvas.')
      })

    const unsubscribeState = api.onHudStateUpdate((state) => {
      if (cancelled) return
      receivedHudPush = true
      if (pendingMutationsRef.current > 0) return
      setHud(state)
    })

    const unsubscribeStatus = api.onHudWindowStatus((next) => {
      if (cancelled) return
      receivedStatusPush = true
      setStatus(next)
    })

    const unsubscribeObs = api.onObsStatus((next) => {
      if (cancelled) return
      receivedObsPush = true
      setObsStatus(next)
    })

    return () => {
      cancelled = true
      unsubscribeState()
      unsubscribeStatus()
      unsubscribeObs()
    }
  }, [fail])

  // Pré-seleciona o primeiro monitor auxiliar (!isPrimary) quando disponível.
  useEffect(() => {
    setSelectedDisplayId((current) => {
      if (current !== null && displays.some((display) => display.id === current)) return current
      return displays.find((display) => !display.isPrimary)?.id ?? displays[0]?.id ?? null
    })
  }, [displays])

  // Limpa a seleção de round ao trocar o template ou quando o round não existe mais.
  useEffect(() => {
    setSelectedRoundNumber(null)
  }, [hud?.templateId])

  useEffect(() => {
    if (selectedRoundNumber === null) return
    if (!hud || !hud.rounds.some((round) => round.roundNumber === selectedRoundNumber)) {
      setSelectedRoundNumber(null)
    }
  }, [hud, selectedRoundNumber])

  /** Despacha uma ação e espelha o estado retornado no preview sem sobrescrever mutações mais novas. */
  const runHudMutation = useCallback(
    (request: () => Promise<HudState>, fallbackError: string) => {
      if (!window.gamerxp) return
      const seq = ++mutationSeqRef.current
      pendingMutationsRef.current += 1
      request()
        .then((next) => {
          pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1)
          if (seq === mutationSeqRef.current) {
            setHud(next)
          }
        })
        .catch((err) => {
          pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1)
          fail(err, fallbackError)
          if (pendingMutationsRef.current === 0 && window.gamerxp) {
            window.gamerxp
              .getHudState()
              .then(setHud)
              .catch(() => {
                // Ignora erro secundário de ressincronização.
              })
          }
        })
    },
    [fail]
  )

  const dispatch = useCallback(
    (action: HudAction) => {
      if (!window.gamerxp) return
      const api = window.gamerxp
      runHudMutation(() => api.dispatchHudAction(action), 'Falha ao aplicar a ação no HUD.')
    },
    [runHudMutation]
  )

  const updateTeam = useCallback(
    (team: 'A' | 'B', patch: Partial<HudTeam>) => {
      setHud((prev) => (prev ? patchTeam(prev, team, patch) : prev))
      dispatch({ type: 'UPDATE_TEAMS', [team === 'A' ? 'teamA' : 'teamB']: patch })
    },
    [dispatch]
  )

  const updateMatch = useCallback(
    (patch: MatchPatch) => {
      setHud((prev) =>
        prev
          ? {
              ...prev,
              ...patch,
              extra: patch.extra ? { ...prev.extra, ...patch.extra } : prev.extra
            }
          : prev
      )
      dispatch({ type: 'UPDATE_MATCH', ...patch })
    },
    [dispatch]
  )

  const updateExtra = useCallback(
    (patch: Record<string, unknown>) => {
      updateMatch({ extra: patch })
    },
    [updateMatch]
  )

  const adjustScore = useCallback(
    (team: 'A' | 'B', delta: number, target: 'score' | 'seriesScore' = 'score') => {
      dispatch({ type: 'ADJUST_SCORE', team, delta, target })
    },
    [dispatch]
  )

  const addRound = useCallback(
    (winner: 'A' | 'B', winType: string) => {
      if (!hud) return
      const winnerSide = (winner === 'A' ? hud.teamA.side : hud.teamB.side) ?? ''
      dispatch({ type: 'ADD_ROUND', winner, winType, winnerSide })
    },
    [hud, dispatch]
  )

  const undo = useCallback(() => {
    if (!window.gamerxp) return
    const api = window.gamerxp
    runHudMutation(() => api.undoHud(), 'Falha ao desfazer.')
  }, [runHudMutation])

  const redo = useCallback(() => {
    if (!window.gamerxp) return
    const api = window.gamerxp
    runHudMutation(() => api.redoHud(), 'Falha ao refazer.')
  }, [runHudMutation])

  const swapSides = useCallback(() => dispatch({ type: 'SWAP_SIDES' }), [dispatch])

  const toggleClock = useCallback(() => {
    if (!hud) return
    updateMatch({ clockRunning: !hud.clockRunning })
  }, [hud, updateMatch])

  const quickScore = useCallback(
    (team: 'A' | 'B') => {
      if (!hud) return
      if (hud.templateId === 'fortnite') {
        const fn = readFortniteExtra(hud.extra)
        if (team === 'B' && fn.squadMode === 'single') return
        const key = team === 'A' ? 'fnPointsA' : 'fnPointsB'
        const current = team === 'A' ? fn.pointsA : fn.pointsB
        updateExtra({ [key]: current + 1 })
        return
      }
      if (ROUND_GAMES.has(hud.templateId)) addRound(team, 'elimination')
      else adjustScore(team, 1)
    },
    [hud, addRound, adjustScore, updateExtra]
  )

  // Atalhos de teclado — ignorados quando o foco está em campo de texto.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      if (event.defaultPrevented) return
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
      if (!window.gamerxp) return

      const key = event.key.toLowerCase()

      if ((event.ctrlKey || event.metaKey) && key === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          redo()
        } else {
          undo()
        }
        return
      }
      if ((event.ctrlKey || event.metaKey) && key === 'y') {
        event.preventDefault()
        redo()
        return
      }
      if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
        if (key === 'a') {
          event.preventDefault()
          quickScore('A')
          return
        }
        if (key === 'b') {
          event.preventDefault()
          quickScore('B')
          return
        }
        if (key === 's') {
          event.preventDefault()
          swapSides()
          return
        }
      }
      if (event.code === 'Space' || event.key === ' ') {
        if (tag === 'BUTTON' || tag === 'A') return
        event.preventDefault()
        toggleClock()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [undo, redo, quickScore, swapSides, toggleClock])

  const isOpen = status?.isOpen ?? false
  const selectedDisplay = displays.find((display) => display.id === selectedDisplayId)
  const testMode = displays.length <= 1 || (selectedDisplay?.isPrimary ?? false)
  const activeTemplate = hud?.templateId ?? 'valorant'
  const activeRoundActions = ROUND_ACTIONS[activeTemplate]
  const activeMapChips = MAP_CHIPS[activeTemplate]
  const typographyExtra = readHudTypographyExtra(hud?.extra)
  const resolvedTypography = resolveHudTypography(activeTemplate, hud?.extra)
  const clockMinutes = Math.floor((hud?.clockSeconds ?? 0) / 60)
  const clockSecs = (hud?.clockSeconds ?? 0) % 60

  const openHud = useCallback(() => {
    if (!window.gamerxp) return
    const api = window.gamerxp
    api
      .openHudWindow(selectedDisplayId ?? undefined)
      .then(() => api.getHudWindowStatus().then(setStatus))
      .catch((err) => fail(err, 'Falha ao abrir o HUD.'))
  }, [selectedDisplayId, fail])

  const closeHud = useCallback(() => {
    if (!window.gamerxp) return
    const api = window.gamerxp
    api
      .closeHudWindow()
      .then(() => api.getHudWindowStatus().then(setStatus))
      .catch((err) => fail(err, 'Falha ao fechar o HUD.'))
  }, [fail])

  const confirmEndCorujao = useCallback(() => {
    if (!window.gamerxp) return
    const api = window.gamerxp
    if (status?.isOpen) {
      api
        .closeHudWindow()
        .then(() => api.getHudWindowStatus().then(setStatus))
        .catch((err) => fail(err, 'Falha ao fechar o HUD ao encerrar o Corujão.'))
    }
    setHud((prev) => (prev ? { ...prev, clockRunning: false } : prev))
    dispatch({ type: 'RESET_MATCH', resetSeries: true })
    setEndCorujaoArmed(false)
    setResetArmed(false)
  }, [status?.isOpen, dispatch, fail])

  const toggleObsServer = useCallback(() => {
    if (!window.gamerxp || obsBusy) return
    const api = window.gamerxp
    const isRunning = obsStatus?.running ?? false
    setObsBusy(true)
    const request = isRunning ? api.stopObsServer() : api.startObsServer()
    request
      .then((next) => {
        setObsStatus(next)
      })
      .catch((err) => {
        fail(err, isRunning ? 'Falha ao parar o servidor OBS.' : 'Falha ao iniciar o servidor OBS.')
      })
      .finally(() => {
        setObsBusy(false)
      })
  }, [obsBusy, obsStatus?.running, fail])

  const copyObsUrl = useCallback(async () => {
    if (!obsStatus?.url) return
    try {
      if (!navigator.clipboard?.writeText) return
      await navigator.clipboard.writeText(obsStatus.url)
      if (!mountedRef.current) return
      setCopiedObsUrl(true)
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopiedObsUrl(false)
        copyTimerRef.current = null
      }, 2000)
    } catch (err) {
      fail(err, 'Não foi possível copiar a URL do OBS.')
    }
  }, [obsStatus?.url, fail])

  const pickLogo = useCallback(
    (team: 'A' | 'B') => {
      if (!window.gamerxp) return
      window.gamerxp
        .pickTeamLogo()
        .then((result) => {
          if (result.ok && result.logo) {
            updateTeam(team, { logoUrl: result.logo.dataUrl })
            refreshLogos()
          }
        })
        .catch((err) => fail(err, 'Falha ao selecionar a logo.'))
    },
    [updateTeam, refreshLogos, fail]
  )

  const savePreset = useCallback(() => {
    if (!window.gamerxp || !hud) return
    const name = presetName.trim() || `Preset ${hud.templateId}`
    window.gamerxp
      .savePreset({ name, templateId: hud.templateId, state: hud })
      .then(() => {
        setPresetName('')
        refreshPresets()
      })
      .catch((err) => fail(err, 'Falha ao salvar o preset.'))
  }, [hud, presetName, refreshPresets, fail])

  const renderTeamCard = (team: 'A' | 'B') => {
    const t = team === 'A' ? hud?.teamA : hud?.teamB
    const disabled = !hud
    const label = team === 'A' ? 'Equipe A' : 'Equipe B'

    return (
      <div className="gx-card min-w-0 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold" style={{ color: t?.color }}>
            {label}
          </p>
          <span className="gx-badge">{team === 'A' ? 'ESQUERDA' : 'DIREITA'}</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="gx-section-title">Nome</span>
            <input
              className={INPUT}
              value={t?.name ?? ''}
              disabled={disabled}
              maxLength={60}
              onChange={(event) => updateTeam(team, { name: event.target.value })}
            />
          </label>
          <label className="space-y-1">
            <span className="gx-section-title">Tag (máx. 5)</span>
            <input
              className={INPUT}
              value={t?.tag ?? ''}
              disabled={disabled}
              maxLength={5}
              onChange={(event) => updateTeam(team, { tag: event.target.value.slice(0, 5) })}
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="gx-section-title">Cor</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={t?.color ?? '#ffffff'}
                disabled={disabled}
                onChange={(event) => updateTeam(team, { color: event.target.value })}
                className="h-9 w-12 shrink-0 cursor-pointer rounded border border-ink-700 bg-ink-950 p-0.5 disabled:opacity-50"
              />
              <div className="flex flex-wrap gap-1.5">
                {COLOR_SWATCHES.map((color) => (
                  <button
                    key={color}
                    type="button"
                    disabled={disabled}
                    title={color}
                    onClick={() => updateTeam(team, { color })}
                    className={cn(
                      'h-5 w-5 rounded-full border-2 transition disabled:opacity-40',
                      t?.color?.toLowerCase() === color ? 'border-white' : 'border-ink-700 hover:border-ink-400'
                    )}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>
          </label>
          <label className="space-y-1">
            <span className="gx-section-title">Lado</span>
            <input
              className={INPUT}
              value={t?.side ?? ''}
              disabled={disabled}
              maxLength={10}
              placeholder="ATK"
              onChange={(event) => updateTeam(team, { side: event.target.value })}
            />
          </label>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-control border border-ink-800 bg-ink-950/50 px-3 py-2">
            <span className="gx-section-title !mb-0">Placar</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={disabled || (t?.score ?? 0) <= 0}
                onClick={() => updateTeam(team, { score: Math.max(0, (t?.score ?? 0) - 1) })}
              >
                <span className="text-base leading-none">−</span>
              </button>
              <NumericField
                value={t?.score ?? 0}
                min={0}
                max={9999}
                disabled={disabled}
                ariaLabel={`Placar ${label}`}
                className="w-16"
                onChange={(score) => updateTeam(team, { score })}
              />
              <button
                type="button"
                className={BTN_SOFT}
                disabled={disabled}
                onClick={() => updateTeam(team, { score: Math.min(9999, (t?.score ?? 0) + 1) })}
              >
                <span className="text-base leading-none">+</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-control border border-ink-800 bg-ink-950/50 px-3 py-2">
            <span className="gx-section-title !mb-0">Placar da série</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={BTN_SOFT}
                disabled={disabled || (t?.seriesScore ?? 0) <= 0}
                onClick={() => adjustScore(team, -1, 'seriesScore')}
              >
                <span className="text-base leading-none">−</span>
              </button>
              <NumericField
                value={t?.seriesScore ?? 0}
                min={0}
                max={99}
                disabled={disabled}
                ariaLabel={`Placar da série ${label}`}
                className="w-14"
                onChange={(seriesScore) => updateTeam(team, { seriesScore })}
              />
              <button
                type="button"
                className={BTN_SOFT}
                disabled={disabled}
                onClick={() => adjustScore(team, 1, 'seriesScore')}
              >
                <span className="text-base leading-none">+</span>
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-ink-800 pt-3">
          <p className={SECTION_TITLE}>Logo local</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_SOFT} disabled={disabled} onClick={() => pickLogo(team)}>
              <Upload size={12} /> Enviar Logo
            </button>
            <button
              type="button"
              className={BTN_SOFT}
              disabled={disabled || !t?.logoUrl}
              onClick={() => updateTeam(team, { logoUrl: null })}
            >
              <Trash2 size={12} /> Remover Logo
            </button>
          </div>

          {logos.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {logos.map((logo) => (
                <div
                  key={logo.id}
                  className="group relative flex h-10 w-10 items-center justify-center rounded-md border border-ink-700 bg-ink-950/60 p-1"
                  title={logo.name}
                >
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => updateTeam(team, { logoUrl: logo.dataUrl })}
                    className="flex h-full w-full items-center justify-center disabled:opacity-40"
                  >
                    <img src={logo.dataUrl} alt={logo.name} className="h-full w-full object-contain" />
                  </button>
                  <button
                    type="button"
                    title={`Excluir ${logo.name}`}
                    onClick={() => {
                      if (!window.gamerxp) return
                      window.gamerxp
                        .deleteTeamLogo(logo.id)
                        .then(refreshLogos)
                        .catch((err) => fail(err, 'Falha ao excluir a logo.'))
                    }}
                    className="absolute -right-1.5 -top-1.5 hidden h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white group-hover:flex"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <section className="space-y-5">
      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-control border border-amber-500/20 bg-amber-500/5 px-4 py-2 text-xs text-amber-200/80">
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="shrink-0 rounded p-0.5 transition hover:bg-amber-500/10 hover:text-amber-100"
            title="Dispensar aviso"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Prévia ao vivo em destaque, templates e placar de transmissão */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <Section
          title="Prévia ao vivo"
          caption="Exatamente o que vai para o monitor auxiliar"
          badge={
            <span
              className={cn(
                'gx-badge',
                isOpen
                  ? 'border-brand-400/40 bg-brand-500/10 text-brand-300'
                  : 'border-ink-700 bg-ink-800/70 text-ink-400'
              )}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  isOpen ? 'animate-pulse bg-brand-400' : 'bg-ink-500'
                )}
              />
              {isOpen ? 'NO AR' : 'OFFLINE'}
            </span>
          }
        >
          <div className="mx-auto max-w-5xl">
            {hud ? (
              <div className="gx-hud-isolate">
                <HudStage
                  state={hud}
                  compact
                  onRoundClick={(rn) =>
                    setSelectedRoundNumber((prev) => (prev === rn ? null : rn))
                  }
                  selectedRoundNumber={selectedRoundNumber}
                />
              </div>
            ) : (
              <div className="flex aspect-video w-full items-center justify-center rounded-control bg-ink-950 text-xs text-ink-500">
                Carregando prévia do HUD…
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink-800 pt-3">
            <button type="button" className="gx-btn" disabled={!hud} onClick={toggleClock}>
              {hud?.clockRunning ? <Pause size={14} /> : <Play size={14} />}
              {hud?.clockRunning ? 'Pausar' : 'Iniciar'}
            </button>
            <div className="inline-flex items-center gap-1">
              <NumericField
                value={clockMinutes}
                min={0}
                max={999}
                padTwo
                disabled={!hud}
                ariaLabel="Minutos do cronômetro"
                className="w-14"
                onChange={(mm) => updateMatch({ clockSeconds: mm * 60 + clockSecs })}
              />
              <span className="font-display text-lg font-bold text-ink-400">:</span>
              <NumericField
                value={clockSecs}
                min={0}
                max={59}
                padTwo
                disabled={!hud}
                ariaLabel="Segundos do cronômetro"
                className="w-14"
                onChange={(ss) => updateMatch({ clockSeconds: clockMinutes * 60 + ss })}
              />
            </div>
            <button
              type="button"
              className={BTN_SOFT}
              disabled={!hud}
              onClick={() => updateMatch({ clockSeconds: Math.max(0, (hud?.clockSeconds ?? 0) - 60) })}
            >
              −1m
            </button>
            <button
              type="button"
              className={BTN_SOFT}
              disabled={!hud}
              onClick={() => updateMatch({ clockSeconds: (hud?.clockSeconds ?? 0) + 60 })}
            >
              +1m
            </button>
            <button
              type="button"
              className={BTN_SOFT}
              disabled={!hud}
              onClick={() => updateMatch({ clockSeconds: 0, clockRunning: false })}
            >
              Zerar
            </button>
            <button
              type="button"
              className={cn(BTN_SOFT, hud?.isOvertime && 'border-rose-500/40 bg-rose-500/10 text-rose-300')}
              disabled={!hud}
              onClick={() => updateMatch({ isOvertime: !hud?.isOvertime })}
            >
              Overtime {hud?.isOvertime ? 'ON' : 'OFF'}
            </button>
            <div className="ml-auto flex flex-wrap gap-2">
              <button type="button" className="gx-btn" onClick={openHud} disabled={isOpen}>
                <Eye size={13} /> Abrir HUD
              </button>
              <button type="button" className="gx-btn" onClick={closeHud} disabled={!isOpen}>
                <EyeOff size={13} /> Fechar HUD
              </button>
            </div>
          </div>
        </Section>

        <div className="space-y-4">
          <Section title="Templates" caption="12 jogos prontos para transmissão">
            <div className="grid grid-cols-2 gap-1.5">
              {TEMPLATES.map((template) => {
                const active = activeTemplate === template.id
                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => dispatch({ type: 'SET_TEMPLATE', templateId: template.id })}
                    title={template.name}
                    aria-pressed={active}
                    className={cn(
                      'flex min-w-0 flex-col items-center gap-1.5 rounded-control border px-2 py-2 text-center transition-colors',
                      active
                        ? 'border-brand-400/50 bg-brand-500/10'
                        : 'border-ink-800 bg-ink-950/50 hover:border-ink-600'
                    )}
                  >
                    <span className="flex h-8 w-full items-center justify-center">
                      <img src={template.icon} alt="" className="h-7 w-14 object-contain" />
                    </span>
                    <span
                      className={cn(
                        'w-full truncate text-xs',
                        active ? 'text-brand-200' : 'text-ink-300'
                      )}
                    >
                      {template.name}
                    </span>
                  </button>
                )
              })}
            </div>
          </Section>

          <Section title="Placar ao vivo" caption="Ajuste rápido durante a partida">
            <div className="space-y-3">
              <ScoreStep
                label={hud ? `A · ${hud.teamA.name}` : 'Equipe A'}
                value={hud?.teamA.score ?? 0}
                disabled={!hud}
                tone="text-brand-300"
                onChange={(next) => updateTeam('A', { score: next })}
              />
              <ScoreStep
                label={hud ? `B · ${hud.teamB.name}` : 'Equipe B'}
                value={hud?.teamB.score ?? 0}
                disabled={!hud}
                tone="text-royal-300"
                onChange={(next) => updateTeam('B', { score: next })}
              />
              <div className="grid grid-cols-3 gap-1.5 border-t border-ink-800 pt-3">
                <button type="button" className={BTN_SOFT} onClick={undo}>
                  <Undo2 size={12} /> Desfazer
                </button>
                <button type="button" className={BTN_SOFT} onClick={redo}>
                  <Redo2 size={12} /> Refazer
                </button>
                <button type="button" className={BTN_SOFT} disabled={!hud} onClick={swapSides}>
                  <ArrowLeftRight size={12} /> Inverter
                </button>
              </div>
            </div>
          </Section>
        </div>
      </div>

      {/* Tipografia & Escala do HUD */}
      <Section
        title="Tipografia & Escala do HUD"
        caption="Fonte do campeonato, fonte local opcional e escala de texto ao vivo"
        badge={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-ink-700 bg-ink-900/70 px-2.5 py-1 text-xs text-ink-300">
            <Type size={12} className="shrink-0 text-brand-400" />
            <span className="font-semibold text-ink-100">{resolvedTypography.championship}</span>
            <span className="text-ink-500">·</span>
            <span className="max-w-[280px] truncate text-ink-400" title={resolvedTypography.officialReference}>
              {resolvedTypography.officialReference}
            </span>
          </span>
        }
      >
        <div className="grid gap-3 md:grid-cols-3 md:items-end">
          <label className="space-y-1">
            <span className="gx-section-title">Preset de fonte</span>
            <select
              className={INPUT}
              disabled={!hud}
              value={typographyExtra.fontPreset}
              onChange={(event) => {
                const presetId = event.target.value as HudFontPresetId
                if (presetId !== 'auto') {
                  setCustomFontDraft('')
                  updateExtra({ hudFontPreset: presetId, hudCustomFont: '' })
                } else {
                  updateExtra({ hudFontPreset: presetId })
                }
              }}
            >
              {HUD_FONT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="gx-section-title">Fonte customizada (Windows)</span>
            <div className="flex items-center gap-1.5">
              <input
                className={INPUT}
                disabled={!hud}
                maxLength={64}
                placeholder="Ex: Segoe UI, Impact (opcional)"
                value={customFontFocused ? customFontDraft : typographyExtra.customFont}
                onFocus={() => {
                  setCustomFontFocused(true)
                  setCustomFontDraft(typographyExtra.customFont)
                }}
                onChange={(event) => {
                  const raw = event.target.value
                  setCustomFontDraft(raw)
                  updateExtra({ hudCustomFont: sanitizeCustomFontName(raw) })
                }}
                onBlur={() => {
                  const cleaned = sanitizeCustomFontName(customFontDraft)
                  setCustomFontFocused(false)
                  setCustomFontDraft(cleaned)
                  if (cleaned !== typographyExtra.customFont) {
                    updateExtra({ hudCustomFont: cleaned })
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.currentTarget.blur()
                  }
                }}
              />
              {typographyExtra.customFont && (
                <button
                  type="button"
                  disabled={!hud}
                  title="Limpar fonte customizada"
                  className={BTN_SOFT}
                  onClick={() => {
                    setCustomFontDraft('')
                    updateExtra({ hudCustomFont: '' })
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </label>

          <div className="space-y-1">
            <span className="gx-section-title">
              Escala do texto ({HUD_TEXT_SCALE_MIN}%–{HUD_TEXT_SCALE_MAX}%)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1">
                <NumericField
                  value={typographyExtra.textScale}
                  min={HUD_TEXT_SCALE_MIN}
                  max={HUD_TEXT_SCALE_MAX}
                  disabled={!hud}
                  ariaLabel="Escala do texto do HUD (%)"
                  className="w-16 py-1.5"
                  onChange={(next) => updateExtra({ hudTextScale: clampHudTextScale(next) })}
                />
                <span className="text-xs font-semibold text-ink-400">%</span>
              </div>
              <div className="flex items-center gap-1">
                {HUD_TEXT_SCALE_QUICK_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    disabled={!hud}
                    onClick={() => updateExtra({ hudTextScale: pct })}
                    className={cn(
                      BTN_SOFT,
                      typographyExtra.textScale === pct &&
                        'border-brand-500/60 bg-brand-500/15 text-brand-200 hover:text-brand-100'
                    )}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Section>

      {/* A.5 — Partida e cronômetro */}
      <Section title="Partida & Cronômetro" caption="Dados do confronto e relógio da transmissão">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="gx-section-title">Nome do torneio</span>
            <input
              className={INPUT}
              value={hud?.tournamentName ?? ''}
              disabled={!hud}
              onChange={(event) => updateMatch({ tournamentName: event.target.value })}
            />
          </label>
          <label className="space-y-1">
            <span className="gx-section-title">Formato</span>
            <select
              className={INPUT}
              value={hud?.seriesFormat ?? 'BO3'}
              disabled={!hud}
              onChange={(event) => updateMatch({ seriesFormat: event.target.value as SeriesFormat })}
            >
              {SERIES_FORMATS.map((format) => (
                <option key={format} value={format}>
                  {format}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-4 space-y-2">
          <label className="space-y-1">
            <span className="gx-section-title">Mapa atual</span>
            <input
              className={INPUT}
              value={hud?.currentMap ?? ''}
              disabled={!hud}
              onChange={(event) => updateMatch({ currentMap: event.target.value })}
            />
          </label>
          {activeMapChips && (
            <div className="flex flex-wrap gap-1.5">
              {activeMapChips.map((chip) => (
                <button
                  key={chip.name}
                  type="button"
                  disabled={!hud}
                  onClick={() => updateMatch({ currentMap: chip.name })}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition disabled:opacity-40',
                    hud?.currentMap === chip.name
                      ? 'border-brand-500/50 bg-brand-500/10 text-brand-300'
                      : 'border-ink-700 bg-ink-800/50 text-ink-400 hover:border-ink-500 hover:text-ink-200'
                  )}
                >
                  {chip.image && (
                    <img
                      src={chip.image}
                      alt=""
                      draggable={false}
                      className="h-3.5 w-5 shrink-0 rounded-sm object-cover"
                    />
                  )}
                  <span>{chip.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

      </Section>

      {/* A.7 — Controle rápido ao vivo */}
      <Section
        title="Controle rápido ao vivo"
        caption={activeRoundActions ? 'Vitórias de round por equipe' : 'Ajuste de pontos por equipe'}
        badge={
          activeRoundActions ? (
            <button type="button" className={BTN_SOFT} disabled={!hud} onClick={() => dispatch({ type: 'UNDO_ROUND' })}>
              <Undo2 size={12} /> Desfazer Último Round
            </button>
          ) : undefined
        }
      >
        {activeRoundActions ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {(['A', 'B'] as const).map((team) => (
              <div key={team} className="gx-card">
                <p className={cn(SECTION_TITLE, team === 'A' ? 'text-tide-300' : 'text-rose-300')}>
                  {team === 'A' ? 'Equipe A' : 'Equipe B'}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {activeRoundActions.map((action) => (
                    <button
                      key={action.winType}
                      type="button"
                      disabled={!hud}
                      title={`${action.label} — ${action.winType}`}
                      onClick={() => addRound(team, action.winType)}
                      className="flex flex-col items-center gap-1.5 rounded-control border border-ink-700 bg-ink-950/50 px-2 py-3 text-xs text-ink-300 transition hover:border-brand-500/40 hover:text-brand-300 disabled:opacity-40"
                    >
                      <img src={action.icon} alt="" className="h-6 w-6 object-contain" />
                      <span className="text-center leading-tight">{action.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : activeTemplate === 'fortnite' && hud ? (
          (() => {
            const fn = readFortniteExtra(hud.extra)
            const squads: ReadonlyArray<'A' | 'B'> = fn.squadMode === 'versus' ? ['A', 'B'] : ['A']
            return (
              <div className={cn('grid gap-4', squads.length === 2 && 'lg:grid-cols-2')}>
                {squads.map((team) => {
                  const key = team === 'A' ? 'fnPointsA' : 'fnPointsB'
                  const pts = team === 'A' ? fn.pointsA : fn.pointsB
                  return (
                    <div key={team} className="gx-card flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold">
                        {team === 'A' ? 'Esquadrão A — Pontos' : 'Esquadrão B — Pontos'}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className={BTN}
                          onClick={() => updateExtra({ [key]: Math.max(0, pts - 1) })}
                        >
                          −1
                        </button>
                        <NumericField
                          value={pts}
                          min={0}
                          max={9999}
                          ariaLabel={`Pontos Esquadrão ${team}`}
                          className="w-20 text-xl"
                          onChange={(next) => updateExtra({ [key]: next })}
                        />
                        <button
                          type="button"
                          className={BTN}
                          onClick={() => updateExtra({ [key]: pts + 1 })}
                        >
                          +1
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })()
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {(['A', 'B'] as const).map((team) => (
              <div key={team} className="gx-card flex items-center justify-between gap-3">
                <p className="text-sm font-semibold">{team === 'A' ? 'Equipe A' : 'Equipe B'}</p>
                <div className="flex items-center gap-2">
                  <button type="button" className={BTN} disabled={!hud} onClick={() => adjustScore(team, -1)}>
                    −1
                  </button>
                  <NumericField
                    value={team === 'A' ? (hud?.teamA.score ?? 0) : (hud?.teamB.score ?? 0)}
                    min={0}
                    max={9999}
                    disabled={!hud}
                    ariaLabel={`Placar rápido Equipe ${team}`}
                    className="w-20 text-xl"
                    onChange={(score) => updateTeam(team, { score })}
                  />
                  <button type="button" className={BTN} disabled={!hud} onClick={() => adjustScore(team, 1)}>
                    +1
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {hud && (
          <div className="mt-4 border-t border-ink-800 pt-4">
            <GameExtraControls
              hud={hud}
              selectedRoundNumber={selectedRoundNumber}
              onSelectRound={setSelectedRoundNumber}
              onDispatch={dispatch}
              onUpdateExtra={updateExtra}
            />
          </div>
        )}
      </Section>

      {/* A.6 — Equipes A e B */}
      <Section
        title="Equipes"
        caption="Identidade, lados, placar e logos locais"
        badge={
          <button type="button" className={BTN_SOFT} disabled={!hud} onClick={swapSides}>
            <ArrowLeftRight size={12} /> Inverter Lados
          </button>
        }
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {renderTeamCard('A')}
          {renderTeamCard('B')}
        </div>
      </Section>

      {/* A.8 — Presets salvos */}
      <Section title="Presets salvos" caption="Guarde e restaure configurações de partida">
        <div className="flex flex-wrap gap-2">
          <input
            className={cn(INPUT, 'sm:max-w-xs')}
            placeholder="Nome do preset"
            value={presetName}
            onChange={(event) => setPresetName(event.target.value)}
          />
          <button type="button" className={BTN} disabled={!hud} onClick={savePreset}>
            <Save size={13} /> Salvar Preset
          </button>
        </div>

        <div className="mt-5 space-y-2">
          <p className={SECTION_TITLE}>Presets prontos (offline)</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {BUILT_IN_PRESETS.map((preset) => {
              const templateMeta = TEMPLATES.find((item) => item.id === preset.templateId)
              return (
                <div
                  key={preset.id}
                  className="flex items-center gap-3 rounded-control border border-ink-800 bg-ink-950/50 px-3 py-2"
                >
                  {templateMeta && (
                    <img
                      src={templateMeta.icon}
                      alt=""
                      draggable={false}
                      className="h-7 w-7 shrink-0 object-contain"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-ink-100">{preset.name}</p>
                    <p className="truncate text-xs text-ink-500" title={preset.description}>
                      {preset.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={BTN_SOFT}
                    onClick={() => {
                      const next = cloneHudState(preset.state)
                      if (hud) {
                        next.teamA.logoUrl = hud.teamA.logoUrl
                        next.teamB.logoUrl = hud.teamB.logoUrl
                      }
                      dispatch({ type: 'LOAD_STATE', state: next })
                    }}
                  >
                    <FolderOpen size={12} /> Carregar
                  </button>
                </div>
              )
            })}
          </div>
        </div>

        <div className="mt-5 border-t border-ink-800 pt-4">
          <p className={SECTION_TITLE}>Presets customizados</p>
          {presets.length === 0 ? (
            <p className="text-xs text-ink-500">Nenhum preset salvo ainda.</p>
          ) : (
            <div className="space-y-2">
              {presets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex flex-wrap items-center gap-3 rounded-control border border-ink-800 bg-ink-950/50 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{preset.name}</p>
                    <p className="text-xs text-ink-500">{preset.templateId}</p>
                  </div>
                  <button
                    type="button"
                    className={BTN_SOFT}
                    onClick={() => dispatch({ type: 'LOAD_STATE', state: cloneHudState(preset.state) })}
                  >
                    <FolderOpen size={12} /> Carregar
                  </button>
                  <button
                    type="button"
                    className={BTN_SOFT}
                    onClick={() => {
                      if (!window.gamerxp) return
                      window.gamerxp
                        .deletePreset(preset.id)
                        .then(refreshPresets)
                        .catch((err) => fail(err, 'Falha ao excluir o preset.'))
                    }}
                  >
                    <Trash2 size={12} /> Excluir
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>

      {/* A.2 — Barra de controle multi-monitor */}
      <Section
        title="Controle multi-monitor"
        caption="Escolha a saída auxiliar e abuse do HUD ao vivo"
        badge={
          <span
            className={cn(
              'gx-badge',
              isOpen
                ? 'border-brand-500/40 bg-brand-500/10 text-brand-300'
                : 'border-ink-700 bg-ink-800/70 text-ink-400'
            )}
          >
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                isOpen ? 'animate-pulse bg-brand-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-ink-500'
              )}
            />
            {isOpen ? 'NO AR' : 'OFFLINE'}
          </span>
        }
      >
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <label className="space-y-1">
            <span className="gx-section-title">Monitor de saída</span>
            <select
              className={INPUT}
              value={selectedDisplayId ?? ''}
              onChange={(event) => setSelectedDisplayId(Number(event.target.value))}
            >
              {displays.length === 0 && <option value="">Nenhum monitor detectado</option>}
              {displays.map((display) => (
                <option key={display.id} value={display.id}>
                  {display.label} · {display.bounds.width}×{display.bounds.height}
                  {display.isPrimary ? ' (principal)' : ''}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BTN}
              onClick={() => {
                if (!window.gamerxp) return
                window.gamerxp.identifyDisplays().catch((err) => fail(err, 'Falha ao identificar monitores.'))
              }}
            >
              <Radio size={13} /> Identificar Monitores
            </button>
            <button type="button" className={BTN} onClick={openHud} disabled={isOpen}>
              <Eye size={13} /> Abrir HUD
            </button>
            <button type="button" className={BTN} onClick={closeHud} disabled={!isOpen}>
              <EyeOff size={13} /> Fechar HUD
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={BTN_SOFT} onClick={onRefreshDisplays}>
            <RefreshCw size={12} /> Atualizar monitores
          </button>
          <button type="button" className={BTN_SOFT} onClick={undo}>
            <Undo2 size={12} /> Desfazer
          </button>
          <button type="button" className={BTN_SOFT} onClick={redo}>
            <Redo2 size={12} /> Refazer
          </button>

          {resetArmed ? (
            <div className="flex flex-wrap items-center gap-2 rounded-control border border-rose-500/30 bg-rose-500/5 px-2 py-1">
              <label className="flex items-center gap-1.5 text-xs text-rose-200">
                <input
                  type="checkbox"
                  checked={resetSeries}
                  onChange={(event) => setResetSeries(event.target.checked)}
                  className="accent-rose-500"
                />
                Zerar série também
              </label>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-rose-500"
                onClick={() => {
                  dispatch({ type: 'RESET_MATCH', resetSeries })
                  setResetArmed(false)
                }}
              >
                <Check size={12} /> Confirmar reset
              </button>
              <button type="button" className={BTN_SOFT} onClick={() => setResetArmed(false)}>
                <X size={12} /> Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              className={BTN_SOFT}
              onClick={() => {
                setEndCorujaoArmed(false)
                setResetSeries(false)
                setResetArmed(true)
              }}
            >
              Resetar Partida
            </button>
          )}

          {endCorujaoArmed ? (
            <div className="flex flex-wrap items-center gap-2 rounded-control border border-rose-500/50 bg-rose-500/10 px-2.5 py-1.5">
              <span className="text-xs font-medium text-rose-100">
                Fechar HUD, pausar relógio e zerar partida e série?
              </span>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-rose-500"
                onClick={confirmEndCorujao}
              >
                <Check size={12} /> Confirmar
              </button>
              <button type="button" className={BTN_SOFT} onClick={() => setEndCorujaoArmed(false)}>
                <X size={12} /> Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-control border border-rose-500/50 bg-rose-600/20 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:border-rose-400 hover:bg-rose-600/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => {
                setResetArmed(false)
                setEndCorujaoArmed(true)
              }}
            >
              <Power size={13} /> Encerrar Corujão
            </button>
          )}
        </div>

        {testMode && (
          <p className="mt-3 text-xs text-ink-500">
            Modo teste 1280×720 — o preview usa um monitor único/principal; conecte uma segunda tela para o HUD cheio.
          </p>
        )}

        <div className="mt-4 rounded-control border border-ink-800 bg-ink-950/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Globe size={14} className="shrink-0 text-ink-400" />
              <span className="text-xs font-semibold text-ink-200">
                OBS Studio — Browser Source (loopback 127.0.0.1:4545)
              </span>
              <span
                className={cn(
                  'gx-badge',
                  obsStatus?.running
                    ? 'border-brand-500/40 bg-brand-500/10 text-brand-300'
                    : 'border-ink-700 bg-ink-800/70 text-ink-400'
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    obsStatus?.running ? 'animate-pulse bg-brand-400' : 'bg-ink-500'
                  )}
                />
                {obsStatus?.running
                  ? `ATIVO · ${obsStatus.clientsCount} conectado(s)`
                  : 'PARADO'}
              </span>
            </div>

            <button
              type="button"
              className={BTN}
              disabled={obsBusy}
              onClick={toggleObsServer}
            >
              {obsStatus?.running
                ? 'Parar OBS'
                : `Ativar OBS (127.0.0.1:${obsStatus?.port ?? 4545})`}
            </button>
          </div>

          {obsStatus?.running && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-ink-800 bg-ink-900/60 px-3 py-2">
              <code className="truncate font-body text-xs tabular-nums text-brand-300">{obsStatus.url}</code>
              <button type="button" className={BTN_SOFT} onClick={() => void copyObsUrl()}>
                {copiedObsUrl ? <Check size={12} className="text-brand-400" /> : <Copy size={12} />}
                {copiedObsUrl ? 'Copiado!' : 'Copiar URL'}
              </button>
            </div>
          )}

          {obsStatus?.error && (
            <p className="mt-2 rounded-md border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 text-xs text-amber-200/80">
              {obsStatus.error}
            </p>
          )}
        </div>
      </Section>

      {/* A.9 — Legenda de atalhos */}
      <footer className="flex flex-wrap gap-x-5 gap-y-1 px-1 text-xs text-ink-500">
        <span>
          <kbd className="text-ink-400">Ctrl+Z</kbd> desfazer
        </span>
        <span>
          <kbd className="text-ink-400">Ctrl+Y</kbd> refazer
        </span>
        <span>
          <kbd className="text-ink-400">Shift+A</kbd> +1 Equipe A
        </span>
        <span>
          <kbd className="text-ink-400">Shift+B</kbd> +1 Equipe B
        </span>
        <span>
          <kbd className="text-ink-400">Shift+S</kbd> inverter lados
        </span>
        <span>
          <kbd className="text-ink-400">Espaço</kbd> iniciar/pausar
        </span>
      </footer>
    </section>
  )
}
