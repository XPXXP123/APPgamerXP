import { getTelemetry } from '../lib/placeClient'
import type { PlaceTelemetry, SavedPlace } from '../types/place'
import { usePlaceFeed, type FeedStatus } from './placeFeed'

export const TELEMETRY_INTERVAL_MS = 5_000

export function usePlaceTelemetry(
  place: SavedPlace | null,
  enabled: boolean
): { telemetry: PlaceTelemetry | null; status: FeedStatus; refresh(): void } {
  const { data, status, refresh } = usePlaceFeed<PlaceTelemetry>(
    place,
    enabled,
    TELEMETRY_INTERVAL_MS,
    'telemetria',
    (target, _prev, signal) => getTelemetry(target.baseUrl, target.token, signal)
  )
  return { telemetry: data, status, refresh }
}
