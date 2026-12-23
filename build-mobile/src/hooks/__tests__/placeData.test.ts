import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppLog } from '../../lib/appLog'
import { PlaceApiError } from '../../lib/placeClient'
import { createMemoryStorage } from '../../lib/storage'
import { createConnectionLogger } from '../connectionLog'
import { fetchFeed, type FeedState } from '../placeFeed'
import { startPolling, type VisibilityTarget } from '../polling'
import { fetchLogs, LOGS_LIMIT } from '../usePlaceLogs'
import { checkPlace } from '../usePlacesOverview'

const place = { baseUrl: 'http://192.168.0.5:4646', token: 'tok', placeId: 'plc_1' }
const entry = (id: number) => ({ id, at: id, level: 'info', scope: 'app', message: `m${id}` })

function stubLogs(...responses: Array<{ entries: unknown[]; lastId: number }>): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url)
    return new Response(JSON.stringify(responses.shift()))
  })
  return urls
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('fetchLogs', () => {
  it('é incremental, limita a 500 e recarrega quando o PC reinicia', async () => {
    const many = Array.from({ length: LOGS_LIMIT }, (_, i) => entry(LOGS_LIMIT - i))
    const urls = stubLogs(
      { entries: many, lastId: 500 },
      { entries: [entry(501)], lastId: 501 },
      { entries: [], lastId: 2 },
      { entries: [entry(2), entry(1)], lastId: 2 }
    )

    const first = await fetchLogs(place, null)
    const second = await fetchLogs(place, first)
    const third = await fetchLogs(place, second)

    expect(second.entries).toHaveLength(LOGS_LIMIT)
    expect(second.entries[0].id).toBe(501)
    expect(third.entries.map((item) => item.id)).toEqual([2, 1])
    expect(urls.map((url) => new URL(url).searchParams.get('since'))).toEqual([
      null,
      '500',
      '501',
      null
    ])
  })
})

describe('fetchFeed', () => {
  const signal = new AbortController().signal
  const prev: FeedState<number> = { data: 1, status: 'ready' }

  it('404 vira unsupported e outros erros mantêm o dado', async () => {
    const fail = (status: number) => async (): Promise<number> => {
      throw new PlaceApiError('invalid_response', 'x', { status })
    }
    await expect(fetchFeed(prev, fail(404), signal)).resolves.toEqual({
      data: null,
      status: 'unsupported'
    })
    await expect(fetchFeed(prev, fail(401), signal)).resolves.toEqual({
      data: 1,
      status: 'error'
    })
  })
})

describe('startPolling', () => {
  it('pausa com a aba oculta, retoma e aborta ao parar', async () => {
    vi.useFakeTimers()
    let listener = (): void => {}
    const doc = {
      hidden: false,
      addEventListener: (_type: string, fn: () => void) => {
        listener = fn
      },
      removeEventListener: () => {}
    }
    const signals: AbortSignal[] = []
    const poller = startPolling(
      async (signal) => {
        signals.push(signal)
      },
      1_000,
      doc as VisibilityTarget
    )

    await vi.advanceTimersByTimeAsync(1_000)
    expect(signals).toHaveLength(2)
    doc.hidden = true
    listener()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(signals).toHaveLength(2)
    doc.hidden = false
    listener()
    await vi.advanceTimersByTimeAsync(0)
    expect(signals).toHaveLength(3)
    poller.stop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(signals).toHaveLength(3)
    expect(signals[0].aborted).toBe(true)
  })
})

describe('checkPlace', () => {
  it('distingue online, mismatch e offline', async () => {
    const reply = (placeId: string) => async () =>
      new Response(JSON.stringify({ placeId, version: '0.2.0', uptimeMs: 5 }))
    vi.stubGlobal('fetch', reply('plc_1'))
    expect((await checkPlace(place)).status).toBe('online')
    vi.stubGlobal('fetch', reply('plc_outro'))
    expect((await checkPlace(place)).status).toBe('mismatch')
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('x')
    })
    expect((await checkPlace(place)).status).toBe('offline')
  })
})

describe('createConnectionLogger', () => {
  it('não repete transições e encerra em revogado', () => {
    const log = createAppLog({ storage: createMemoryStorage() })
    const note = createConnectionLogger('Centro', log)
    for (const state of ['connecting', 'online', 'online', 'revoked', 'offline'] as const) {
      note(state)
    }
    expect(log.list().map((item) => item.message)).toEqual([
      'Acesso revogado pelo PC',
      'PC online',
      'Conectando ao PC'
    ])
  })
})
