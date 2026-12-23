import { describe, expect, it } from 'vitest'
import type { ClientSession } from '../../types/place'
import {
  formatCountdown,
  formatDurationMs,
  fromDateTimeLocalValue,
  isUnlimitedSession,
  sessionRemainingMs,
  toDateTimeLocalValue
} from '../format'

function makeSession(overrides: Partial<ClientSession> = {}): ClientSession {
  return {
    id: 'ses_1',
    customerName: 'Ana',
    stationId: 'st_1',
    originalStartedAt: 1_000,
    startedAt: 1_000,
    initialDurationMs: 3_600_000,
    expectedEndAt: 3_601_000,
    pausedRemainingMs: null,
    status: 'active',
    notes: null,
    mode: 'timed',
    subscriberId: null,
    finishReason: null,
    ...overrides
  }
}

describe('format helpers', () => {
  it('formata durações e contagens regressivas/excedidas', () => {
    expect(formatDurationMs(5_400_000)).toBe('1h 30min')
    expect(formatDurationMs(45 * 60_000)).toBe('45min')
    expect(formatCountdown(3_725_000)).toBe('01:02:05')
    expect(formatCountdown(-61_000)).toBe('+00:01:01')
  })

  it('converte datetime-local no fuso local sem perder minutos', () => {
    const ms = new Date(2026, 11, 23, 14, 30).getTime()
    expect(fromDateTimeLocalValue(toDateTimeLocalValue(ms))).toBe(ms)
    expect(fromDateTimeLocalValue('')).toBeNull()
  })

  it('distingue sessões ilimitadas e computa tempo restante', () => {
    const timed = makeSession()
    expect(isUnlimitedSession(timed)).toBe(false)
    expect(sessionRemainingMs(timed, 2_000_000)).toBe(1_601_000)

    const unlimited = makeSession({ mode: 'unlimited', initialDurationMs: 0 })
    expect(isUnlimitedSession(unlimited)).toBe(true)

    const subscriberFree = makeSession({ mode: 'subscriber', initialDurationMs: 0 })
    expect(isUnlimitedSession(subscriberFree)).toBe(true)

    const paused = makeSession({ status: 'paused_incident', pausedRemainingMs: 900_000 })
    expect(sessionRemainingMs(paused, 9_000_000)).toBe(900_000)
  })
})
