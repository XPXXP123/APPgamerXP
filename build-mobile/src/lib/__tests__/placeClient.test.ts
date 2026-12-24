import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PairingResponse, PlaceHealthResponse, SavedPlace } from '../../types/place'
import {
  checkHealth,
  connectPlaceEvents,
  createSavedPlace,
  getSnapshot,
  isUnauthorizedError,
  normalizeBaseUrl,
  pairWithPlace,
  PairingPayloadError,
  parsePairingPayload,
  PlaceApiError
} from '../placeClient'
import { createMemoryStorage, PlaceStorage, PLACES_STORAGE_KEY, snapshotStorageKey } from '../storage'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function makePlace(overrides: Partial<SavedPlace> = {}): SavedPlace {
  return {
    id: 'place_1',
    placeId: 'plc_7f3a91',
    name: 'GamerXP Centro',
    baseUrl: 'http://100.84.12.7:4646',
    token: 'tok_1',
    pairedAt: 1_000,
    lastSyncedAt: null,
    ...overrides
  }
}

const validQrPayload = {
  v: 1,
  type: 'gamerxp-pair',
  placeId: 'plc_7f3a91',
  name: 'GamerXP Centro',
  code: 'K7Q2-9F4M',
  host: '100.84.12.7',
  port: 4646,
  scheme: 'http',
  exp: 2_000_000_000_000
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// parsePairingPayload / normalizeBaseUrl
// ---------------------------------------------------------------------------
describe('parsePairingPayload', () => {
  it('aceita o JSON do QR e monta a baseUrl', () => {
    expect(parsePairingPayload(JSON.stringify(validQrPayload))).toEqual({
      v: 1,
      type: 'gamerxp-pair',
      placeId: 'plc_7f3a91',
      name: 'GamerXP Centro',
      code: 'K7Q2-9F4M',
      baseUrl: 'http://100.84.12.7:4646',
      exp: 2_000_000_000_000
    })
  })

  it('rejeita JSON malformado', () => {
    expect(() => parsePairingPayload('{invalid')).toThrowError(PairingPayloadError)
    try {
      parsePairingPayload('{invalid')
    } catch (error) {
      expect((error as PairingPayloadError).reason).toBe('invalid_json')
    }
  })

  it('rejeita QR de outro produto ou versão', () => {
    expect(() => parsePairingPayload(JSON.stringify({ ...validQrPayload, type: 'outro' }))).toThrow(
      /GamerXP/
    )
    expect(() => parsePairingPayload(JSON.stringify({ ...validQrPayload, v: 2 }))).toThrow(
      /Versão/
    )
  })

  it('rejeita QR expirado', () => {
    expect(() => parsePairingPayload(JSON.stringify(validQrPayload), validQrPayload.exp + 1)).toThrow(
      /expirado/i
    )
  })

  it('aceita código puro e normaliza para XXXX-XXXX', () => {
    const parsed = parsePairingPayload('k7q2 9f4m')
    expect(parsed.code).toBe('K7Q2-9F4M')
    expect(parsed.baseUrl).toBeNull()
  })

  it('aceita URL manual do Place', () => {
    const parsed = parsePairingPayload('http://192.168.0.12:4646')
    expect(parsed.baseUrl).toBe('http://192.168.0.12:4646')
    expect(parsed.code).toBe('')
  })
})

describe('normalizeBaseUrl', () => {
  it('adiciona http:// e remove barra final', () => {
    expect(normalizeBaseUrl('100.84.12.7:4646/')).toBe('http://100.84.12.7:4646')
    expect(normalizeBaseUrl('https://place.example.com')).toBe('https://place.example.com')
  })

  it('rejeita endereço vazio ou inválido', () => {
    expect(() => normalizeBaseUrl('  ')).toThrowError(PlaceApiError)
    expect(() => normalizeBaseUrl('ftp://host')).toThrow(/Protocolo/)
  })
})

// ---------------------------------------------------------------------------
// storage Multi-Place
// ---------------------------------------------------------------------------
describe('storage Multi-Place', () => {
  it('faz CRUD e persiste entre instâncias', () => {
    const memory = createMemoryStorage()
    const storage = new PlaceStorage(memory)
    const a = makePlace({ id: 'a', placeId: 'plc_1' })
    const b = makePlace({ id: 'b', placeId: 'plc_2', name: 'GamerXP Sul' })

    expect(storage.loadPlaces()).toEqual([])
    storage.upsertPlace(a)
    storage.upsertPlace(b)
    expect(storage.loadPlaces()).toEqual([a, b])

    storage.setActivePlaceId('b')
    expect(storage.getActivePlaceId()).toBe('b')
    expect(storage.getActivePlace()).toEqual(b)

    storage.upsertPlace({ ...b, name: 'GamerXP Sul II' })
    expect(storage.loadPlaces()).toHaveLength(2)
    expect(storage.loadPlaces()[1].name).toBe('GamerXP Sul II')

    // Uma nova instância sobre o mesmo storage enxerga o estado persistido.
    const reloaded = new PlaceStorage(memory)
    expect(reloaded.loadPlaces()).toHaveLength(2)

    storage.removePlace('b')
    expect(storage.loadPlaces().map((place) => place.id)).toEqual(['a'])
    // Place ativa removida → cai para a primeira restante.
    expect(storage.getActivePlaceId()).toBe('a')
  })

  it('usa a primeira Place quando activePlaceId aponta para nada', () => {
    const storage = new PlaceStorage(createMemoryStorage())
    const a = makePlace({ id: 'a' })
    storage.upsertPlace(a)
    storage.setActivePlaceId('inexistente')
    expect(storage.getActivePlace()).toEqual(a)
  })

  it('ignora registro corrompido em vez de derrubar o app', () => {
    const memory = createMemoryStorage()
    memory.setItem(PLACES_STORAGE_KEY, '{not json')
    expect(new PlaceStorage(memory).loadPlaces()).toEqual([])
  })

  it('touchPlace atualiza lastSyncedAt', () => {
    const storage = new PlaceStorage(createMemoryStorage())
    storage.upsertPlace(makePlace({ id: 'a' }))
    storage.touchPlace('a', 12_345)
    expect(storage.loadPlaces()[0].lastSyncedAt).toBe(12_345)
  })
})

// ---------------------------------------------------------------------------
// placeClient REST com fetch mockado
// ---------------------------------------------------------------------------
describe('placeClient REST', () => {
  it('checkHealth faz GET /api/v1/health', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const health: PlaceHealthResponse = {
      ok: true,
      placeId: 'plc_1',
      placeName: 'GamerXP Centro',
      version: '0.2.0',
      uptimeMs: 50,
      timestamp: 1_000
    }
    fetchMock.mockResolvedValueOnce(jsonResponse(health))

    await expect(checkHealth('100.84.12.7:4646')).resolves.toEqual(health)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://100.84.12.7:4646/api/v1/health')
    expect(init.method).toBe('GET')
  })

  it('pairWithPlace envia POST /pair com code e deviceName', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const pairing: PairingResponse = {
      token: 'tok_abc',
      tokenId: 'tk_1',
      placeId: 'plc_1',
      scopes: ['read'],
      expiresAt: null
    }
    fetchMock.mockResolvedValueOnce(jsonResponse(pairing))

    await expect(
      pairWithPlace('http://host:4646', 'K7Q2-9F4M', 'Pixel do gestor')
    ).resolves.toEqual(pairing)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://host:4646/api/v1/pair')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBeUndefined()
    expect(JSON.parse(init.body)).toEqual({ code: 'K7Q2-9F4M', deviceName: 'Pixel do gestor' })
  })

  it('getSnapshot envia Authorization: Bearer', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValueOnce(jsonResponse({ serverTime: 123, stations: [] }))

    const snapshot = await getSnapshot(makePlace({ baseUrl: 'http://host:4646/' }))
    expect(snapshot.serverTime).toBe(123)

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://host:4646/api/v1/snapshot')
    expect(init.headers.Authorization).toBe('Bearer tok_1')
  })

  it('erro 401 vira PlaceApiError unauthorized com requestId', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: 'unauthorized',
            message: 'Token ausente, inválido ou revogado.',
            requestId: 'req_1'
          }
        },
        401
      )
    )

    const error: unknown = await getSnapshot(makePlace()).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PlaceApiError)
    const apiError = error as PlaceApiError
    expect(apiError.code).toBe('unauthorized')
    expect(apiError.status).toBe(401)
    expect(apiError.requestId).toBe('req_1')
    expect(isUnauthorizedError(apiError)).toBe(true)
  })

  it('falha de rede vira PlaceApiError network_error', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))

    const error: unknown = await checkHealth('http://host:4646').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PlaceApiError)
    expect((error as PlaceApiError).code).toBe('network_error')
  })

  it('apaga só o cache do PC removido e ignora gravações atrasadas', () => {
    const memory = createMemoryStorage()
    const storage = new PlaceStorage(memory)
    const pending = new PlaceStorage(memory)
    storage.savePlaces([makePlace({ id: 'a' }), makePlace({ id: 'b', placeId: 'plc_2' })])
    storage.saveSnapshot('a', 'cliente A')
    storage.saveSnapshot('b', 'cliente B')
    expect(storage.hasSnapshot('a')).toBe(true)
    storage.removePlace('a')
    expect(storage.hasSnapshot('a')).toBe(false)
    pending.saveSnapshot('a', 'atrasado')
    pending.touchPlace('a')
    expect(memory.getItem(snapshotStorageKey('a'))).toBeNull()
    expect(memory.getItem(snapshotStorageKey('b'))).toBe('cliente B')
    expect(storage.loadPlaces().map((place) => place.id)).toEqual(['b'])
  })

  it('createSavedPlace monta o SavedPlace a partir do pareamento', () => {
    const pairing: PairingResponse = {
      token: 'tok_abc',
      tokenId: 'tk_1',
      placeId: 'plc_1',
      scopes: ['read'],
      expiresAt: null
    }
    const saved = createSavedPlace({
      pairing,
      baseUrl: '100.84.12.7:4646',
      payload: parsePairingPayload(JSON.stringify(validQrPayload)),
      id: 'local_1',
      now: 999
    })
    expect(saved).toEqual({
      id: 'local_1',
      placeId: 'plc_1',
      name: 'GamerXP Centro',
      baseUrl: 'http://100.84.12.7:4646',
      token: 'tok_abc',
      pairedAt: 999,
      lastSyncedAt: null
    })
  })
})

// ---------------------------------------------------------------------------
// SSE via fetch streaming
// ---------------------------------------------------------------------------
describe('connectPlaceEvents', () => {
  it('lê frames SSE, entrega snapshot e reconecta com backoff', async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(': ping\n\n'))
        controller.enqueue(encoder.encode('event: snapshot\ndata: {"serverTime":123}\n\n'))
        controller.close()
      }
    })

    let calls = 0
    const fetchImpl = vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        })
      }
      return new Response('erro', { status: 500 })
    }) as unknown as typeof fetch

    const snapshots: unknown[] = []
    const errors: unknown[] = []
    const statuses: string[] = []

    const connection = connectPlaceEvents(
      { baseUrl: 'http://127.0.0.1:4646', token: 'tok_sse' },
      {
        onSnapshot: (snapshot) => snapshots.push(snapshot),
        onError: (error) => {
          errors.push(error)
          connection.close()
        },
        onStatus: (status) => statuses.push(status)
      },
      { fetchImpl, initialBackoffMs: 1, maxBackoffMs: 1 }
    )

    await vi.waitFor(() => expect(snapshots.length).toBeGreaterThan(0))
    await vi.waitFor(() => expect(errors.length).toBeGreaterThan(0))
    connection.close()

    expect(snapshots[0]).toEqual({ serverTime: 123 })
    expect(statuses).toContain('open')
    expect(statuses).toContain('closed')
    expect(calls).toBeGreaterThanOrEqual(2)

    const [url, init] = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0] as [
      string,
      { headers: Record<string, string>; signal: AbortSignal }
    ]
    expect(url).toBe('http://127.0.0.1:4646/api/v1/events')
    expect(init.headers.Authorization).toBe('Bearer tok_sse')
    expect(init.headers.Accept).toBe('text/event-stream')
  })
})
