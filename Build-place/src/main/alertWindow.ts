// Janela de alerta bloqueante (sessões vencidas + agendamentos sem decisão):
// sempre no monitor primário, sempre no topo.
import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import type { AlertQueueItem } from '../shared/types'
import type { BookingAlertItem } from '../shared/place'

const ALERT_WINDOW_WIDTH = 720
const ALERT_WINDOW_HEIGHT = 560

export class AlertWindowManager {
  private win: BrowserWindow | null = null
  private sessionAlerts: AlertQueueItem[] = []
  private bookingAlerts: BookingAlertItem[] = []
  private allowClose = false
  private lastAlertSignature = ''

  // Compatibilidade: sincroniza apenas alertas de sessão mantendo os de reserva.
  syncAlerts(alerts: AlertQueueItem[], mainWindow: BrowserWindow | null): void {
    this.syncAllAlerts(alerts, this.bookingAlerts, mainWindow)
  }

  // Sincroniza apenas alertas de agendamento mantendo os de sessão.
  syncBookingAlerts(alerts: BookingAlertItem[], mainWindow: BrowserWindow | null): void {
    this.syncAllAlerts(this.sessionAlerts, alerts, mainWindow)
  }

  syncAllAlerts(
    sessionAlerts: AlertQueueItem[],
    bookingAlerts: BookingAlertItem[],
    mainWindow: BrowserWindow | null
  ): void {
    this.sessionAlerts = [...sessionAlerts]
    this.bookingAlerts = [...bookingAlerts]

    if (this.totalAlerts() > 0) {
      const signature = [
        ...this.sessionAlerts.map((alert) => `session:${alert.sessionId}`),
        ...this.bookingAlerts.map((alert) => `booking:${alert.bookingId}:${alert.status}`)
      ]
        .sort()
        .join('|')
      const windowMissing = !this.win || this.win.isDestroyed()

      if (windowMissing || !this.win) {
        this.createWindow()
      }

      const win = this.win
      if (!win || win.isDestroyed()) return

      this.pushAlerts()

      const signatureChanged = signature !== this.lastAlertSignature
      if (windowMissing || signatureChanged) {
        this.lastAlertSignature = signature

        if (!win.isDestroyed()) {
          const { workArea } = screen.getPrimaryDisplay()
          const x = Math.round(workArea.x + (workArea.width - ALERT_WINDOW_WIDTH) / 2)
          const y = Math.round(workArea.y + (workArea.height - ALERT_WINDOW_HEIGHT) / 2)
          win.setBounds({ x, y, width: ALERT_WINDOW_WIDTH, height: ALERT_WINDOW_HEIGHT })

          if (!win.webContents.isLoading()) {
            win.show()
            win.setAlwaysOnTop(true, 'screen-saver', 1)
            win.moveTop()
            win.focus()
          }
        }

        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.flashFrame(true)
        }
      }
    } else {
      this.sessionAlerts = []
      this.bookingAlerts = []
      this.lastAlertSignature = ''

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.flashFrame(false)
      }

      if (this.win && !this.win.isDestroyed()) {
        this.allowClose = true
        this.win.destroy()
        this.win = null
        this.allowClose = false
      } else {
        this.win = null
      }
    }
  }

  totalAlerts(): number {
    return this.sessionAlerts.length + this.bookingAlerts.length
  }

  forceClose(): void {
    this.allowClose = true
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy()
    }
    this.win = null
    this.sessionAlerts = []
    this.bookingAlerts = []
    this.lastAlertSignature = ''
    this.allowClose = false
  }

  private createWindow(): void {
    // Centraliza EXCLUSIVAMENTE no monitor primário (nunca no monitor do HUD).
    const { workArea } = screen.getPrimaryDisplay()
    const width = ALERT_WINDOW_WIDTH
    const height = ALERT_WINDOW_HEIGHT
    const x = Math.round(workArea.x + (workArea.width - width) / 2)
    const y = Math.round(workArea.y + (workArea.height - height) / 2)

    const win = new BrowserWindow({
      width,
      height,
      x,
      y,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      alwaysOnTop: true,
      skipTaskbar: false,
      backgroundColor: '#020617',
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    })

    win.setAlwaysOnTop(true, 'screen-saver', 1)
    try {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    } catch {
      /* noop em alguns Windows */
    }

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => {
      const devUrl = process.env.ELECTRON_RENDERER_URL
      if (devUrl && url.startsWith(devUrl)) return
      event.preventDefault()
    })

    // Bloqueia fechamento acidental (Alt+F4, clique fechando, etc.).
    win.on('close', (event) => {
      if (!this.allowClose && this.totalAlerts() > 0) {
        event.preventDefault()
      }
    })

    win.webContents.on('did-finish-load', () => {
      this.pushAlerts()
      if (!win.isDestroyed()) {
        win.show()
        win.moveTop()
        win.focus()
      }
    })

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null
      }
    })

    this.win = win

    if (process.env.ELECTRON_RENDERER_URL) {
      void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/alert`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/alert' })
    }
  }

  private pushAlerts(): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    if (win.webContents.isLoading()) return
    win.webContents.send(IPC_CHANNELS.EVENTS_ALERTS_UPDATE, this.sessionAlerts)
    win.webContents.send(IPC_CHANNELS.EVENTS_BOOKING_ALERTS_UPDATE, this.bookingAlerts)
  }
}
