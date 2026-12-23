// Descoberta de Places na rede local: só GET /api/v1/health (público, sem token),
// apenas em faixas privadas e somente quando chamada.
import { appLog } from './appLog'
import { checkHealth, normalizeBaseUrl } from './placeClient'

export const DISCOVERY_PORT = 4646
export const DISCOVERY_TIMEOUT_MS = 1_200
export const DISCOVERY_CONCURRENCY = 24
export const DISCOVERY_MAX_SUBNETS = 3
export const FALLBACK_SUBNETS = ['192.168.0', '192.168.1', '10.0.0']

export interface DiscoveredPlace {
  placeId: string
  name: string
  version: string
  baseUrl: string
  latencyMs: number
}

export interface DiscoverOptions {
  savedBaseUrls: string[]
  signal?: AbortSignal
  onFound?(place: DiscoveredPlace): void
  onProgress?(done: number, total: number): void
}

function ipv4Of(baseUrl: string): number[] | null {
  try {
    const host = new URL(normalizeBaseUrl(baseUrl)).hostname
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null
    return host.split('.').map(Number)
  } catch {
    return null
  }
}

function isPrivateLan([a, b]: number[]): boolean {
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

// Tailscale (100.64.0.0/10): nunca varrido, só o endereço salvo é testado.
function isTailscale([a, b]: number[]): boolean {
  return a === 100 && b >= 64 && b <= 127
}

// Lista de baseUrls a sondar: endereços salvos primeiro, depois as sub-redes /24.
export function buildScanTargets(savedBaseUrls: string[]): string[] {
  const direct: string[] = []
  const subnets: string[] = []

  for (const raw of savedBaseUrls) {
    const ip = ipv4Of(raw)
    if (!ip || !(isPrivateLan(ip) || isTailscale(ip))) continue
    direct.push(new URL(normalizeBaseUrl(raw)).origin)
    if (isPrivateLan(ip)) {
      const subnet = ip.slice(0, 3).join('.')
      if (!subnets.includes(subnet)) subnets.push(subnet)
    }
  }

  const scanned = subnets.length > 0 ? subnets.slice(0, DISCOVERY_MAX_SUBNETS) : FALLBACK_SUBNETS
  const targets = new Set(direct)
  for (const subnet of scanned) {
    for (let host = 1; host <= 254; host++) targets.add(`http://${subnet}.${host}:${DISCOVERY_PORT}`)
  }
  return [...targets]
}

async function probe(baseUrl: string, signal?: AbortSignal): Promise<DiscoveredPlace | null> {
  const startedAt = Date.now()
  try {
    const health = await checkHealth(baseUrl, { timeoutMs: DISCOVERY_TIMEOUT_MS, signal })
    if (
      health?.ok !== true ||
      typeof health.placeId !== 'string' ||
      health.placeId === '' ||
      typeof health.placeName !== 'string' ||
      typeof health.version !== 'string'
    ) {
      return null
    }
    return {
      placeId: health.placeId,
      name: health.placeName,
      version: health.version,
      baseUrl,
      latencyMs: Date.now() - startedAt
    }
  } catch {
    return null
  }
}

// Dedupe por placeId, ficando com a menor latência.
export function mergeDiscovered(
  list: DiscoveredPlace[],
  place: DiscoveredPlace
): DiscoveredPlace[] {
  const current = list.find((item) => item.placeId === place.placeId)
  if (!current) return [...list, place]
  if (current.latencyMs <= place.latencyMs) return list
  return list.map((item) => (item === current ? place : item))
}

export async function discoverPlaces(opts: DiscoverOptions): Promise<DiscoveredPlace[]> {
  const { signal } = opts
  const targets = buildScanTargets(opts.savedBaseUrls)
  let found: DiscoveredPlace[] = []
  let next = 0
  let done = 0

  appLog.info('discovery', 'Busca de PCs iniciada', { alvos: targets.length })

  const worker = async (): Promise<void> => {
    while (!signal?.aborted && next < targets.length) {
      const place = await probe(targets[next++], signal)
      if (signal?.aborted) return
      if (place) {
        const merged = mergeDiscovered(found, place)
        if (merged !== found) {
          found = merged
          opts.onFound?.(place)
        }
      }
      opts.onProgress?.(++done, targets.length)
    }
  }

  await Promise.all(Array.from({ length: DISCOVERY_CONCURRENCY }, worker))
  appLog.info('discovery', signal?.aborted ? 'Busca de PCs cancelada' : 'Busca de PCs concluída', {
    encontrados: found.length
  })
  return found
}
