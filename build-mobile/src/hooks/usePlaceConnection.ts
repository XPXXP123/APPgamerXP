// Conexão em tempo real com a Place ativa: GET /snapshot + SSE /events,
// cache local por placeId para exibição imediata offline e detecção de 401.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  checkHealth,
  connectPlaceEvents,
  getSnapshot,
  isUnauthorizedError,
  PlaceApiError,
  type PlaceConnectionStatus,
  type PlaceEventConnection
} from '../lib/placeClient'
import { createConnectionLogger, type ConnectionLogState } from './connectionLog'
import { getDefaultStorage, placeStorage, snapshotStorageKey, touchPlace, type KeyValueStorage } from '../lib/storage'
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
  // true quando quem responde no endereço salvo é outro PC: não enviar o token.
  wrongPc: boolean
  error: string | null
  // Relógio estimado do servidor (ms), atualizado a cada segundo para contadores.
  nowMs: number
  refresh: () => Promise<void>
}

const IDENTITY_RETRY_MS = 5_000
const WRONG_PC_MESSAGE =
  'Este endereço agora é de outro PC. Nada foi enviado a ele. Pareie de novo com o PC certo.'
const CLOCK_TICK_MS = 1_000

function readCachedSnapshot(
  placeId: string,
  storage: KeyValueStorage = getDefaultStorage()
): CachedSnapshot | null {
  try {
    const raw = storage.getItem(snapshotStorageKey(placeId))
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
  savedAt: number
): void {
  try {
    placeStorage.saveSnapshot(placeId, JSON.stringify({ snapshot, savedAt } satisfies CachedSnapshot))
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

export function sessionClock(status: MobileConnectionStatus, serverTime: number, estimate: number): number {
  return status === 'online' ? Math.max(serverTime, estimate) : serverTime
}

export function usePlaceConnection(
  place: SavedPlace | null,
  onUnauthorized?: (place: SavedPlace) => void
): UsePlaceConnectionResult {
  const [snapshot, setSnapshot] = useState<PlaceSnapshot | null>(null)
  const [snapshotOwner, setSnapshotOwner] = useState<string | null>(null)
  const [status, setStatus] = useState<MobileConnectionStatus>('offline')
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [unauthorized, setUnauthorized] = useState(false)
  const [wrongPc, setWrongPc] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [clockOffsetMs, setClockOffsetMs] = useState(0)
  const [tick, setTick] = useState(() => Date.now())

  const onUnauthorizedRef = useRef(onUnauthorized)
  onUnauthorizedRef.current = onUnauthorized
  const logRef = useRef<((state: ConnectionLogState) => void) | null>(null)
  // Conexão atual: abortada ao trocar de PC, para descartar respostas atrasadas.
  const sessionRef = useRef<{ signal: AbortSignal; verified: boolean } | null>(null)
  const placeId = place?.id ?? null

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
    if (placeId) {
      writeCachedSnapshot(placeId, next, savedAt)
      touchPlace(placeId, savedAt)
    }
  }, [placeId])

  useEffect(() => {
    if (!place) {
      setSnapshot(null)
      setStatus('offline')
      setLastSyncedAt(null)
      setUnauthorized(false)
      setWrongPc(false)
      setError(null)
      return
    }

    let disposed = false
    setSnapshotOwner(place.id)
    const cached = readCachedSnapshot(place.id)
    setSnapshot(cached?.snapshot ?? null)
    setLastSyncedAt(cached?.savedAt ?? null)
    setClockOffsetMs(
      cached ? cached.snapshot.serverTime - cached.savedAt : 0
    )
    setUnauthorized(false)
    setWrongPc(false)
    setError(null)
    setStatus('connecting')
    const logState = createConnectionLogger(place.name)
    logRef.current = logState
    logState('connecting')

    const fetchController = new AbortController()
    const session = { signal: fetchController.signal, verified: false }
    sessionRef.current = session
    let connection: PlaceEventConnection | null = null
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const handleUnauthorized = (): void => {
      if (disposed) return
      logState('revoked')
      setUnauthorized(true)
      setStatus('offline')
      setError('Token revogado ou expirado. Re-pareie este dispositivo na Place.')
      onUnauthorizedRef.current?.(place)
    }

    const connect = (): void => {
      let streamOpen = false
      let fresh = false
      const confirmTime = (): void => {
        fresh = true
        if (streamOpen) {
          setStatus('online')
          setError(null)
          logState('online')
        }
      }
      // Primeira carga REST (garante dados mesmo se o SSE estiver indisponível).
      void getSnapshot(place, { signal: fetchController.signal })
        .then((next) => {
          if (disposed) return
          commitSnapshot(next)
          confirmTime()
        })
        .catch((cause: unknown) => {
          if (disposed || fetchController.signal.aborted) return
          if (is401(cause)) {
            handleUnauthorized()
            return
          }
          // O stream já confirmou os dados: esta falha não derruba a conexão.
          if (streamOpen && fresh) return
          setError(cause instanceof Error ? cause.message : 'Falha ao carregar snapshot.')
          setStatus('offline')
          logState('offline')
        })

      // Stream SSE com reconexão exponencial e cleanup ao trocar de Place.
      connection = connectPlaceEvents(
        place,
        {
          onStatus: (nextStatus) => {
            if (disposed) return
            streamOpen = nextStatus === 'open'
            // Os cabeçalhos do stream não confirmam o horário do cache.
            if (streamOpen) {
              if (fresh) confirmTime()
              return
            }
            fresh = false
            setStatus(mapConnectionStatus(nextStatus))
            // 'connecting' do stream já foi registrado no início do efeito.
            if (nextStatus !== 'connecting') logState(mapConnectionStatus(nextStatus))
          },
          onSnapshot: (next) => {
            if (disposed) return
            commitSnapshot(next)
            confirmTime()
          },
          onEvent: (name, data) => {
            if (disposed || name === 'snapshot') return
            if (name === 'tick' && typeof (data as SessionsTickPayload)?.serverTime === 'number') {
              confirmTime()
            }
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
              connection?.close()
              return
            }
            setStatus('reconnecting')
            logState('reconnecting')
          }
        },
        { signal: fetchController.signal }
      )
    }

    // Só usa o token depois de confirmar que o endereço ainda é deste PC.
    const verify = async (): Promise<void> => {
      try {
        const health = await checkHealth(place.baseUrl, { signal: fetchController.signal })
        if (disposed) return
        if (health?.placeId !== place.placeId) {
          setWrongPc(true)
          setError(WRONG_PC_MESSAGE)
          setStatus('offline')
          logState('offline')
          return
        }
        session.verified = true
        connect()
      } catch (cause: unknown) {
        if (disposed) return
        setError(cause instanceof Error ? cause.message : 'Falha ao conectar.')
        setStatus('offline')
        logState('offline')
        retryTimer = setTimeout(() => void verify(), IDENTITY_RETRY_MS)
      }
    }
    void verify()

    return () => {
      disposed = true
      clearTimeout(retryTimer)
      fetchController.abort()
      connection?.close()
    }
  }, [place?.id, place?.placeId, place?.baseUrl, place?.token, commitSnapshot, attempt])

  const refresh = useCallback(async (): Promise<void> => {
    const session = sessionRef.current
    if (!place || !session || session.signal.aborted) return
    if (!session.verified) {
      setAttempt((value) => value + 1)
      return
    }
    try {
      const next = await getSnapshot(place, { signal: session.signal })
      if (session.signal.aborted) return
      commitSnapshot(next)
    } catch (cause: unknown) {
      if (session.signal.aborted) return
      if (is401(cause)) {
        logRef.current?.('revoked')
        setUnauthorized(true)
        setStatus('offline')
        onUnauthorizedRef.current?.(place)
      } else {
        setError(cause instanceof Error ? cause.message : 'Falha ao atualizar.')
      }
    }
  }, [place, commitSnapshot])

  const current = snapshotOwner === placeId ? snapshot : null
  return {
    snapshot: current,
    status: snapshotOwner === placeId ? status : 'connecting',
    lastSyncedAt,
    showingCachedData: status !== 'online' && current !== null,
    unauthorized,
    wrongPc,
    error,
    nowMs: current ? sessionClock(status, current.serverTime, tick + clockOffsetMs) : tick,
    refresh
  }
}
