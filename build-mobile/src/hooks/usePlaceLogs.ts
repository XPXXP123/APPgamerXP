import { getPlaceLogs, type PlaceRef } from '../lib/placeClient'
import type { PlaceLogEntry, SavedPlace } from '../types/place'
import { usePlaceFeed, type FeedStatus } from './placeFeed'

export const LOGS_INTERVAL_MS = 10_000
export const LOGS_LIMIT = 500

export interface LogBuffer {
  entries: PlaceLogEntry[] // mais recente primeiro
  lastId: number
}

// Busca só o que é novo; se o lastId do PC regrediu (reiniciou), recarrega do zero.
export async function fetchLogs(
  place: PlaceRef,
  prev: LogBuffer | null,
  signal?: AbortSignal
): Promise<LogBuffer> {
  const since = prev && prev.lastId > 0 ? prev.lastId : undefined
  const response = await getPlaceLogs(
    place.baseUrl,
    place.token,
    { limit: LOGS_LIMIT, since },
    signal
  )
  if (since !== undefined && response.lastId < since) return fetchLogs(place, null, signal)
  const known = since !== undefined && prev ? prev.entries : []
  return {
    entries: [...response.entries, ...known].slice(0, LOGS_LIMIT),
    lastId: response.lastId
  }
}

const NO_ENTRIES: PlaceLogEntry[] = []

export function usePlaceLogs(
  place: SavedPlace | null,
  enabled: boolean
): { entries: PlaceLogEntry[]; status: FeedStatus; refresh(): void } {
  const { data, status, refresh } = usePlaceFeed<LogBuffer>(
    place,
    enabled,
    LOGS_INTERVAL_MS,
    'o log',
    fetchLogs
  )
  return { entries: data?.entries ?? NO_ENTRIES, status, refresh }
}
