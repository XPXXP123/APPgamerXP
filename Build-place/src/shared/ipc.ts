// Definições de IPC e contrato da API exposta pelo preload (window.gamerxp).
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
  CreateSubscriberInput,
  DailyCsvFileDetail,
  DailyCsvFileSummary,
  DisplayInfo,
  EnableSubscriberDailyTimeInput,
  EnableSubscriberDailyTimeResult,
  ExtendGroupInput,
  ExtendSessionInput,
  HudAction,
  HudPreset,
  HudState,
  IncidentLog,
  ObsServerStatus,
  SaveHudPresetInput,
  SessionsTickPayload,
  Station,
  Subscriber,
  SubscriberStatus,
  SubscriberWithTodayUsage,
  TeamLogoAsset,
  TeamLogoPickResult,
  HudWindowStatus,
  UpdateStationInput,
  UpdateSubscriberInput
} from './types'
import type {
  AvailabilityQuery,
  Booking,
  BookingAlertItem,
  CheckInBookingInput,
  CreateBookingInput,
  ListBookingsFilter,
  PairedDeviceInfo,
  PairingQrInfo,
  PlaceAvailability,
  PlaceConfig,
  PlaceServerStatus
} from './place'

export const IPC_CHANNELS = {
  APP_HEALTH: 'app:health',
  STATIONS_LIST: 'stations:list',
  STATIONS_CREATE: 'stations:create',
  STATIONS_UPDATE: 'stations:update',
  STATIONS_DELETE: 'stations:delete',
  SESSIONS_LIST: 'sessions:list',
  SESSIONS_CREATE: 'sessions:create',
  SESSIONS_CREATE_BATCH: 'sessions:createBatch',
  SESSIONS_EXTEND: 'sessions:extend',
  SESSIONS_EXTEND_GROUP: 'sessions:extendGroup',
  SESSIONS_FINISH: 'sessions:finish',
  SESSIONS_FINISH_GROUP: 'sessions:finishGroup',
  SESSIONS_CHANGE_STATION: 'sessions:changeStation',
  SESSIONS_INCIDENT: 'sessions:incident',
  ALERTS_LIST: 'alerts:list',
  ALERTS_ACK: 'alerts:ack',
  BOOKINGS_LIST: 'bookings:list',
  BOOKINGS_CREATE: 'bookings:create',
  BOOKINGS_CHECKIN: 'bookings:checkin',
  BOOKINGS_CANCEL: 'bookings:cancel',
  BOOKINGS_NO_SHOW: 'bookings:noShow',
  BOOKINGS_AVAILABILITY: 'bookings:availability',
  BOOKINGS_LIST_ALERTS: 'bookings:listAlerts',
  PLACE_GET_CONFIG: 'place:getConfig',
  PLACE_UPDATE_CONFIG: 'place:updateConfig',
  PLACE_SERVER_STATUS: 'place:serverStatus',
  PLACE_SERVER_START: 'place:serverStart',
  PLACE_SERVER_STOP: 'place:serverStop',
  PLACE_CREATE_PAIRING: 'place:createPairing',
  PLACE_LIST_DEVICES: 'place:listDevices',
  PLACE_REVOKE_DEVICE: 'place:revokeDevice',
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
  HISTORY_DAILY_LIST: 'history:dailyList',
  HISTORY_DAILY_READ: 'history:dailyRead',
  HISTORY_DAILY_GENERATE_TODAY: 'history:dailyGenerateToday',
  HISTORY_DAILY_OPEN_FOLDER: 'history:dailyOpenFolder',
  HISTORY_DAILY_EXPORT_COPY: 'history:dailyExportCopy',
  SUBSCRIBERS_LIST: 'subscribers:list',
  SUBSCRIBERS_CREATE: 'subscribers:create',
  SUBSCRIBERS_UPDATE: 'subscribers:update',
  SUBSCRIBERS_SET_STATUS: 'subscribers:setStatus',
  SUBSCRIBERS_ENABLE_DAILY_TIME: 'subscribers:enableDailyTime',
  OBS_GET_STATUS: 'obs:getStatus',
  OBS_START: 'obs:start',
  OBS_STOP: 'obs:stop',
  EVENTS_SESSIONS_TICK: 'events:sessionsTick',
  EVENTS_ALERTS_UPDATE: 'events:alertsUpdate',
  EVENTS_BOOKINGS_UPDATE: 'events:bookingsUpdate',
  EVENTS_BOOKING_ALERTS_UPDATE: 'events:bookingAlertsUpdate',
  EVENTS_PLACE_SERVER_STATUS: 'events:placeServerStatus',
  EVENTS_HUD_STATE_UPDATE: 'events:hudStateUpdate',
  EVENTS_HUD_WINDOW_STATUS: 'events:hudWindowStatus',
  EVENTS_OBS_STATUS: 'events:obsStatus',
  EVENTS_DISPLAYS_UPDATE: 'events:displaysUpdate',
  EVENTS_DAILY_HISTORY_UPDATE: 'events:dailyHistoryUpdate',
  EVENTS_SUBSCRIBERS_UPDATE: 'events:subscribersUpdate'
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
  createBatchSession(input: CreateBatchSessionInput): Promise<ClientSession[]>
  extendSession(input: ExtendSessionInput): Promise<ClientSession>
  extendSessionGroup(input: ExtendGroupInput): Promise<ClientSession[]>
  finishSession(sessionId: string): Promise<ClientSession>
  finishSessionGroup(groupId: string): Promise<ClientSession[]>
  changeSessionStation(input: ChangeStationInput): Promise<ClientSession>
  applyIncident(input: CreateIncidentInput): Promise<{ session: ClientSession; incident: IncidentLog }>

  // Alertas
  listAlerts(): Promise<AlertQueueItem[]>
  ackAlert(input: AckAlertInput): Promise<{ ok: boolean; remainingAlerts: AlertQueueItem[] }>

  // Agendamentos
  listBookings(filter?: ListBookingsFilter): Promise<Booking[]>
  createBooking(input: CreateBookingInput): Promise<Booking>
  checkInBooking(input: CheckInBookingInput): Promise<{ booking: Booking; sessions: ClientSession[] }>
  cancelBooking(bookingId: string, reason?: string): Promise<Booking>
  markBookingNoShow(bookingId: string, reason?: string): Promise<Booking>
  getBookingAvailability(query: AvailabilityQuery): Promise<PlaceAvailability>
  listBookingAlerts(): Promise<BookingAlertItem[]>

  // Servidor Multi-Place
  getPlaceConfig(): Promise<PlaceConfig>
  updatePlaceConfig(patch: Partial<PlaceConfig>): Promise<PlaceConfig>
  getPlaceServerStatus(): Promise<PlaceServerStatus>
  startPlaceServer(): Promise<PlaceServerStatus>
  stopPlaceServer(): Promise<PlaceServerStatus>
  createPlacePairing(): Promise<PairingQrInfo & { qrText: string }>
  listPlaceDevices(): Promise<PairedDeviceInfo[]>
  revokePlaceDevice(id: string): Promise<boolean>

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
  listDailyCsvFiles(): Promise<DailyCsvFileSummary[]>
  readDailyCsvFile(dateKey: string): Promise<DailyCsvFileDetail>
  generateDailyCsvToday(): Promise<DailyCsvFileSummary>
  openDailyCsvFolder(): Promise<void>
  exportDailyCsvCopy(dateKey: string): Promise<{ saved: boolean; filePath?: string }>

  // Assinantes
  listSubscribers(): Promise<SubscriberWithTodayUsage[]>
  createSubscriber(input: CreateSubscriberInput): Promise<Subscriber>
  updateSubscriber(input: UpdateSubscriberInput): Promise<Subscriber>
  setSubscriberStatus(id: string, status: SubscriberStatus): Promise<Subscriber>
  enableSubscriberDailyTime(
    input: EnableSubscriberDailyTimeInput
  ): Promise<EnableSubscriberDailyTimeResult>

  // OBS
  getObsStatus(): Promise<ObsServerStatus>
  startObsServer(port?: number): Promise<ObsServerStatus>
  stopObsServer(): Promise<ObsServerStatus>

  // Eventos push (retornam função de unsubscribe)
  onSessionsTick(listener: (payload: SessionsTickPayload) => void): () => void
  onAlertsUpdate(listener: (alerts: AlertQueueItem[]) => void): () => void
  onBookingsUpdate(listener: (bookings: Booking[]) => void): () => void
  onBookingAlertsUpdate(listener: (alerts: BookingAlertItem[]) => void): () => void
  onPlaceServerStatus(listener: (status: PlaceServerStatus) => void): () => void
  onHudStateUpdate(listener: (state: HudState) => void): () => void
  onHudWindowStatus(listener: (status: HudWindowStatus) => void): () => void
  onObsStatus(listener: (status: ObsServerStatus) => void): () => void
  onDisplaysUpdate(listener: (displays: DisplayInfo[]) => void): () => void
  onDailyHistoryUpdate(listener: (files: DailyCsvFileSummary[]) => void): () => void
  onSubscribersUpdate(listener: (subscribers: SubscriberWithTodayUsage[]) => void): () => void
}
