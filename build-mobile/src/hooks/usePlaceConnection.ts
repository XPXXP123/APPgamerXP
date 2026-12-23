// Conexão em tempo real com a Place ativa: GET /snapshot + SSE /events,
// cache local por placeId para exibição imediata offline e detecção de 401.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  connectPlaceEvents,
  getSnapshot,
  isUnauthorizedError,
  PlaceApiError,
  type PlaceConnectionStatus
} from '../lib/placeClient'
import { getDefaultStorage, touchPlace, type KeyValueStorage } from '../lib/storage'
import type {
  AlertQueueItem,
  Booking,
  BookingAlertItem,
  ClientSession,
  DailyCsvFileSummary,
  PlaceEventName,
  PlaceSnapshot,
  PlaceSnapshotResponse,
  SavedPlace,
  SessionsTickPayload,
  SubscriberWithTodayUsage
} from '../types/place'

export type MobileConnectionStatus = 'connecting' | 'online' | 'reconnecting' | 'offline'

interface CachedSnapshot {
  snapshot: PlaceSnapshot
  savedAt: number
}

export interface UsePlaceConnectionResult {
  snapshot: PlaceSnapshot | null
  status: MobileConnectionStatus
  lastSyncedAt: number | null
  // true quando há cache local e o stream não está online.
  showingCachedData: boolean
  unauthorized: boolean
  error: string | null
  // Relógio estimado do servidor (ms), atualizado a cada segundo para contadores.
  nowMs: number
  refresh: () => Promise<void>
}

const CACHE_PREFIX = 'gamerxp:snapshot:'
const CLOCK_TICK_MS = 1_000

function cacheKey(placeId: string): string {
  return `${CACHE_PREFIX}${placeId}`
}

function readCachedSnapshot(
  placeId: string,
  storage: KeyValueStorage = getDefaultStorage()
): CachedSnapshot | null {
  try {
    const raw = storage.getItem(cacheKey(placeId))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const record = parsed as Record<string, unknown>
    const snapshot = record.snapshot as PlaceSnapshot | undefined
    const savedAt = record.savedAt
    if (
      typeof snapshot !== 'object' ||
      snapshot === null ||
      !Array.isArray(snapshot.stations) ||
      !Array.isArray(snapshot.sessions) ||
      !Array.isArray(snapshot.bookings) ||
      typeof savedAt !== 'number'
    ) {
      return null
    }
    return { snapshot, savedAt }
  } catch {
    return null
  }
}

function writeCachedSnapshot(
  placeId: string,
  snapshot: PlaceSnapshot,
  savedAt: number = Date.now(),
  storage: KeyValueStorage = getDefaultStorage()
): void {
  try {
    storage.setItem(cacheKey(placeId), JSON.stringify({ snapshot, savedAt } satisfies CachedSnapshot))
  } catch {
    // Cota do localStorage ou storage indisponível: segue sem cache.
  }
}

function isArrayOf<T>(value: unknown): value is T[] {
  return Array.isArray(value)
}

// Aplica eventos incrementais do SSE sobre o último snapshot conhecido.
export function applyPlaceEvent(
  prev: PlaceSnapshot,
  name: PlaceEventName | string,
  data: unknown
): PlaceSnapshot {
  switch (name) {
    case 'snapshot':
      return data && typeof data === 'object' ? (data as PlaceSnapshotResponse) : prev
    case 'tick': {
      const payload = data as SessionsTickPayload | undefined
      if (!payload || !isArrayOf<ClientSession>(payload.sessions)) return prev
      return {
        ...prev,
        sessions: payload.sessions,
        ...(typeof payload.serverTime === 'number' ? { serverTime: payload.serverTime } : {})
      }
    }
    case 'alert':
      return isArrayOf<AlertQueueItem>(data) ? { ...prev, alerts: data } : prev
    case 'bookingAlert':
    case 'bookingAlerts':
      return isArrayOf<BookingAlertItem>(data) ? { ...prev, bookingAlerts: data } : prev
    case 'booking':
    case 'bookings':
      return isArrayOf<Booking>(data) ? { ...prev, bookings: data } : prev
    case 'subscriber':
    case 'subscribers':
      return isArrayOf<SubscriberWithTodayUsage>(data)
        ? { ...prev, subscribersToday: data }
        : prev
    case 'dailyHistory':
      return isArrayOf<DailyCsvFileSummary>(data)
        ? { ...prev, dailyHistoryFiles: data }
        : prev
    default:
      return prev
  }
}

function is401(error: unknown): boolean {
  if (isUnauthorizedError(error)) return true
  return error instanceof PlaceApiError && error.status === 401
}

function mapConnectionStatus(status: PlaceConnectionStatus): MobileConnectionStatus {
  switch (status) {
    case 'open':
      return 'online'
    case 'connecting':
    case 'reconnecting':
      return 'reconnecting'
    case 'closed':
      return 'offline'
  }
}

export function usePlaceConnection(
  place: SavedPlace | null,
  onUnauthorized?: (place: SavedPlace) => void
): UsePlaceConnectionResult {
  const [snapshot, setSnapshot] = useState<PlaceSnapshot | null>(null)
  const [status, setStatus] = useState<MobileConnectionStatus>('offline')
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [unauthorized, setUnauthorized] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [clockOffsetMs, setClockOffsetMs] = useState(0)
  const [tick, setTick] = useState(() => Date.now())

  const onUnauthorizedRef = useRef(onUnauthorized)
  onUnauthorizedRef.current = onUnauthorized

  // Relógio local + offset do servidor para contadores regressivos/cronometrados.
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), CLOCK_TICK_MS)
    return () => clearInterval(timer)
  }, [])

  const commitSnapshot = useCallback((next: PlaceSnapshot) => {
    const savedAt = Date.now()
    setSnapshot(next)
    setLastSyncedAt(savedAt)
    setClockOffsetMs(next.serverTime - savedAt)
    setError(null)
    if (place) {
      writeCachedSnapshot(place.id, next, savedAt)
      touchPlace(place.id, savedAt)
    }
  }, [place])

  useEffect(() => {
    if (!place) {
      setSnapshot(null)
      setStatus('offline')
      setLastSyncedAt(null)
      setUnauthorized(false)
      setError(null)
      return
    }

    let disposed = false
    const cached = readCachedSnapshot(place.id)
    setSnapshot(cached?.snapshot ?? null)
    setLastSyncedAt(cached?.savedAt ?? null)
    setClockOffsetMs(
      cached ? cached.snapshot.serverTime - cached.savedAt : 0
    )
    setUnauthorized(false)
    setError(null)
    setStatus('connecting')

    const fetchController = new AbortController()

    const handleUnauthorized = (): void => {
      if (disposed) return
      setUnauthorized(true)
      setStatus('offline')
      setError('Token revogado ou expirado. Re-pareie este dispositivo na Place.')
      onUnauthorizedRef.current?.(place)
    }

    // Primeira carga REST (garante dados mesmo se o SSE estiver indisponível).
    void getSnapshot(place, { signal: fetchController.signal })
      .then((next) => {
        if (disposed) return
        commitSnapshot(next)
      })
      .catch((cause: unknown) => {
        if (disposed || fetchController.signal.aborted) return
        if (is401(cause)) {
          handleUnauthorized()
          return
        }
        setError(cause instanceof Error ? cause.message : 'Falha ao carregar snapshot.')
        setStatus('offline')
      })

    // Stream SSE com reconexão exponencial e cleanup ao trocar de Place.
    const connection = connectPlaceEvents(
      place,
      {
        onStatus: (nextStatus) => {
          if (disposed) return
          setStatus(mapConnectionStatus(nextStatus))
          if (nextStatus === 'open') setError(null)
        },
        onSnapshot: (next) => {
          if (disposed) return
          commitSnapshot(next)
        },
        onEvent: (name, data) => {
          if (disposed) return
          setSnapshot((prev) => {
            if (!prev) return prev
            const merged = applyPlaceEvent(prev, name, data)
            if (merged !== prev) {
              const savedAt = Date.now()
              setLastSyncedAt(savedAt)
              writeCachedSnapshot(place.id, merged, savedAt)
              if (name === 'tick' && typeof (data as SessionsTickPayload)?.serverTime === 'number') {
                setClockOffsetMs((data as SessionsTickPayload).serverTime - savedAt)
              }
            }
            return merged
          })
        },
        onError: (cause: unknown) => {
          if (disposed) return
          if (is401(cause)) {
            handleUnauthorized()
            connection.close()
            return
          }
          setStatus('reconnecting')
        }
      },
      { signal: fetchController.signal }
    )

    return () => {
      disposed = true
      fetchController.abort()
      connection.close()
    }
  }, [place?.id, place?.baseUrl, place?.token, commitSnapshot])

  const refresh = useCallback(async (): Promise<void> => {
    if (!place) return
    try {
      const next = await getSnapshot(place)
      commitSnapshot(next)
    } catch (cause: unknown) {
      if (is401(cause)) {
        setUnauthorized(true)
        setStatus('offline')
        onUnauthorizedRef.current?.(place)
      } else {
        setError(cause instanceof Error ? cause.message : 'Falha ao atualizar.')
      }
    }
  }, [place, commitSnapshot])

  return {
    snapshot,
    status,
    lastSyncedAt,
    showingCachedData: status !== 'online' && snapshot !== null,
    unauthorized,
    error,
    nowMs: tick + clockOffsetMs,
    refresh
  }
}
