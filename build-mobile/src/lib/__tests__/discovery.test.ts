import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildScanTargets, DISCOVERY_CONCURRENCY, discoverPlaces, mergeDiscovered } from '../discovery'

const health = (placeId: string): Response =>
  new Response(
    JSON.stringify({ ok: true, placeId, placeName: 'Loja', version: '0.2.0', uptimeMs: 1 })
  )

const subnetsOf = (targets: string[]): string[] => [
  ...new Set(targets.map((url) => new URL(url).hostname.split('.').slice(0, 3).join('.')))
]

afterEach(() => vi.unstubAllGlobals())

describe('buildScanTargets', () => {
  it('usa faixas padrão quando não há IPv4 privado salvo', () => {
    const targets = buildScanTargets(['http://pc.local:4646', 'http://8.8.8.8:4646'])
    expect(subnetsOf(targets)).toEqual(['192.168.0', '192.168.1', '10.0.0'])
    expect(targets).toHaveLength(3 * 254)
  })

  it('deriva no máximo 3 sub-redes /24 das faixas privadas', () => {
    const targets = buildScanTargets([
      '10.1.2.3:4646',
      '172.16.5.9:4646',
      '192.168.7.2:4646',
      '192.168.8.2:4646',
      '172.32.0.1:4646'
    ])
    expect(subnetsOf(targets)).toEqual(['10.1.2', '172.16.5', '192.168.7', '192.168.8'])
    // 192.168.8 entra só pelo endereço salvo, sem varredura.
    expect(targets.filter((url) => url.includes('192.168.8.'))).toHaveLength(1)
    expect(targets.some((url) => url.includes('172.32.'))).toBe(false)
  })

  it('testa só o endereço salvo do Tailscale', () => {
    const targets = buildScanTargets(['http://100.84.12.7:4646'])
    expect(targets.filter((url) => url.includes('//100.'))).toEqual(['http://100.84.12.7:4646'])
  })
})

describe('discoverPlaces', () => {
  it('só consulta /health sem token, limita a concorrência e deduplica', async () => {
    let active = 0
    let peak = 0
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
      expect(url.endsWith(':4646/api/v1/health')).toBe(true)
      expect(init.headers).not.toHaveProperty('Authorization')
      if (url.includes('//192.168.0.10:') || url.includes('//192.168.1.10:')) return health('plc_1')
      if (url.includes('//192.168.0.11:')) return new Response('{"ok":true}')
      throw new TypeError('sem rota')
    })
    vi.stubGlobal('fetch', fetchMock)
    const progress = vi.fn()

    const found = await discoverPlaces({ savedBaseUrls: [], onProgress: progress })

    expect(found.map((place) => place.placeId)).toEqual(['plc_1'])
    expect(peak).toBeLessThanOrEqual(DISCOVERY_CONCURRENCY)
    expect(fetchMock).toHaveBeenCalledTimes(762)
    expect(progress).toHaveBeenLastCalledWith(762, 762)
  })

  it('para ao cancelar', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn(async () => {
      controller.abort()
      throw new TypeError('abortado')
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      discoverPlaces({ savedBaseUrls: [], signal: controller.signal })
    ).resolves.toEqual([])
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(DISCOVERY_CONCURRENCY)
  })
})

describe('mergeDiscovered', () => {
  it('fica com a menor latência por placeId', () => {
    const slow = { placeId: 'a', name: 'A', version: '1', baseUrl: 'http://x', latencyMs: 90 }
    const fast = { ...slow, baseUrl: 'http://y', latencyMs: 10 }
    expect(mergeDiscovered([slow], fast)).toEqual([fast])
    expect(mergeDiscovered([fast], slow)).toEqual([fast])
  })
})
