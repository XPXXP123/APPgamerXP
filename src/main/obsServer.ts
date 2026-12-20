// Servidor HTTP + SSE local para Browser Source do OBS: puro Node/TS, sem imports de Electron.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import type { HudState, ObsServerStatus } from '../shared/types'

export const DEFAULT_OBS_PORT = 4545

const BIND_HOST = '127.0.0.1'
const KEEPALIVE_INTERVAL_MS = 25_000
const STOP_FORCE_CLOSE_MS = 250
const MAX_SSE_BACKPRESSURE_BYTES = 2 * 1024 * 1024
const HUD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'self'"

const MIME_BY_EXT: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon'
}

export interface ObsHudServerOptions {
  rendererDir: string
  getCurrentState: () => HudState
  port?: number
  onStatusChange?: (status: ObsServerStatus) => void
}

function formatServerError(err: unknown, port: number): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : undefined
  if (code === 'EADDRINUSE') {
    return `Porta ${port} já está em uso.`
  }
  if (code === 'EACCES') {
    return `Sem permissão para abrir a porta ${port}.`
  }
  if (code === 'EADDRNOTAVAIL') {
    return `Endereço local 127.0.0.1 indisponível na porta ${port}.`
  }
  if (err instanceof Error) {
    return `Falha ao iniciar servidor OBS na porta ${port}: ${err.message}`
  }
  return `Falha ao iniciar servidor OBS na porta ${port}.`
}

function sendPlainText(
  res: http.ServerResponse,
  statusCode: number,
  message: string,
  isHead: boolean,
  extraHeaders?: http.OutgoingHttpHeaders
): void {
  const body = Buffer.from(message, 'utf8')
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': body.byteLength,
    ...extraHeaders
  })
  if (isHead) {
    res.end()
    return
  }
  res.end(body)
}

export class ObsHudServer {
  private readonly rendererDir: string
  private readonly getCurrentState: () => HudState
  private readonly defaultPort: number
  private readonly onStatusChange: ((status: ObsServerStatus) => void) | undefined
  private server: http.Server | null = null
  private startPromise: Promise<ObsServerStatus> | null = null
  private stopPromise: Promise<ObsServerStatus> | null = null
  private startSeq = 0
  private running = false
  private activePort: number
  private lastError: string | null = null
  private readonly sseClients = new Set<http.ServerResponse>()
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null

  constructor(options: ObsHudServerOptions) {
    this.rendererDir = path.resolve(options.rendererDir)
    this.getCurrentState = options.getCurrentState
    this.defaultPort = options.port ?? DEFAULT_OBS_PORT
    this.onStatusChange = options.onStatusChange
    this.activePort = this.defaultPort
  }

  getStatus(): ObsServerStatus {
    return {
      running: this.running,
      port: this.activePort,
      url: `http://${BIND_HOST}:${this.activePort}/hud`,
      clientsCount: this.sseClients.size,
      ...(this.lastError ? { error: this.lastError } : {})
    }
  }

  async start(port?: number): Promise<ObsServerStatus> {
    if (this.stopPromise) {
      await this.stopPromise
    }
    if (this.running) {
      return this.getStatus()
    }
    if (this.startPromise) {
      return this.startPromise
    }

    const mySeq = ++this.startSeq
    const targetPort = port ?? this.defaultPort
    this.activePort = targetPort

    this.startPromise = new Promise<ObsServerStatus>((resolve) => {
      const server = http.createServer((req, res) => {
        void this.handleRequest(req, res).catch(() => {
          if (!res.headersSent) {
            sendPlainText(res, 500, 'Internal Server Error', req.method === 'HEAD')
          } else if (!res.destroyed && !res.writableEnded) {
            res.end()
          }
        })
      })

      let settled = false

      const onStartupError = (err: unknown): void => {
        if (settled) return
        settled = true
        server.removeListener('listening', onListening)
        if (mySeq === this.startSeq) {
          this.server = null
          this.running = false
          this.clearKeepalive()
          this.lastError = formatServerError(err, targetPort)
        }
        try {
          server.close()
        } catch {
          // Ignora erro ao fechar servidor que não subiu.
        }
        const status = this.getStatus()
        if (mySeq === this.startSeq) {
          this.onStatusChange?.(status)
        }
        resolve(status)
      }

      const onListening = (): void => {
        if (settled) return
        settled = true
        server.removeListener('error', onStartupError)

        // Se stop() foi chamado enquanto aguardávamos 'listening', fecha imediatamente.
        if (mySeq !== this.startSeq) {
          try {
            server.closeAllConnections?.()
            server.close()
          } catch {
            // Ignora erro ao descartar servidor cancelado.
          }
          resolve(this.getStatus())
          return
        }

        server.on('error', (err) => {
          this.lastError = formatServerError(err, this.activePort)
          this.emitStatus()
        })

        const address = server.address()
        if (address && typeof address === 'object') {
          this.activePort = address.port
        }

        this.server = server
        this.running = true
        this.lastError = null
        this.clearKeepalive()
        this.keepaliveTimer = setInterval(() => {
          this.sendKeepalive()
        }, KEEPALIVE_INTERVAL_MS)
        this.keepaliveTimer.unref?.()

        const status = this.getStatus()
        this.onStatusChange?.(status)
        resolve(status)
      }

      server.once('error', onStartupError)
      server.once('listening', onListening)

      try {
        server.listen(targetPort, BIND_HOST)
      } catch (err) {
        onStartupError(err)
      }
    }).finally(() => {
      this.startPromise = null
    })

    return this.startPromise
  }

  async stop(): Promise<ObsServerStatus> {
    this.startSeq += 1

    if (this.stopPromise) {
      return this.stopPromise
    }

    this.stopPromise = (async (): Promise<ObsServerStatus> => {
      if (this.startPromise) {
        await this.startPromise
      }

      if (!this.running && !this.server) {
        this.clearKeepalive()
        this.closeAllSseClients()
        return this.getStatus()
      }

      this.clearKeepalive()
      this.running = false

      const clients = Array.from(this.sseClients)
      this.sseClients.clear()
      this.endResponses(clients)

      const serverToClose = this.server
      this.server = null

      if (serverToClose) {
        await new Promise<void>((resolve) => {
          let done = false
          let fallbackTimer: ReturnType<typeof setTimeout> | null = null

          const finish = (): void => {
            if (done) return
            done = true
            if (fallbackTimer !== null) {
              clearTimeout(fallbackTimer)
              fallbackTimer = null
            }
            resolve()
          }

          fallbackTimer = setTimeout(() => {
            serverToClose.closeAllConnections?.()
            finish()
          }, STOP_FORCE_CLOSE_MS)
          fallbackTimer.unref?.()

          try {
            serverToClose.close(() => {
              finish()
            })
            serverToClose.closeIdleConnections?.()
          } catch {
            finish()
          }
        })
      }

      const status = this.getStatus()
      this.onStatusChange?.(status)
      return status
    })().finally(() => {
      this.stopPromise = null
    })

    return this.stopPromise
  }

  pushState(state: HudState): void {
    if (this.sseClients.size === 0) return

    const payload = `data: ${JSON.stringify(state)}\n\n`
    let removedAny = false

    for (const res of Array.from(this.sseClients)) {
      if (res.destroyed || res.writableEnded || res.writableLength > MAX_SSE_BACKPRESSURE_BYTES) {
        this.sseClients.delete(res)
        this.destroyResponse(res)
        removedAny = true
        continue
      }
      try {
        res.write(payload)
      } catch {
        this.sseClients.delete(res)
        this.destroyResponse(res)
        removedAny = true
      }
    }

    if (removedAny) {
      this.emitStatus()
    }
  }

  private emitStatus(): void {
    this.onStatusChange?.(this.getStatus())
  }

  private clearKeepalive(): void {
    if (this.keepaliveTimer !== null) {
      clearInterval(this.keepaliveTimer)
      this.keepaliveTimer = null
    }
  }

  private closeAllSseClients(): void {
    if (this.sseClients.size === 0) return
    const clients = Array.from(this.sseClients)
    this.sseClients.clear()
    this.endResponses(clients)
  }

  private endResponses(clients: http.ServerResponse[]): void {
    for (const res of clients) {
      try {
        if (!res.destroyed && !res.writableEnded) {
          res.end(() => {
            try {
              res.socket?.end()
            } catch {
              // Ignora erro ao encerrar socket já fechado.
            }
          })
        } else {
          res.socket?.end()
        }
      } catch {
        // Ignora erro ao encerrar resposta SSE já fechada.
      }
    }
  }

  private destroyResponse(res: http.ServerResponse): void {
    try {
      res.destroy()
    } catch {
      // Ignora erro ao destruir resposta SSE já fechada.
    }
  }

  private sendKeepalive(): void {
    if (this.sseClients.size === 0) return

    let removedAny = false
    for (const res of Array.from(this.sseClients)) {
      if (res.destroyed || res.writableEnded || res.writableLength > MAX_SSE_BACKPRESSURE_BYTES) {
        this.sseClients.delete(res)
        this.destroyResponse(res)
        removedAny = true
        continue
      }
      try {
        res.write(': ping\n\n')
      } catch {
        this.sseClients.delete(res)
        this.destroyResponse(res)
        removedAny = true
      }
    }

    if (removedAny) {
      this.emitStatus()
    }
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = req.method ?? ''
    if (method !== 'GET' && method !== 'HEAD') {
      sendPlainText(res, 405, 'Method Not Allowed', false, { Allow: 'GET, HEAD' })
      return
    }

    const isHead = method === 'HEAD'
    let url: URL
    try {
      url = new URL(req.url ?? '/', `http://${BIND_HOST}`)
    } catch {
      sendPlainText(res, 400, 'Bad Request', isHead)
      return
    }

    const { pathname } = url

    if (pathname === '/' || pathname === '/hud/') {
      res.writeHead(302, { Location: '/hud' })
      res.end()
      return
    }

    if (pathname === '/hud') {
      await this.handleHudHtml(res, isHead)
      return
    }

    if (pathname === '/api/hud/state') {
      const body = Buffer.from(JSON.stringify(this.getCurrentState()), 'utf8')
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': body.byteLength
      })
      if (isHead) {
        res.end()
        return
      }
      res.end(body)
      return
    }

    if (pathname === '/api/hud/events') {
      this.handleSse(req, res, isHead)
      return
    }

    if (pathname.startsWith('/assets/')) {
      await this.handleAsset(pathname, res, isHead)
      return
    }

    sendPlainText(res, 404, 'Not Found', isHead)
  }

  private async handleHudHtml(res: http.ServerResponse, isHead: boolean): Promise<void> {
    const htmlPath = path.join(this.rendererDir, 'index.html')
    let content: Buffer
    try {
      content = await fs.promises.readFile(htmlPath)
    } catch {
      sendPlainText(res, 404, 'Not Found', isHead)
      return
    }

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': HUD_CSP,
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': content.byteLength
    })
    if (isHead) {
      res.end()
      return
    }
    res.end(content)
  }

  private handleSse(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    isHead: boolean
  ): void {
    if (!this.running) {
      sendPlainText(res, 503, 'Service Unavailable', isHead)
      return
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    })

    if (isHead) {
      res.end()
      return
    }

    res.flushHeaders?.()

    try {
      res.write(`data: ${JSON.stringify(this.getCurrentState())}\n\n`)
    } catch {
      this.destroyResponse(res)
      return
    }

    let cleaned = false
    const cleanup = (): void => {
      if (cleaned) return
      cleaned = true
      if (this.sseClients.delete(res)) {
        this.emitStatus()
      }
    }

    this.sseClients.add(res)
    this.emitStatus()

    req.on('close', cleanup)
    req.on('error', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)

    if (res.destroyed || res.writableEnded) {
      cleanup()
    }
  }

  private async handleAsset(
    pathname: string,
    res: http.ServerResponse,
    isHead: boolean
  ): Promise<void> {
    if (pathname.includes('\0')) {
      sendPlainText(res, 403, 'Forbidden', isHead)
      return
    }

    let decodedPathname: string
    try {
      decodedPathname = decodeURIComponent(pathname)
    } catch {
      sendPlainText(res, 400, 'Bad Request', isHead)
      return
    }

    if (
      decodedPathname.includes('\0') ||
      decodedPathname.includes('\\') ||
      decodedPathname.split('/').some((seg) => seg === '..')
    ) {
      sendPlainText(res, 403, 'Forbidden', isHead)
      return
    }

    const rootDir = path.resolve(this.rendererDir)
    const assetsDir = path.resolve(rootDir, 'assets')
    const filePath = path.resolve(rootDir, '.' + decodedPathname)

    if (
      !filePath.startsWith(rootDir + path.sep) ||
      (filePath !== assetsDir && !filePath.startsWith(assetsDir + path.sep))
    ) {
      sendPlainText(res, 403, 'Forbidden', isHead)
      return
    }

    let stats: fs.Stats
    try {
      stats = await fs.promises.stat(filePath)
    } catch {
      sendPlainText(res, 404, 'Not Found', isHead)
      return
    }

    if (!stats.isFile()) {
      sendPlainText(res, 404, 'Not Found', isHead)
      return
    }

    let content: Buffer
    try {
      content = await fs.promises.readFile(filePath)
    } catch {
      sendPlainText(res, 404, 'Not Found', isHead)
      return
    }

    const ext = path.extname(filePath).toLowerCase()
    const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream'

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': content.byteLength
    })
    if (isHead) {
      res.end()
      return
    }
    res.end(content)
  }
}
