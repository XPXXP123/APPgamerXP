// Roteador IPC do Electron Main Process: conecta os canais do preload ao banco local.
import { randomUUID } from 'node:crypto'
import { app, dialog, ipcMain, screen } from 'electron'
import type { BrowserWindow, IpcMainInvokeEvent, OpenDialogOptions } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import type {
  AckAlertInput,
  AlertQueueItem,
  AppHealthInfo,
  ChangeStationInput,
  ClientSession,
  CreateBatchSessionInput,
  CreateIncidentInput,
  CreateSessionInput,
  CreateStationInput,
  ExtendGroupInput,
  ExtendSessionInput,
  HudAction,
  IncidentLog,
  SaveHudPresetInput,
  StationCategory,
  TeamLogoPickResult,
  UpdateStationInput
} from '../shared/types'
import type { GamerXpDatabase } from './db'
import type { HudStore } from './hudStore'
import type { HudWindowManager } from './hudWindow'
import type { ObsHudServer } from './obsServer'
import type { TeamLogoStore } from './teamLogos'
import type { TimerEngine } from './timerEngine'

const DEFAULT_ALERT_EXTENSION_MS = 15 * 60 * 1000
const MAX_STARTED_AT_PAST_MS = 24 * 60 * 60 * 1000
const MAX_STARTED_AT_FUTURE_MS = 15 * 60 * 1000
const VALID_STATION_CATEGORIES: ReadonlySet<StationCategory> = new Set([
  'pc',
  'console',
  'vr',
  'vr_console',
  'kart_kard'
])

// ---------------------------------------------------------------------------
// Helpers de sessão
// ---------------------------------------------------------------------------

function validateOptionalStartedAt(startedAt?: number): number | undefined {
  if (startedAt === undefined) return undefined
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || startedAt <= 0) {
    throw new Error('Horário de início inválido.')
  }
  const now = Date.now()
  if (startedAt < now - MAX_STARTED_AT_PAST_MS) {
    throw new Error('Horário de início não pode ser anterior a 24 horas atrás.')
  }
  if (startedAt > now + MAX_STARTED_AT_FUTURE_MS) {
    throw new Error('Horário de início não pode estar mais de 15 minutos no futuro.')
  }
  return startedAt
}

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
        const targetOccupied = db
          .listSessions(false)
          .some((s) => s.id !== session.id && s.stationId === targetStation.id)
        if (targetOccupied) {
          throw new Error('Estação de destino já está ocupada por outra sessão.')
        }
        updated.stationId = targetStation.id
        break
      }
      case 'bonus_time': {
        if (input.bonusMs == null || !Number.isFinite(input.bonusMs) || input.bonusMs <= 0) {
          throw new Error('Tempo de bônus deve ser maior que zero.')
        }
        if (updated.status === 'paused_incident') {
          updated.pausedRemainingMs = (updated.pausedRemainingMs ?? 0) + input.bonusMs
        } else if (updated.status === 'expired_unacked') {
          updated.expectedEndAt = Date.now() + input.bonusMs
          updated.pausedRemainingMs = null
          updated.status = 'active'
        } else {
          updated.expectedEndAt += input.bonusMs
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
// Registro dos handlers
// ---------------------------------------------------------------------------

export interface IpcHandlerDeps {
  timerEngine: TimerEngine
  hudStore: HudStore
  hudWindowManager: HudWindowManager
  teamLogoStore: TeamLogoStore
  obsServer: ObsHudServer
  getMainWindow: () => BrowserWindow | null
}

export function registerIpcHandlers(db: GamerXpDatabase, deps: IpcHandlerDeps): void {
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
    (_event: IpcMainInvokeEvent, input: CreateStationInput) => {
      const name = input.name.trim()
      if (name.length === 0) {
        throw new Error('Nome da estação é obrigatório.')
      }
      if (!VALID_STATION_CATEGORIES.has(input.category)) {
        throw new Error(`Categoria de estação inválida: ${String(input.category)}`)
      }
      return db.createStation({ ...input, name })
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.STATIONS_UPDATE,
    (_event: IpcMainInvokeEvent, input: UpdateStationInput) => {
      const name = input.name !== undefined ? input.name.trim() : undefined
      if (name !== undefined && name.length === 0) {
        throw new Error('Nome da estação é obrigatório.')
      }
      if (input.category !== undefined && !VALID_STATION_CATEGORIES.has(input.category)) {
        throw new Error(`Categoria de estação inválida: ${String(input.category)}`)
      }
      if (
        input.active === false &&
        db.listSessions(false).some((s) => s.stationId === input.id)
      ) {
        throw new Error('Não é possível desativar estação com sessão em andamento.')
      }
      return db.updateStation({
        ...input,
        ...(name !== undefined ? { name } : {})
      })
    }
  )

  ipcMain.handle(IPC_CHANNELS.STATIONS_DELETE, (_event: IpcMainInvokeEvent, id: string) => {
    if (db.listSessions(false).some((s) => s.stationId === id)) {
      throw new Error('Não é possível remover estação com sessão em andamento.')
    }
    return { ok: db.deleteStation(id) }
  })

  // Sessões ------------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_LIST,
    (_event: IpcMainInvokeEvent, includeFinished?: boolean) => db.listSessions(includeFinished)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_CREATE,
    (_event: IpcMainInvokeEvent, input: CreateSessionInput) => {
      const customerName = input.customerName.trim()
      if (customerName.length === 0) {
        throw new Error('Nome do cliente é obrigatório.')
      }
      if (!Number.isFinite(input.durationMs) || input.durationMs <= 0) {
        throw new Error('Duração da sessão deve ser maior que zero.')
      }
      const startedAt = validateOptionalStartedAt(input.startedAt)
      const station = db.getStation(input.stationId)
      if (!station || station.active !== true) {
        throw new Error('Estação inexistente ou inativa.')
      }
      if (db.listSessions(false).some((s) => s.stationId === input.stationId)) {
        throw new Error('Estação já está ocupada por outra sessão.')
      }
      const created = db.createSession({
        ...input,
        customerName,
        startedAt,
        groupId: input.groupId ?? null
      })
      deps.timerEngine.sync()
      return created
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_CREATE_BATCH,
    (_event: IpcMainInvokeEvent, input: CreateBatchSessionInput) => {
      const customerName = input.customerName.trim()
      if (customerName.length === 0) {
        throw new Error('Nome do cliente é obrigatório.')
      }
      if (!Number.isFinite(input.durationMs) || input.durationMs <= 0) {
        throw new Error('Duração da sessão deve ser maior que zero.')
      }
      const startedAt = validateOptionalStartedAt(input.startedAt)
      if (!Array.isArray(input.stationIds) || input.stationIds.length === 0) {
        throw new Error('Selecione ao menos uma estação.')
      }

      const stationIds: string[] = []
      const seenStationIds = new Set<string>()
      for (const rawId of input.stationIds) {
        if (typeof rawId !== 'string' || rawId.trim().length === 0) {
          throw new Error('Estação inválida informada.')
        }
        const stationId = rawId.trim()
        if (seenStationIds.has(stationId)) {
          throw new Error('Não é possível informar estações duplicadas.')
        }
        seenStationIds.add(stationId)
        stationIds.push(stationId)
      }

      const created = db.transaction(() => {
        const occupiedStationIds = new Set(db.listSessions(false).map((s) => s.stationId))
        for (const stationId of stationIds) {
          const station = db.getStation(stationId)
          if (!station || station.active !== true) {
            throw new Error(`Estação inexistente ou inativa: ${stationId}`)
          }
          if (occupiedStationIds.has(stationId)) {
            throw new Error(`Estação já está ocupada por outra sessão: ${station.name}`)
          }
        }

        const groupId = stationIds.length > 1 ? randomUUID() : null
        const effectiveStartedAt = startedAt ?? Date.now()
        return stationIds.map((stationId) =>
          db.createSession({
            customerName,
            stationId,
            durationMs: input.durationMs,
            startedAt: effectiveStartedAt,
            notes: input.notes ?? null,
            groupId
          })
        )
      })

      deps.timerEngine.sync()
      return created
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_CHANGE_STATION,
    (_event: IpcMainInvokeEvent, input: ChangeStationInput) => {
      const updated = db.transaction(() => {
        const session = requireSession(db, input.sessionId)
        if (session.status === 'finished') {
          throw new Error(`Não é possível trocar estação de sessão encerrada: ${session.id}`)
        }
        if (typeof input.newStationId !== 'string' || input.newStationId.trim().length === 0) {
          throw new Error('Estação de destino é obrigatória.')
        }
        const newStationId = input.newStationId.trim()
        if (session.stationId === newStationId) {
          return session
        }
        const targetStation = db.getStation(newStationId)
        if (!targetStation || targetStation.active !== true) {
          throw new Error(`Estação de destino inexistente ou inativa: ${newStationId}`)
        }
        const targetOccupied = db
          .listSessions(false)
          .some((s) => s.id !== session.id && s.stationId === targetStation.id)
        if (targetOccupied) {
          throw new Error('Estação de destino já está ocupada por outra sessão.')
        }
        return db.updateSession({
          ...session,
          stationId: targetStation.id
        })
      })

      deps.timerEngine.sync()
      return updated
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_FINISH_GROUP,
    (_event: IpcMainInvokeEvent, groupId: string) => {
      const normalizedGroupId = typeof groupId === 'string' ? groupId.trim() : ''
      if (normalizedGroupId.length === 0) {
        throw new Error('Identificador do Corujão é obrigatório.')
      }

      const finished = db.transaction(() => {
        const openInGroup = db
          .listSessionsByGroup(normalizedGroupId)
          .filter((s) => s.status !== 'finished')
        if (openInGroup.length === 0) {
          throw new Error('Nenhuma sessão ativa encontrada neste Corujão.')
        }
        return openInGroup.map((s) => finishSession(db, s.id))
      })

      deps.timerEngine.sync()
      return finished
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_EXTEND_GROUP,
    (_event: IpcMainInvokeEvent, input: ExtendGroupInput) => {
      const normalizedGroupId = typeof input.groupId === 'string' ? input.groupId.trim() : ''
      if (normalizedGroupId.length === 0) {
        throw new Error('Identificador do Corujão é obrigatório.')
      }
      if (!Number.isFinite(input.addMs) || input.addMs <= 0) {
        throw new Error('Tempo adicional deve ser maior que zero.')
      }

      const updated = db.transaction(() => {
        const openInGroup = db
          .listSessionsByGroup(normalizedGroupId)
          .filter((s) => s.status !== 'finished')
        if (openInGroup.length === 0) {
          throw new Error('Nenhuma sessão ativa encontrada neste Corujão.')
        }
        return openInGroup.map((s) => extendSession(db, { sessionId: s.id, addMs: input.addMs }))
      })

      deps.timerEngine.sync()
      return updated
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_EXTEND,
    (_event: IpcMainInvokeEvent, input: ExtendSessionInput) => {
      const updated = extendSession(db, input)
      deps.timerEngine.sync()
      return updated
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_FINISH,
    (_event: IpcMainInvokeEvent, sessionId: string) => {
      const finished = finishSession(db, sessionId)
      deps.timerEngine.sync()
      return finished
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_INCIDENT,
    (_event: IpcMainInvokeEvent, input: CreateIncidentInput) => {
      const result = applyIncident(db, input)
      // Garante fechar a janela de alerta bloqueante após reset_initial_time.
      deps.timerEngine.sync()
      return result
    }
  )

  // Alertas (fila oficial mantida pelo TimerEngine) --------------------------
  ipcMain.handle(IPC_CHANNELS.ALERTS_LIST, (): AlertQueueItem[] => deps.timerEngine.getAlerts())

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

      deps.timerEngine.sync()
      return { ok: true, remainingAlerts: deps.timerEngine.getAlerts() }
    }
  )

  // HUD ----------------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.HUD_GET_STATE, () => deps.hudStore.getState())

  ipcMain.handle(
    IPC_CHANNELS.HUD_DISPATCH,
    (_event: IpcMainInvokeEvent, action: HudAction) => deps.hudStore.dispatch(action)
  )

  ipcMain.handle(IPC_CHANNELS.HUD_UNDO, () => deps.hudStore.undo())

  ipcMain.handle(IPC_CHANNELS.HUD_REDO, () => deps.hudStore.redo())

  ipcMain.handle(IPC_CHANNELS.HUD_LIST_DISPLAYS, () => deps.hudWindowManager.listDisplays())

  ipcMain.handle(IPC_CHANNELS.HUD_IDENTIFY_DISPLAYS, () => deps.hudWindowManager.identifyDisplays())

  ipcMain.handle(
    IPC_CHANNELS.HUD_OPEN_WINDOW,
    (_event: IpcMainInvokeEvent, displayId?: number) => deps.hudWindowManager.open(displayId)
  )

  ipcMain.handle(IPC_CHANNELS.HUD_CLOSE_WINDOW, () => deps.hudWindowManager.close())

  ipcMain.handle(IPC_CHANNELS.HUD_GET_WINDOW_STATUS, () => deps.hudWindowManager.getStatus())

  // Logos de equipe ----------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.HUD_PICK_TEAM_LOGO, async (): Promise<TeamLogoPickResult> => {
    const parentWin = deps.getMainWindow()
    const options: OpenDialogOptions = {
      title: 'Selecionar logo da equipe',
      properties: ['openFile'],
      filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }]
    }
    const result =
      parentWin && !parentWin.isDestroyed()
        ? await dialog.showOpenDialog(parentWin, options)
        : await dialog.showOpenDialog(options)

    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true }
    }

    try {
      const logo = deps.teamLogoStore.importFromPath(result.filePaths[0])
      return { ok: true, logo }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Falha ao importar logo.'
      }
    }
  })

  ipcMain.handle(IPC_CHANNELS.HUD_LIST_TEAM_LOGOS, () => deps.teamLogoStore.listLogos())

  ipcMain.handle(IPC_CHANNELS.HUD_DELETE_TEAM_LOGO, (_event: IpcMainInvokeEvent, id: string) => ({
    ok: deps.teamLogoStore.deleteLogo(id)
  }))

  // Presets ------------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PRESETS_LIST, () => db.listHudPresets())

  ipcMain.handle(
    IPC_CHANNELS.PRESETS_SAVE,
    (_event: IpcMainInvokeEvent, input: SaveHudPresetInput) => {
      const name = input.name.trim()
      if (name.length === 0) {
        throw new Error('Nome do preset é obrigatório.')
      }
      return db.saveHudPreset({ ...input, name })
    }
  )

  ipcMain.handle(IPC_CHANNELS.PRESETS_DELETE, (_event: IpcMainInvokeEvent, id: string) => ({
    ok: db.deleteHudPreset(id)
  }))

  // Histórico ----------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.HISTORY_LIST_INCIDENTS,
    (_event: IpcMainInvokeEvent, sessionId?: string) => db.listIncidents(sessionId)
  )

  // OBS ----------------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.OBS_GET_STATUS, () => deps.obsServer.getStatus())

  ipcMain.handle(IPC_CHANNELS.OBS_START, (_event: IpcMainInvokeEvent, port?: number) => {
    if (port !== undefined && (!Number.isInteger(port) || port < 1024 || port > 65535)) {
      throw new Error('Porta inválida (use entre 1024 e 65535).')
    }
    return deps.obsServer.start(port)
  })

  ipcMain.handle(IPC_CHANNELS.OBS_STOP, () => deps.obsServer.stop())
}
