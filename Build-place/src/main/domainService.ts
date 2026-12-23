// Serviço de domínio do GamerXP: única fonte de regras de negócio compartilhada
// entre o IPC do Electron e o futuro micro-servidor HTTP (Fase 8).
// Módulo puro de domínio/banco: NUNCA importa electron (roda no Node/Vitest).
import { randomUUID } from 'node:crypto'
import type {
  AckAlertInput,
  AlertQueueItem,
  ChangeStationInput,
  ClientSession,
  CreateBatchSessionInput,
  CreateIncidentInput,
  CreateSessionInput,
  CreateStationInput,
  CreateSubscriberInput,
  EnableSubscriberDailyTimeInput,
  EnableSubscriberDailyTimeResult,
  ExtendGroupInput,
  ExtendSessionInput,
  HudPreset,
  IncidentLog,
  SaveHudPresetInput,
  SessionFinishReason,
  SessionMode,
  Station,
  StationCategory,
  Subscriber,
  SubscriberStatus,
  SubscriberWithTodayUsage,
  UpdateStationInput,
  UpdateSubscriberInput
} from '../shared/types'
import type {
  ApiErrorCode,
  AvailabilityQuery,
  Booking,
  BookingAlertItem,
  CheckInBookingInput,
  CreateBookingInput,
  ListBookingsFilter,
  PlaceAvailability
} from '../shared/place'
import { BookingEngine, BookingError } from './bookingEngine'
import type { AllocationCheck } from './bookingEngine'
import { getEndOfLocalDayMs } from './db'
import type { GamerXpDatabase } from './db'
import { SubscriberError, SubscriberService } from './subscriberService'
import type { TimerEngine } from './timerEngine'

// ---------------------------------------------------------------------------
// Erros de domínio (mapeados 1:1 para HTTP na Fase 8)
// ---------------------------------------------------------------------------

export class DomainError extends Error {
  readonly code: ApiErrorCode
  readonly details: Record<string, unknown> | undefined

  constructor(code: ApiErrorCode, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'DomainError'
    this.code = code
    this.details = details
  }
}

// ---------------------------------------------------------------------------
// Eventos observáveis (IPC push hoje; SSE na Fase 8)
// ---------------------------------------------------------------------------

export type DomainEvent =
  | { type: 'bookings'; payload: Booking[] }
  | { type: 'bookingAlerts'; payload: BookingAlertItem[] }
  | { type: 'subscribers'; payload: SubscriberWithTodayUsage[] }

export interface PlaceDomainServiceOptions {
  db: GamerXpDatabase
  timer: TimerEngine
  bookings: BookingEngine
  subscribers?: SubscriberService
  now?: () => number
  // Callbacks opcionais (IPC) além do subscribe() genérico.
  onStateChange?: (event: DomainEvent) => void
  onBookingsUpdate?: (bookings: Booking[]) => void
  onBookingAlertsUpdate?: (alerts: BookingAlertItem[]) => void
  onSubscribersUpdate?: (subscribers: SubscriberWithTodayUsage[]) => void
}

const DEFAULT_ALERT_EXTENSION_MS = 15 * 60 * 1000
const MAX_STARTED_AT_PAST_MS = 24 * 60 * 60 * 1000
const MAX_STARTED_AT_FUTURE_MS = 15 * 60 * 1000
const VALID_STATION_CATEGORIES: ReadonlySet<StationCategory> = new Set([
  'pc',
  'console',
  'vr',
  'vr_console',
  'kart_kard'
])

// ---------------------------------------------------------------------------
// PlaceDomainService
// ---------------------------------------------------------------------------

export class PlaceDomainService {
  private readonly db: GamerXpDatabase
  private readonly timer: TimerEngine
  private readonly bookings: BookingEngine
  private readonly subscribers: SubscriberService
  private readonly now: () => number
  private readonly onStateChange: ((event: DomainEvent) => void) | undefined
  private readonly onBookingsUpdate: ((bookings: Booking[]) => void) | undefined
  private readonly onBookingAlertsUpdate: ((alerts: BookingAlertItem[]) => void) | undefined
  private readonly onSubscribersUpdate:
    | ((subscribers: SubscriberWithTodayUsage[]) => void)
    | undefined
  private readonly listeners = new Set<(event: DomainEvent) => void>()

  constructor(options: PlaceDomainServiceOptions) {
    this.db = options.db
    this.timer = options.timer
    this.bookings = options.bookings
    this.now = options.now ?? (() => Date.now())
    // Serviço de assinantes sempre disponível; injetável para compartilhar o
    // mesmo relógio/instância com o IPC em main/index.ts.
    this.subscribers =
      options.subscribers ?? new SubscriberService({ db: this.db, bookings: this.bookings, now: this.now })
    this.onStateChange = options.onStateChange
    this.onBookingsUpdate = options.onBookingsUpdate
    this.onBookingAlertsUpdate = options.onBookingAlertsUpdate
    this.onSubscribersUpdate = options.onSubscribersUpdate
  }

  subscribe(listener: (event: DomainEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getDbPath(): string {
    return this.db.getDbPath()
  }

  // -------------------------------------------------------------------------
  // Leituras
  // -------------------------------------------------------------------------

  listStations(): Station[] {
    return this.db.listStations()
  }

  listSessions(includeFinished = false): ClientSession[] {
    return this.db.listSessions(includeFinished)
  }

  listAlerts(): AlertQueueItem[] {
    return this.timer.getAlerts()
  }

  listIncidents(sessionId?: string): IncidentLog[] {
    return this.db.listIncidents(sessionId)
  }

  listPresets(): HudPreset[] {
    return this.db.listHudPresets()
  }

  listBookings(filter?: ListBookingsFilter): Booking[] {
    return this.db.listBookings(filter)
  }

  listBookingAlerts(): BookingAlertItem[] {
    return this.bookings.listAlerts(this.now())
  }

  getAvailability(query: AvailabilityQuery): PlaceAvailability {
    try {
      return this.bookings.availability(query)
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  // -------------------------------------------------------------------------
  // Estações
  // -------------------------------------------------------------------------

  createStation(input: CreateStationInput): Station {
    const name = input.name.trim()
    if (name.length === 0) {
      throw new DomainError('invalid_payload', 'Nome da estação é obrigatório.')
    }
    if (!VALID_STATION_CATEGORIES.has(input.category)) {
      throw new DomainError('invalid_payload', `Categoria de estação inválida: ${String(input.category)}`)
    }
    return this.db.createStation({ ...input, name })
  }

  updateStation(input: UpdateStationInput): Station {
    const name = input.name !== undefined ? input.name.trim() : undefined
    if (name !== undefined && name.length === 0) {
      throw new DomainError('invalid_payload', 'Nome da estação é obrigatório.')
    }
    if (input.category !== undefined && !VALID_STATION_CATEGORIES.has(input.category)) {
      throw new DomainError('invalid_payload', `Categoria de estação inválida: ${String(input.category)}`)
    }
    if (input.active === false && this.db.listSessions(false).some((s) => s.stationId === input.id)) {
      throw new DomainError('conflict', 'Não é possível desativar estação com sessão em andamento.')
    }
    return this.db.updateStation({
      ...input,
      ...(name !== undefined ? { name } : {})
    })
  }

  deleteStation(id: string): { ok: boolean } {
    if (this.db.listSessions(false).some((s) => s.stationId === id)) {
      throw new DomainError('conflict', 'Não é possível remover estação com sessão em andamento.')
    }
    return { ok: this.db.deleteStation(id) }
  }

  // -------------------------------------------------------------------------
  // Sessões (início/extensão respeitam as reservas via BookingEngine)
  // -------------------------------------------------------------------------

  createSession(input: CreateSessionInput): ClientSession {
    const customerName = input.customerName.trim()
    if (customerName.length === 0) {
      throw new DomainError('invalid_payload', 'Nome do cliente é obrigatório.')
    }
    const mode = input.mode ?? 'timed'
    const countdownless = this.isCountdownlessMode(mode, input.durationMs)
    if (
      !Number.isFinite(input.durationMs) ||
      input.durationMs < 0 ||
      (!countdownless && input.durationMs <= 0)
    ) {
      throw new DomainError('invalid_payload', 'Duração da sessão deve ser maior que zero.')
    }
    const startedAt = this.validateOptionalStartedAt(input.startedAt)
    const station = this.db.getStation(input.stationId)
    if (!station || station.active !== true) {
      throw new DomainError('not_found', 'Estação inexistente ou inativa.')
    }
    if (this.db.listSessions(false).some((s) => s.stationId === input.stationId)) {
      throw new DomainError('conflict', 'Estação já está ocupada por outra sessão.')
    }

    const effectiveStartedAt = startedAt ?? this.now()
    this.assertBookingAllocation({
      stationIds: [input.stationId],
      from: effectiveStartedAt,
      requestedMs: countdownless
        ? Math.max(0, getEndOfLocalDayMs(effectiveStartedAt) - effectiveStartedAt)
        : input.durationMs
    })

    const created = this.db.createSession({
      ...input,
      customerName,
      startedAt: effectiveStartedAt,
      groupId: input.groupId ?? null,
      mode,
      subscriberId: input.subscriberId ?? null
    })
    this.syncTimer()
    return created
  }

  createBatchSession(input: CreateBatchSessionInput): ClientSession[] {
    const customerName = input.customerName.trim()
    if (customerName.length === 0) {
      throw new DomainError('invalid_payload', 'Nome do cliente é obrigatório.')
    }
    const mode = input.mode ?? 'timed'
    const countdownless = this.isCountdownlessMode(mode, input.durationMs)
    if (
      !Number.isFinite(input.durationMs) ||
      input.durationMs < 0 ||
      (!countdownless && input.durationMs <= 0)
    ) {
      throw new DomainError('invalid_payload', 'Duração da sessão deve ser maior que zero.')
    }
    const startedAt = this.validateOptionalStartedAt(input.startedAt)
    if (!Array.isArray(input.stationIds) || input.stationIds.length === 0) {
      throw new DomainError('invalid_payload', 'Selecione ao menos uma estação.')
    }

    const stationIds: string[] = []
    const seenStationIds = new Set<string>()
    for (const rawId of input.stationIds) {
      if (typeof rawId !== 'string' || rawId.trim().length === 0) {
        throw new DomainError('invalid_payload', 'Estação inválida informada.')
      }
      const stationId = rawId.trim()
      if (seenStationIds.has(stationId)) {
        throw new DomainError('invalid_payload', 'Não é possível informar estações duplicadas.')
      }
      seenStationIds.add(stationId)
      stationIds.push(stationId)
    }

    const effectiveStartedAt = startedAt ?? this.now()
    this.assertBookingAllocation({
      stationIds,
      from: effectiveStartedAt,
      requestedMs: countdownless
        ? Math.max(0, getEndOfLocalDayMs(effectiveStartedAt) - effectiveStartedAt)
        : input.durationMs
    })

    const created = this.db.transaction(() => {
      const occupiedStationIds = new Set(this.db.listSessions(false).map((s) => s.stationId))
      for (const stationId of stationIds) {
        const station = this.db.getStation(stationId)
        if (!station || station.active !== true) {
          throw new DomainError('not_found', `Estação inexistente ou inativa: ${stationId}`)
        }
        if (occupiedStationIds.has(stationId)) {
          throw new DomainError('conflict', `Estação já está ocupada por outra sessão: ${station.name}`)
        }
      }

      const groupId = stationIds.length > 1 ? randomUUID() : null
      return stationIds.map((stationId) =>
        this.db.createSession({
          customerName,
          stationId,
          durationMs: input.durationMs,
          startedAt: effectiveStartedAt,
          notes: input.notes ?? null,
          groupId,
          mode,
          subscriberId: input.subscriberId ?? null
        })
      )
    })

    this.syncTimer()
    return created
  }

  extendSession(input: ExtendSessionInput): ClientSession {
    const updated = this.extendSessionRecord(input)
    this.syncTimer()
    return updated
  }

  extendSessionGroup(input: ExtendGroupInput): ClientSession[] {
    const normalizedGroupId = typeof input.groupId === 'string' ? input.groupId.trim() : ''
    if (normalizedGroupId.length === 0) {
      throw new DomainError('invalid_payload', 'Identificador do grupo é obrigatório.')
    }
    if (!Number.isFinite(input.addMs) || input.addMs <= 0) {
      throw new DomainError('invalid_payload', 'Tempo adicional deve ser maior que zero.')
    }

    const updated = this.db.transaction(() => {
      const openInGroup = this.db
        .listSessionsByGroup(normalizedGroupId)
        .filter((s) => s.status !== 'finished')
      if (openInGroup.length === 0) {
        throw new DomainError('not_found', 'Nenhuma sessão ativa encontrada neste grupo.')
      }
      return openInGroup.map((s) => this.extendSessionRecord({ sessionId: s.id, addMs: input.addMs }))
    })

    this.syncTimer()
    return updated
  }

  finishSession(sessionId: string, finishReason: SessionFinishReason = 'manual'): ClientSession {
    const finished = this.finishSessionRecord(sessionId, finishReason)
    this.syncTimer()
    if (finished.mode === 'subscriber') this.notifySubscribersChanged()
    return finished
  }

  finishSessionGroup(
    groupId: string,
    finishReason: SessionFinishReason = 'manual'
  ): ClientSession[] {
    const normalizedGroupId = typeof groupId === 'string' ? groupId.trim() : ''
    if (normalizedGroupId.length === 0) {
      throw new DomainError('invalid_payload', 'Identificador do grupo é obrigatório.')
    }

    const finished = this.db.transaction(() => {
      const openInGroup = this.db
        .listSessionsByGroup(normalizedGroupId)
        .filter((s) => s.status !== 'finished')
      if (openInGroup.length === 0) {
        throw new DomainError('not_found', 'Nenhuma sessão ativa encontrada neste grupo.')
      }
      const result = this.db.finishSessionGroup(normalizedGroupId, finishReason, this.now())
      for (const session of result) {
        this.releaseBookingForSession(session.id)
      }
      return result
    })

    this.syncTimer()
    if (finished.some((session) => session.mode === 'subscriber')) {
      this.notifySubscribersChanged()
    }
    return finished
  }

  changeSessionStation(input: ChangeStationInput): ClientSession {
    const updated = this.db.transaction(() => {
      const session = this.requireSession(input.sessionId)
      if (session.status === 'finished') {
        throw new DomainError('rule_violation', `Não é possível trocar estação de sessão encerrada: ${session.id}`)
      }
      if (typeof input.newStationId !== 'string' || input.newStationId.trim().length === 0) {
        throw new DomainError('invalid_payload', 'Estação de destino é obrigatória.')
      }
      const newStationId = input.newStationId.trim()
      if (session.stationId === newStationId) {
        return session
      }
      const targetStation = this.db.getStation(newStationId)
      if (!targetStation || targetStation.active !== true) {
        throw new DomainError('not_found', `Estação de destino inexistente ou inativa: ${newStationId}`)
      }
      const targetOccupied = this.db
        .listSessions(false)
        .some((s) => s.id !== session.id && s.stationId === targetStation.id)
      if (targetOccupied) {
        throw new DomainError('conflict', 'Estação de destino já está ocupada por outra sessão.')
      }
      const saved = this.db.updateSession({ ...session, stationId: targetStation.id })
      this.followBookingStation(saved.id, saved.stationId)
      return saved
    })

    this.syncTimer()
    return updated
  }

  applyIncident(input: CreateIncidentInput): { session: ClientSession; incident: IncidentLog } {
    const result = this.db.transaction(() => {
      const session = this.requireSession(input.sessionId)
      if (session.status === 'finished') {
        throw new DomainError('rule_violation', `Não é possível registrar incidente em sessão encerrada: ${session.id}`)
      }
      // Sessões sem contagem regressiva só aceitam troca de estação (Seção 5.2).
      if (this.isCountdownlessSession(session) && input.action !== 'station_swap') {
        throw new DomainError(
          'rule_violation',
          'Sessão sem contagem regressiva permite apenas troca de estação.'
        )
      }

      const previousStationId = session.stationId
      const updated: ClientSession = { ...session }

      switch (input.action) {
        case 'reset_initial_time': {
          const now = this.now()
          // Preserva originalStartedAt: apenas o relógio corrente é reiniciado.
          updated.startedAt = now
          updated.expectedEndAt = now + updated.initialDurationMs
          updated.pausedRemainingMs = null
          updated.status = 'active'
          break
        }
        case 'pause': {
          if (updated.status !== 'active') {
            throw new DomainError('rule_violation', 'Sessão já está pausada ou inativa.')
          }
          updated.pausedRemainingMs = Math.max(0, updated.expectedEndAt - this.now())
          updated.status = 'paused_incident'
          break
        }
        case 'resume': {
          if (updated.status !== 'paused_incident') {
            throw new DomainError('rule_violation', 'Sessão não está pausada por incidente.')
          }
          const now = this.now()
          updated.expectedEndAt = now + (updated.pausedRemainingMs ?? updated.initialDurationMs)
          updated.pausedRemainingMs = null
          updated.status = 'active'
          break
        }
        case 'station_swap': {
          if (!input.newStationId) {
            throw new DomainError('invalid_payload', 'Estação de destino é obrigatória para troca.')
          }
          const targetStation = this.db.getStation(input.newStationId)
          if (!targetStation || !targetStation.active) {
            throw new DomainError('not_found', `Estação de destino inexistente ou inativa: ${input.newStationId}`)
          }
          const targetOccupied = this.db
            .listSessions(false)
            .some((s) => s.id !== session.id && s.stationId === targetStation.id)
          if (targetOccupied) {
            throw new DomainError('conflict', 'Estação de destino já está ocupada por outra sessão.')
          }
          updated.stationId = targetStation.id
          break
        }
        case 'bonus_time': {
          if (input.bonusMs == null || !Number.isFinite(input.bonusMs) || input.bonusMs <= 0) {
            throw new DomainError('invalid_payload', 'Tempo de bônus deve ser maior que zero.')
          }
          if (updated.status === 'paused_incident') {
            updated.pausedRemainingMs = (updated.pausedRemainingMs ?? 0) + input.bonusMs
          } else if (updated.status === 'expired_unacked') {
            updated.expectedEndAt = this.now() + input.bonusMs
            updated.pausedRemainingMs = null
            updated.status = 'active'
          } else {
            updated.expectedEndAt += input.bonusMs
          }
          break
        }
      }

      const saved = this.db.updateSession(updated)
      if (input.action === 'station_swap') {
        this.followBookingStation(saved.id, saved.stationId)
      }
      const incident = this.db.createIncident({
        sessionId: saved.id,
        action: input.action,
        reason: input.reason,
        previousStationId,
        newStationId:
          saved.stationId !== previousStationId ? saved.stationId : (input.newStationId ?? null),
        bonusMs: input.bonusMs ?? null,
        createdAt: this.now()
      })

      return { session: saved, incident }
    })

    // Garante fechar a janela de alerta bloqueante após reset_initial_time.
    this.syncTimer()
    return result
  }

  ackAlert(input: AckAlertInput): { ok: boolean; remainingAlerts: AlertQueueItem[] } {
    if (input.resolution === 'finish') {
      this.finishSessionRecord(input.sessionId)
    } else if (input.resolution === 'extend') {
      this.extendSessionRecord({
        sessionId: input.sessionId,
        addMs: input.addMs ?? DEFAULT_ALERT_EXTENSION_MS
      })
    }

    this.syncTimer()
    return { ok: true, remainingAlerts: this.timer.getAlerts() }
  }

  // -------------------------------------------------------------------------
  // Agendamentos
  // -------------------------------------------------------------------------

  createBooking(input: CreateBookingInput): Booking {
    try {
      const booking = this.bookings.createBooking(input)
      this.notifyBookingsChanged()
      return booking
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  checkInBooking(input: CheckInBookingInput): { booking: Booking; sessions: ClientSession[] } {
    const booking = this.bookings.get(input.bookingId)
    if (!booking) {
      throw new DomainError('not_found', 'Reserva inexistente', { bookingId: input.bookingId })
    }
    // Seção 4.8: reserva expirada nunca é liberada nem reconfirmada sozinha.
    if (booking.status === 'expired_unacked') {
      throw new DomainError(
        'conflict',
        'Reserva expirada sem confirmação: marque no-show ou cancele antes de novo check-in.',
        { bookingId: booking.id, status: booking.status }
      )
    }

    try {
      const result = this.bookings.checkInBooking(input)
      this.syncTimer()
      this.notifyBookingsChanged()
      return result
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  cancelBooking(bookingId: string, reason?: string): Booking {
    try {
      const booking = this.bookings.cancelBooking(bookingId, reason ?? null)
      this.notifyBookingsChanged()
      return booking
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  markBookingNoShow(bookingId: string, reason?: string): Booking {
    try {
      const booking = this.bookings.markNoShow(bookingId, reason ?? null)
      this.notifyBookingsChanged()
      return booking
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  // -------------------------------------------------------------------------
  // Presets de HUD (leitura/escrita do banco)
  // -------------------------------------------------------------------------

  savePreset(input: SaveHudPresetInput): HudPreset {
    const name = input.name.trim()
    if (name.length === 0) {
      throw new DomainError('invalid_payload', 'Nome do preset é obrigatório.')
    }
    return this.db.saveHudPreset({ ...input, name })
  }

  deletePreset(id: string): { ok: boolean } {
    return { ok: this.db.deleteHudPreset(id) }
  }

  // -------------------------------------------------------------------------
  // Assinantes e tempo diário (F7.8)
  // -------------------------------------------------------------------------

  listSubscribers(): SubscriberWithTodayUsage[] {
    try {
      return this.subscribers.listSubscribers(this.now())
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  createSubscriber(input: CreateSubscriberInput): Subscriber {
    try {
      const subscriber = this.subscribers.createSubscriber(input)
      this.notifySubscribersChanged()
      return subscriber
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  updateSubscriber(input: UpdateSubscriberInput): Subscriber {
    try {
      const subscriber = this.subscribers.updateSubscriber(input)
      this.notifySubscribersChanged()
      return subscriber
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  setSubscriberStatus(id: string, status: SubscriberStatus): Subscriber {
    try {
      const subscriber = this.subscribers.setSubscriberStatus(id, status)
      this.notifySubscribersChanged()
      return subscriber
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  deleteSubscriber(id: string): { ok: boolean } {
    try {
      const result = this.subscribers.deleteSubscriber(id)
      this.notifySubscribersChanged()
      return result
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  enableSubscriberDailyTime(input: EnableSubscriberDailyTimeInput): EnableSubscriberDailyTimeResult {
    try {
      const result = this.subscribers.enableDailyTime({
        ...input,
        nowMs: input.nowMs ?? this.now()
      })
      this.notifySubscribersChanged()
      this.syncTimer()
      return result
    } catch (error) {
      throw this.toDomainError(error)
    }
  }

  // -------------------------------------------------------------------------
  // Helpers internos
  // -------------------------------------------------------------------------

  private emit(event: DomainEvent): void {
    this.onStateChange?.(event)
    if (event.type === 'bookings') {
      this.onBookingsUpdate?.(event.payload)
    } else if (event.type === 'bookingAlerts') {
      this.onBookingAlertsUpdate?.(event.payload)
    } else if (event.type === 'subscribers') {
      this.onSubscribersUpdate?.(event.payload)
    }
    for (const listener of this.listeners) listener(event)
  }

  private notifyBookingsChanged(): void {
    this.emit({ type: 'bookings', payload: this.db.listBookings() })
    this.emit({ type: 'bookingAlerts', payload: this.bookings.listAlerts(this.now()) })
  }

  private notifySubscribersChanged(): void {
    this.emit({ type: 'subscribers', payload: this.subscribers.listSubscribers(this.now()) })
  }

  private syncTimer(): void {
    this.timer.sync()
  }

  private toDomainError(error: unknown): DomainError {
    if (error instanceof DomainError) return error
    if (error instanceof BookingError) {
      return new DomainError(error.code, error.message, error.details)
    }
    if (error instanceof SubscriberError) {
      return new DomainError(error.code, error.message, error.details)
    }
    return new DomainError(
      'internal_error',
      error instanceof Error ? error.message : String(error)
    )
  }

  private validateOptionalStartedAt(startedAt?: number): number | undefined {
    if (startedAt === undefined) return undefined
    if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || startedAt <= 0) {
      throw new DomainError('invalid_payload', 'Horário de início inválido.')
    }
    const now = this.now()
    if (startedAt < now - MAX_STARTED_AT_PAST_MS) {
      throw new DomainError('invalid_payload', 'Horário de início não pode ser anterior a 24 horas atrás.')
    }
    if (startedAt > now + MAX_STARTED_AT_FUTURE_MS) {
      throw new DomainError('invalid_payload', 'Horário de início não pode estar mais de 15 minutos no futuro.')
    }
    return startedAt
  }

  private isCountdownlessMode(mode: SessionMode, durationMs: number): boolean {
    return mode === 'unlimited' || (mode === 'subscriber' && durationMs === 0)
  }

  private isCountdownlessSession(session: ClientSession): boolean {
    return (
      session.mode === 'unlimited' ||
      (session.mode === 'subscriber' && session.initialDurationMs === 0)
    )
  }

  private requireSession(sessionId: string): ClientSession {
    const session = this.db.getSession(sessionId)
    if (!session) {
      throw new DomainError('not_found', `Sessão não encontrada: ${sessionId}`)
    }
    return session
  }

  // Garante que a alocação avulsa respeita reservas futuras (regra dos 1h).
  private assertBookingAllocation(input: {
    stationIds: string[]
    from: number
    requestedMs: number
  }): void {
    let check: AllocationCheck
    try {
      check = this.bookings.canAllocateNow({
        mode: 'specific_stations',
        stationIds: input.stationIds,
        from: input.from,
        requestedMs: input.requestedMs
      })
    } catch (error) {
      throw this.toDomainError(error)
    }

    if (check.allowed) return

    const maxMinutes = Math.max(0, Math.floor(check.maxAllocatableMs / 60_000))
    throw new DomainError(
      'rule_violation',
      `Conflito com reserva futura: tempo máximo alocável agora é ${maxMinutes} min.`,
      {
        reason: check.reason,
        nextReservationAt: check.nextReservationAt,
        maxAllocatableMs: check.maxAllocatableMs,
        stationIds: input.stationIds
      }
    )
  }

  // Instante a partir do qual a extensão passa a valer (fim projetado da sessão).
  private projectedExtensionStart(session: ClientSession): number {
    const now = this.now()
    if (session.status === 'paused_incident') {
      return now + Math.max(0, session.pausedRemainingMs ?? 0)
    }
    if (session.status === 'expired_unacked') {
      return now
    }
    return Math.max(now, session.expectedEndAt)
  }

  private extendSessionRecord(input: ExtendSessionInput): ClientSession {
    if (!Number.isFinite(input.addMs) || input.addMs <= 0) {
      throw new DomainError('invalid_payload', 'Tempo adicional deve ser maior que zero.')
    }

    const session = this.requireSession(input.sessionId)
    if (session.status === 'finished') {
      throw new DomainError('rule_violation', `Não é possível estender sessão encerrada: ${session.id}`)
    }
    if (this.isCountdownlessSession(session)) {
      throw new DomainError(
        'rule_violation',
        'Sessão sem contagem regressiva não precisa de extensão de tempo.'
      )
    }

    this.assertBookingAllocation({
      stationIds: [session.stationId],
      from: this.projectedExtensionStart(session),
      requestedMs: input.addMs
    })

    const updated: ClientSession = { ...session }

    if (updated.status === 'paused_incident') {
      updated.pausedRemainingMs = (updated.pausedRemainingMs ?? 0) + input.addMs
    } else if (updated.status === 'expired_unacked') {
      updated.expectedEndAt = this.now() + input.addMs
      updated.status = 'active'
    } else {
      updated.expectedEndAt += input.addMs
    }

    return this.db.updateSession(updated)
  }

  private finishSessionRecord(
    sessionId: string,
    finishReason: SessionFinishReason = 'manual'
  ): ClientSession {
    this.requireSession(sessionId)
    const finished = this.db.finishSession(sessionId, finishReason, this.now())
    this.releaseBookingForSession(sessionId)
    return finished
  }

  // Encerrar a última sessão vinculada conclui a reserva (Seção 4.6).
  private releaseBookingForSession(sessionId: string): void {
    const now = this.now()
    const links = this.db
      .listBookingSessions()
      .filter((link) => link.sessionId === sessionId && link.releasedAt === null)
    for (const link of links) {
      this.db.releaseBookingSession(link.bookingId, sessionId, now)
      const stillOpen = this.db
        .listBookingSessions(link.bookingId)
        .filter((item) => item.releasedAt === null)
      const booking = this.db.getBookingById(link.bookingId)
      if (booking && booking.status === 'active' && stillOpen.length === 0) {
        this.db.updateBookingStatus(link.bookingId, 'completed', now)
      }
    }
  }

  // O vínculo booking_sessions acompanha a troca de estação (Seção 4.8).
  private followBookingStation(sessionId: string, stationId: string): void {
    const links = this.db
      .listBookingSessions()
      .filter((link) => link.sessionId === sessionId && link.releasedAt === null)
    for (const link of links) {
      if (link.stationId !== stationId) {
        this.db.insertBookingSession({ ...link, stationId })
      }
    }
  }
}
