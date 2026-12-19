// Roteador IPC do Electron Main Process: conecta os canais do preload ao banco local.
import { app, ipcMain, screen } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import type {
  AckAlertInput,
  AlertQueueItem,
  AppHealthInfo,
  ClientSession,
  CreateIncidentInput,
  CreateSessionInput,
  CreateStationInput,
  DisplayInfo,
  ExtendSessionInput,
  HudAction,
  HudState,
  IncidentLog,
  RoundHistoryEntry,
  SaveHudPresetInput,
  UpdateStationInput
} from '../shared/types'
import type { GamerXpDatabase } from './db'

const DEFAULT_ALERT_EXTENSION_MS = 15 * 60 * 1000

// ---------------------------------------------------------------------------
// Helpers de sessão
// ---------------------------------------------------------------------------

function requireSession(db: GamerXpDatabase, sessionId: string): ClientSession {
  const session = db.getSession(sessionId)
  if (!session) {
    throw new Error(`Sessão não encontrada: ${sessionId}`)
  }
  return session
}

function extendSession(db: GamerXpDatabase, input: ExtendSessionInput): ClientSession {
  if (!Number.isFinite(input.addMs) || input.addMs <= 0) {
    throw new Error('Tempo adicional deve ser maior que zero.')
  }

  const session = requireSession(db, input.sessionId)
  if (session.status === 'finished') {
    throw new Error(`Não é possível estender sessão encerrada: ${session.id}`)
  }

  const updated: ClientSession = { ...session }

  if (updated.status === 'paused_incident') {
    updated.pausedRemainingMs = (updated.pausedRemainingMs ?? 0) + input.addMs
  } else if (updated.status === 'expired_unacked') {
    updated.expectedEndAt = Date.now() + input.addMs
    updated.status = 'active'
  } else {
    updated.expectedEndAt += input.addMs
  }

  return db.updateSession(updated)
}

function finishSession(db: GamerXpDatabase, sessionId: string): ClientSession {
  const session = requireSession(db, sessionId)
  return db.updateSession({
    ...session,
    status: 'finished',
    pausedRemainingMs: null
  })
}

function applyIncident(
  db: GamerXpDatabase,
  input: CreateIncidentInput
): { session: ClientSession; incident: IncidentLog } {
  return db.transaction(() => {
    const session = requireSession(db, input.sessionId)
    if (session.status === 'finished') {
      throw new Error(`Não é possível registrar incidente em sessão encerrada: ${session.id}`)
    }

    const previousStationId = session.stationId
    const updated: ClientSession = { ...session }

    switch (input.action) {
      case 'reset_initial_time': {
        const now = Date.now()
        // Preserva originalStartedAt: apenas o relógio corrente é reiniciado.
        updated.startedAt = now
        updated.expectedEndAt = now + updated.initialDurationMs
        updated.pausedRemainingMs = null
        updated.status = 'active'
        break
      }
      case 'pause': {
        if (updated.status !== 'active') {
          throw new Error('Sessão já está pausada ou inativa.')
        }
        updated.pausedRemainingMs = Math.max(0, updated.expectedEndAt - Date.now())
        updated.status = 'paused_incident'
        break
      }
      case 'resume': {
        if (updated.status !== 'paused_incident') {
          throw new Error('Sessão não está pausada por incidente.')
        }
        const now = Date.now()
        updated.expectedEndAt = now + (updated.pausedRemainingMs ?? updated.initialDurationMs)
        updated.pausedRemainingMs = null
        updated.status = 'active'
        break
      }
      case 'station_swap': {
        if (!input.newStationId) {
          throw new Error('Estação de destino é obrigatória para troca.')
        }
        const targetStation = db.getStation(input.newStationId)
        if (!targetStation || !targetStation.active) {
          throw new Error(`Estação de destino inexistente ou inativa: ${input.newStationId}`)
        }
        updated.stationId = targetStation.id
        break
      }
      case 'bonus_time': {
        if (input.bonusMs != null) {
          if (updated.status === 'paused_incident') {
            updated.pausedRemainingMs = (updated.pausedRemainingMs ?? 0) + input.bonusMs
          } else {
            updated.expectedEndAt += input.bonusMs
          }
        }
        break
      }
    }

    const saved = db.updateSession(updated)
    const incident = db.createIncident({
      sessionId: saved.id,
      action: input.action,
      reason: input.reason,
      previousStationId,
      newStationId:
        saved.stationId !== previousStationId ? saved.stationId : (input.newStationId ?? null),
      bonusMs: input.bonusMs ?? null
    })

    return { session: saved, incident }
  })
}

// ---------------------------------------------------------------------------
// Estado em memória do HUD (F3 passa a persistir/broadcast)
// ---------------------------------------------------------------------------

function createDefaultHudState(): HudState {
  return {
    templateId: 'valorant',
    tournamentName: 'Corujão GamerXP',
    seriesFormat: 'BO3',
    currentMap: 'Ascent',
    teamA: {
      name: 'Equipe A',
      tag: 'EQA',
      color: '#17e2b6',
      logoUrl: null,
      score: 0,
      seriesScore: 0,
      side: 'ATK'
    },
    teamB: {
      name: 'Equipe B',
      tag: 'EQB',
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
    updatedAt: Date.now()
  }
}

function applyHudAction(state: HudState, action: HudAction): HudState {
  switch (action.type) {
    case 'SET_TEMPLATE':
      return {
        ...state,
        templateId: action.templateId,
        currentMap: action.currentMap ?? state.currentMap
      }

    case 'UPDATE_TEAMS':
      return {
        ...state,
        teamA: { ...state.teamA, ...action.teamA },
        teamB: { ...state.teamB, ...action.teamB }
      }

    case 'UPDATE_MATCH':
      return {
        ...state,
        tournamentName: action.tournamentName ?? state.tournamentName,
        seriesFormat: action.seriesFormat ?? state.seriesFormat,
        currentMap: action.currentMap ?? state.currentMap,
        isOvertime: action.isOvertime ?? state.isOvertime,
        clockSeconds: action.clockSeconds ?? state.clockSeconds,
        clockRunning: action.clockRunning ?? state.clockRunning,
        extra: action.extra ?? state.extra
      }

    case 'ADD_ROUND': {
      const entry: RoundHistoryEntry = {
        roundNumber: state.currentRound,
        winner: action.winner,
        winnerSide: action.winnerSide ?? '',
        winType: action.winType
      }
      return {
        ...state,
        teamA: { ...state.teamA, score: state.teamA.score + (action.winner === 'A' ? 1 : 0) },
        teamB: { ...state.teamB, score: state.teamB.score + (action.winner === 'B' ? 1 : 0) },
        rounds: [...state.rounds, entry],
        currentRound: state.currentRound + 1
      }
    }

    case 'UNDO_ROUND': {
      const lastRound = state.rounds[state.rounds.length - 1]
      if (!lastRound) return state
      return {
        ...state,
        teamA: {
          ...state.teamA,
          score: Math.max(0, state.teamA.score - (lastRound.winner === 'A' ? 1 : 0))
        },
        teamB: {
          ...state.teamB,
          score: Math.max(0, state.teamB.score - (lastRound.winner === 'B' ? 1 : 0))
        },
        rounds: state.rounds.slice(0, -1),
        currentRound: Math.max(1, state.currentRound - 1)
      }
    }

    case 'SWAP_SIDES':
      return {
        ...state,
        teamA: { ...state.teamA, side: state.teamB.side },
        teamB: { ...state.teamB, side: state.teamA.side }
      }

    case 'RESET_MATCH':
      return {
        ...state,
        teamA: { ...state.teamA, score: 0, seriesScore: 0 },
        teamB: { ...state.teamB, score: 0, seriesScore: 0 },
        rounds: [],
        currentRound: 1,
        isOvertime: false,
        clockSeconds: 0,
        clockRunning: false
      }

    case 'LOAD_STATE':
      return action.state

    default:
      return state
  }
}

// ---------------------------------------------------------------------------
// Registro dos handlers
// ---------------------------------------------------------------------------

export function registerIpcHandlers(db: GamerXpDatabase): void {
  let alerts: AlertQueueItem[] = []
  let hudState: HudState = createDefaultHudState()
  const hudUndoStack: HudState[] = []
  let hudRedoStack: HudState[] = []

  const commitHudState = (next: HudState): HudState => {
    if (next === hudState) return hudState
    if (hudUndoStack.length >= 100) {
      hudUndoStack.shift()
    }
    hudUndoStack.push(hudState)
    hudRedoStack = []
    hudState = { ...next, updatedAt: Date.now() }
    return hudState
  }

  // App ---------------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.APP_HEALTH,
    (): AppHealthInfo => ({
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      dbPath: db.getDbPath(),
      stationsCount: db.listStations().length,
      activeSessionsCount: db.listSessions(false).filter((s) => s.status === 'active').length,
      displaysCount: screen.getAllDisplays().length
    })
  )

  // Estações -----------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.STATIONS_LIST, () => db.listStations())

  ipcMain.handle(
    IPC_CHANNELS.STATIONS_CREATE,
    (_event: IpcMainInvokeEvent, input: CreateStationInput) => db.createStation(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.STATIONS_UPDATE,
    (_event: IpcMainInvokeEvent, input: UpdateStationInput) => db.updateStation(input)
  )

  ipcMain.handle(IPC_CHANNELS.STATIONS_DELETE, (_event: IpcMainInvokeEvent, id: string) => ({
    ok: db.deleteStation(id)
  }))

  // Sessões ------------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_LIST,
    (_event: IpcMainInvokeEvent, includeFinished?: boolean) => db.listSessions(includeFinished)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_CREATE,
    (_event: IpcMainInvokeEvent, input: CreateSessionInput) => db.createSession(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_EXTEND,
    (_event: IpcMainInvokeEvent, input: ExtendSessionInput) => extendSession(db, input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_FINISH,
    (_event: IpcMainInvokeEvent, sessionId: string) => finishSession(db, sessionId)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_INCIDENT,
    (_event: IpcMainInvokeEvent, input: CreateIncidentInput) => applyIncident(db, input)
  )

  // Alertas (fila em memória — Fase 2 conecta o corujão) ----------------------
  ipcMain.handle(IPC_CHANNELS.ALERTS_LIST, (): AlertQueueItem[] => alerts)

  ipcMain.handle(
    IPC_CHANNELS.ALERTS_ACK,
    (_event: IpcMainInvokeEvent, input: AckAlertInput) => {
      if (input.resolution === 'finish') {
        finishSession(db, input.sessionId)
      } else if (input.resolution === 'extend') {
        extendSession(db, {
          sessionId: input.sessionId,
          addMs: input.addMs ?? DEFAULT_ALERT_EXTENSION_MS
        })
      }

      alerts = alerts.filter((alert) => alert.sessionId !== input.sessionId)
      return { ok: true, remainingAlerts: alerts }
    }
  )

  // HUD ----------------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.HUD_GET_STATE, (): HudState => hudState)

  ipcMain.handle(
    IPC_CHANNELS.HUD_DISPATCH,
    (_event: IpcMainInvokeEvent, action: HudAction): HudState =>
      commitHudState(applyHudAction(hudState, action))
  )

  ipcMain.handle(IPC_CHANNELS.HUD_UNDO, (): HudState => {
    const previous = hudUndoStack.pop()
    if (!previous) return hudState
    hudRedoStack.push(hudState)
    hudState = { ...previous, updatedAt: Date.now() }
    return hudState
  })

  ipcMain.handle(IPC_CHANNELS.HUD_REDO, (): HudState => {
    const next = hudRedoStack.pop()
    if (!next) return hudState
    hudUndoStack.push(hudState)
    hudState = { ...next, updatedAt: Date.now() }
    return hudState
  })

  ipcMain.handle(IPC_CHANNELS.HUD_LIST_DISPLAYS, (): DisplayInfo[] => {
    const primaryDisplayId = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((display) => ({
      id: display.id,
      label: display.label || `Display ${display.id}`,
      bounds: display.bounds,
      isPrimary: display.id === primaryDisplayId
    }))
  })

  // Stubs explícitos para Fase 3 (janela HUD ainda não implementada).
  ipcMain.handle(IPC_CHANNELS.HUD_IDENTIFY_DISPLAYS, () => ({ ok: false }))

  ipcMain.handle(IPC_CHANNELS.HUD_OPEN_WINDOW, () => ({
    ok: false,
    displayId: null
  }))

  ipcMain.handle(IPC_CHANNELS.HUD_CLOSE_WINDOW, () => ({ ok: false }))

  // Presets ------------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PRESETS_LIST, () => db.listHudPresets())

  ipcMain.handle(
    IPC_CHANNELS.PRESETS_SAVE,
    (_event: IpcMainInvokeEvent, input: SaveHudPresetInput) => db.saveHudPreset(input)
  )

  ipcMain.handle(IPC_CHANNELS.PRESETS_DELETE, (_event: IpcMainInvokeEvent, id: string) => ({
    ok: db.deleteHudPreset(id)
  }))

  // Histórico ----------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.HISTORY_LIST_INCIDENTS,
    (_event: IpcMainInvokeEvent, sessionId?: string) => db.listIncidents(sessionId)
  )
}
