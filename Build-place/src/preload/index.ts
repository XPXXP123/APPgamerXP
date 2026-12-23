// Bridge segura entre o processo main e o renderer (window.gamerxp).
// Nunca expõe ipcRenderer, require ou process ao renderer.
import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import type { GamerXpApi, IpcChannel } from '../shared/ipc'

// Registra um listener de evento push e devolve a função de unsubscribe.
function subscribe<T>(channel: IpcChannel, listener: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T): void => {
    listener(payload)
  }

  ipcRenderer.on(channel, handler)

  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api: GamerXpApi = {
  // App
  getHealth: () => ipcRenderer.invoke(IPC_CHANNELS.APP_HEALTH),

  // Estações
  listStations: () => ipcRenderer.invoke(IPC_CHANNELS.STATIONS_LIST),
  createStation: (input) => ipcRenderer.invoke(IPC_CHANNELS.STATIONS_CREATE, input),
  updateStation: (input) => ipcRenderer.invoke(IPC_CHANNELS.STATIONS_UPDATE, input),
  deleteStation: (id) => ipcRenderer.invoke(IPC_CHANNELS.STATIONS_DELETE, id),

  // Sessões
  listSessions: (includeFinished) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LIST, includeFinished),
  createSession: (input) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_CREATE, input),
  createBatchSession: (input) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_CREATE_BATCH, input),
  extendSession: (input) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_EXTEND, input),
  extendSessionGroup: (input) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_EXTEND_GROUP, input),
  finishSession: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_FINISH, sessionId),
  finishSessionGroup: (groupId) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_FINISH_GROUP, groupId),
  changeSessionStation: (input) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_CHANGE_STATION, input),
  applyIncident: (input) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_INCIDENT, input),

  // Alertas
  listAlerts: () => ipcRenderer.invoke(IPC_CHANNELS.ALERTS_LIST),
  ackAlert: (input) => ipcRenderer.invoke(IPC_CHANNELS.ALERTS_ACK, input),

  // Agendamentos
  listBookings: (filter) => ipcRenderer.invoke(IPC_CHANNELS.BOOKINGS_LIST, filter),
  createBooking: (input) => ipcRenderer.invoke(IPC_CHANNELS.BOOKINGS_CREATE, input),
  checkInBooking: (input) => ipcRenderer.invoke(IPC_CHANNELS.BOOKINGS_CHECKIN, input),
  cancelBooking: (bookingId, reason) =>
    ipcRenderer.invoke(IPC_CHANNELS.BOOKINGS_CANCEL, bookingId, reason),
  markBookingNoShow: (bookingId, reason) =>
    ipcRenderer.invoke(IPC_CHANNELS.BOOKINGS_NO_SHOW, bookingId, reason),
  getBookingAvailability: (query) =>
    ipcRenderer.invoke(IPC_CHANNELS.BOOKINGS_AVAILABILITY, query),
  listBookingAlerts: () => ipcRenderer.invoke(IPC_CHANNELS.BOOKINGS_LIST_ALERTS),

  // Servidor Multi-Place
  getPlaceConfig: () => ipcRenderer.invoke(IPC_CHANNELS.PLACE_GET_CONFIG),
  updatePlaceConfig: (patch) => ipcRenderer.invoke(IPC_CHANNELS.PLACE_UPDATE_CONFIG, patch),
  getPlaceServerStatus: () => ipcRenderer.invoke(IPC_CHANNELS.PLACE_SERVER_STATUS),
  startPlaceServer: () => ipcRenderer.invoke(IPC_CHANNELS.PLACE_SERVER_START),
  stopPlaceServer: () => ipcRenderer.invoke(IPC_CHANNELS.PLACE_SERVER_STOP),
  createPlacePairing: () => ipcRenderer.invoke(IPC_CHANNELS.PLACE_CREATE_PAIRING),
  listPlaceDevices: () => ipcRenderer.invoke(IPC_CHANNELS.PLACE_LIST_DEVICES),
  revokePlaceDevice: (id) => ipcRenderer.invoke(IPC_CHANNELS.PLACE_REVOKE_DEVICE, id),

  // HUD
  getHudState: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_GET_STATE),
  dispatchHudAction: (action) => ipcRenderer.invoke(IPC_CHANNELS.HUD_DISPATCH, action),
  undoHud: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_UNDO),
  redoHud: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_REDO),
  listDisplays: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_LIST_DISPLAYS),
  identifyDisplays: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_IDENTIFY_DISPLAYS),
  openHudWindow: (displayId) => ipcRenderer.invoke(IPC_CHANNELS.HUD_OPEN_WINDOW, displayId),
  closeHudWindow: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_CLOSE_WINDOW),
  getHudWindowStatus: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_GET_WINDOW_STATUS),
  pickTeamLogo: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_PICK_TEAM_LOGO),
  listTeamLogos: () => ipcRenderer.invoke(IPC_CHANNELS.HUD_LIST_TEAM_LOGOS),
  deleteTeamLogo: (id) => ipcRenderer.invoke(IPC_CHANNELS.HUD_DELETE_TEAM_LOGO, id),

  // Presets
  listPresets: () => ipcRenderer.invoke(IPC_CHANNELS.PRESETS_LIST),
  savePreset: (input) => ipcRenderer.invoke(IPC_CHANNELS.PRESETS_SAVE, input),
  deletePreset: (id) => ipcRenderer.invoke(IPC_CHANNELS.PRESETS_DELETE, id),

  // Histórico
  listIncidents: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_LIST_INCIDENTS, sessionId),
  listDailyCsvFiles: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DAILY_LIST),
  readDailyCsvFile: (dateKey) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DAILY_READ, dateKey),
  generateDailyCsvToday: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DAILY_GENERATE_TODAY),
  openDailyCsvFolder: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DAILY_OPEN_FOLDER),
  exportDailyCsvCopy: (dateKey) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_DAILY_EXPORT_COPY, dateKey),

  // Assinantes
  listSubscribers: () => ipcRenderer.invoke(IPC_CHANNELS.SUBSCRIBERS_LIST),
  createSubscriber: (input) => ipcRenderer.invoke(IPC_CHANNELS.SUBSCRIBERS_CREATE, input),
  updateSubscriber: (input) => ipcRenderer.invoke(IPC_CHANNELS.SUBSCRIBERS_UPDATE, input),
  setSubscriberStatus: (id, status) =>
    ipcRenderer.invoke(IPC_CHANNELS.SUBSCRIBERS_SET_STATUS, id, status),
  enableSubscriberDailyTime: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SUBSCRIBERS_ENABLE_DAILY_TIME, input),

  // OBS
  getObsStatus: () => ipcRenderer.invoke(IPC_CHANNELS.OBS_GET_STATUS),
  startObsServer: (port) => ipcRenderer.invoke(IPC_CHANNELS.OBS_START, port),
  stopObsServer: () => ipcRenderer.invoke(IPC_CHANNELS.OBS_STOP),

  // Eventos push (retornam função de unsubscribe)
  onSessionsTick: (listener) => subscribe(IPC_CHANNELS.EVENTS_SESSIONS_TICK, listener),
  onAlertsUpdate: (listener) => subscribe(IPC_CHANNELS.EVENTS_ALERTS_UPDATE, listener),
  onBookingsUpdate: (listener) => subscribe(IPC_CHANNELS.EVENTS_BOOKINGS_UPDATE, listener),
  onBookingAlertsUpdate: (listener) =>
    subscribe(IPC_CHANNELS.EVENTS_BOOKING_ALERTS_UPDATE, listener),
  onPlaceServerStatus: (listener) =>
    subscribe(IPC_CHANNELS.EVENTS_PLACE_SERVER_STATUS, listener),
  onHudStateUpdate: (listener) => subscribe(IPC_CHANNELS.EVENTS_HUD_STATE_UPDATE, listener),
  onHudWindowStatus: (listener) => subscribe(IPC_CHANNELS.EVENTS_HUD_WINDOW_STATUS, listener),
  onObsStatus: (listener) => subscribe(IPC_CHANNELS.EVENTS_OBS_STATUS, listener),
  onDisplaysUpdate: (listener) => subscribe(IPC_CHANNELS.EVENTS_DISPLAYS_UPDATE, listener),
  onDailyHistoryUpdate: (listener) =>
    subscribe(IPC_CHANNELS.EVENTS_DAILY_HISTORY_UPDATE, listener),
  onSubscribersUpdate: (listener) => subscribe(IPC_CHANNELS.EVENTS_SUBSCRIBERS_UPDATE, listener)
}

contextBridge.exposeInMainWorld('gamerxp', api)
