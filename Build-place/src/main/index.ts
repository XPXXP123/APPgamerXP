// Entrypoint do Electron Main Process: abre o banco local, registra o IPC e cria a janela.
import { app, BrowserWindow, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { GamerXpDatabase } from './db'
import { registerIpcHandlers } from './ipc'
import { DailyHistoryManager } from './dailyHistory'
import { TimerEngine } from './timerEngine'
import { AlertWindowManager } from './alertWindow'
import { BookingEngine } from './bookingEngine'
import { PlaceDomainService } from './domainService'
import { SubscriberService } from './subscriberService'
import { HudStore } from './hudStore'
import { HudWindowManager } from './hudWindow'
import { ObsHudServer } from './obsServer'
import { TeamLogoStore } from './teamLogos'
import { PlaceAuthService } from './placeAuth'
import { PlaceServer } from './placeServer'
import { Logger } from './logger'
import { TelemetrySampler } from './telemetry'
import { IPC_CHANNELS } from '../shared/ipc'
import type { AlertQueueItem, SessionsTickPayload, SubscriberWithTodayUsage } from '../shared/types'
import type { Booking, BookingAlertItem, PlaceLogScope } from '../shared/place'

let mainWindow: BrowserWindow | null = null
let database: GamerXpDatabase | null = null
let timerEngine: TimerEngine | null = null
let domainService: PlaceDomainService | null = null
let hudStore: HudStore | null = null
let hudWindowManager: HudWindowManager | null = null
let obsServer: ObsHudServer | null = null
let placeServer: PlaceServer | null = null
const alertWindowManager = new AlertWindowManager()
let dbClosed = false
let logger: Logger | null = null
let shutdownLogged = false

// Usa o log do Place quando já existe; antes disso, o console.
function logError(scope: PlaceLogScope, message: string, error: unknown): void {
  if (logger) logger.error(scope, message, undefined, error)
  else console.error(`[main] ${message}:`, error)
}

// Envia eventos push ao renderer apenas quando a janela principal está pronta.
function sendToMain(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading()) return
  mainWindow.webContents.send(channel, payload)
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

function resolveWasmPath(): string {
  if (app.isPackaged) {
    return join(
      process.resourcesPath,
      'app.asar.unpacked',
      'node_modules',
      'sql.js',
      'dist',
      'sql-wasm.wasm'
    )
  }
  return join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
}

function resolveWindowIcon(): string | undefined {
  // Em produção empacotada no Windows, win.icon: build/icon.ico já embute o ícone no .exe.
  if (app.isPackaged) return undefined
  const candidates = [
    join(process.cwd(), 'build', 'icon.png'),
    join(process.cwd(), 'build', 'icon.ico')
  ]
  return candidates.find((candidate) => existsSync(candidate))
}

function closeDatabase(): void {
  if (dbClosed) return
  dbClosed = true
  try {
    database?.close()
  } catch (error) {
    logError('db', 'Falha ao fechar o banco local', error)
  } finally {
    database = null
  }
}

// Encerramento idempotente: chamado uma ou várias vezes pelo before-quit.
function shutdown(): void {
  if (!shutdownLogged) {
    shutdownLogged = true
    logger?.info('app', 'Aplicativo encerrando')
  }

  try {
    timerEngine?.stop()
  } catch (error) {
    logError('app', 'Falha ao parar o motor de timers', error)
  }
  timerEngine = null
  domainService = null

  try {
    hudStore?.stopClock()
  } catch (error) {
    logError('app', 'Falha ao parar o relógio do HUD', error)
  }
  hudStore = null

  try {
    alertWindowManager.forceClose()
  } catch (error) {
    logError('app', 'Falha ao fechar a janela de alerta', error)
  }

  try {
    hudWindowManager?.forceClose()
  } catch (error) {
    logError('app', 'Falha ao fechar a janela do HUD', error)
  }
  hudWindowManager = null

  try {
    void obsServer?.stop().catch((error) => {
      logError('server', 'Falha ao parar o servidor OBS', error)
    })
  } catch (error) {
    logError('server', 'Falha ao parar o servidor OBS', error)
  }
  obsServer = null

  try {
    void placeServer?.stop().catch((error) => {
      logError('server', 'Falha ao parar o servidor Place', error)
    })
  } catch (error) {
    logError('server', 'Falha ao parar o servidor Place', error)
  }
  placeServer = null

  closeDatabase()
}

function createMainWindow(): BrowserWindow {
  const iconPath = resolveWindowIcon()
  const win = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1100,
    minHeight: 700,
    title: 'GamerXP — Gestão de LAN House & Corujão HUD',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Nunca permite abrir janelas externas nem navegar para origens arbitrárias.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    event.preventDefault()
  })

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
    }
  })

  // Hidrata a janela principal (inclusive ao recriar no activate do macOS).
  win.webContents.on('did-finish-load', () => {
    timerEngine?.sync()
    if (domainService) {
      sendToMain(IPC_CHANNELS.EVENTS_BOOKINGS_UPDATE, domainService.listBookings())
      sendToMain(IPC_CHANNELS.EVENTS_BOOKING_ALERTS_UPDATE, domainService.listBookingAlerts())
      sendToMain(IPC_CHANNELS.EVENTS_SUBSCRIBERS_UPDATE, domainService.listSubscribers())
    }
    if (hudStore) {
      sendToMain(IPC_CHANNELS.EVENTS_HUD_STATE_UPDATE, hudStore.getState())
    }
    if (hudWindowManager) {
      sendToMain(IPC_CHANNELS.EVENTS_HUD_WINDOW_STATUS, hudWindowManager.getStatus())
      sendToMain(IPC_CHANNELS.EVENTS_DISPLAYS_UPDATE, hudWindowManager.listDisplays())
    }
    if (obsServer) {
      sendToMain(IPC_CHANNELS.EVENTS_OBS_STATUS, obsServer.getStatus())
    }
    if (placeServer) {
      sendToMain(IPC_CHANNELS.EVENTS_PLACE_SERVER_STATUS, placeServer.getStatus())
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow = win
  return win
}

if (gotSingleInstanceLock) {
  app
    .whenReady()
    .then(async () => {
      const appLogger = new Logger({ dir: join(app.getPath('userData'), 'logs') })
      logger = appLogger
      appLogger.info('app', 'Aplicativo iniciado', {
        version: app.getVersion(),
        platform: process.platform
      })
      // Só observa: o encerramento por exceção continua como antes.
      process.on('uncaughtExceptionMonitor', (error, origin) => {
        appLogger.error('app', 'Exceção não capturada', { origin }, error)
        appLogger.flushSync()
      })

      if (!process.env.ELECTRON_RENDERER_URL) {
        session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
          callback({
            responseHeaders: {
              ...details.responseHeaders,
              'Content-Security-Policy': [
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self'"
              ]
            }
          })
        })
      }

      const db = await GamerXpDatabase.open({
        dbPath: join(app.getPath('userData'), 'gamerxp.sqlite'),
        backupPath: join(app.getPath('userData'), 'gamerxp-backup.json'),
        wasmPath: resolveWasmPath()
      })

      database = db

      // Histórico diário (F7.7): 1 CSV por dia local em userData/history-daily/.
      const dailyHistory = new DailyHistoryManager({
        baseDir: join(app.getPath('userData'), 'history-daily'),
        db
      })
      // Boot: arquiva o dia anterior antes de qualquer varredura de timers.
      try {
        dailyHistory.checkDayRollover(Date.now())
      } catch (error) {
        logError('app', 'Falha na verificação de virada do dia', error)
      }

      const teamLogoStore = new TeamLogoStore(join(app.getPath('userData'), 'team-logos'))

      hudStore = new HudStore({
        db,
        onStateChange: (state) => {
          hudWindowManager?.pushState(state)
          obsServer?.pushState(state)
          sendToMain(IPC_CHANNELS.EVENTS_HUD_STATE_UPDATE, state)
        }
      })

      hudWindowManager = new HudWindowManager({
        getCurrentState: () => hudStore!.getState(),
        onStatusChange: (status) => {
          sendToMain(IPC_CHANNELS.EVENTS_HUD_WINDOW_STATUS, status)
        },
        onDisplaysChange: (displays) => {
          sendToMain(IPC_CHANNELS.EVENTS_DISPLAYS_UPDATE, displays)
        }
      })

      obsServer = new ObsHudServer({
        rendererDir: join(__dirname, '../renderer'),
        getCurrentState: () => hudStore!.getState(),
        onStatusChange: (status) => {
          sendToMain(IPC_CHANNELS.EVENTS_OBS_STATUS, status)
        }
      })

      const bookingEngine = new BookingEngine({ db })
      const subscriberService = new SubscriberService({ db, bookings: bookingEngine })

      const pushBookings = (bookings: Booking[]): void => {
        sendToMain(IPC_CHANNELS.EVENTS_BOOKINGS_UPDATE, bookings)
      }
      const pushBookingAlerts = (alerts: BookingAlertItem[]): void => {
        alertWindowManager.syncBookingAlerts(alerts, mainWindow)
        sendToMain(IPC_CHANNELS.EVENTS_BOOKING_ALERTS_UPDATE, alerts)
      }
      const pushSubscribers = (subscribers: SubscriberWithTodayUsage[]): void => {
        sendToMain(IPC_CHANNELS.EVENTS_SUBSCRIBERS_UPDATE, subscribers)
      }

      const engine = new TimerEngine({
        db,
        bookings: bookingEngine,
        tickIntervalMs: 500,
        onSessionsTick: (payload: SessionsTickPayload) => {
          sendToMain(IPC_CHANNELS.EVENTS_SESSIONS_TICK, payload)
        },
        onAlertsChange: (alerts: AlertQueueItem[]) => {
          alertWindowManager.syncAlerts(alerts, mainWindow)
          sendToMain(IPC_CHANNELS.EVENTS_ALERTS_UPDATE, alerts)
        },
        onBookingsChange: pushBookings,
        onBookingAlertsChange: pushBookingAlerts,
        // Virada do dia local: arquiva o CSV e encerra sessões sem contagem.
        onDayRolloverCheck: (nowMs) => {
          const rollover = dailyHistory.checkDayRollover(nowMs)
          if (!rollover.changed) return
          // O renderer recebe atualização de sessões pelo canal de tick existente.
          const sessionsPayload: SessionsTickPayload = {
            sessions: db.listSessions(false),
            serverTime: nowMs
          }
          sendToMain(IPC_CHANNELS.EVENTS_SESSIONS_TICK, sessionsPayload)
          sendToMain(
            IPC_CHANNELS.EVENTS_DAILY_HISTORY_UPDATE,
            dailyHistory.listDailyCsvFiles()
          )
          // Rollover encerra sessões de assinante: recalcula uso do dia novo.
          pushSubscribers(subscriberService.listSubscribers(nowMs))
        }
      })
      timerEngine = engine

      const domain = new PlaceDomainService({
        db,
        timer: engine,
        bookings: bookingEngine,
        subscribers: subscriberService,
        onBookingsUpdate: pushBookings,
        onBookingAlertsUpdate: pushBookingAlerts,
        onSubscribersUpdate: pushSubscribers
      })
      domainService = domain

      // Servidor Multi-Place (F8.3): auth/pareamento + HTTP/SSE opcional.
      const placeAuth = new PlaceAuthService({ db, appVersion: app.getVersion() })
      const place = new PlaceServer({
        domain,
        auth: placeAuth,
        dailyHistory,
        logger: appLogger,
        telemetry: new TelemetrySampler({ diskPath: app.getPath('userData') })
      })
      placeServer = place

      // Modo 'server' sobe no boot; falha de porta vira status.error sem
      // derrubar o app (a UI mostra o motivo e permite tentar de novo).
      const initialPlaceConfig = placeAuth.getConfig()
      if (initialPlaceConfig.mode === 'server') {
        void place
          .start(initialPlaceConfig.port)
          .then((status) => {
            // sendToMain já ignora janela ausente ou ainda carregando.
            sendToMain(IPC_CHANNELS.EVENTS_PLACE_SERVER_STATUS, status)
          })
          .catch((error: unknown) => {
            logError('server', 'Falha ao iniciar o servidor Place', error)
          })
      }

      registerIpcHandlers({
        domainService: domain,
        hudStore,
        hudWindowManager,
        teamLogoStore,
        obsServer,
        dailyHistory,
        placeAuth,
        placeServer: place,
        getMainWindow: () => mainWindow
      })
      createMainWindow()
      // Recovery pós-reinício: sessões já vencidas disparam alerta no primeiro tick.
      engine.start()
      // Alerta bloqueante também recupera reservas pendentes de decisão.
      alertWindowManager.syncAllAlerts(
        engine.getAlerts(),
        bookingEngine.listAlerts(),
        mainWindow
      )
      hudStore.startClock()

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          createMainWindow()
        }
      })
    })
    .catch((error: unknown) => {
      logError('app', 'Falha ao inicializar o GamerXP', error)
      logger?.flushSync()
      app.quit()
    })
}

// Para o servidor Place com shutdown gracioso antes de fechar o banco.
let placeShutdownInProgress = false

app.on('before-quit', (event) => {
  if (placeServer && !placeShutdownInProgress) {
    event.preventDefault()
    placeShutdownInProgress = true
    const serverToStop = placeServer
    placeServer = null
    void serverToStop
      .stop()
      .catch((error: unknown) => {
        logError('server', 'Falha ao parar o servidor Place', error)
      })
      .finally(async () => {
        shutdown()
        await logger?.flush()
        app.quit()
      })
    return
  }
  shutdown()
  logger?.flushSync()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
