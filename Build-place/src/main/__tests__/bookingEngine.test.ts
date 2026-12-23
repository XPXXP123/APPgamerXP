// Testes do motor de agendamentos: Exemplos A–D da Seção 4.5, travas de 1h,
// ciclo de vida (late/expired), check-in atômico e transições de estado.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CreateBookingInput } from '../../shared/place'
import type { ClientSession, SessionStatus, Station } from '../../shared/types'
import { BookingEngine, BookingError, DEFAULT_ALLOCATION_HORIZON_MS } from '../bookingEngine'
import { GamerXpDatabase, type BookingRecord } from '../db'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const BASE = 1_760_000_000_000

// Relógio congelado: t(6) = "16:00", t(6, 30) = "16:30", etc.
function t(hours: number, minutes = 0): number {
  return BASE + hours * HOUR + minutes * MINUTE
}

let tmpDir: string
let db: GamerXpDatabase | null
let engine: BookingEngine | null
let nowValue: number

function clock(): number {
  return nowValue
}

async function openDb(): Promise<GamerXpDatabase> {
  db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
  engine = new BookingEngine({ db, now: clock })
  return db
}

function stationByName(name: string): Station {
  const station = db!.listStations().find((item) => item.name === name)
  if (!station) throw new Error(`Estação não encontrada no teste: ${name}`)
  return station
}

function addPcs(count: number): Station[] {
  const existing = db!.listStations().filter((station) => station.category === 'pc').length
  const created: Station[] = []
  for (let i = 0; i < count; i++) {
    created.push(
      db!.createStation({ name: `PC-${String(existing + i + 1).padStart(2, '0')}`, category: 'pc' })
    )
  }
  return created
}

function startSession(input: {
  stationId: string
  from: number
  to: number
  status?: SessionStatus
  customerName?: string
}): ClientSession {
  const session = db!.createSession({
    customerName: input.customerName ?? 'Cliente',
    stationId: input.stationId,
    durationMs: input.to - input.from,
    startedAt: input.from
  })
  return db!.updateSession({
    ...session,
    expectedEndAt: input.to,
    status: input.status ?? 'active'
  })
}

function bookSpecific(
  stationIds: string[],
  from: number,
  to: number,
  customerName = 'Cliente Reserva'
): BookingRecord {
  return engine!.createBooking({
    customerName,
    startsAt: from,
    endsAt: to,
    mode: 'specific_stations',
    stationIds
  })
}

function bookPool(
  category: CreateBookingInput['category'],
  quantity: number,
  from: number,
  to: number,
  customerName = 'Cliente Reserva'
): BookingRecord {
  return engine!.createBooking({
    customerName,
    startsAt: from,
    endsAt: to,
    mode: 'category_pool',
    category,
    quantity
  })
}

function catchBookingError(fn: () => unknown): BookingError {
  try {
    fn()
  } catch (error) {
    if (error instanceof BookingError) return error
    throw error
  }
  throw new Error('Esperava BookingError, mas nada foi lançado')
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-booking-'))
  db = null
  engine = null
  nowValue = t(0)
})

afterEach(() => {
  if (db) {
    db.close()
    db = null
  }
  engine = null
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('BookingEngine — disponibilidade (Exemplos da Seção 4.5)', () => {
  it('Exemplo A: category_pool de PCs com bloqueio proporcional', async () => {
    await openDb()
    addPcs(4) // 6 do seed + 4 = 10 PCs
    const pcs = db!.listStations().filter((station) => station.category === 'pc')
    expect(pcs).toHaveLength(10)

    // 5 PCs em sessões ativas 16:00–18:00.
    for (const station of pcs.slice(0, 5)) {
      startSession({ stationId: station.id, from: t(6), to: t(8) })
    }
    nowValue = t(6)
    // Reserva das 17:00–18:00 para 4 PCs.
    bookPool('pc', 4, t(7), t(8))

    // 3 PCs por 2h: bloqueado (no trecho 17–18 só resta 1).
    const threePcs = { mode: 'category_pool' as const, category: 'pc' as const, needed: 3, from: t(6) }
    expect(engine!.getMaxAllocatableMs(threePcs)).toBe(HOUR)
    expect(engine!.canAllocateNow({ ...threePcs, requestedMs: 2 * HOUR })).toMatchObject({
      allowed: false,
      maxAllocatableMs: HOUR,
      reason: 'insufficient_capacity'
    })

    // 3 PCs por 1h: aceito.
    expect(engine!.canAllocateNow({ ...threePcs, requestedMs: HOUR }).allowed).toBe(true)

    // 1 PC por 2h: aceito (ainda sobra 1 para a reserva).
    expect(
      engine!.canAllocateNow({
        mode: 'category_pool',
        category: 'pc',
        needed: 1,
        from: t(6),
        requestedMs: 2 * HOUR
      }).allowed
    ).toBe(true)

    // 2 PCs às 17:30: bloqueado (2 > 1 livre).
    expect(
      engine!.canAllocateNow({ mode: 'category_pool', category: 'pc', needed: 2, from: t(7, 30) })
    ).toMatchObject({ allowed: false, maxAllocatableMs: 0, reason: 'insufficient_capacity' })

    // Estado do pool às 16:00 e janelas.
    const availability = engine!.computeAvailability({
      mode: 'category_pool',
      category: 'pc',
      from: t(6),
      to: t(9),
      needed: 1
    })
    expect(availability.pool).toMatchObject({
      category: 'pc',
      total: 10,
      busy: 5,
      reserved: 0,
      free: 5
    })
    expect(availability.windows.find((window) => window.startsAt === t(7))?.freeCount).toBe(1)
    expect(availability.windows.find((window) => window.startsAt === t(8))?.freeCount).toBe(10)
  })

  it('Exemplo B: console único reservado 20:00–21:00 bloqueia mesmo vazio', async () => {
    await openDb()
    const console2 = stationByName('Console-02')
    nowValue = t(9, 30) // 19:30
    bookSpecific([console2.id], t(10), t(11)) // 20:00–21:00

    const check = engine!.canAllocateNow({
      mode: 'specific_stations',
      stationIds: [console2.id],
      from: t(9, 30)
    })
    expect(check.allowed).toBe(false)
    expect(check.maxAllocatableMs).toBe(30 * MINUTE)
    expect(check.reason).toBe('min_session_not_met')
    expect(engine!.getStationAvailability(console2.id, t(9, 30)).maxAllocatableMs).toBe(
      30 * MINUTE
    )
  })

  it('Exemplo B (variante): reserva 20:30–21:30 permite exatamente 1h', async () => {
    await openDb()
    const console2 = stationByName('Console-02')
    nowValue = t(9, 30)
    bookSpecific([console2.id], t(10, 30), t(11, 30))

    const query = {
      mode: 'specific_stations' as const,
      stationIds: [console2.id],
      from: t(9, 30)
    }
    expect(engine!.getMaxAllocatableMs(query)).toBe(HOUR)
    expect(engine!.canAllocateNow({ ...query, requestedMs: HOUR }).allowed).toBe(true)
    expect(engine!.canAllocateNow({ ...query, requestedMs: 2 * HOUR }).allowed).toBe(false)
  })

  it('Exemplo C: múltiplos aparelhos específicos usam o mínimo entre estações', async () => {
    await openDb()
    const pc3 = stationByName('PC-03')
    const vr1 = stationByName('VR-01')
    nowValue = t(7, 20) // 17:20
    bookSpecific([pc3.id, vr1.id], t(8), t(9)) // 18:00–19:00

    expect(engine!.getStationAvailability(pc3.id, t(7, 20)).maxAllocatableMs).toBe(40 * MINUTE)
    expect(engine!.getStationAvailability(vr1.id, t(7, 20)).maxAllocatableMs).toBe(40 * MINUTE)
    expect(
      engine!.getMaxAllocatableMs({
        mode: 'specific_stations',
        stationIds: [pc3.id],
        from: t(7, 20)
      })
    ).toBe(40 * MINUTE)
    expect(
      engine!.getMaxAllocatableMs({
        mode: 'specific_stations',
        stationIds: [pc3.id, vr1.id],
        from: t(7, 20)
      })
    ).toBe(40 * MINUTE)
    expect(
      engine!.canAllocateNow({
        mode: 'specific_stations',
        stationIds: [pc3.id, vr1.id],
        from: t(7, 20)
      }).allowed
    ).toBe(false)
  })

  it('Exemplo D: reservas encostadas delimitam a janela livre', async () => {
    await openDb()
    const vr1 = stationByName('VR-01')
    nowValue = t(5)
    bookSpecific([vr1.id], t(6), t(7)) // 16:00–17:00
    bookSpecific([vr1.id], t(8), t(9)) // 18:00–19:00

    // 16:30: dentro da primeira reserva.
    nowValue = t(6, 30)
    expect(
      engine!.canAllocateNow({ mode: 'specific_stations', stationIds: [vr1.id], from: t(6, 30) })
        .allowed
    ).toBe(false)

    // 17:00: janela livre contínua 17:00–18:00 = 1h.
    nowValue = t(7)
    const query = { mode: 'specific_stations' as const, stationIds: [vr1.id], from: t(7) }
    expect(engine!.getMaxAllocatableMs(query)).toBe(HOUR)
    expect(engine!.canAllocateNow({ ...query, requestedMs: HOUR }).allowed).toBe(true)
    expect(engine!.canAllocateNow({ ...query, requestedMs: HOUR + 30 * MINUTE }).allowed).toBe(false)
  })

  it('margem de 1h: reserva em 1h permite, em 59 min bloqueia', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    bookSpecific([pc1.id], t(6), t(7))

    const query = { mode: 'specific_stations' as const, stationIds: [pc1.id] }
    expect(engine!.getMaxAllocatableMs({ ...query, from: t(5) })).toBe(HOUR)
    expect(engine!.canAllocateNow({ ...query, from: t(5) }).allowed).toBe(true)
    expect(engine!.getMaxAllocatableMs({ ...query, from: t(5, 1) })).toBe(59 * MINUTE)
    expect(engine!.canAllocateNow({ ...query, from: t(5, 1) }).reason).toBe('min_session_not_met')
  })

  it('availability retorna pool ou stations conforme o modo', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(0)

    const specific = engine!.computeAvailability({
      mode: 'specific_stations',
      stationIds: [pc1.id],
      from: t(1),
      to: t(3)
    })
    expect(specific.pool).toBeNull()
    expect(specific.stations).toHaveLength(1)
    expect(specific.stations?.[0].stationId).toBe(pc1.id)
    expect(specific.blocked).toBe(false)
    expect(specific.blockReason).toBeNull()

    const pool = engine!.computeAvailability({
      mode: 'category_pool',
      category: 'pc',
      from: t(1),
      to: t(3),
      needed: 2
    })
    expect(pool.stations).toBeNull()
    expect(pool.pool?.total).toBe(6)
    expect(pool.windows.length).toBeGreaterThan(0)
  })
})

describe('BookingEngine — validação de criação', () => {
  it('rejeita duração menor que 1h e aceita exatamente 1h', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(0)

    expect(catchBookingError(() => bookSpecific([pc1.id], t(1), t(1) + HOUR - 1)).code).toBe(
      'rule_violation'
    )
    expect(bookSpecific([pc1.id], t(1), t(2)).status).toBe('scheduled')
  })

  it('valida payload de criação', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')

    expect(
      catchBookingError(() =>
        engine!.createBooking({
          customerName: '   ',
          startsAt: t(1),
          endsAt: t(2),
          mode: 'specific_stations',
          stationIds: [pc1.id]
        })
      ).code
    ).toBe('invalid_payload')
    expect(catchBookingError(() => bookSpecific([], t(1), t(2))).code).toBe('invalid_payload')
    expect(catchBookingError(() => bookSpecific([pc1.id], t(2), t(1))).code).toBe(
      'invalid_payload'
    )
    expect(catchBookingError(() => bookPool('pc', 0, t(1), t(2))).code).toBe('invalid_payload')
    expect(
      catchBookingError(() =>
        engine!.createBooking({
          customerName: 'Sem categoria',
          startsAt: t(1),
          endsAt: t(2),
          mode: 'category_pool',
          quantity: 1
        })
      ).code
    ).toBe('invalid_payload')
  })

  it('rejeita estação inexistente ou inativa', async () => {
    await openDb()
    expect(catchBookingError(() => bookSpecific(['estacao-inexistente'], t(1), t(2))).code).toBe(
      'rule_violation'
    )

    const pc1 = stationByName('PC-01')
    db!.updateStation({ id: pc1.id, active: false })
    expect(catchBookingError(() => bookSpecific([pc1.id], t(1), t(2))).code).toBe('rule_violation')
  })

  it('specific_stations: rejeita sobreposição e permite reservas adjacentes', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(0)
    bookSpecific([pc1.id], t(1), t(2))

    expect(catchBookingError(() => bookSpecific([pc1.id], t(1, 30), t(2, 30))).code).toBe(
      'conflict'
    )
    expect(() => bookSpecific([pc1.id], t(2), t(3))).not.toThrow()
  })

  it('specific_stations: rejeita reserva sobre sessão em andamento', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(0)
    startSession({ stationId: pc1.id, from: t(1), to: t(3) })

    expect(catchBookingError(() => bookSpecific([pc1.id], t(2), t(4))).code).toBe('conflict')
    // Encostada no fim da sessão é permitida.
    expect(() => bookSpecific([pc1.id], t(3), t(4))).not.toThrow()
  })

  it('category_pool: rejeita quando a quantidade reservada deixaria de ser suprível', async () => {
    await openDb()
    addPcs(4) // 10 PCs
    const pcs = db!.listStations().filter((station) => station.category === 'pc')
    for (const station of pcs.slice(0, 5)) {
      startSession({ stationId: station.id, from: t(6), to: t(8) })
    }
    nowValue = t(6)
    bookPool('pc', 5, t(7), t(8))

    expect(catchBookingError(() => bookPool('pc', 1, t(7), t(8))).code).toBe('conflict')
    // Fora da janela ocupada ainda há capacidade.
    expect(() => bookPool('pc', 5, t(8), t(9))).not.toThrow()
  })

  it('category_pool: rejeita quantidade acima do total da categoria', async () => {
    await openDb()
    // kart_kard tem 1 estação no seed.
    expect(catchBookingError(() => bookPool('kart_kard', 2, t(1), t(2))).code).toBe('conflict')
  })

  it('validate() não grava e informa disponibilidade', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')

    const result = engine!.validate({
      customerName: 'Ana',
      startsAt: t(1),
      endsAt: t(2),
      mode: 'specific_stations',
      stationIds: [pc1.id]
    })
    expect(result.ok).toBe(true)
    expect(result.error).toBeNull()
    expect(result.availability?.mode).toBe('specific_stations')
    expect(result.availability?.stations?.[0].stationId).toBe(pc1.id)
    expect(db!.listBookings()).toHaveLength(0)

    const invalid = engine!.validate({
      customerName: 'Ana',
      startsAt: t(1),
      endsAt: t(1) + 1000,
      mode: 'specific_stations',
      stationIds: [pc1.id]
    })
    expect(invalid.ok).toBe(false)
    expect(invalid.error?.code).toBe('rule_violation')
  })
})

describe('BookingEngine — ciclo de vida e alertas', () => {
  it('15 min depois do início vira late_unacked sem liberar a estação', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(8))

    nowValue = t(6, 14)
    expect(engine!.evaluateBookings().late).toHaveLength(0)
    expect(db!.getBookingById(booking.id)?.status).toBe('scheduled')

    nowValue = t(6, 15)
    const result = engine!.evaluateBookings()
    expect(result.late.map((item) => item.id)).toEqual([booking.id])
    const late = db!.getBookingById(booking.id)!
    expect(late.status).toBe('late_unacked')
    expect(late.lateAlertSentAt).toBe(t(6, 15))

    // NÃO libera capacidade: a estação continua bloqueada.
    expect(
      engine!.getMaxAllocatableMs({
        mode: 'specific_stations',
        stationIds: [pc1.id],
        from: t(6, 15)
      })
    ).toBe(0)
    expect(engine!.getStationAvailability(pc1.id, t(6, 15)).reservedNow).toBe(true)

    // Alerta persistente com tempo desde o disparo.
    expect(engine!.listAlerts(t(6, 30))).toEqual([
      expect.objectContaining({
        bookingId: booking.id,
        status: 'late_unacked',
        lateSinceMs: 15 * MINUTE
      })
    ])

    // Idempotente.
    nowValue = t(6, 45)
    expect(engine!.evaluateBookings().late).toHaveLength(0)
    expect(db!.getBookingById(booking.id)?.status).toBe('late_unacked')
  })

  it('após endsAt sem decisão vira expired_unacked e continua bloqueada', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(8))

    nowValue = t(8)
    const result = engine!.evaluateBookings()
    expect(result.expired.map((item) => item.id)).toEqual([booking.id])
    expect(db!.getBookingById(booking.id)?.status).toBe('expired_unacked')
    expect(
      engine!.getMaxAllocatableMs({
        mode: 'specific_stations',
        stationIds: [pc1.id],
        from: t(8)
      })
    ).toBe(0)

    const alerts = engine!.listAlerts(t(8, 10))
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      bookingId: booking.id,
      status: 'expired_unacked',
      lateSinceMs: 10 * MINUTE
    })

    // Decisão manual libera a estação.
    engine!.markNoShow(booking.id, 'não compareceu')
    expect(db!.getBookingById(booking.id)?.status).toBe('no_show')
    expect(
      engine!.getMaxAllocatableMs({
        mode: 'specific_stations',
        stationIds: [pc1.id],
        from: t(8)
      })
    ).toBe(DEFAULT_ALLOCATION_HORIZON_MS)
  })

  it('cancelamento libera a estação e valida transições', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(8))

    expect(
      engine!.getMaxAllocatableMs({ mode: 'specific_stations', stationIds: [pc1.id], from: t(6) })
    ).toBe(0)

    const canceled = engine!.cancelBooking(booking.id, 'cliente desistiu')
    expect(canceled.status).toBe('canceled')
    expect(canceled.cancelledReason).toBe('cliente desistiu')
    expect(
      engine!.getMaxAllocatableMs({ mode: 'specific_stations', stationIds: [pc1.id], from: t(6) })
    ).toBe(DEFAULT_ALLOCATION_HORIZON_MS)

    expect(catchBookingError(() => engine!.cancelBooking(booking.id)).code).toBe('conflict')
    expect(catchBookingError(() => engine!.markNoShow(booking.id)).code).toBe('conflict')
  })

  it('no-show vale para atrasada/expirada e libera capacidade', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    const pc2 = stationByName('PC-02')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(8))
    nowValue = t(6, 15)
    engine!.evaluateBookings()

    const noShow = engine!.markNoShow(booking.id, 'não veio')
    expect(noShow.status).toBe('no_show')
    expect(
      engine!.getMaxAllocatableMs({
        mode: 'specific_stations',
        stationIds: [pc1.id],
        from: t(6, 15)
      })
    ).toBe(DEFAULT_ALLOCATION_HORIZON_MS)

    // Reserva ainda agendada não pode virar no-show.
    const scheduled = bookSpecific([pc2.id], t(7), t(9))
    expect(catchBookingError(() => engine!.markNoShow(scheduled.id)).code).toBe('conflict')
  })

  it('getStationAvailability informa busy, reservedNow e nextFreeAt', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    const pc2 = stationByName('PC-02')
    nowValue = t(5)
    bookSpecific([pc1.id], t(6), t(8))
    startSession({ stationId: pc2.id, from: t(6), to: t(8) })

    nowValue = t(6, 30)
    const reserved = engine!.getStationAvailability(pc1.id, t(6, 30))
    expect(reserved.busy).toBe(false)
    expect(reserved.reservedNow).toBe(true)
    expect(reserved.nextFreeAt).toBe(t(8))
    expect(reserved.maxAllocatableMs).toBe(0)

    const busy = engine!.getStationAvailability(pc2.id, t(6, 30))
    expect(busy.busy).toBe(true)
    expect(busy.reservedNow).toBe(false)
    expect(busy.nextFreeAt).toBe(t(8))
  })
})

describe('BookingEngine — check-in atômico', () => {
  it('check-in específico cria sessão, vínculo e ativa a reserva', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(8))

    nowValue = t(6, 5)
    const result = engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })
    expect(result.booking.status).toBe('active')
    expect(result.sessions).toHaveLength(1)

    const session = result.sessions[0]
    expect(session.stationId).toBe(pc1.id)
    expect(session.startedAt).toBe(t(6, 5))
    expect(session.initialDurationMs).toBe(t(8) - t(6, 5))
    expect(session.expectedEndAt).toBe(t(8))

    const links = db!.listBookingSessions(booking.id)
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ sessionId: session.id, stationId: pc1.id, releasedAt: null })
  })

  it('check-in de reserva específica com múltiplas estações agrupa as sessões', async () => {
    await openDb()
    const pc3 = stationByName('PC-03')
    const vr1 = stationByName('VR-01')
    nowValue = t(5)
    const booking = bookSpecific([pc3.id, vr1.id], t(6), t(8))

    nowValue = t(6)
    const result = engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })
    expect(result.sessions).toHaveLength(2)
    expect(result.sessions[0].groupId).toBeTruthy()
    expect(result.sessions[0].groupId).toBe(result.sessions[1].groupId)
    expect(db!.listBookingSessions(booking.id)).toHaveLength(2)
  })

  it('check-in de pool escolhe a quantidade de estações livres', async () => {
    await openDb()
    addPcs(4)
    nowValue = t(5)
    const booking = bookPool('pc', 2, t(6), t(8))

    nowValue = t(6)
    const result = engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })
    expect(result.sessions).toHaveLength(2)
    expect(new Set(result.sessions.map((session) => session.stationId)).size).toBe(2)
    expect(result.sessions[0].groupId).toBeTruthy()
    expect(result.sessions[0].groupId).toBe(result.sessions[1].groupId)
  })

  it('check-in de pool respeita estações informadas válidas', async () => {
    await openDb()
    addPcs(4)
    const chosen = db!
      .listStations()
      .filter((station) => station.category === 'pc')
      .slice(0, 2)
      .map((station) => station.id)
    nowValue = t(5)
    const booking = bookPool('pc', 2, t(6), t(8))

    nowValue = t(6)
    const result = engine!.checkInBooking({ bookingId: booking.id, stationIds: chosen })
    expect(result.sessions.map((session) => session.stationId)).toEqual(chosen)
  })

  it('check-in de pool rejeita quantidade de estações diferente da reserva', async () => {
    await openDb()
    nowValue = t(5)
    const booking = bookPool('pc', 2, t(6), t(8))
    const pc1 = stationByName('PC-01')

    nowValue = t(6)
    expect(
      catchBookingError(() =>
        engine!.checkInBooking({ bookingId: booking.id, stationIds: [pc1.id] })
      ).code
    ).toBe('invalid_payload')
  })

  it('falha e faz rollback quando a estação está ocupada', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(8))
    startSession({ stationId: pc1.id, from: t(5, 30), to: t(7) })

    nowValue = t(6)
    const sessionsBefore = db!.listSessions(false).length
    const error = catchBookingError(() =>
      engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })
    )
    expect(error.code).toBe('conflict')
    expect(db!.listSessions(false)).toHaveLength(sessionsBefore)
    expect(db!.listBookingSessions(booking.id)).toHaveLength(0)
    expect(db!.getBookingById(booking.id)?.status).toBe('scheduled')
  })

  it('falha e faz rollback quando o pool não tem estações suficientes', async () => {
    await openDb()
    addPcs(4)
    nowValue = t(5)
    const booking = bookPool('pc', 2, t(6), t(8))
    const pcs = db!.listStations().filter((station) => station.category === 'pc')
    for (const station of pcs.slice(0, 9)) {
      startSession({ stationId: station.id, from: t(5, 30), to: t(7) })
    }

    nowValue = t(6)
    const error = catchBookingError(() =>
      engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })
    )
    expect(error.code).toBe('conflict')
    expect(db!.listSessions(false)).toHaveLength(9)
    expect(db!.listBookingSessions(booking.id)).toHaveLength(0)
    expect(db!.getBookingById(booking.id)?.status).toBe('scheduled')
  })

  it('permite check-in de reserva atrasada (late_unacked)', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(8))
    nowValue = t(6, 20)
    engine!.evaluateBookings()
    expect(db!.getBookingById(booking.id)?.status).toBe('late_unacked')

    const result = engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })
    expect(result.booking.status).toBe('active')
    expect(result.sessions[0].initialDurationMs).toBe(t(8) - t(6, 20))
  })

  it('rejeita check-in de reserva cancelada ou já ativa', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    const pc2 = stationByName('PC-02')
    nowValue = t(5)

    const canceled = bookSpecific([pc1.id], t(6), t(8))
    engine!.cancelBooking(canceled.id)
    nowValue = t(6)
    expect(
      catchBookingError(() =>
        engine!.checkInBooking({ bookingId: canceled.id, stationIds: [] })
      ).code
    ).toBe('conflict')

    const active = bookSpecific([pc2.id], t(6), t(8))
    engine!.checkInBooking({ bookingId: active.id, stationIds: [] })
    expect(
      catchBookingError(() =>
        engine!.checkInBooking({ bookingId: active.id, stationIds: [] })
      ).code
    ).toBe('conflict')
  })

  it('check-in tardio exige overrideDurationMs quando a reserva já terminou', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(5)
    const booking = bookSpecific([pc1.id], t(6), t(7))

    nowValue = t(7, 30)
    expect(
      catchBookingError(() =>
        engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })
      ).code
    ).toBe('rule_violation')

    const result = engine!.checkInBooking({
      bookingId: booking.id,
      stationIds: [],
      overrideDurationMs: 30 * MINUTE
    })
    expect(result.sessions[0].initialDurationMs).toBe(30 * MINUTE)
    expect(result.sessions[0].expectedEndAt).toBe(t(8))
  })
})

describe('BookingEngine — contagem de capacidade', () => {
  it('reserva ativa não conta em dobro no pool', async () => {
    await openDb()
    addPcs(4)
    nowValue = t(5)
    const booking = bookPool('pc', 4, t(6), t(8))
    nowValue = t(6)
    engine!.checkInBooking({ bookingId: booking.id, stationIds: [] })

    const availability = engine!.computeAvailability({
      mode: 'category_pool',
      category: 'pc',
      from: t(6, 10),
      to: t(7),
      needed: 1
    })
    expect(availability.pool).toMatchObject({ busy: 4, reserved: 0, free: 6 })
  })

  it('list filtra reservas por janela', async () => {
    await openDb()
    const pc1 = stationByName('PC-01')
    nowValue = t(0)
    const first = bookSpecific([pc1.id], t(1), t(2))
    const second = bookSpecific([pc1.id], t(5), t(6))

    expect(engine!.list(t(0), t(3)).map((booking) => booking.id)).toEqual([first.id])
    expect(engine!.list(t(3), t(7)).map((booking) => booking.id)).toEqual([second.id])
    expect(engine!.list()).toHaveLength(2)
  })
})

describe('BookingEngine — specific_stations x category_pool', () => {
  it('pool de 10 em 10 PCs bloqueia estação específica durante a janela', async () => {
    await openDb()
    addPcs(4) // 6 do seed + 4 = 10 PCs
    const pc1 = stationByName('PC-01')
    nowValue = t(7) // 17:00
    bookPool('pc', 10, t(8), t(10)) // 18:00–20:00

    const check = engine!.canAllocateNow({
      mode: 'specific_stations',
      stationIds: [pc1.id],
      from: t(7),
      requestedMs: 3 * HOUR
    })
    expect(check.allowed).toBe(false)
    expect(check.maxAllocatableMs).toBe(HOUR)
    expect(check.nextReservationAt).toBe(t(8))
  })

  it('pool de 9 em 10 PCs: 1ª estação específica permitida, 2ª bloqueada', async () => {
    await openDb()
    addPcs(4)
    const pc1 = stationByName('PC-01')
    const pc2 = stationByName('PC-02')
    nowValue = t(7)
    bookPool('pc', 9, t(8), t(10))

    // Antes de ocupar nada, ainda sobra 1 unidade no pool.
    expect(
      engine!.canAllocateNow({
        mode: 'specific_stations',
        stationIds: [pc1.id],
        from: t(7),
        requestedMs: 2 * HOUR
      }).allowed
    ).toBe(true)

    // 1ª sessão Ilimitado ocupa PC-01 atravessando a janela do pool.
    startSession({ stationId: pc1.id, from: t(7), to: t(12) })

    const second = engine!.canAllocateNow({
      mode: 'specific_stations',
      stationIds: [pc2.id],
      from: t(7),
      requestedMs: 2 * HOUR
    })
    expect(second.allowed).toBe(false)
    expect(second.maxAllocatableMs).toBe(HOUR)
    expect(second.nextReservationAt).toBe(t(8))
  })

  it('pool de 5 em 10 PCs ainda libera estações específicas', async () => {
    await openDb()
    addPcs(4)
    const pc1 = stationByName('PC-01')
    nowValue = t(7)
    bookPool('pc', 5, t(8), t(10))

    expect(
      engine!.canAllocateNow({
        mode: 'specific_stations',
        stationIds: [pc1.id],
        from: t(7),
        requestedMs: 2 * HOUR
      }).allowed
    ).toBe(true)
  })

  it('rejeita reserva specific_stations que estouraria o category_pool', async () => {
    await openDb()
    addPcs(4)
    const pc1 = stationByName('PC-01')
    nowValue = t(7)
    bookPool('pc', 10, t(8), t(10))

    expect(catchBookingError(() => bookSpecific([pc1.id], t(8), t(9))).code).toBe('conflict')
  })
})
