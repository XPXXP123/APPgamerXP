// Testes do SubscriberService (F7.8): CRUD, cota diária reutilizável,
// plano livre no dia, reservas, categoria, validade e reset na virada do dia.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Station } from '../../shared/types'
import { BookingEngine } from '../bookingEngine'
import { GamerXpDatabase, getEndOfLocalDayMs } from '../db'
import { getLocalDateKey } from '../dailyHistory'
import { PlaceDomainService } from '../domainService'
import { SubscriberError, SubscriberService } from '../subscriberService'
import { TimerEngine } from '../timerEngine'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

let tmpDir: string
let db: GamerXpDatabase | null
let bookings: BookingEngine
let service: SubscriberService
let nowValue: number

function clock(): number {
  return nowValue
}

// Relógio congelado: t(14) = 14:00 de 15/01/2026 (horário local).
function t(hours: number, minutes = 0): number {
  return new Date(2026, 0, 15, hours, minutes, 0, 0).getTime()
}

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-subscribers-'))
  nowValue = t(14)
  db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
  bookings = new BookingEngine({ db, now: clock })
  service = new SubscriberService({ db, bookings, now: clock })
})

afterEach(() => {
  db?.close()
  db = null
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true })
})

function pcStation(name = 'PC-01'): Station {
  const station = db!.listStations().find((item) => item.name === name)
  if (!station) throw new Error(`Estação não encontrada no teste: ${name}`)
  return station
}

function makeSubscriber(
  overrides: Partial<Parameters<SubscriberService['createSubscriber']>[0]> = {}
) {
  return service.createSubscriber({
    name: 'Ana Paula',
    planName: 'Plano Ouro',
    dailyQuotaMs: 2 * HOUR,
    allowedCategories: ['pc'],
    ...overrides
  })
}

function enable(subscriberId: string, stationId: string) {
  return service.enableDailyTime({ subscriberId, stationId, nowMs: nowValue })
}

function usageOf(subscriberId: string) {
  const item = service.listSubscribers(nowValue).find((entry) => entry.subscriber.id === subscriberId)
  if (!item) throw new Error(`Assinante não encontrado na listagem: ${subscriberId}`)
  return item
}

describe('SubscriberService', () => {
  it('cadastra, atualiza, alterna status e lista com uso diário', () => {
    const created = service.createSubscriber({
      name: '  Ana Paula  ',
      phone: '11 99999-0000',
      planName: '  Ouro  ',
      dailyQuotaMs: 3 * HOUR,
      allowedCategories: ['pc', 'console', 'pc'],
      notes: 'Cliente VIP',
      validUntil: t(20)
    })
    expect(created.name).toBe('Ana Paula')
    expect(created.planName).toBe('Ouro')
    expect(created.allowedCategories).toEqual(['pc', 'console'])
    expect(created.status).toBe('active')

    const updated = service.updateSubscriber({
      id: created.id,
      planName: 'VIP',
      dailyQuotaMs: null,
      notes: null
    })
    expect(updated.planName).toBe('VIP')
    expect(updated.dailyQuotaMs).toBeNull()
    expect(updated.notes).toBeNull()

    service.setSubscriberStatus(created.id, 'paused')
    const list = service.listSubscribers(nowValue)
    expect(list).toHaveLength(1)
    expect(list[0].subscriber.status).toBe('paused')
    expect(list[0].today.dateKey).toBe(getLocalDateKey(nowValue))
    expect(list[0].today.usedMs).toBe(0)
    expect(list[0].remainingMs).toBeNull()
    expect(list[0].isEnabledNow).toBe(false)

    expect(() =>
      service.createSubscriber({ name: '   ', planName: 'X', allowedCategories: [] })
    ).toThrow(SubscriberError)
    expect(() => service.updateSubscriber({ id: 'inexistente', name: 'X' })).toThrow(
      /não encontrado/i
    )
  })

  it('cota fixa: preserva saldo no mesmo dia e bloqueia quando esgota', () => {
    const subscriber = makeSubscriber({ dailyQuotaMs: 2 * HOUR })
    const station = pcStation()

    const first = enable(subscriber.id, station.id)
    expect(first.session.mode).toBe('subscriber')
    expect(first.session.subscriberId).toBe(subscriber.id)
    expect(first.session.customerName).toBe('Ana Paula')
    expect(first.session.initialDurationMs).toBe(2 * HOUR)
    expect(first.usage.activeSessionId).toBe(first.session.id)
    expect(first.limitedByBooking).toBe(false)
    expect(usageOf(subscriber.id).isEnabledNow).toBe(true)
    expect(usageOf(subscriber.id).activeStationName).toBe('PC-01')

    // Joga 30 min e encerra.
    nowValue += 30 * MINUTE
    db!.finishSession(first.session.id, 'manual', nowValue)

    const afterFirst = usageOf(subscriber.id)
    expect(afterFirst.today.usedMs).toBe(30 * MINUTE)
    expect(afterFirst.remainingMs).toBe(90 * MINUTE)
    expect(afterFirst.isEnabledNow).toBe(false)

    // Reabilita no mesmo dia com o saldo restante.
    const second = enable(subscriber.id, station.id)
    expect(second.session.initialDurationMs).toBe(90 * MINUTE)

    nowValue += 90 * MINUTE
    db!.finishSession(second.session.id, 'manual', nowValue)

    expect(usageOf(subscriber.id).today.usedMs).toBe(2 * HOUR)
    expect(usageOf(subscriber.id).remainingMs).toBe(0)
    expect(() => enable(subscriber.id, station.id)).toThrow(/Cota diária esgotada/)
  })

  it('plano livre no dia: sessão sem contagem até 00:00 local', () => {
    const subscriber = makeSubscriber({ dailyQuotaMs: null })
    const station = pcStation()

    const result = enable(subscriber.id, station.id)
    expect(result.session.initialDurationMs).toBe(0)
    expect(result.session.expectedEndAt).toBe(getEndOfLocalDayMs(nowValue))
    expect(result.durationMs).toBe(0)
    expect(usageOf(subscriber.id).remainingMs).toBeNull()
  })

  it('bloqueia por reserva futura e limita quando ainda cabe sessão mínima', () => {
    const station = pcStation()
    const subscriber = makeSubscriber({ dailyQuotaMs: 2 * HOUR })

    // Reserva em 30 min: só 30 min alocáveis (< 1h mínima) => bloqueia.
    const tight = bookings.createBooking({
      customerName: 'Reserva Tensa',
      startsAt: nowValue + 30 * MINUTE,
      endsAt: nowValue + 2 * HOUR,
      mode: 'specific_stations',
      stationIds: [station.id]
    })
    expect(() => enable(subscriber.id, station.id)).toThrow(/Conflito com reserva futura/)
    bookings.cancelBooking(tight.id)

    // Reserva em 90 min: 90 min alocáveis (>= 1h) => sessão limitada.
    bookings.createBooking({
      customerName: 'Reserva Folgada',
      startsAt: nowValue + 90 * MINUTE,
      endsAt: nowValue + 3 * HOUR,
      mode: 'specific_stations',
      stationIds: [station.id]
    })
    const limited = enable(subscriber.id, station.id)
    expect(limited.limitedByBooking).toBe(true)
    expect(limited.session.initialDurationMs).toBe(90 * MINUTE)
  })

  it('bloqueia categoria incompatível, assinante inativo ou vencido', () => {
    const station = pcStation()
    const subscriber = makeSubscriber({ allowedCategories: ['console'] })
    expect(() => enable(subscriber.id, station.id)).toThrow(/Categoria da estação/)

    service.updateSubscriber({ id: subscriber.id, allowedCategories: ['pc'] })
    service.setSubscriberStatus(subscriber.id, 'paused')
    expect(() => enable(subscriber.id, station.id)).toThrow(/não está ativo/)

    service.setSubscriberStatus(subscriber.id, 'active')
    service.updateSubscriber({ id: subscriber.id, validUntil: nowValue - 1 })
    expect(() => enable(subscriber.id, station.id)).toThrow(/vencida/)
  })

  it('recusa assinante com sessão aberta e estação ocupada', () => {
    const station = pcStation()
    const otherStation = db!.createStation({ name: 'PC-Extra', category: 'pc' })
    const subscriber = makeSubscriber()
    const other = makeSubscriber({ name: 'Lucas' })

    const first = enable(subscriber.id, station.id)
    expect(() => enable(subscriber.id, otherStation.id)).toThrow(/já possui uma sessão aberta/)
    expect(() => enable(other.id, station.id)).toThrow(/Estação já está ocupada/)

    // Remover assinante habilitado é recusado.
    expect(() => service.deleteSubscriber(subscriber.id)).toThrow(SubscriberError)
    db!.finishSession(first.session.id, 'manual', nowValue)
    expect(service.deleteSubscriber(subscriber.id)).toEqual({ ok: true })
    expect(service.listSubscribers(nowValue)).toHaveLength(1)
  })

  it('reseta o saldo automaticamente na virada do dia local', () => {
    const subscriber = makeSubscriber({ dailyQuotaMs: 2 * HOUR })
    const station = pcStation()

    const first = enable(subscriber.id, station.id)
    nowValue += 30 * MINUTE
    db!.finishSession(first.session.id, 'manual', nowValue)
    const day1 = getLocalDateKey(nowValue)
    expect(usageOf(subscriber.id).today.usedMs).toBe(30 * MINUTE)

    nowValue = new Date(2026, 0, 16, 14, 0, 0, 0).getTime()
    const afterRollover = usageOf(subscriber.id)
    expect(afterRollover.today.dateKey).not.toBe(day1)
    expect(afterRollover.today.usedMs).toBe(0)
    expect(afterRollover.remainingMs).toBe(2 * HOUR)

    const second = enable(subscriber.id, station.id)
    expect(second.session.initialDurationMs).toBe(2 * HOUR)
  })

  it('rollover 00:00 contabiliza o tempo da sessão livre no dia anterior', () => {
    nowValue = new Date(2026, 0, 15, 23, 0, 0, 0).getTime()
    const subscriber = makeSubscriber({ dailyQuotaMs: null })
    const station = pcStation()
    const result = enable(subscriber.id, station.id)
    const day1 = getLocalDateKey(nowValue)

    nowValue = new Date(2026, 0, 16, 0, 0, 5, 0).getTime()
    db!.finishSession(result.session.id, 'day_rollover', nowValue)

    const usage = db!.getSubscriberDailyUsage(subscriber.id, day1)
    expect(usage).not.toBeNull()
    expect(usage!.usedMs).toBe(nowValue - result.session.startedAt)
    expect(usage!.activeSessionId).toBeNull()
    expect(usage!.enabledAt).toBeNull()
  })

  it('finishSession pelo PlaceDomainService acumula o uso diário', () => {
    const timer = new TimerEngine({
      db: db!,
      bookings,
      now: clock,
      tickIntervalMs: 60 * MINUTE,
      onSessionsTick: () => {},
      onAlertsChange: () => {}
    })
    const domain = new PlaceDomainService({
      db: db!,
      timer,
      bookings,
      subscribers: service,
      now: clock
    })
    const subscriber = makeSubscriber({ dailyQuotaMs: 2 * HOUR })
    const station = pcStation()

    const enabled = domain.enableSubscriberDailyTime({
      subscriberId: subscriber.id,
      stationId: station.id
    })
    nowValue += 30 * MINUTE
    domain.finishSession(enabled.session.id)

    expect(usageOf(subscriber.id).today.usedMs).toBe(30 * MINUTE)
    expect(usageOf(subscriber.id).remainingMs).toBe(90 * MINUTE)
  })
})
