// Motor de agendamentos do GamerXP: capacidade via sweep-line, travas de 1h,
// ciclo de vida (late/expired) e check-in atômico.
// Módulo puro de domínio/banco: NUNCA importa electron (roda no Node/Vitest).
import { randomUUID } from 'node:crypto'
import {
  BOOKING_LATE_ALERT_MS,
  MIN_BOOKING_SESSION_MS,
  type AvailabilityQuery,
  type AvailabilityWindow,
  type BookingAlertItem,
  type BookingAllocationMode,
  type BookingStatus,
  type CheckInBookingInput,
  type CreateBookingInput,
  type PlaceAvailability,
  type StationAvailability
} from '../shared/place'
import type { ClientSession, SessionStatus, Station, StationCategory } from '../shared/types'
import type { BookingRecord, GamerXpDatabase } from './db'

// ---------------------------------------------------------------------------
// Erros tipados (mapeados para ApiErrorCode em F7.4)
// ---------------------------------------------------------------------------

export type BookingErrorCode = 'invalid_payload' | 'not_found' | 'conflict' | 'rule_violation'

export class BookingError extends Error {
  readonly code: BookingErrorCode
  readonly details: Record<string, unknown> | undefined

  constructor(code: BookingErrorCode, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'BookingError'
    this.code = code
    this.details = details
  }
}

// ---------------------------------------------------------------------------
// Contratos públicos do motor
// ---------------------------------------------------------------------------

export interface BookingEngineOptions {
  db: GamerXpDatabase
  now?: () => number
}

// Consulta de alocação avulsa (regra dos 1h): usada por TimeTab/SessionCard.
export interface AllocationQuery {
  mode: BookingAllocationMode
  category?: StationCategory
  stationIds?: string[]
  needed?: number
  from: number
  to?: number
  requestedMs?: number
}

export interface AllocationCheck {
  allowed: boolean
  maxAllocatableMs: number
  reason: PlaceAvailability['blockReason']
  nextReservationAt: number | null
  needed: number
}

export interface BookingValidationResult {
  ok: boolean
  error: { code: BookingErrorCode; message: string; details?: Record<string, unknown> } | null
  availability: PlaceAvailability | null
}

export interface BookingCheckInResult {
  booking: BookingRecord
  sessions: ClientSession[]
}

export interface BookingEvaluation {
  late: BookingRecord[]
  expired: BookingRecord[]
}

// Horizonte padrão quando o chamador não informa `to` (1 dia).
export const DEFAULT_ALLOCATION_HORIZON_MS = 24 * 60 * 60 * 1000

// Reservas que ainda seguram capacidade. `expired_unacked` continua bloqueada
// (Seção 4.8: nunca liberar automaticamente). `canceled`/`no_show`/`completed`
// liberam o recurso.
const HOLDING_STATUSES: BookingStatus[] = [
  'scheduled',
  'late_unacked',
  'expired_unacked',
  'active'
]

// Sessões que ocupam estação/capacidade (Seção 4.4).
const OCCUPYING_SESSION_STATUSES: SessionStatus[] = ['active', 'paused_incident']

const MIN_OVERRIDE_DURATION_MS = 60_000

// ---------------------------------------------------------------------------
// Tipos internos e helpers puros
// ---------------------------------------------------------------------------

interface Interval {
  start: number
  end: number
}

interface CapacityEvent {
  at: number
  delta: number
}

interface EngineContext {
  now: number
  stations: Station[]
  stationsById: Map<string, Station>
  sessions: ClientSession[]
  bookings: BookingRecord[]
}

interface WindowAnalysis {
  ms: number
  reason: PlaceAvailability['blockReason']
  nextReservationAt: number | null
}

function uniqueIds(ids: string[] | undefined): string[] {
  return [...new Set(ids ?? [])]
}

// União de intervalos semiabertos [start, end), já mesclando encostados.
function mergeIntervals(intervals: Interval[]): Interval[] {
  const valid = intervals
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Interval[] = []
  for (const interval of valid) {
    const last = merged[merged.length - 1]
    if (last && interval.start <= last.end) {
      if (interval.end > last.end) last.end = interval.end
    } else {
      merged.push({ ...interval })
    }
  }
  return merged
}

// Pedaços de `base` que não estão cobertos por `holes`.
function subtractIntervals(base: Interval, holes: Interval[]): Interval[] {
  const result: Interval[] = []
  let cursor = base.start
  for (const hole of mergeIntervals(holes)) {
    if (hole.end <= cursor) continue
    if (hole.start >= base.end) break
    if (hole.start > cursor) result.push({ start: cursor, end: Math.min(hole.start, base.end) })
    cursor = Math.max(cursor, hole.end)
    if (cursor >= base.end) break
  }
  if (cursor < base.end) result.push({ start: cursor, end: base.end })
  return result
}

function toEvents(intervals: Interval[], weight = 1): CapacityEvent[] {
  const events: CapacityEvent[] = []
  for (const interval of intervals) {
    events.push({ at: interval.start, delta: weight }, { at: interval.end, delta: -weight })
  }
  return events
}

// Varredura de eventos (Seção 4.4). Em empate de timestamp, -1 (fim) vem antes
// de +1 (início) para intervalos semiabertos adjacentes não contarem em dobro.
function sweep(
  events: CapacityEvent[],
  total: number,
  from: number,
  to: number
): AvailabilityWindow[] {
  const sorted = [...events].sort((a, b) => a.at - b.at || a.delta - b.delta)
  const windows: AvailabilityWindow[] = []
  let used = 0
  let cursor = from
  let i = 0

  // Consome eventos antes ou exatamente no início para saber o estado inicial.
  while (i < sorted.length && sorted[i].at <= from) {
    used += sorted[i].delta
    i++
  }

  for (; i < sorted.length; i++) {
    const event = sorted[i]
    if (event.at >= to) break
    if (event.at > cursor) {
      windows.push({ startsAt: cursor, endsAt: event.at, freeCount: Math.max(0, total - used) })
      cursor = event.at
    }
    used += event.delta
  }

  if (cursor < to) {
    windows.push({ startsAt: cursor, endsAt: to, freeCount: Math.max(0, total - used) })
  }
  return windows
}

// Capacidade usada no instante `at` (soma dos eventos já ocorridos).
function usedAt(events: CapacityEvent[], at: number): number {
  let used = 0
  for (const event of events) {
    if (event.at <= at) used += event.delta
  }
  return used
}

// Primeiro instante (a partir de `startIdx`) em que `needed` recursos cabem.
function nextWindowWithCapacity(
  windows: AvailabilityWindow[],
  needed: number,
  startIdx: number
): number | null {
  for (let i = startIdx; i < windows.length; i++) {
    if (windows[i].freeCount >= needed) return windows[i].startsAt
  }
  return null
}

// Regra central: tempo contínuo alocável a partir de `from` com `needed` recursos.
function analyzeWindows(
  windows: AvailabilityWindow[],
  needed: number,
  from: number
): WindowAnalysis {
  const startIdx = windows.findIndex((w) => w.startsAt <= from && w.endsAt > from)
  if (startIdx === -1) {
    return { ms: 0, reason: 'insufficient_capacity', nextReservationAt: null }
  }
  if (windows[startIdx].freeCount < needed) {
    return {
      ms: 0,
      reason: 'insufficient_capacity',
      nextReservationAt: nextWindowWithCapacity(windows, needed, startIdx)
    }
  }

  let end = windows[startIdx].endsAt
  let nextReservationAt: number | null = null
  for (let i = startIdx + 1; i < windows.length; i++) {
    const window = windows[i]
    if (window.startsAt !== end) break
    if (window.freeCount < needed) {
      nextReservationAt = window.startsAt
      break
    }
    end = window.endsAt
  }

  const ms = Math.max(0, end - from)
  return {
    ms,
    reason: ms < MIN_BOOKING_SESSION_MS ? 'min_session_not_met' : null,
    nextReservationAt
  }
}

// ---------------------------------------------------------------------------
// BookingEngine
// ---------------------------------------------------------------------------

export class BookingEngine {
  private readonly db: GamerXpDatabase
  private readonly now: () => number

  constructor(options: BookingEngineOptions) {
    this.db = options.db
    this.now = options.now ?? (() => Date.now())
  }

  // -------------------------------------------------------------------------
  // Disponibilidade / capacidade
  // -------------------------------------------------------------------------

  getStationAvailability(
    stationId: string,
    from: number,
    to = from + DEFAULT_ALLOCATION_HORIZON_MS
  ): StationAvailability {
    this.assertTimeRange(from, to)
    const context = this.context()
    const station = context.stationsById.get(stationId)
    if (!station) {
      throw new BookingError('not_found', `Estação não encontrada: ${stationId}`)
    }
    return this.buildStationAvailability(station, from, to, context)
  }

  computeAvailability(query: AvailabilityQuery): PlaceAvailability {
    const from = Number(query.from)
    const to = Number(query.to)
    this.assertTimeRange(from, to)
    const context = this.context()

    if (query.mode === 'specific_stations') {
      const stationIds = uniqueIds(query.stationIds)
      if (stationIds.length === 0) {
        throw new BookingError('invalid_payload', 'Informe ao menos uma estação')
      }
      const stations = stationIds.map((id) => this.buildStationAvailability(
        this.requireStation(id, context),
        from,
        to,
        context
      ))
      const windows = this.specificWindows(stationIds, from, to, context)
      const analysis = analyzeWindows(windows, 1, from)
      return {
        placeId: this.placeId(),
        generatedAt: context.now,
        from,
        to,
        mode: 'specific_stations',
        pool: null,
        stations,
        windows,
        maxAllocatableMs: analysis.ms,
        blocked: analysis.reason !== null,
        blockReason: analysis.reason
      }
    }

    const category = query.category
    if (!category) {
      throw new BookingError('invalid_payload', 'Informe a categoria da reserva')
    }
    const needed = this.normalizeNeeded(query.needed)
    const poolStations = this.categoryStations(category, context)
    const events = this.poolEvents(category, poolStations, context)
    const windows = sweep(events, poolStations.length, from, to)
    const analysis = analyzeWindows(windows, needed, from)

    const used = usedAt(events, from)
    const busy = this.countBusyStations(poolStations, from, context)
    return {
      placeId: this.placeId(),
      generatedAt: context.now,
      from,
      to,
      mode: 'category_pool',
      pool: {
        category,
        total: poolStations.length,
        busy,
        reserved: Math.max(0, used - busy),
        free: Math.max(0, poolStations.length - used)
      },
      stations: null,
      windows,
      maxAllocatableMs: analysis.ms,
      blocked: analysis.reason !== null,
      blockReason: analysis.reason
    }
  }

  // Alias usado pelo PlaceDomainService (Seção 3.2).
  availability(query: AvailabilityQuery): PlaceAvailability {
    return this.computeAvailability(query)
  }

  getMaxAllocatableMs(query: AllocationQuery): number {
    return this.analyzeAllocation(query).ms
  }

  canAllocateNow(query: AllocationQuery): AllocationCheck {
    const analysis = this.analyzeAllocation(query)
    let reason = analysis.reason
    if (
      reason === null &&
      query.requestedMs !== undefined &&
      query.requestedMs > analysis.ms
    ) {
      reason = 'insufficient_capacity'
    }
    return {
      allowed: reason === null,
      maxAllocatableMs: analysis.ms,
      reason,
      nextReservationAt: analysis.nextReservationAt,
      needed: analysis.needed
    }
  }

  // -------------------------------------------------------------------------
  // Reservas (CRUD + validação)
  // -------------------------------------------------------------------------

  list(from?: number, to?: number): BookingRecord[] {
    return this.db.listBookings({
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {})
    })
  }

  get(id: string): BookingRecord | null {
    return this.db.getBookingById(id)
  }

  // Validação em tempo real (BookingsTab): nunca grava.
  validate(input: CreateBookingInput): BookingValidationResult {
    try {
      const normalized = this.normalizeCreateInput(input)
      this.assertNoConflict(normalized)
      return { ok: true, error: null, availability: this.availabilityForCreate(normalized) }
    } catch (error) {
      if (error instanceof BookingError) {
        return {
          ok: false,
          error: { code: error.code, message: error.message, details: error.details },
          availability: null
        }
      }
      throw error
    }
  }

  createBooking(input: CreateBookingInput): BookingRecord {
    const normalized = this.normalizeCreateInput(input)
    // Validação + persistência na mesma transação (sem corrida entre checar e gravar).
    return this.db.transaction(() => {
      this.assertNoConflict(normalized)
      return this.db.createBooking(normalized)
    })
  }

  // Check-in atômico (Seção 4.7): sessões + vínculos + status na mesma transação.
  checkInBooking(input: CheckInBookingInput): BookingCheckInResult {
    const now = this.now()
    return this.db.transaction(() => {
      const booking = this.db.getBookingById(input.bookingId)
      if (!booking) throw new BookingError('not_found', 'Reserva inexistente')
      if (booking.status !== 'scheduled' && booking.status !== 'late_unacked') {
        throw new BookingError(
          'conflict',
          `Reserva não pode ser confirmada (status: ${booking.status})`,
          { bookingId: booking.id, status: booking.status }
        )
      }

      // Duração restante da reserva; nunca cria sessão de 0 ms em check-in tardio.
      const remainingMs = booking.endsAt - now
      const durationMs =
        remainingMs > 0
          ? remainingMs
          : input.overrideDurationMs && input.overrideDurationMs >= MIN_OVERRIDE_DURATION_MS
            ? input.overrideDurationMs
            : 0
      if (durationMs <= 0) {
        throw new BookingError(
          'rule_violation',
          'Reserva já passou do horário final; informe uma duração mínima de 1 min ou marque no-show',
          { bookingId: booking.id, endsAt: booking.endsAt, now }
        )
      }

      const requested = uniqueIds(input.stationIds)
      let stationIds: string[]
      if (booking.mode === 'specific_stations') {
        // Reserva nominal manda: as estações do booking são as usadas.
        stationIds = [...booking.stationIds]
      } else if (requested.length > 0) {
        if (requested.length !== booking.quantity) {
          throw new BookingError(
            'invalid_payload',
            `Selecione exatamente ${booking.quantity} estação(ões) para o check-in`,
            { bookingId: booking.id, quantity: booking.quantity, received: requested.length }
          )
        }
        stationIds = requested
      } else {
        stationIds = this.pickPoolStations(booking, now, durationMs)
      }
      if (stationIds.length === 0) {
        throw new BookingError('invalid_payload', 'Selecione ao menos uma estação')
      }

      this.assertStationsForCheckIn(booking, stationIds, now, durationMs)

      const groupId = stationIds.length > 1 ? randomUUID() : null
      const sessions: ClientSession[] = []
      for (const stationId of stationIds) {
        const session = this.db.createSession({
          customerName: booking.customerName,
          stationId,
          durationMs,
          startedAt: now,
          groupId,
          notes: booking.notes
        })
        this.db.insertBookingSession({
          bookingId: booking.id,
          sessionId: session.id,
          stationId,
          linkedAt: now,
          releasedAt: null
        })
        sessions.push(session)
      }

      const updated = this.db.markBookingCheckedIn(booking.id, now)
      return { booking: updated, sessions }
    })
  }

  cancelBooking(id: string, reason: string | null = null): BookingRecord {
    const booking = this.requireBooking(id)
    const allowed: BookingStatus[] = ['scheduled', 'late_unacked', 'expired_unacked']
    if (!allowed.includes(booking.status)) {
      throw new BookingError(
        'conflict',
        `Reserva não pode ser cancelada (status: ${booking.status})`,
        { bookingId: id, status: booking.status }
      )
    }
    return this.db.cancelBooking(id, reason, this.now())
  }

  markNoShow(id: string, reason: string | null = null): BookingRecord {
    const booking = this.requireBooking(id)
    const allowed: BookingStatus[] = ['late_unacked', 'expired_unacked']
    if (!allowed.includes(booking.status)) {
      throw new BookingError(
        'conflict',
        `Reserva não pode ser marcada como no-show (status: ${booking.status})`,
        { bookingId: id, status: booking.status }
      )
    }
    return this.db.markBookingNoShow(id, reason, this.now())
  }

  // -------------------------------------------------------------------------
  // Ciclo de vida e alertas (Seção 4.6)
  // -------------------------------------------------------------------------

  // Nunca libera máquina: apenas muda status scheduled -> late_unacked e
  // scheduled/late_unacked -> expired_unacked.
  evaluateBookings(now = this.now()): BookingEvaluation {
    const result: BookingEvaluation = { late: [], expired: [] }
    this.db.transaction(() => {
      const open = this.db.listBookings({ status: ['scheduled', 'late_unacked'] })
      for (const booking of open) {
        if (now >= booking.endsAt) {
          result.expired.push(this.db.expireBooking(booking.id, now))
        } else if (
          booking.status === 'scheduled' &&
          now >= booking.startsAt + BOOKING_LATE_ALERT_MS
        ) {
          result.late.push(this.db.markBookingLateAlert(booking.id, now))
        }
      }
    })
    return result
  }

  listAlerts(now = this.now()): BookingAlertItem[] {
    return this.db
      .listBookings({ status: ['late_unacked', 'expired_unacked'] })
      .map((booking) => {
        const status = booking.status as 'late_unacked' | 'expired_unacked'
        const alertSince =
          status === 'late_unacked' ? booking.startsAt + BOOKING_LATE_ALERT_MS : booking.endsAt
        return {
          bookingId: booking.id,
          customerName: booking.customerName,
          mode: booking.mode,
          stationIds: [...booking.stationIds],
          category: booking.category,
          quantity: booking.quantity,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          status,
          lateSinceMs: Math.max(0, now - alertSince)
        }
      })
      .sort((a, b) => a.startsAt - b.startsAt || a.bookingId.localeCompare(b.bookingId))
  }

  // -------------------------------------------------------------------------
  // Contexto e leituras internas
  // -------------------------------------------------------------------------

  private context(): EngineContext {
    const stations = this.db.listStations()
    return {
      now: this.now(),
      stations,
      stationsById: new Map(stations.map((station) => [station.id, station])),
      sessions: this.db.listSessions(false),
      bookings: this.db.listBookings()
    }
  }

  private placeId(): string {
    return this.db.getSetting('place.id') ?? 'local'
  }

  private requireStation(id: string, context: EngineContext): Station {
    const station = context.stationsById.get(id)
    if (!station) throw new BookingError('not_found', `Estação não encontrada: ${id}`)
    return station
  }

  private requireBooking(id: string): BookingRecord {
    const booking = this.db.getBookingById(id)
    if (!booking) throw new BookingError('not_found', `Reserva não encontrada: ${id}`)
    return booking
  }

  private categoryStations(category: StationCategory, context: EngineContext): Station[] {
    return context.stations.filter((station) => station.active && station.category === category)
  }

  private normalizeNeeded(needed: number | undefined): number {
    const value = Math.floor(needed ?? 1)
    return Number.isFinite(value) && value >= 1 ? value : 1
  }

  private assertTimeRange(from: number, to: number): void {
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
      throw new BookingError('invalid_payload', 'Intervalo de tempo inválido', { from, to })
    }
  }

  // Sessões ativas/pausadas ocupando a estação (Seção 4.4).
  private sessionIntervals(stationId: string, context: EngineContext): Interval[] {
    return mergeIntervals(
      context.sessions
        .filter(
          (session) =>
            session.stationId === stationId &&
            OCCUPYING_SESSION_STATUSES.includes(session.status)
        )
        .map((session) => ({
          start: session.startedAt,
          end: Math.max(session.expectedEndAt, session.startedAt)
        }))
    )
  }

  // Qualquer sessão não finalizada (ativa, pausada ou expirada) ocupa fisicamente.
  private physicalSessionIntervals(stationId: string, context: EngineContext): Interval[] {
    return mergeIntervals(
      context.sessions
        .filter((session) => session.stationId === stationId)
        .map((session) => ({
          start: session.startedAt,
          end: Math.max(session.expectedEndAt, session.startedAt)
        }))
    )
  }

  // Intervalos em que uma reserva segura a estação. Para `active`, os trechos
  // cobertos pelas sessões vinculadas são descontados (evita contar 2×).
  // `expired_unacked` continua bloqueando até decisão humana (Seção 4.8):
  // representado por um fim "infinito" que a varredura corta no fim da janela.
  private holdIntervals(booking: BookingRecord, context: EngineContext): Interval[] {
    if (booking.endsAt <= booking.startsAt) return []
    const end =
      booking.status === 'expired_unacked' ? Number.MAX_SAFE_INTEGER : booking.endsAt
    const base: Interval = { start: booking.startsAt, end }
    if (booking.status !== 'active') return [base]

    const holes = mergeIntervals(
      booking.sessionIds
        .map((id) => context.sessions.find((session) => session.id === id))
        .filter((session): session is ClientSession => !!session)
        .map((session) => ({
          start: session.startedAt,
          end: Math.max(session.expectedEndAt, session.startedAt)
        }))
    )
    return subtractIntervals(base, holes)
  }

  private specificBookingIntervals(
    stationId: string,
    context: EngineContext,
    excludeBookingId?: string
  ): Interval[] {
    const intervals: Interval[] = []
    for (const booking of context.bookings) {
      if (booking.id === excludeBookingId) continue
      if (!HOLDING_STATUSES.includes(booking.status)) continue
      if (booking.mode !== 'specific_stations' || !booking.stationIds.includes(stationId)) continue
      intervals.push(...this.holdIntervals(booking, context))
    }
    return mergeIntervals(intervals)
  }

  private stationBlockingIntervals(stationId: string, context: EngineContext): Interval[] {
    return mergeIntervals([
      ...this.sessionIntervals(stationId, context),
      ...this.specificBookingIntervals(stationId, context)
    ])
  }

  private stationWindows(
    stationId: string,
    from: number,
    to: number,
    context: EngineContext
  ): AvailabilityWindow[] {
    const events = toEvents(this.stationBlockingIntervals(stationId, context))
    return sweep(events, 1, from, to)
  }

  // Janela em que TODAS as estações do conjunto estão livres (0|1).
  private specificWindows(
    stationIds: string[],
    from: number,
    to: number,
    context: EngineContext
  ): AvailabilityWindow[] {
    const events: CapacityEvent[] = []
    for (const stationId of stationIds) {
      events.push(...toEvents(this.stationBlockingIntervals(stationId, context)))
    }
    return sweep(events, 1, from, to)
  }

  private buildStationAvailability(
    station: Station,
    from: number,
    to: number,
    context: EngineContext
  ): StationAvailability {
    const sessions = this.sessionIntervals(station.id, context)
    const blocking = this.stationBlockingIntervals(station.id, context)
    const windows = sweep(toEvents(blocking), 1, from, to)
    const analysis = analyzeWindows(windows, 1, from)
    const covering = blocking.find((interval) => interval.start <= from && interval.end > from)

    return {
      stationId: station.id,
      name: station.name,
      category: station.category,
      busy: sessions.some((interval) => interval.start <= from && interval.end > from),
      reservedNow: this.specificBookingIntervals(station.id, context).some(
        (interval) => interval.start <= from && interval.end > from
      ),
      // Fim "infinito" = bloqueada até decisão humana: sem previsão de liberação.
      nextFreeAt:
        covering && covering.end < Number.MAX_SAFE_INTEGER ? covering.end : null,
      maxAllocatableMs: analysis.ms
    }
  }

  // Eventos de capacidade do pool: sessões da categoria + reservas (pool e
  // estações específicas da categoria, pois todas disputam as mesmas máquinas).
  // `excludeBookingId` evita contar duas vezes a própria reserva em check-in.
  private poolEvents(
    category: StationCategory,
    poolStations: Station[],
    context: EngineContext,
    excludeBookingId?: string
  ): CapacityEvent[] {
    const events: CapacityEvent[] = []
    const stationIds = new Set(poolStations.map((station) => station.id))

    for (const session of context.sessions) {
      if (!OCCUPYING_SESSION_STATUSES.includes(session.status)) continue
      if (!stationIds.has(session.stationId)) continue
      const end = Math.max(session.expectedEndAt, session.startedAt)
      if (end <= session.startedAt) continue
      events.push({ at: session.startedAt, delta: 1 }, { at: end, delta: -1 })
    }

    for (const booking of context.bookings) {
      if (booking.id === excludeBookingId) continue
      if (!HOLDING_STATUSES.includes(booking.status)) continue
      const holds = this.holdIntervals(booking, context)
      if (holds.length === 0) continue

      let weight = 0
      if (booking.mode === 'category_pool') {
        if (booking.category === category) weight = Math.max(0, booking.quantity)
      } else {
        weight = booking.stationIds.filter((id) => stationIds.has(id)).length
      }
      if (weight === 0) continue
      for (const interval of holds) {
        events.push({ at: interval.start, delta: weight }, { at: interval.end, delta: -weight })
      }
    }
    return events
  }

  // Janela de alocação para estações específicas combinando o bloqueio nominal
  // de cada estação com a capacidade do pool da(s) categoria(s): uma estação só
  // é alocável se ela própria está livre E o pool ainda comporta a ocupação.
  private specificAllocationWindows(
    stationIds: string[],
    from: number,
    to: number,
    context: EngineContext
  ): AvailabilityWindow[] {
    const nominalEvents: CapacityEvent[] = []
    for (const stationId of stationIds) {
      nominalEvents.push(...toEvents(this.stationBlockingIntervals(stationId, context)))
    }

    const tracks: { events: CapacityEvent[]; total: number; needed: number }[] = [
      { events: nominalEvents, total: stationIds.length, needed: stationIds.length }
    ]

    const counts = this.categoryCounts(stationIds, context)
    for (const [category, needed] of counts) {
      const poolStations = this.categoryStations(category, context)
      if (poolStations.length === 0) continue
      tracks.push({
        events: this.poolEvents(category, poolStations, context),
        total: poolStations.length,
        needed
      })
    }

    const boundaries = new Set<number>([from, to])
    for (const track of tracks) {
      for (const event of track.events) {
        if (event.at > from && event.at < to) boundaries.add(event.at)
      }
    }
    const sorted = [...boundaries].sort((a, b) => a - b)

    const windows: AvailabilityWindow[] = []
    for (let i = 0; i < sorted.length - 1; i++) {
      const start = sorted[i]
      const end = sorted[i + 1]
      const feasible = tracks.every(
        (track) => track.total - usedAt(track.events, start) >= track.needed
      )
      const freeCount = feasible ? 1 : 0
      const last = windows[windows.length - 1]
      if (last && last.endsAt === start && last.freeCount === freeCount) {
        last.endsAt = end
      } else {
        windows.push({ startsAt: start, endsAt: end, freeCount })
      }
    }
    return windows
  }

  // Quantas estações pedidas pertencem a cada categoria.
  private categoryCounts(
    stationIds: string[],
    context: EngineContext
  ): Map<StationCategory, number> {
    const counts = new Map<StationCategory, number>()
    for (const stationId of stationIds) {
      const station = context.stationsById.get(stationId)
      if (!station) continue
      counts.set(station.category, (counts.get(station.category) ?? 0) + 1)
    }
    return counts
  }

  // Primeiro instante em que o pool de alguma categoria não comporta mais a
  // ocupação pedida (null quando cabe na janela inteira).
  private findPoolConflict(
    counts: Map<StationCategory, number>,
    from: number,
    to: number,
    context: EngineContext,
    excludeBookingId?: string
  ): { category: StationCategory; at: number; freeCount: number; needed: number } | null {
    for (const [category, needed] of counts) {
      if (needed <= 0) continue
      const poolStations = this.categoryStations(category, context)
      if (poolStations.length === 0) continue
      const windows = sweep(
        this.poolEvents(category, poolStations, context, excludeBookingId),
        poolStations.length,
        from,
        to
      )
      const conflict = windows.find((window) => window.freeCount < needed)
      if (conflict) {
        return { category, at: conflict.startsAt, freeCount: conflict.freeCount, needed }
      }
    }
    return null
  }

  private countBusyStations(
    poolStations: Station[],
    from: number,
    context: EngineContext
  ): number {
    const poolIds = new Set(poolStations.map((station) => station.id))
    const busy = new Set(
      context.sessions
        .filter(
          (session) =>
            poolIds.has(session.stationId) &&
            OCCUPYING_SESSION_STATUSES.includes(session.status) &&
            session.startedAt <= from &&
            Math.max(session.expectedEndAt, session.startedAt) > from
        )
        .map((session) => session.stationId)
    )
    return busy.size
  }

  private analyzeAllocation(query: AllocationQuery): WindowAnalysis & { needed: number } {
    const from = Number(query.from)
    const to = Number(query.to ?? from + DEFAULT_ALLOCATION_HORIZON_MS)
    this.assertTimeRange(from, to)
    const context = this.context()

    if (query.mode === 'specific_stations') {
      const stationIds = uniqueIds(query.stationIds)
      if (stationIds.length === 0) {
        throw new BookingError('invalid_payload', 'Informe ao menos uma estação')
      }
      for (const id of stationIds) this.requireStation(id, context)
      const windows = this.specificAllocationWindows(stationIds, from, to, context)
      return { ...analyzeWindows(windows, 1, from), needed: 1 }
    }

    const category = query.category
    if (!category) {
      throw new BookingError('invalid_payload', 'Informe a categoria da reserva')
    }
    const needed = this.normalizeNeeded(query.needed)
    const poolStations = this.categoryStations(category, context)
    const windows = sweep(
      this.poolEvents(category, poolStations, context),
      poolStations.length,
      from,
      to
    )
    return { ...analyzeWindows(windows, needed, from), needed }
  }

  // -------------------------------------------------------------------------
  // Validação de criação
  // -------------------------------------------------------------------------

  private normalizeCreateInput(input: CreateBookingInput): CreateBookingInput {
    const customerName = (input.customerName ?? '').trim()
    if (!customerName) {
      throw new BookingError('invalid_payload', 'Informe o nome do cliente')
    }

    const startsAt = Number(input.startsAt)
    const endsAt = Number(input.endsAt)
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) {
      throw new BookingError('invalid_payload', 'Datas de início/fim inválidas', { startsAt, endsAt })
    }
    if (startsAt >= endsAt) {
      throw new BookingError('invalid_payload', 'O início deve ser anterior ao fim', {
        startsAt,
        endsAt
      })
    }
    if (endsAt - startsAt < MIN_BOOKING_SESSION_MS) {
      throw new BookingError('rule_violation', 'Duração mínima de 1 hora', {
        durationMs: endsAt - startsAt,
        minMs: MIN_BOOKING_SESSION_MS
      })
    }

    if (input.mode === 'specific_stations') {
      const stationIds = uniqueIds(input.stationIds)
      if (stationIds.length === 0) {
        throw new BookingError('invalid_payload', 'Selecione ao menos uma estação')
      }
      return {
        ...input,
        customerName,
        startsAt,
        endsAt,
        stationIds,
        category: null,
        quantity: 0
      }
    }

    if (input.mode === 'category_pool') {
      if (!input.category) {
        throw new BookingError('invalid_payload', 'Informe a categoria da reserva')
      }
      const quantity = Math.floor(Number(input.quantity ?? 0))
      if (!Number.isFinite(quantity) || quantity < 1) {
        throw new BookingError('invalid_payload', 'Quantidade deve ser pelo menos 1', { quantity })
      }
      return {
        ...input,
        customerName,
        startsAt,
        endsAt,
        stationIds: [],
        category: input.category,
        quantity
      }
    }

    throw new BookingError('invalid_payload', 'Modo de alocação inválido')
  }

  private assertNoConflict(input: CreateBookingInput): void {
    const startsAt = input.startsAt
    const endsAt = input.endsAt
    const context = this.context()

    if (input.mode === 'specific_stations') {
      for (const stationId of input.stationIds ?? []) {
        const station = context.stationsById.get(stationId)
        if (!station) {
          throw new BookingError('rule_violation', `Estação inexistente: ${stationId}`)
        }
        if (!station.active) {
          throw new BookingError('rule_violation', `Estação inativa: ${station.name}`)
        }

        const overlappingBooking = context.bookings.find((booking) => {
          if (!HOLDING_STATUSES.includes(booking.status)) return false
          if (booking.mode !== 'specific_stations') return false
          if (!booking.stationIds.includes(stationId)) return false
          return this.holdIntervals(booking, context).some(
            (interval) => interval.start < endsAt && startsAt < interval.end
          )
        })
        if (overlappingBooking) {
          throw new BookingError('conflict', `Estação já reservada: ${station.name}`, {
            stationId,
            bookingId: overlappingBooking.id
          })
        }

        const overlappingSession = this.physicalSessionIntervals(stationId, context).find(
          (interval) => interval.start < endsAt && startsAt < interval.end
        )
        if (overlappingSession) {
          throw new BookingError('conflict', `Estação ocupada por sessão: ${station.name}`, {
            stationId,
            sessionEndsAt: overlappingSession.end
          })
        }
      }

      // Consistência bidirecional: a reserva nominal também não pode estourar o
      // pool da categoria (ex.: pool já reservou todos os PCs no mesmo horário).
      const poolConflict = this.findPoolConflict(
        this.categoryCounts(input.stationIds ?? [], context),
        startsAt,
        endsAt,
        context
      )
      if (poolConflict) {
        throw new BookingError(
          'conflict',
          `Capacidade insuficiente do pool da categoria ${poolConflict.category}`,
          {
            category: poolConflict.category,
            needed: poolConflict.needed,
            at: poolConflict.at,
            freeCount: poolConflict.freeCount
          }
        )
      }
      return
    }

    const category = input.category
    if (!category) {
      throw new BookingError('invalid_payload', 'Informe a categoria da reserva')
    }
    const quantity = Math.max(1, Math.floor(input.quantity ?? 0))
    const poolStations = this.categoryStations(category, context)
    const windows = sweep(
      this.poolEvents(category, poolStations, context),
      poolStations.length,
      startsAt,
      endsAt
    )
    const conflict = windows.find((window) => window.freeCount < quantity)
    if (conflict) {
      throw new BookingError('conflict', `Capacidade insuficiente da categoria ${category}`, {
        category,
        needed: quantity,
        at: conflict.startsAt,
        freeCount: conflict.freeCount
      })
    }
  }

  private availabilityForCreate(input: CreateBookingInput): PlaceAvailability {
    if (input.mode === 'specific_stations') {
      return this.computeAvailability({
        mode: 'specific_stations',
        stationIds: input.stationIds,
        from: input.startsAt,
        to: input.endsAt
      })
    }
    return this.computeAvailability({
      mode: 'category_pool',
      category: input.category ?? undefined,
      needed: input.quantity,
      from: input.startsAt,
      to: input.endsAt
    })
  }

  // -------------------------------------------------------------------------
  // Check-in
  // -------------------------------------------------------------------------

  // Escolhe `quantity` estações da categoria livres agora e durante a sessão.
  private pickPoolStations(booking: BookingRecord, now: number, durationMs: number): string[] {
    if (!booking.category) {
      throw new BookingError('rule_violation', 'Reserva sem categoria para check-in')
    }
    const needed = Math.max(1, booking.quantity)
    const context = this.context()
    const occupied = new Set(context.sessions.map((session) => session.stationId))
    const candidates = this.categoryStations(booking.category, context).filter(
      (station) => !occupied.has(station.id)
    )
    const windowEnd = now + durationMs
    const fullyFree = candidates.filter((station) =>
      this.stationWindows(station.id, now, windowEnd, context).every(
        (window) => window.freeCount >= 1
      )
    )
    if (fullyFree.length < needed) {
      throw new BookingError(
        'conflict',
        `Capacidade insuficiente para o check-in (${fullyFree.length}/${needed} estações livres)`,
        { category: booking.category, needed, available: fullyFree.length }
      )
    }

    // A própria reserva é excluída: ela já garante a capacidade deste check-in.
    const poolConflict = this.findPoolConflict(
      new Map([[booking.category, needed]]),
      now,
      windowEnd,
      context,
      booking.id
    )
    if (poolConflict) {
      throw new BookingError(
        'conflict',
        `Capacidade do pool insuficiente para o check-in (${poolConflict.freeCount}/${poolConflict.needed})`,
        {
          category: poolConflict.category,
          needed: poolConflict.needed,
          at: poolConflict.at,
          freeCount: poolConflict.freeCount
        }
      )
    }
    return fullyFree.slice(0, needed).map((station) => station.id)
  }

  private assertStationsForCheckIn(
    booking: BookingRecord,
    stationIds: string[],
    now: number,
    durationMs: number
  ): void {
    const context = this.context()
    for (const stationId of stationIds) {
      const station = context.stationsById.get(stationId)
      if (!station) {
        throw new BookingError('rule_violation', `Estação inexistente: ${stationId}`)
      }
      if (!station.active) {
        throw new BookingError('rule_violation', `Estação inativa: ${station.name}`)
      }
      if (booking.mode === 'specific_stations') {
        if (!booking.stationIds.includes(stationId)) {
          throw new BookingError('rule_violation', `Estação fora do escopo da reserva: ${station.name}`)
        }
      } else if (station.category !== booking.category) {
        throw new BookingError(
          'rule_violation',
          `Estação fora da categoria da reserva: ${station.name}`,
          { stationId, expected: booking.category, received: station.category }
        )
      }

      const occupied = context.sessions.some((session) => session.stationId === stationId)
      if (occupied) {
        throw new BookingError('conflict', `Estação ocupada: ${station.name}`, { stationId })
      }

      const nextBooking = this.specificBookingIntervals(stationId, context, booking.id).find(
        (interval) => interval.start < now + durationMs && now < interval.end
      )
      if (nextBooking) {
        throw new BookingError('conflict', `Estação ${station.name} possui reserva no intervalo`, {
          stationId,
          startsAt: nextBooking.start,
          endsAt: nextBooking.end
        })
      }
    }

    // Mesma consistência do assertNoConflict: as estações escolhidas precisam
    // caber no pool da categoria (a própria reserva é excluída da contagem).
    const poolConflict = this.findPoolConflict(
      this.categoryCounts(stationIds, context),
      now,
      now + durationMs,
      context,
      booking.id
    )
    if (poolConflict) {
      throw new BookingError(
        'conflict',
        `Capacidade do pool insuficiente para o check-in (${poolConflict.freeCount}/${poolConflict.needed})`,
        {
          category: poolConflict.category,
          needed: poolConflict.needed,
          at: poolConflict.at,
          freeCount: poolConflict.freeCount
        }
      )
    }
  }
}
