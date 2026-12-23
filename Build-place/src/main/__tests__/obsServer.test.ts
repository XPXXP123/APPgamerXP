import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HudState, ObsServerStatus } from '../../shared/types'
import { createDefaultHudState } from '../hudStore'
import { ObsHudServer } from '../obsServer'

const INDEX_HTML = '<!doctype html><html><body>GamerXP HUD</body></html>'
const SAMPLE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
const SECRET_OUTSIDE_RENDERER = 'SECRET_OUTSIDE_RENDERER'
const SECRET_OUTSIDE_ASSETS = 'SECRET_OUTSIDE_ASSETS'

interface RawHttpResponse {
  statusCode: number
  headers: http.IncomingHttpHeaders
  body: string
}

interface SseClient {
  nextData: (timeoutMs?: number) => Promise<string>
  waitForClose: (timeoutMs?: number) => Promise<void>
  close: () => void
}

let tmpDir: string
let rendererDir: string
let activeServers: ObsHudServer[]
let openSseClients: SseClient[]

function httpRequest(port: number, reqPath: string, method = 'GET'): Promise<RawHttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        agent: false
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        })
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8')
          })
        })
      }
    )
    req.on('error', reject)
    req.end()
  })
}

function connectSse(port: number): Promise<SseClient> {
  return new Promise((resolve, reject) => {
    const queue: string[] = []
    const waiters: Array<{
      resolve: (data: string) => void
      reject: (err: Error) => void
      timer: ReturnType<typeof setTimeout>
    }> = []
    let buffer = ''
    let closed = false
    const closeWaiters: Array<() => void> = []

    const notifyClose = (): void => {
      if (closed) return
      closed = true
      while (closeWaiters.length > 0) {
        const fn = closeWaiters.shift()
        fn?.()
      }
    }

    const pushData = (data: string): void => {
      const waiter = waiters.shift()
      if (waiter) {
        clearTimeout(waiter.timer)
        waiter.resolve(data)
        return
      }
      queue.push(data)
    }

    let currentRes: http.IncomingMessage | null = null

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/hud/events',
        method: 'GET',
        agent: false,
        headers: { Accept: 'text/event-stream' }
      },
      (res) => {
        currentRes = res
        res.setEncoding('utf8')

        if (res.statusCode !== 200) {
          reject(new Error(`SSE status inesperado: ${res.statusCode}`))
          res.resume()
          return
        }

        res.on('data', (chunk: string) => {
          buffer += chunk
          let sepIndex = buffer.indexOf('\n\n')
          while (sepIndex !== -1) {
            const rawEvent = buffer.slice(0, sepIndex)
            buffer = buffer.slice(sepIndex + 2)
            const dataLines = rawEvent
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trimStart())
            if (dataLines.length > 0) {
              pushData(dataLines.join('\n'))
            }
            sepIndex = buffer.indexOf('\n\n')
          }
        })

        res.on('end', notifyClose)
        res.on('close', notifyClose)

        const client: SseClient = {
          nextData(timeoutMs = 2000): Promise<string> {
            const queued = queue.shift()
            if (queued !== undefined) {
              return Promise.resolve(queued)
            }
            return new Promise((resWait, rejWait) => {
              const timer = setTimeout(() => {
                const idx = waiters.findIndex((item) => item.timer === timer)
                if (idx !== -1) waiters.splice(idx, 1)
                rejWait(new Error(`Timeout aguardando evento SSE (${timeoutMs} ms)`))
              }, timeoutMs)
              waiters.push({ resolve: resWait, reject: rejWait, timer })
            })
          },
          waitForClose(timeoutMs = 2000): Promise<void> {
            if (closed) {
              return Promise.resolve()
            }
            return new Promise((resClose, rejClose) => {
              const timer = setTimeout(() => {
                rejClose(new Error(`Timeout aguardando fechamento SSE (${timeoutMs} ms)`))
              }, timeoutMs)
              closeWaiters.push(() => {
                clearTimeout(timer)
                resClose()
              })
            })
          },
          close(): void {
            currentRes?.destroy()
            req.destroy()
          }
        }

        openSseClients.push(client)
        resolve(client)
      }
    )

    req.on('error', (err) => {
      if (!currentRes) {
        reject(err)
      } else {
        notifyClose()
      }
    })
    req.end()
  })
}

function waitForStatus(
  statuses: ObsServerStatus[],
  predicate: (status: ObsServerStatus) => boolean,
  subscribe: (listener: (status: ObsServerStatus) => void) => void,
  timeoutMs = 2000
): Promise<ObsServerStatus> {
  const existing = statuses.find(predicate)
  if (existing) {
    return Promise.resolve(existing)
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout aguardando status OBS (${timeoutMs} ms)`))
    }, timeoutMs)
    subscribe((status) => {
      if (predicate(status)) {
        clearTimeout(timer)
        resolve(status)
      }
    })
  })
}

function createServer(
  getCurrentState: () => HudState,
  options?: { port?: number; onStatusChange?: (status: ObsServerStatus) => void }
): ObsHudServer {
  const server = new ObsHudServer({
    rendererDir,
    getCurrentState,
    port: options?.port ?? 0,
    onStatusChange: options?.onStatusChange
  })
  activeServers.push(server)
  return server
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-obs-'))
  rendererDir = path.join(tmpDir, 'renderer')
  fs.mkdirSync(path.join(rendererDir, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(rendererDir, 'index.html'), INDEX_HTML, 'utf8')
  fs.writeFileSync(path.join(rendererDir, 'assets', 'sample.svg'), SAMPLE_SVG, 'utf8')
  fs.writeFileSync(path.join(tmpDir, 'secret.txt'), SECRET_OUTSIDE_RENDERER, 'utf8')
  fs.writeFileSync(path.join(rendererDir, 'secret.txt'), SECRET_OUTSIDE_ASSETS, 'utf8')
  activeServers = []
  openSseClients = []
})

afterEach(async () => {
  for (const client of openSseClients) {
    client.close()
  }
  openSseClients = []

  for (const server of activeServers) {
    await server.stop()
  }
  activeServers = []

  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('ObsHudServer', () => {
  it('inicia em port: 0 no 127.0.0.1 e retorna HudState exato em GET /api/hud/state', async () => {
    const state = createDefaultHudState(1_700_000_000_000)
    state.teamA.name = 'FURIA'
    state.teamB.name = 'LOUD'
    const server = createServer(() => state)

    const status = await server.start()
    expect(status.running).toBe(true)
    expect(status.port).toBeGreaterThan(0)
    expect(status.url).toBe(`http://127.0.0.1:${status.port}/hud`)
    expect(status.clientsCount).toBe(0)
    expect(status.error).toBeUndefined()

    // Chamada idempotente mantém a mesma porta e status.
    const secondStart = await server.start()
    expect(secondStart).toEqual(status)

    const response = await httpRequest(status.port, '/api/hud/state')
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('application/json; charset=utf-8')
    expect(response.headers['cache-control']).toBe('no-store')
    expect(JSON.parse(response.body)).toEqual(state)
  })

  it('serve GET /hud com index.html e CSP e redireciona GET / e GET /hud/ para /hud', async () => {
    const server = createServer(() => createDefaultHudState(1_700_000_000_000))
    const status = await server.start()

    const hudRes = await httpRequest(status.port, '/hud')
    expect(hudRes.statusCode).toBe(200)
    expect(hudRes.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(hudRes.headers['cache-control']).toBe('no-cache')
    expect(hudRes.headers['content-security-policy']).toBeTruthy()
    expect(hudRes.headers['x-content-type-options']).toBe('nosniff')
    expect(hudRes.body).toBe(INDEX_HTML)

    const rootRes = await httpRequest(status.port, '/')
    expect(rootRes.statusCode).toBe(302)
    expect(rootRes.headers.location).toBe('/hud')

    const trailingSlashRes = await httpRequest(status.port, '/hud/')
    expect(trailingSlashRes.statusCode).toBe(302)
    expect(trailingSlashRes.headers.location).toBe('/hud')
  })

  it('serve assets com MIME correto e bloqueia tentativas de path traversal', async () => {
    const server = createServer(() => createDefaultHudState(1_700_000_000_000))
    const status = await server.start()

    const svgRes = await httpRequest(status.port, '/assets/sample.svg')
    expect(svgRes.statusCode).toBe(200)
    expect(svgRes.headers['content-type']).toBe('image/svg+xml')
    expect(svgRes.headers['x-content-type-options']).toBe('nosniff')
    expect(svgRes.body).toBe(SAMPLE_SVG)

    const traversalPaths = [
      '/assets/../../secret.txt',
      '/assets/%2e%2e/%2e%2e/secret.txt',
      '/assets/%2e%2e/secret.txt'
    ]
    for (const badPath of traversalPaths) {
      const res = await httpRequest(status.port, badPath)
      expect([403, 404]).toContain(res.statusCode)
      expect(res.body).not.toContain(SECRET_OUTSIDE_RENDERER)
      expect(res.body).not.toContain(SECRET_OUTSIDE_ASSETS)
    }
  })

  it('entrega snapshot inicial e updates ao vivo via SSE e decrementa clientsCount ao desconectar', async () => {
    let currentState = createDefaultHudState(1_700_000_000_000)
    const statusEvents: ObsServerStatus[] = []
    const listeners: Array<(status: ObsServerStatus) => void> = []

    const server = createServer(() => currentState, {
      onStatusChange: (status) => {
        statusEvents.push(status)
        for (const listener of listeners) {
          listener(status)
        }
      }
    })
    const status = await server.start()
    statusEvents.length = 0

    const client = await connectSse(status.port)
    const initialRaw = await client.nextData()
    expect(JSON.parse(initialRaw)).toEqual(currentState)

    const connectedStatus = await waitForStatus(
      statusEvents,
      (item) => item.clientsCount === 1,
      (listener) => listeners.push(listener)
    )
    expect(connectedStatus.clientsCount).toBe(1)
    expect(server.getStatus().clientsCount).toBe(1)

    const nextState: HudState = {
      ...currentState,
      teamA: { ...currentState.teamA, score: 7 },
      updatedAt: currentState.updatedAt + 5000
    }
    currentState = nextState
    server.pushState(nextState)

    const updateRaw = await client.nextData()
    expect(JSON.parse(updateRaw)).toEqual(nextState)

    statusEvents.length = 0
    client.close()

    const disconnectedStatus = await waitForStatus(
      statusEvents,
      (item) => item.clientsCount === 0,
      (listener) => listeners.push(listener)
    )
    expect(disconnectedStatus.clientsCount).toBe(0)
    expect(server.getStatus().clientsCount).toBe(0)
  })

  it('rejeita POST com 405 e stop() encerra conexões SSE abertas', async () => {
    const server = createServer(() => createDefaultHudState(1_700_000_000_000))
    const status = await server.start()

    const postRes = await httpRequest(status.port, '/api/hud/state', 'POST')
    expect(postRes.statusCode).toBe(405)
    expect(postRes.headers.allow).toBe('GET, HEAD')

    const client = await connectSse(status.port)
    await client.nextData()
    expect(server.getStatus().clientsCount).toBe(1)

    const stopped = await server.stop()
    expect(stopped.running).toBe(false)
    expect(stopped.clientsCount).toBe(0)

    await client.waitForClose()

    // Segunda chamada a stop() é idempotente.
    const stoppedAgain = await server.stop()
    expect(stoppedAgain.running).toBe(false)
    expect(stoppedAgain.clientsCount).toBe(0)
  })

  it('captura EADDRINUSE sem lançar exceção e retorna running: false com erro amigável', async () => {
    const first = createServer(() => createDefaultHudState(1_700_000_000_000))
    const firstStatus = await first.start()
    expect(firstStatus.running).toBe(true)

    const second = createServer(() => createDefaultHudState(1_700_000_000_000), {
      port: firstStatus.port
    })
    const secondStatus = await second.start()

    expect(secondStatus.running).toBe(false)
    expect(secondStatus.clientsCount).toBe(0)
    expect(secondStatus.error).toBeTruthy()
    expect(secondStatus.error).toContain(String(firstStatus.port))
  })

  it('bloqueia traversal com %5c, %00 e diretório irmão assets2', async () => {
    const assets2Dir = path.join(rendererDir, 'assets2')
    fs.mkdirSync(assets2Dir, { recursive: true })
    fs.writeFileSync(path.join(assets2Dir, 'leak.txt'), 'SIBLING_SECRET', 'utf8')

    const server = createServer(() => createDefaultHudState(1_700_000_000_000))
    const status = await server.start()

    const extraBadPaths = [
      '/assets/..%5c..%5csecret.txt',
      '/assets/sample.svg%00.png',
      '/assets/../assets2/leak.txt'
    ]
    for (const badPath of extraBadPaths) {
      const res = await httpRequest(status.port, badPath)
      expect([400, 403, 404]).toContain(res.statusCode)
      expect(res.body).not.toContain(SECRET_OUTSIDE_RENDERER)
      expect(res.body).not.toContain('SIBLING_SECRET')
    }
  })

  it('serializa start() e stop() concorrentes sem deixar servidor órfão', async () => {
    const server = createServer(() => createDefaultHudState(1_700_000_000_000))

    // stop() chamado imediatamente enquanto start() ainda aguarda 'listening'.
    const startP = server.start()
    const stopP = server.stop()
    await Promise.all([startP, stopP])

    expect(server.getStatus().running).toBe(false)
    expect(server.getStatus().clientsCount).toBe(0)

    // Deve subir normalmente na sequência.
    const restarted = await server.start()
    expect(restarted.running).toBe(true)
    const stateRes = await httpRequest(restarted.port, '/api/hud/state')
    expect(stateRes.statusCode).toBe(200)
  })

  it('serve asset .woff2 com Content-Type font/woff2 em GET e HEAD', async () => {
    const woff2Content = 'wOF2-test-font-payload'
    fs.writeFileSync(path.join(rendererDir, 'assets', 'test-font.woff2'), woff2Content, 'utf8')

    const server = createServer(() => createDefaultHudState(1_700_000_000_000))
    const status = await server.start()
    const expectedLength = String(Buffer.byteLength(woff2Content, 'utf8'))

    const getRes = await httpRequest(status.port, '/assets/test-font.woff2', 'GET')
    expect(getRes.statusCode).toBe(200)
    expect(getRes.headers['content-type']).toBe('font/woff2')
    expect(getRes.headers['content-length']).toBe(expectedLength)
    expect(getRes.headers['x-content-type-options']).toBe('nosniff')
    expect(getRes.body).toBe(woff2Content)

    const headRes = await httpRequest(status.port, '/assets/test-font.woff2', 'HEAD')
    expect(headRes.statusCode).toBe(200)
    expect(headRes.headers['content-type']).toBe('font/woff2')
    expect(headRes.headers['content-length']).toBe(expectedLength)
    expect(headRes.body).toBe('')
  })

  it("inclui font-src 'self' data: no cabeçalho CSP de GET /hud", async () => {
    const server = createServer(() => createDefaultHudState(1_700_000_000_000))
    const status = await server.start()

    const hudRes = await httpRequest(status.port, '/hud')
    expect(hudRes.statusCode).toBe(200)
    expect(hudRes.headers['content-security-policy']).toContain("font-src 'self' data:")
  })
})
