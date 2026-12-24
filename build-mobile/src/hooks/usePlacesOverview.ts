// Estado resumido de cada Place salva (health público), para a tela de places.
import { useCallback, useEffect, useRef, useState } from 'react'
import { checkHealth } from '../lib/placeClient'
import type { SavedPlace } from '../types/place'
import { startPolling, type Poller } from './polling'

export const OVERVIEW_INTERVAL_MS = 15_000
export const OVERVIEW_CONCURRENCY = 3
export const OVERVIEW_TIMEOUT_MS = 4_000

export interface PlaceOverview {
  status: 'checking' | 'online' | 'offline' | 'mismatch'
  latencyMs: number | null
  version: string | null
  uptimeMs: number | null
  checkedAt: number | null
}

export const CHECKING_OVERVIEW: PlaceOverview = {
  status: 'checking',
  latencyMs: null,
  version: null,
  uptimeMs: null,
  checkedAt: null
}

export async function checkPlace(
  place: Pick<SavedPlace, 'placeId' | 'baseUrl'>,
  signal?: AbortSignal
): Promise<PlaceOverview> {
  const startedAt = Date.now()
  try {
    const health = await checkHealth(place.baseUrl, { signal, timeoutMs: OVERVIEW_TIMEOUT_MS })
    const checkedAt = Date.now()
    return {
      status: health.placeId === place.placeId ? 'online' : 'mismatch',
      latencyMs: checkedAt - startedAt,
      version: health.version,
      uptimeMs: health.uptimeMs,
      checkedAt
    }
  } catch {
    return { ...CHECKING_OVERVIEW, status: 'offline', checkedAt: Date.now() }
  }
}

export async function checkPlaces(
  places: SavedPlace[],
  onResult: (id: string, overview: PlaceOverview) => void,
  signal: AbortSignal
): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    while (!signal.aborted && next < places.length) {
      const place = places[next++]
      const overview = await checkPlace(place, signal)
      if (!signal.aborted) onResult(place.id, overview)
    }
  }
  await Promise.all(Array.from({ length: OVERVIEW_CONCURRENCY }, worker))
}

export function usePlacesOverview(
  places: SavedPlace[],
  enabled: boolean
): { overview: Record<string, PlaceOverview>; refresh(): void } {
  const [results, setResults] = useState<Record<string, PlaceOverview & { key: string }>>({})
  const placesRef = useRef(places)
  placesRef.current = places
  const pollerRef = useRef<Poller | null>(null)
  // Muda só quando o conjunto de endereços muda, não a cada render.
  const signature = places.map((p) => `${p.id}|${p.placeId}|${p.baseUrl}`).join('\n')

  useEffect(() => {
    if (!enabled) return
    const poller = startPolling((signal) => {
      const list = placesRef.current
      return checkPlaces(
        list,
        (id, result) => {
          const place = list.find((item) => item.id === id) as SavedPlace
          const key = `${place.placeId}|${place.baseUrl}`
          setResults((prev) => ({ ...prev, [id]: { ...result, key } }))
        },
        signal
      )
    }, OVERVIEW_INTERVAL_MS)
    pollerRef.current = poller
    return () => {
      poller.stop()
      pollerRef.current = null
    }
  }, [enabled, signature])

  const refresh = useCallback(() => pollerRef.current?.refresh(), [])

  const overview: Record<string, PlaceOverview> = {}
  for (const place of places) {
    const result = results[place.id]
    overview[place.id] =
      result && result.key === `${place.placeId}|${place.baseUrl}` ? result : CHECKING_OVERVIEW
  }

  return { overview, refresh }
}
