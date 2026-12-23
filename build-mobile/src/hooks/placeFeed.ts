// Base comum de telemetria e log: polling por Place, sem vazar dados entre Places.
import { useCallback, useEffect, useRef, useState } from 'react'
import { appLog } from '../lib/appLog'
import { PlaceApiError } from '../lib/placeClient'
import type { SavedPlace } from '../types/place'
import { startPolling, type Poller } from './polling'

export type FeedStatus = 'loading' | 'ready' | 'unsupported' | 'error'

export interface FeedState<T> {
  data: T | null
  status: FeedStatus
}

// Uma rodada: 404 = PC com versão antiga; erro mantém o último dado.
export async function fetchFeed<T>(
  prev: FeedState<T>,
  load: (prevData: T | null, signal: AbortSignal) => Promise<T>,
  signal: AbortSignal
): Promise<FeedState<T>> {
  try {
    return { data: await load(prev.data, signal), status: 'ready' }
  } catch (error) {
    if (error instanceof PlaceApiError && error.status === 404) {
      return { data: null, status: 'unsupported' }
    }
    return { data: prev.data, status: 'error' }
  }
}

export function usePlaceFeed<T>(
  place: SavedPlace | null,
  enabled: boolean,
  intervalMs: number,
  label: string,
  load: (place: SavedPlace, prevData: T | null, signal: AbortSignal) => Promise<T>
): FeedState<T> & { refresh(): void } {
  const key = place ? `${place.id}|${place.baseUrl}|${place.token}` : ''
  const [state, setState] = useState<FeedState<T> & { key: string }>({
    key: '',
    data: null,
    status: 'loading'
  })
  const stateRef = useRef(state)
  const placeRef = useRef(place)
  placeRef.current = place
  const loadRef = useRef(load)
  loadRef.current = load
  const pollerRef = useRef<Poller | null>(null)

  useEffect(() => {
    const target = placeRef.current
    if (!target || !enabled) return
    if (stateRef.current.key !== key) {
      stateRef.current = { key, data: null, status: 'loading' }
      setState(stateRef.current)
    }
    const poller = startPolling(async (signal) => {
      const prev = stateRef.current
      const next = await fetchFeed<T>(
        prev,
        (data, s) => loadRef.current(target, data, s),
        signal
      )
      if (signal.aborted) return false
      if (next.status !== prev.status) {
        if (next.status === 'error') appLog.warn('telemetry', `Falha ao ler ${label} do PC`)
        if (next.status === 'unsupported') {
          appLog.info('telemetry', `PC com versão antiga: sem ${label}`)
        }
      }
      stateRef.current = { ...next, key }
      setState(stateRef.current)
      return next.status !== 'unsupported'
    }, intervalMs)
    pollerRef.current = poller
    return () => {
      poller.stop()
      pollerRef.current = null
    }
  }, [key, enabled, intervalMs, label])

  const refresh = useCallback(() => pollerRef.current?.refresh(), [])
  const current = state.key === key && place !== null

  return {
    data: current ? state.data : null,
    status: current ? state.status : 'loading',
    refresh
  }
}
