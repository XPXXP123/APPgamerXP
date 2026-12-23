// Roteador IPC do Electron Main Process: handlers finos que delegam ao
// PlaceDomainService (regras de negócio) e aos serviços de HUD/OBS.
import { app, dialog, ipcMain, screen, shell } from 'electron'
import type { BrowserWindow, IpcMainInvokeEvent, OpenDialogOptions, SaveDialogOptions } from 'electron'
import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import type {
  AckAlertInput,
  AppHealthInfo,
  ChangeStationInput,
  CreateBatchSessionInput,
  CreateIncidentInput,
  CreateSessionInput,
  CreateStationInput,
  CreateSubscriberInput,
  EnableSubscriberDailyTimeInput,
  ExtendGroupInput,
  ExtendSessionInput,
  HudAction,
  SaveHudPresetInput,
  SessionFinishReason,
  SubscriberStatus,
  TeamLogoPickResult,
  UpdateStationInput,
  UpdateSubscriberInput
} from '../shared/types'
import type {
  AvailabilityQuery,
  CheckInBookingInput,
  CreateBookingInput,
  ListBookingsFilter,
  PlaceConfig,
  PlaceServerStatus
} from '../shared/place'
import type { PlaceDomainService } from './domainService'
import type { DailyHistoryManager } from './dailyHistory'
import type { HudStore } from './hudStore'
import type { HudWindowManager } from './hudWindow'
import type { ObsHudServer } from './obsServer'
import type { PlaceAuthService } from './placeAuth'
import type { PlaceServer } from './placeServer'
import type { TeamLogoStore } from './teamLogos'

// ---------------------------------------------------------------------------
// Registro dos handlers
// ---------------------------------------------------------------------------

export interface IpcHandlerDeps {
  domainService: PlaceDomainService
  hudStore: HudStore
  hudWindowManager: HudWindowManager
  teamLogoStore: TeamLogoStore
  obsServer: ObsHudServer
  dailyHistory: DailyHistoryManager
  placeAuth: PlaceAuthService
  placeServer: PlaceServer
  getMainWindow: () => BrowserWindow | null
}

export function registerIpcHandlers(deps: IpcHandlerDeps): void {
  const domain = deps.domainService

  // App ---------------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.APP_HEALTH,
    (): AppHealthInfo => ({
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      dbPath: domain.getDbPath(),
      stationsCount: domain.listStations().length,
      activeSessionsCount: domain.listSessions(false).filter((s) => s.status === 'active').length,
      displaysCount: screen.getAllDisplays().length
    })
  )

  // Estações -----------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.STATIONS_LIST, () => domain.listStations())

  ipcMain.handle(
    IPC_CHANNELS.STATIONS_CREATE,
    (_event: IpcMainInvokeEvent, input: CreateStationInput) => domain.createStation(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.STATIONS_UPDATE,
    (_event: IpcMainInvokeEvent, input: UpdateStationInput) => domain.updateStation(input)
  )

  ipcMain.handle(IPC_CHANNELS.STATIONS_DELETE, (_event: IpcMainInvokeEvent, id: string) =>
    domain.deleteStation(id)
  )

  // Sessões ------------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_LIST,
    (_event: IpcMainInvokeEvent, includeFinished?: boolean) =>
      domain.listSessions(includeFinished)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_CREATE,
    (_event: IpcMainInvokeEvent, input: CreateSessionInput) => domain.createSession(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_CREATE_BATCH,
    (_event: IpcMainInvokeEvent, input: CreateBatchSessionInput) =>
      domain.createBatchSession(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_CHANGE_STATION,
    (_event: IpcMainInvokeEvent, input: ChangeStationInput) => domain.changeSessionStation(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_FINISH_GROUP,
    (_event: IpcMainInvokeEvent, groupId: string, finishReason?: SessionFinishReason) =>
      domain.finishSessionGroup(groupId, finishReason)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_EXTEND_GROUP,
    (_event: IpcMainInvokeEvent, input: ExtendGroupInput) => domain.extendSessionGroup(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_EXTEND,
    (_event: IpcMainInvokeEvent, input: ExtendSessionInput) => domain.extendSession(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_FINISH,
    (_event: IpcMainInvokeEvent, sessionId: string, finishReason?: SessionFinishReason) =>
      domain.finishSession(sessionId, finishReason)
  )

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_INCIDENT,
    (_event: IpcMainInvokeEvent, input: CreateIncidentInput) => domain.applyIncident(input)
  )

  // Alertas (fila oficial mantida pelo TimerEngine) --------------------------
  ipcMain.handle(IPC_CHANNELS.ALERTS_LIST, () => domain.listAlerts())

  ipcMain.handle(
    IPC_CHANNELS.ALERTS_ACK,
    (_event: IpcMainInvokeEvent, input: AckAlertInput) => domain.ackAlert(input)
  )

  // Agendamentos -------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.BOOKINGS_LIST,
    (_event: IpcMainInvokeEvent, filter?: ListBookingsFilter) => domain.listBookings(filter)
  )

  ipcMain.handle(
    IPC_CHANNELS.BOOKINGS_CREATE,
    (_event: IpcMainInvokeEvent, input: CreateBookingInput) => domain.createBooking(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.BOOKINGS_CHECKIN,
    (_event: IpcMainInvokeEvent, input: CheckInBookingInput) => domain.checkInBooking(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.BOOKINGS_CANCEL,
    (_event: IpcMainInvokeEvent, bookingId: string, reason?: string) =>
      domain.cancelBooking(bookingId, reason)
  )

  ipcMain.handle(
    IPC_CHANNELS.BOOKINGS_NO_SHOW,
    (_event: IpcMainInvokeEvent, bookingId: string, reason?: string) =>
      domain.markBookingNoShow(bookingId, reason)
  )

  ipcMain.handle(
    IPC_CHANNELS.BOOKINGS_AVAILABILITY,
    (_event: IpcMainInvokeEvent, query: AvailabilityQuery) => domain.getAvailability(query)
  )

  ipcMain.handle(IPC_CHANNELS.BOOKINGS_LIST_ALERTS, () => domain.listBookingAlerts())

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
  ipcMain.handle(IPC_CHANNELS.PRESETS_LIST, () => domain.listPresets())

  ipcMain.handle(
    IPC_CHANNELS.PRESETS_SAVE,
    (_event: IpcMainInvokeEvent, input: SaveHudPresetInput) => domain.savePreset(input)
  )

  ipcMain.handle(IPC_CHANNELS.PRESETS_DELETE, (_event: IpcMainInvokeEvent, id: string) =>
    domain.deletePreset(id)
  )

  // Histórico ----------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.HISTORY_LIST_INCIDENTS,
    (_event: IpcMainInvokeEvent, sessionId?: string) => domain.listIncidents(sessionId)
  )

  // Histórico diário CSV -----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.HISTORY_DAILY_LIST, () => deps.dailyHistory.listDailyCsvFiles())

  ipcMain.handle(
    IPC_CHANNELS.HISTORY_DAILY_READ,
    (_event: IpcMainInvokeEvent, dateKey: string) => deps.dailyHistory.readDailyCsvFile(dateKey)
  )

  ipcMain.handle(IPC_CHANNELS.HISTORY_DAILY_GENERATE_TODAY, () =>
    deps.dailyHistory.syncTodayCsv()
  )

  ipcMain.handle(IPC_CHANNELS.HISTORY_DAILY_OPEN_FOLDER, async () => {
    const errorMessage = await shell.openPath(deps.dailyHistory.getBaseDir())
    if (errorMessage) throw new Error(errorMessage)
  })

  ipcMain.handle(IPC_CHANNELS.HISTORY_DAILY_EXPORT_COPY,
    async (
      _event: IpcMainInvokeEvent,
      dateKey: string
    ): Promise<{ saved: boolean; filePath?: string }> => {
      const detail = deps.dailyHistory.readDailyCsvFile(dateKey)
      const sourcePath = join(deps.dailyHistory.getBaseDir(), detail.summary.fileName)
      if (!existsSync(sourcePath)) {
        throw new Error(`Arquivo do dia ${dateKey} não encontrado.`)
      }

      const parentWin = deps.getMainWindow()
      const options: SaveDialogOptions = {
        title: 'Exportar cópia do histórico diário',
        defaultPath: detail.summary.fileName,
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      }
      const result =
        parentWin && !parentWin.isDestroyed()
          ? await dialog.showSaveDialog(parentWin, options)
          : await dialog.showSaveDialog(options)

      if (result.canceled || !result.filePath) return { saved: false }
      copyFileSync(sourcePath, result.filePath)
      return { saved: true, filePath: result.filePath }
    }
  )

  // Assinantes ---------------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.SUBSCRIBERS_LIST, () => domain.listSubscribers())

  ipcMain.handle(
    IPC_CHANNELS.SUBSCRIBERS_CREATE,
    (_event: IpcMainInvokeEvent, input: CreateSubscriberInput) => domain.createSubscriber(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SUBSCRIBERS_UPDATE,
    (_event: IpcMainInvokeEvent, input: UpdateSubscriberInput) => domain.updateSubscriber(input)
  )

  ipcMain.handle(
    IPC_CHANNELS.SUBSCRIBERS_SET_STATUS,
    (_event: IpcMainInvokeEvent, id: string, status: SubscriberStatus) =>
      domain.setSubscriberStatus(id, status)
  )

  ipcMain.handle(
    IPC_CHANNELS.SUBSCRIBERS_ENABLE_DAILY_TIME,
    (_event: IpcMainInvokeEvent, input: EnableSubscriberDailyTimeInput) =>
      domain.enableSubscriberDailyTime(input)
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

  // Servidor Multi-Place -------------------------------------------------------
  const emitPlaceServerStatus = (status: PlaceServerStatus): void => {
    const win = deps.getMainWindow()
    if (!win || win.isDestroyed() || win.webContents.isLoading()) return
    win.webContents.send(IPC_CHANNELS.EVENTS_PLACE_SERVER_STATUS, status)
  }

  ipcMain.handle(IPC_CHANNELS.PLACE_GET_CONFIG, () => deps.placeAuth.getConfig())

  ipcMain.handle(
    IPC_CHANNELS.PLACE_UPDATE_CONFIG,
    async (_event: IpcMainInvokeEvent, patch: Partial<PlaceConfig>): Promise<PlaceConfig> => {
      if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
        throw new Error('Patch de configuração inválido.')
      }

      const previousStatus = deps.placeServer.getStatus()
      const nextConfig = deps.placeAuth.updateConfig(patch)

      let status: PlaceServerStatus
      if (previousStatus.running && nextConfig.mode === 'standalone') {
        // Modo standalone não expõe HTTP: derruba o servidor em execução.
        await deps.placeServer.stop()
        status = deps.placeServer.getStatus()
      } else if (previousStatus.running && nextConfig.port !== previousStatus.port) {
        // Porta alterada com servidor ativo: reinicia para aplicar de imediato.
        await deps.placeServer.stop()
        status = await deps.placeServer.start(nextConfig.port)
      } else {
        status = deps.placeServer.getStatus()
      }

      emitPlaceServerStatus(status)
      return nextConfig
    }
  )

  ipcMain.handle(IPC_CHANNELS.PLACE_SERVER_STATUS, () => deps.placeServer.getStatus())

  ipcMain.handle(IPC_CHANNELS.PLACE_SERVER_START, async (): Promise<PlaceServerStatus> => {
    // Modo desejado persiste mesmo se a porta falhar: a UI mostra o erro e
    // permite tentar de novo sem perder a escolha do usuário.
    deps.placeAuth.updateConfig({ mode: 'server' })
    const status = await deps.placeServer.start()
    emitPlaceServerStatus(status)
    return status
  })

  ipcMain.handle(IPC_CHANNELS.PLACE_SERVER_STOP, async (): Promise<PlaceServerStatus> => {
    await deps.placeServer.stop()
    deps.placeAuth.updateConfig({ mode: 'standalone' })
    const status = deps.placeServer.getStatus()
    emitPlaceServerStatus(status)
    return status
  })

  ipcMain.handle(IPC_CHANNELS.PLACE_CREATE_PAIRING, () => deps.placeAuth.createPairingSession())

  ipcMain.handle(IPC_CHANNELS.PLACE_LIST_DEVICES, () => deps.placeAuth.listDevices())

  ipcMain.handle(
    IPC_CHANNELS.PLACE_REVOKE_DEVICE,
    (_event: IpcMainInvokeEvent, id: string): boolean => {
      if (typeof id !== 'string' || id.trim() === '') return false
      const revoked = deps.placeAuth.revokeDevice(id)
      // Derruba na hora os streams SSE abertos pelo dispositivo revogado.
      if (revoked) deps.placeServer.disconnectDevice(id)
      return revoked
    }
  )
}
