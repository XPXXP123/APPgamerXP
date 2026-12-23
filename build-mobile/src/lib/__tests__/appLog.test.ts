import { afterEach, describe, expect, it, vi } from 'vitest'
import { APP_LOG_LIMIT, APP_LOG_STORAGE_KEY, createAppLog, REDACTED } from '../appLog'
import { createMemoryStorage } from '../storage'

afterEach(() => vi.useRealTimers())

describe('appLog', () => {
  it('mantém um anel, recente primeiro, com referência estável', () => {
    const log = createAppLog({ storage: createMemoryStorage() })
    const listener = vi.fn()
    const unsubscribe = log.subscribe(listener)
    for (let i = 0; i < APP_LOG_LIMIT + 5; i++) log.info('app', `m${i}`)

    const list = log.list()
    expect(list).toHaveLength(APP_LOG_LIMIT)
    expect(list[0].message).toBe(`m${APP_LOG_LIMIT + 4}`)
    expect(log.list()).toBe(list)
    log.clear()
    expect(log.list()).not.toBe(list)
    expect(listener).toHaveBeenCalledTimes(APP_LOG_LIMIT + 6)
    unsubscribe()
  })

  it('oculta segredos e persiste com debounce', () => {
    vi.useFakeTimers()
    const storage = createMemoryStorage()
    const log = createAppLog({ storage, debounceMs: 100 })
    log.warn('pairing', 'x', { token: 'abc', pairingCode: 'K7Q2', Authorization: 'b', ok: 1 })

    expect(storage.getItem(APP_LOG_STORAGE_KEY)).toBeNull()
    vi.advanceTimersByTime(100)
    expect(storage.getItem(APP_LOG_STORAGE_KEY)).not.toMatch(/abc|K7Q2/)

    const restored = createAppLog({ storage })
    expect(restored.list()[0].data).toEqual({
      token: REDACTED,
      pairingCode: REDACTED,
      Authorization: REDACTED,
      ok: 1
    })
    restored.info('app', 'depois')
    expect(restored.list()[0].id).toBe(2)
  })

  it('tolera storage indisponível', () => {
    vi.useFakeTimers()
    const broken = (): never => {
      throw new Error('bloqueado')
    }
    const log = createAppLog({ storage: { getItem: broken, setItem: broken, removeItem: broken } })
    log.error('app', 'x')
    expect(() => vi.runAllTimers()).not.toThrow()
    expect(log.list()).toHaveLength(1)
  })
})
