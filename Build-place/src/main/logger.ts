// Log do Place: JSONL rotacionado em disco + anel em memória (GET /api/v1/logs).
// Módulo puro Node: ZERO imports de electron. Nada aqui pode derrubar o app.
// Nunca registre nome, telefone ou outro dado de cliente; a redação abaixo é
// apenas a segunda barreira.
import { appendFileSync, mkdirSync } from 'node:fs'
import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { PlaceLogEntry, PlaceLogLevel, PlaceLogScope } from '../shared/place'

export const LOG_FILE_NAME = 'place.log'
export const LOG_MAX_FILE_BYTES = 1024 * 1024
export const LOG_MAX_FILES = 5
export const LOG_RING_SIZE = 500
export const LOG_REDACTED = '[oculto]'
// Teto de linhas aguardando disco: um disco travado não pode crescer a memória.
const MAX_PENDING_LINES = 5000

const LEVEL_RANK: Record<PlaceLogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

const SECRET_KEY = /token|code|codigo|código|authorization|secret|password|senha/i
const PERSONAL_KEY = /^(name|nome)$|Name$|[Pp]hone|[Tt]elefone|[Ee]-?mail|[Cc]ontact|[Cc]ontato/

export type LogData = NonNullable<PlaceLogEntry['data']>

export interface LoggerOptions {
  dir: string
  maxFileBytes?: number
  maxFiles?: number
  ringSize?: number
  now?: () => number
  console?: Pick<Console, 'warn' | 'error'>
}

export interface LogQuery {
  level?: PlaceLogLevel
  limit?: number
  since?: number
}

export function maskText(text: string): string {
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, `Bearer ${LOG_REDACTED}`)
    .replace(
      /\b(token|authorization|secret|password|senha)(["']?\s*[:=]\s*["']?)(?!Bearer\b)[^\s"',;&}]+/gi,
      `$1$2${LOG_REDACTED}`
    )
    .replace(/\b(code|c[oó]digo(?: de pareamento)?)(\W{1,4})\d{6}\b/gi, `$1$2${LOG_REDACTED}`)
    .replace(/[A-Fa-f0-9]{32,}/g, LOG_REDACTED)
}

export function redactData(data: LogData): LogData {
  const safe: LogData = {}
  for (const [key, value] of Object.entries(data)) {
    if (SECRET_KEY.test(key) || PERSONAL_KEY.test(key)) safe[key] = LOG_REDACTED
    else safe[key] = typeof value === 'string' ? maskText(value) : value
  }
  return safe
}

export class Logger {
  private readonly dir: string
  private readonly maxFileBytes: number
  private readonly maxFiles: number
  private readonly ringSize: number
  private readonly now: () => number
  private readonly console: Pick<Console, 'warn' | 'error'>

  private readonly ring: PlaceLogEntry[] = []
  private nextId = 1
  private pending: string[] = []
  private drainScheduled = false
  private queue: Promise<void> = Promise.resolve()
  private fileSize: number | null = null
  private diskFailureReported = false

  constructor(options: LoggerOptions) {
    this.dir = options.dir
    this.maxFileBytes = options.maxFileBytes ?? LOG_MAX_FILE_BYTES
    this.maxFiles = Math.max(1, options.maxFiles ?? LOG_MAX_FILES)
    this.ringSize = Math.max(1, options.ringSize ?? LOG_RING_SIZE)
    this.now = options.now ?? (() => Date.now())
    this.console = options.console ?? console
  }

  get lastId(): number {
    return this.nextId - 1
  }

  debug(scope: PlaceLogScope, message: string, data?: LogData): void {
    this.log('debug', scope, message, data)
  }

  info(scope: PlaceLogScope, message: string, data?: LogData): void {
    this.log('info', scope, message, data)
  }

  warn(scope: PlaceLogScope, message: string, data?: LogData): void {
    this.log('warn', scope, message, data)
  }

  error(scope: PlaceLogScope, message: string, data?: LogData, detail?: unknown): void {
    this.log('error', scope, message, data, detail)
  }

  // `detail` (ex.: stack de erro) vai só para o arquivo/console, nunca para a API.
  log(
    level: PlaceLogLevel,
    scope: PlaceLogScope,
    message: string,
    data?: LogData,
    detail?: unknown
  ): void {
    try {
      const entry: PlaceLogEntry = {
        id: this.nextId++,
        at: this.now(),
        level,
        scope,
        message: maskText(message),
        ...(data ? { data: redactData(data) } : {})
      }
      this.ring.push(entry)
      if (this.ring.length > this.ringSize) this.ring.shift()

      const safeDetail =
        detail === undefined
          ? undefined
          : maskText(detail instanceof Error ? (detail.stack ?? detail.message) : String(detail))

      if (level === 'warn' || level === 'error') {
        const extra: unknown[] = []
        if (entry.data) extra.push(entry.data)
        if (safeDetail !== undefined) extra.push(safeDetail)
        this.console[level](`[${scope}] ${entry.message}`, ...extra)
      }

      this.enqueue(
        `${JSON.stringify(safeDetail === undefined ? entry : { ...entry, detail: safeDetail })}\n`
      )
    } catch {
      // Logar nunca pode derrubar quem chamou.
    }
  }

  // Mais recente primeiro; `level` é o nível mínimo e `since` é exclusivo.
  entries(query: LogQuery = {}): PlaceLogEntry[] {
    const minRank = LEVEL_RANK[query.level ?? 'debug']
    const since = query.since ?? 0
    const limit = query.limit ?? 200
    const result: PlaceLogEntry[] = []
    for (let index = this.ring.length - 1; index >= 0 && result.length < limit; index -= 1) {
      const entry = this.ring[index]
      if (entry.id <= since) break
      if (LEVEL_RANK[entry.level] >= minRank) result.push(entry)
    }
    return result
  }

  // Resolve quando tudo que foi enfileirado até agora chegou ao disco.
  async flush(): Promise<void> {
    await this.queue
  }

  // Para quando o processo está morrendo e não há como esperar a fila.
  flushSync(): void {
    const lines = this.pending.splice(0)
    if (lines.length === 0) return
    try {
      mkdirSync(this.dir, { recursive: true })
      appendFileSync(join(this.dir, LOG_FILE_NAME), lines.join(''), 'utf8')
      this.fileSize = null
    } catch (error) {
      this.reportDiskFailure(error)
    }
  }

  private enqueue(line: string): void {
    if (this.pending.length >= MAX_PENDING_LINES) this.pending.shift()
    this.pending.push(line)
    if (this.drainScheduled) return
    this.drainScheduled = true
    this.queue = this.queue.then(() => this.drain())
  }

  private async drain(): Promise<void> {
    this.drainScheduled = false
    const lines = this.pending.splice(0)
    if (lines.length === 0) return
    const current = join(this.dir, LOG_FILE_NAME)
    try {
      await mkdir(this.dir, { recursive: true })
      let size =
        this.fileSize ??
        (await stat(current).then(
          (info) => info.size,
          () => 0
        ))
      let chunk = ''
      for (const line of lines) {
        const bytes = Buffer.byteLength(line, 'utf8')
        if (size > 0 && size + bytes > this.maxFileBytes) {
          if (chunk) await appendFile(current, chunk, 'utf8')
          chunk = ''
          await this.rotate()
          size = 0
        }
        chunk += line
        size += bytes
      }
      if (chunk) await appendFile(current, chunk, 'utf8')
      this.fileSize = size
    } catch (error) {
      this.fileSize = null
      this.reportDiskFailure(error)
    }
  }

  // place.log -> place.1.log -> ... -> place.<maxFiles-1>.log (o mais antigo sai).
  private async rotate(): Promise<void> {
    const file = (index: number): string =>
      join(this.dir, index === 0 ? LOG_FILE_NAME : `place.${index}.log`)
    await rm(file(this.maxFiles - 1), { force: true })
    for (let index = this.maxFiles - 2; index >= 0; index -= 1) {
      await rename(file(index), file(index + 1)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }

  private reportDiskFailure(error: unknown): void {
    if (this.diskFailureReported) return
    this.diskFailureReported = true
    try {
      this.console.warn('[logger] Falha ao gravar o log em disco:', error)
    } catch {
      // Console indisponível: nada a fazer.
    }
  }
}
