// Log local do app: anel em memória persistido no dispositivo.
// Nunca guarda token nem código de pareamento.
import { getDefaultStorage, type KeyValueStorage } from './storage'
import type { PlaceLogLevel } from '../types/place'

export const APP_LOG_STORAGE_KEY = 'gamerxp:applog'
export const APP_LOG_LIMIT = 300
export const APP_LOG_DEBOUNCE_MS = 500
export const REDACTED = '[oculto]'

export type AppLogScope = 'app' | 'connection' | 'pairing' | 'discovery' | 'telemetry'
export type AppLogData = Record<string, string | number | boolean | null>

export interface AppLogEntry {
  id: number
  at: number
  level: PlaceLogLevel
  scope: AppLogScope
  message: string
  data?: AppLogData
}

export interface AppLog {
  debug(scope: AppLogScope, message: string, data?: AppLogData): void
  info(scope: AppLogScope, message: string, data?: AppLogData): void
  warn(scope: AppLogScope, message: string, data?: AppLogData): void
  error(scope: AppLogScope, message: string, data?: AppLogData): void
  list(): AppLogEntry[] // mais recente primeiro; referência estável entre mudanças
  subscribe(cb: () => void): () => void
  clear(): void
}

const SENSITIVE_KEY = /token|code|authorization|secret|password/i

function redact(data: AppLogData): AppLogData {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, SENSITIVE_KEY.test(key) ? REDACTED : value])
  )
}

function isEntry(value: unknown): value is AppLogEntry {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'number' &&
    typeof record.at === 'number' &&
    typeof record.level === 'string' &&
    typeof record.scope === 'string' &&
    typeof record.message === 'string'
  )
}

export function createAppLog(
  options: { storage?: KeyValueStorage; now?: () => number; debounceMs?: number } = {}
): AppLog {
  const now = options.now ?? Date.now
  const debounceMs = options.debounceMs ?? APP_LOG_DEBOUNCE_MS
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | null = null

  const storage = (): KeyValueStorage => options.storage ?? getDefaultStorage()

  const load = (): AppLogEntry[] => {
    try {
      const parsed: unknown = JSON.parse(storage().getItem(APP_LOG_STORAGE_KEY) ?? '[]')
      return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, APP_LOG_LIMIT) : []
    } catch {
      return []
    }
  }

  let entries = load()
  let nextId = entries.reduce((max, entry) => Math.max(max, entry.id), 0) + 1

  const persist = (): void => {
    timer = null
    try {
      storage().setItem(APP_LOG_STORAGE_KEY, JSON.stringify(entries))
    } catch {
      // Cota cheia ou storage indisponível: o log segue só em memória.
    }
  }

  const changed = (): void => {
    timer ??= setTimeout(persist, debounceMs)
    for (const listener of listeners) listener()
  }

  const push = (
    level: PlaceLogLevel,
    scope: AppLogScope,
    message: string,
    data?: AppLogData
  ): void => {
    const entry: AppLogEntry = { id: nextId++, at: now(), level, scope, message }
    if (data) entry.data = redact(data)
    entries = [entry, ...entries].slice(0, APP_LOG_LIMIT)
    changed()
  }

  return {
    debug: (scope, message, data) => push('debug', scope, message, data),
    info: (scope, message, data) => push('info', scope, message, data),
    warn: (scope, message, data) => push('warn', scope, message, data),
    error: (scope, message, data) => push('error', scope, message, data),
    list: () => entries,
    subscribe: (cb) => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    clear: () => {
      entries = []
      changed()
    }
  }
}

export const appLog: AppLog = createAppLog()
