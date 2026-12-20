// Entrypoint do Electron Main Process: abre o banco local, registra o IPC e cria a janela.
import { app, BrowserWindow, session } from 'electron'
import { join } from 'node:path'
import { GamerXpDatabase } from './db'
import { registerIpcHandlers } from './ipc'
import { TimerEngine } from './timerEngine'
import { AlertWindowManager } from './alertWindow'
import { IPC_CHANNELS } from '../shared/ipc'
import type { AlertQueueItem, SessionsTickPayload } from '../shared/types'

let mainWindow: BrowserWindow | null = null
let database: GamerXpDatabase | null = null
let timerEngine: TimerEngine | null = null
const alertWindowManager = new AlertWindowManager()
let dbClosed = false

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

function closeDatabase(): void {
  if (dbClosed) return
  dbClosed = true
  try {
    database?.close()
  } catch (error) {
    console.error('[main] Falha ao fechar o banco local:', error)
  } finally {
    database = null
  }
}

// Encerramento idempotente: chamado uma ou várias vezes pelo before-quit.
function shutdown(): void {
  try {
    timerEngine?.stop()
  } catch (error) {
    console.error('[main] Falha ao parar o motor de timers:', error)
  }
  timerEngine = null

  try {
    alertWindowManager.forceClose()
  } catch (error) {
    console.error('[main] Falha ao fechar a janela de alerta:', error)
  }

  closeDatabase()
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1100,
    minHeight: 700,
    title: 'GamerXP — Gestão de LAN House & Corujão',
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
      if (!process.env.ELECTRON_RENDERER_URL) {
        session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
          callback({
            responseHeaders: {
              ...details.responseHeaders,
              'Content-Security-Policy': [
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'"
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

      const engine = new TimerEngine({
        db,
        tickIntervalMs: 500,
        onSessionsTick: (payload: SessionsTickPayload) => {
          if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
            mainWindow.webContents.send(IPC_CHANNELS.EVENTS_SESSIONS_TICK, payload)
          }
        },
        onAlertsChange: (alerts: AlertQueueItem[]) => {
          alertWindowManager.syncAlerts(alerts, mainWindow)
          if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
            mainWindow.webContents.send(IPC_CHANNELS.EVENTS_ALERTS_UPDATE, alerts)
          }
        }
      })
      timerEngine = engine

      registerIpcHandlers(db, { timerEngine: engine })
      createMainWindow()
      // Recovery pós-reinício: sessões já vencidas disparam alerta no primeiro tick.
      engine.start()

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          createMainWindow()
        }
      })
    })
    .catch((error: unknown) => {
      console.error('[main] Falha ao inicializar o GamerXP:', error)
      app.quit()
    })
}

app.on('before-quit', () => {
  shutdown()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
