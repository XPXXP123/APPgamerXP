import { afterEach, describe, expect, it, vi } from 'vitest'
import { getPlaceLogs, getTelemetry } from '../placeClient'

afterEach(() => vi.unstubAllGlobals())

describe('getTelemetry / getPlaceLogs', () => {
  it('manda o token só no header e monta a query', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)

    await getTelemetry('100.84.12.7:4646', 'tok_secreto')
    await getPlaceLogs('http://100.84.12.7:4646', 'tok_secreto', { level: 'warn', since: 7 })

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'http://100.84.12.7:4646/api/v1/telemetry',
      'http://100.84.12.7:4646/api/v1/logs?level=warn&since=7'
    ])
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).not.toContain('tok_secreto')
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok_secreto')
    }
  })
})
