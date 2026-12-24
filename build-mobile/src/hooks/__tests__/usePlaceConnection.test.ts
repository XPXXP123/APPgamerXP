import { describe, expect, it } from 'vitest'
import type { Booking, PlaceSnapshot } from '../../types/place'
import { applyPlaceEvent, sessionClock } from '../usePlaceConnection'

it('congela o tempo no último tick até receber dados do PC', () => {
  const synced = applyPlaceEvent(makeSnapshot(), 'tick', { sessions: [], serverTime: 2_000 })
  for (const status of ['connecting', 'offline', 'reconnecting'] as const) {
    expect(sessionClock(status, synced.serverTime, 90_000)).toBe(2_000)
  }
  expect(sessionClock('online', 95_000, 94_000)).toBe(95_000)
  expect(sessionClock('online', 95_000, 96_000)).toBe(96_000)
})

function makeSnapshot(): PlaceSnapshot {
  return {
    place: {
      placeId: 'plc_1',
      name: 'Centro',
      mode: 'server',
      host: '0.0.0.0',
      port: 4646,
      scheme: 'http',
      tailscaleHost: null,
      lanHosts: [],
      publicUrl: null,
      startedAt: 0,
      appVersion: '0.2.0',
      allowRemoteWrites: false,
      createdAt: 0,
      updatedAt: 0
    },
    serverTime: 1_000,
    stations: [],
    sessions: [],
    alerts: [],
    bookingAlerts: [],
    bookings: [],
    subscribersToday: [],
    dailyHistoryFiles: [],
    recentIncidents: [],
    health: { appVersion: '0.2.0', dbOk: true, uptimeMs: 0 }
  }
}

describe('applyPlaceEvent', () => {
  it('atualiza bookings incrementalmente sem perder o restante do snapshot', () => {
    const prev = makeSnapshot()
    const booking: Booking = {
      id: 'bkg_1',
      customerName: 'Bruno',
      phone: null,
      startsAt: 2_000,
      endsAt: 5_000,
      mode: 'category_pool',
      stationIds: [],
      category: 'pc',
      quantity: 1,
      status: 'scheduled',
      notes: null,
      createdAt: 1_000,
      updatedAt: 1_000
    }
    const next = applyPlaceEvent(prev, 'bookings', [booking])
    expect(next.bookings).toEqual([booking])
    expect(next.stations).toBe(prev.stations)
    expect(prev.bookings).toEqual([])
  })

  it('aceita both nomes de eventos do contrato e do servidor', () => {
    const prev = makeSnapshot()
    expect(applyPlaceEvent(prev, 'subscribers', []).subscribersToday).toEqual([])
    expect(applyPlaceEvent(prev, 'bookingAlerts', []).bookingAlerts).toEqual([])
    expect(applyPlaceEvent(prev, 'tick', { sessions: [], serverTime: 2_000 }).serverTime).toBe(2_000)
    expect(applyPlaceEvent(prev, 'desconhecido', null)).toBe(prev)
  })
})
