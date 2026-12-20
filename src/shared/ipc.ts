// Definições de IPC e contrato da API exposta pelo preload (window.gamerxp).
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
  HudPreset,
  HudState,
  IncidentLog,
  ObsServerStatus,
  SaveHudPresetInput,
  SessionsTickPayload,
  Station,
  TeamLogoAsset,
  TeamLogoPickResult,
  HudWindowStatus,
  UpdateStationInput
} from './types'

export const IPC_CHANNELS = {
  APP_HEALTH: 'app:health',
  STATIONS_LIST: 'stations:list',
  STATIONS_CREATE: 'stations:create',
  STATIONS_UPDATE: 'stations:update',
  STATIONS_DELETE: 'stations:delete',
  SESSIONS_LIST: 'sessions:list',
  SESSIONS_CREATE: 'sessions:create',
  SESSIONS_EXTEND: 'sessions:extend',
  SESSIONS_FINISH: 'sessions:finish',
  SESSIONS_INCIDENT: 'sessions:incident',
  ALERTS_LIST: 'alerts:list',
  ALERTS_ACK: 'alerts:ack',
  HUD_GET_STATE: 'hud:getState',
  HUD_DISPATCH: 'hud:dispatch',
  HUD_UNDO: 'hud:undo',
  HUD_REDO: 'hud:redo',
  HUD_LIST_DISPLAYS: 'hud:listDisplays',
  HUD_IDENTIFY_DISPLAYS: 'hud:identifyDisplays',
  HUD_OPEN_WINDOW: 'hud:openWindow',
  HUD_CLOSE_WINDOW: 'hud:closeWindow',
  HUD_GET_WINDOW_STATUS: 'hud:getWindowStatus',
  HUD_PICK_TEAM_LOGO: 'hud:pickTeamLogo',
  HUD_LIST_TEAM_LOGOS: 'hud:listTeamLogos',
  HUD_DELETE_TEAM_LOGO: 'hud:deleteTeamLogo',
  PRESETS_LIST: 'presets:list',
  PRESETS_SAVE: 'presets:save',
  PRESETS_DELETE: 'presets:delete',
  HISTORY_LIST_INCIDENTS: 'history:listIncidents',
  OBS_GET_STATUS: 'obs:getStatus',
  OBS_START: 'obs:start',
  OBS_STOP: 'obs:stop',
  EVENTS_SESSIONS_TICK: 'events:sessionsTick',
  EVENTS_ALERTS_UPDATE: 'events:alertsUpdate',
  EVENTS_HUD_STATE_UPDATE: 'events:hudStateUpdate',
  EVENTS_HUD_WINDOW_STATUS: 'events:hudWindowStatus',
  EVENTS_OBS_STATUS: 'events:obsStatus',
  EVENTS_DISPLAYS_UPDATE: 'events:displaysUpdate'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

export interface GamerXpApi {
  // App
  getHealth(): Promise<AppHealthInfo>

  // Estações
  listStations(): Promise<Station[]>
  createStation(input: CreateStationInput): Promise<Station>
  updateStation(input: UpdateStationInput): Promise<Station>
  deleteStation(id: string): Promise<{ ok: boolean }>

  // Sessões
  listSessions(includeFinished?: boolean): Promise<ClientSession[]>
  createSession(input: CreateSessionInput): Promise<ClientSession>
  extendSession(input: ExtendSessionInput): Promise<ClientSession>
  finishSession(sessionId: string): Promise<ClientSession>
  applyIncident(input: CreateIncidentInput): Promise<{ session: ClientSession; incident: IncidentLog }>

  // Alertas
  listAlerts(): Promise<AlertQueueItem[]>
  ackAlert(input: AckAlertInput): Promise<{ ok: boolean; remainingAlerts: AlertQueueItem[] }>

  // HUD
  getHudState(): Promise<HudState>
  dispatchHudAction(action: HudAction): Promise<HudState>
  undoHud(): Promise<HudState>
  redoHud(): Promise<HudState>
  listDisplays(): Promise<DisplayInfo[]>
  identifyDisplays(): Promise<{ ok: boolean }>
  openHudWindow(displayId?: number): Promise<{ ok: boolean; displayId: number | null }>
  closeHudWindow(): Promise<{ ok: boolean }>
  getHudWindowStatus(): Promise<HudWindowStatus>
  pickTeamLogo(): Promise<TeamLogoPickResult>
  listTeamLogos(): Promise<TeamLogoAsset[]>
  deleteTeamLogo(id: string): Promise<{ ok: boolean }>

  // Presets
  listPresets(): Promise<HudPreset[]>
  savePreset(input: SaveHudPresetInput): Promise<HudPreset>
  deletePreset(id: string): Promise<{ ok: boolean }>

  // Histórico
  listIncidents(sessionId?: string): Promise<IncidentLog[]>

  // OBS
  getObsStatus(): Promise<ObsServerStatus>
  startObsServer(port?: number): Promise<ObsServerStatus>
  stopObsServer(): Promise<ObsServerStatus>

  // Eventos push (retornam função de unsubscribe)
  onSessionsTick(listener: (payload: SessionsTickPayload) => void): () => void
  onAlertsUpdate(listener: (alerts: AlertQueueItem[]) => void): () => void
  onHudStateUpdate(listener: (state: HudState) => void): () => void
  onHudWindowStatus(listener: (status: HudWindowStatus) => void): () => void
  onObsStatus(listener: (status: ObsServerStatus) => void): () => void
  onDisplaysUpdate(listener: (displays: DisplayInfo[]) => void): () => void
}
