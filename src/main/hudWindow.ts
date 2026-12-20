// Gerenciador da janela de saida HUD (multi-monitor): abre em monitor secundario
// em fullscreen sem bordas ou em janela de teste no monitor primario.
import { BrowserWindow, screen } from 'electron'
import type { Display, Event as ElectronEvent } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import type { DisplayInfo, HudState, HudWindowStatus } from '../shared/types'

const IDENTIFY_DURATION_MS = 2500
const IDENTIFY_WIDTH = 260
const IDENTIFY_HEIGHT = 180
const TEST_WINDOW_WIDTH = 1280
const TEST_WINDOW_HEIGHT = 720

export interface HudWindowManagerOptions {
  getCurrentState: () => HudState
  onStatusChange: (status: HudWindowStatus) => void
  onDisplaysChange?: (displays: DisplayInfo[]) => void
}

export class HudWindowManager {
  private readonly options: HudWindowManagerOptions
  private win: BrowserWindow | null = null
  private currentDisplayId: number | null = null
  private currentIsFullscreen = false
  private identifyWindows: BrowserWindow[] = []
  private identifyTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: HudWindowManagerOptions) {
    this.options = options
    screen.on('display-removed', this.handleDisplayRemoved)
    screen.on('display-added', this.handleDisplaysChanged)
    screen.on('display-metrics-changed', this.handleDisplaysChanged)
  }

  listDisplays(): DisplayInfo[] {
    const primaryId = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((display, index) => {
      const isPrimary = display.id === primaryId
      return {
        id: display.id,
        label:
          display.label ||
          (isPrimary ? 'Monitor 1 (Principal)' : `Monitor ${index + 1} (Auxiliar)`),
        bounds: {
          x: display.bounds.x,
          y: display.bounds.y,
          width: display.bounds.width,
          height: display.bounds.height
        },
        isPrimary
      }
    })
  }

  getStatus(): HudWindowStatus {
    const isOpen = Boolean(this.win && !this.win.isDestroyed())
    return {
      isOpen,
      displayId: isOpen ? this.currentDisplayId : null,
      isFullscreen: isOpen ? this.currentIsFullscreen : false
    }
  }

  open(displayId?: number): { ok: boolean; displayId: number | null } {
    const displays = screen.getAllDisplays()
    const primaryId = screen.getPrimaryDisplay().id

    let target: Display | undefined
    if (typeof displayId === 'number') {
      target = displays.find((display) => display.id === displayId)
    }
    if (!target) {
      target = displays.find((display) => display.id !== primaryId)
    }
    if (!target) {
      target = displays.find((display) => display.id === primaryId)
    }
    if (!target) {
      return { ok: false, displayId: null }
    }

    // Fecha a janela anterior sem notificar estado intermediario.
    this.destroyCurrentWindow()

    const isSecondary = target.id !== primaryId
    const { bounds } = target
    const workArea = target.workArea

    const win = isSecondary
      ? new BrowserWindow({
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
          frame: false,
          fullscreen: true,
          alwaysOnTop: true,
          focusable: false,
          show: false,
          skipTaskbar: false,
          resizable: false,
          backgroundColor: '#000000',
          webPreferences: {
            preload: join(__dirname, '../preload/index.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        })
      : new BrowserWindow({
          x: Math.round(workArea.x + (workArea.width - TEST_WINDOW_WIDTH) / 2),
          y: Math.round(workArea.y + (workArea.height - TEST_WINDOW_HEIGHT) / 2),
          width: TEST_WINDOW_WIDTH,
          height: TEST_WINDOW_HEIGHT,
          frame: true,
          fullscreen: false,
          alwaysOnTop: false,
          resizable: true,
          backgroundColor: '#000000',
          title: 'GamerXP — Saída HUD (Modo Teste)',
          webPreferences: {
            preload: join(__dirname, '../preload/index.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        })

    if (isSecondary) {
      win.setAlwaysOnTop(true, 'screen-saver', 1)
    }

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => {
      const devUrl = process.env.ELECTRON_RENDERER_URL
      if (devUrl && url.startsWith(devUrl)) return
      event.preventDefault()
    })

    win.webContents.on('did-finish-load', () => {
      if (this.win !== win) return
      this.pushState(this.options.getCurrentState())
      if (isSecondary && !win.isDestroyed()) {
        win.showInactive()
      }
    })

    win.on('closed', () => {
      if (this.win !== win) return
      this.win = null
      this.currentDisplayId = null
      this.currentIsFullscreen = false
      this.options.onStatusChange(this.getStatus())
    })

    this.win = win
    this.currentDisplayId = target.id
    this.currentIsFullscreen = isSecondary

    if (process.env.ELECTRON_RENDERER_URL) {
      void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/hud`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/hud' })
    }

    this.options.onStatusChange(this.getStatus())
    return { ok: true, displayId: target.id }
  }

  close(): { ok: boolean } {
    this.destroyCurrentWindow()
    this.options.onStatusChange(this.getStatus())
    return { ok: true }
  }

  identifyDisplays(): { ok: boolean } {
    if (this.identifyTimer) {
      clearTimeout(this.identifyTimer)
      this.identifyTimer = null
    }
    this.destroyIdentifyOverlays()

    const primaryId = screen.getPrimaryDisplay().id
    const displays = screen.getAllDisplays()

    for (const [index, display] of displays.entries()) {
      const { workArea } = display
      const x = Math.round(workArea.x + (workArea.width - IDENTIFY_WIDTH) / 2)
      const y = Math.round(workArea.y + (workArea.height - IDENTIFY_HEIGHT) / 2)

      const overlay = new BrowserWindow({
        x,
        y,
        width: IDENTIFY_WIDTH,
        height: IDENTIFY_HEIGHT,
        frame: false,
        alwaysOnTop: true,
        focusable: false,
        skipTaskbar: true,
        resizable: false,
        backgroundColor: '#020617',
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true
        }
      })

      this.identifyWindows.push(overlay)
      overlay.setAlwaysOnTop(true, 'screen-saver', 2)

      overlay.once('ready-to-show', () => {
        if (!overlay.isDestroyed()) overlay.showInactive()
      })

      const isPrimary = display.id === primaryId
      const number = index + 1
      const role = isPrimary ? 'Principal' : 'Auxiliar'
      const width = display.bounds.width
      const height = display.bounds.height
      const html = [
        '<!doctype html><html><head><meta charset="utf-8"><style>',
        'html,body{margin:0;height:100%;background:#020617;color:#f8fafc;',
        'font-family:system-ui,Segoe UI,sans-serif;display:flex;align-items:center;justify-content:center}',
        '.card{text-align:center}',
        '.num{font-size:88px;font-weight:800;line-height:1}',
        '.res{margin-top:10px;font-size:18px;color:#cbd5e1}',
        '.role{margin-top:6px;font-size:16px;font-weight:600;color:#38bdf8}',
        '</style></head><body><div class="card">',
        `<div class="num">${number}</div>`,
        `<div class="res">${width}\u00d7${height}</div>`,
        `<div class="role">${role}</div>`,
        '</div></body></html>'
      ].join('')

      void overlay.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    }

    this.identifyTimer = setTimeout(() => {
      this.identifyTimer = null
      this.destroyIdentifyOverlays()
    }, IDENTIFY_DURATION_MS)

    return { ok: true }
  }

  pushState(state: HudState): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    if (win.webContents.isDestroyed() || win.webContents.isLoading()) return
    win.webContents.send(IPC_CHANNELS.EVENTS_HUD_STATE_UPDATE, state)
  }

  forceClose(): void {
    screen.removeListener('display-removed', this.handleDisplayRemoved)
    screen.removeListener('display-added', this.handleDisplaysChanged)
    screen.removeListener('display-metrics-changed', this.handleDisplaysChanged)

    if (this.identifyTimer) {
      clearTimeout(this.identifyTimer)
      this.identifyTimer = null
    }
    this.destroyIdentifyOverlays()
    this.destroyCurrentWindow()
  }

  private handleDisplayRemoved = (_event: ElectronEvent, _display: Display): void => {
    if (this.win && !this.win.isDestroyed()) {
      const stillConnected = screen
        .getAllDisplays()
        .some((display) => display.id === this.currentDisplayId)
      if (!stillConnected) {
        this.destroyCurrentWindow()
        this.options.onStatusChange(this.getStatus())
      }
    }
    this.options.onDisplaysChange?.(this.listDisplays())
  }

  private handleDisplaysChanged = (): void => {
    this.options.onDisplaysChange?.(this.listDisplays())
  }

  private destroyCurrentWindow(): void {
    const win = this.win
    this.win = null
    this.currentDisplayId = null
    this.currentIsFullscreen = false
    if (win && !win.isDestroyed()) {
      win.destroy()
    }
  }

  private destroyIdentifyOverlays(): void {
    for (const overlay of this.identifyWindows) {
      if (!overlay.isDestroyed()) {
        overlay.destroy()
      }
    }
    this.identifyWindows = []
  }
}
