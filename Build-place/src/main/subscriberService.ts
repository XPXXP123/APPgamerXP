// Sistema de assinantes com ativação de tempo diário (Seção 5.7).
// Módulo puro de domínio/banco: ZERO imports de electron (roda no Node/Vitest).
import type {
  ClientSession,
  CreateSubscriberInput,
  EnableSubscriberDailyTimeInput,
  EnableSubscriberDailyTimeResult,
  StationCategory,
  Subscriber,
  SubscriberDailyUsage,
  SubscriberStatus,
  SubscriberWithTodayUsage,
  UpdateSubscriberInput
} from '../shared/types'
import { MIN_BOOKING_SESSION_MS } from '../shared/place'
import type { BookingEngine } from './bookingEngine'
import { getEndOfLocalDayMs } from './db'
import type { GamerXpDatabase } from './db'
import { getLocalDateKey } from './dailyHistory'

export type SubscriberErrorCode =
  | 'invalid_payload'
  | 'not_found'
  | 'conflict'
  | 'rule_violation'

export class SubscriberError extends Error {
  readonly code: SubscriberErrorCode
  readonly details: Record<string, unknown> | undefined

  constructor(code: SubscriberErrorCode, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'SubscriberError'
    this.code = code
    this.details = details
  }
}

export interface SubscriberServiceOptions {
  db: GamerXpDatabase
  bookings: BookingEngine
  now?: () => number
}

// Saldo mínimo para abrir uma nova sessão com cota fixa (Seção 5.7).
const MIN_DAILY_BALANCE_MS = 60_000
const VALID_STATUSES: ReadonlySet<SubscriberStatus> = new Set(['active', 'paused', 'expired'])
const VALID_CATEGORIES: ReadonlySet<StationCategory> = new Set([
  'pc',
  'console',
  'vr',
  'vr_console',
  'kart_kard'
])

function normalizeCategories(raw: unknown): StationCategory[] {
  if (!Array.isArray(raw)) return []
  const result: StationCategory[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const category = item as StationCategory
    if (!VALID_CATEGORIES.has(category) || result.includes(category)) continue
    result.push(category)
  }
  return result
}

function normalizeQuota(value: number | null | undefined): number | null {
  if (value === undefined || value === null) return null
  if (!Number.isFinite(value) || value < 0) {
    throw new SubscriberError('invalid_payload', 'Cota diária inválida.')
  }
  return Math.floor(value)
}

export class SubscriberService {
  private readonly db: GamerXpDatabase
  private readonly bookings: BookingEngine
  private readonly now: () => number

  constructor(options: SubscriberServiceOptions) {
    this.db = options.db
    this.bookings = options.bookings
    this.now = options.now ?? (() => Date.now())
  }

  // -------------------------------------------------------------------------
  // Cadastro
  // -------------------------------------------------------------------------

  listSubscribers(nowMs?: number): SubscriberWithTodayUsage[] {
    const now = nowMs ?? this.now()
    const dateKey = getLocalDateKey(now)
    const openSessions = this.db.listSessions(false)

    return this.db.listSubscribers().map((subscriber) => {
      const stored = this.db.getSubscriberDailyUsage(subscriber.id, dateKey)
      const today: SubscriberDailyUsage = stored ?? {
        subscriberId: subscriber.id,
        dateKey,
        quotaMs: subscriber.dailyQuotaMs,
        usedMs: 0,
        activeSessionId: null,
        enabledAt: null,
        lastUpdatedAt: now
      }
      const active = openSessions.find(
        (session) => session.subscriberId === subscriber.id && session.mode === 'subscriber'
      )
      const liveUsedMs = today.usedMs + (active ? this.liveConsumedMs(active, now) : 0)
      const remainingMs =
        subscriber.dailyQuotaMs === null
          ? null
          : Math.max(0, subscriber.dailyQuotaMs - liveUsedMs)
      const activeStation = active ? this.db.getStation(active.stationId) : null

      return {
        subscriber,
        today: { ...today, quotaMs: subscriber.dailyQuotaMs },
        liveUsedMs,
        remainingMs,
        isEnabledNow: active !== undefined,
        activeStationName: activeStation?.name ?? null
      }
    })
  }

  getSubscriber(id: string): Subscriber | null {
    return this.db.getSubscriber(id)
  }

  createSubscriber(input: CreateSubscriberInput): Subscriber {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (name.length === 0) {
      throw new SubscriberError('invalid_payload', 'Nome do assinante é obrigatório.')
    }
    const planName = typeof input.planName === 'string' ? input.planName.trim() : ''
    if (planName.length === 0) {
      throw new SubscriberError('invalid_payload', 'Nome do plano é obrigatório.')
    }
    const status = input.status ?? 'active'
    if (!VALID_STATUSES.has(status)) {
      throw new SubscriberError('invalid_payload', `Status de assinante inválido: ${String(status)}`)
    }
    return this.db.createSubscriber({
      ...input,
      name,
      planName,
      dailyQuotaMs: normalizeQuota(input.dailyQuotaMs),
      allowedCategories: normalizeCategories(input.allowedCategories),
      status
    })
  }

  updateSubscriber(input: UpdateSubscriberInput): Subscriber {
    const existing = this.db.getSubscriber(input.id)
    if (!existing) {
      throw new SubscriberError('not_found', 'Assinante não encontrado.')
    }
    if (input.status !== undefined && !VALID_STATUSES.has(input.status)) {
      throw new SubscriberError('invalid_payload', `Status de assinante inválido: ${String(input.status)}`)
    }
    const name = input.name !== undefined ? input.name.trim() : undefined
    if (name !== undefined && name.length === 0) {
      throw new SubscriberError('invalid_payload', 'Nome do assinante é obrigatório.')
    }
    const planName = input.planName !== undefined ? input.planName.trim() : undefined
    if (planName !== undefined && planName.length === 0) {
      throw new SubscriberError('invalid_payload', 'Nome do plano é obrigatório.')
    }
    return this.db.updateSubscriber({
      ...input,
      ...(name !== undefined ? { name } : {}),
      ...(planName !== undefined ? { planName } : {}),
      ...(input.dailyQuotaMs !== undefined
        ? { dailyQuotaMs: normalizeQuota(input.dailyQuotaMs) }
        : {}),
      ...(input.allowedCategories !== undefined
        ? { allowedCategories: normalizeCategories(input.allowedCategories) }
        : {})
    })
  }

  setSubscriberStatus(id: string, status: SubscriberStatus): Subscriber {
    if (!VALID_STATUSES.has(status)) {
      throw new SubscriberError('invalid_payload', `Status de assinante inválido: ${String(status)}`)
    }
    if (!this.db.getSubscriber(id)) {
      throw new SubscriberError('not_found', 'Assinante não encontrado.')
    }
    return this.db.setSubscriberStatus(id, status)
  }

  deleteSubscriber(id: string): { ok: boolean } {
    const subscriber = this.db.getSubscriber(id)
    if (!subscriber) {
      throw new SubscriberError('not_found', 'Assinante não encontrado.')
    }
    const openSession = this.db.listSessions(false).find((session) => session.subscriberId === id)
    if (openSession) {
      throw new SubscriberError(
        'conflict',
        'Assinante está habilitado em uma sessão aberta. Encerre o dia antes de remover.'
      )
    }
    return { ok: this.db.deleteSubscriber(id) }
  }

  // -------------------------------------------------------------------------
  // Habilitar tempo diário
  // -------------------------------------------------------------------------

  enableDailyTime(input: EnableSubscriberDailyTimeInput): EnableSubscriberDailyTimeResult {
    const now = input.nowMs ?? this.now()

    return this.db.transaction(() => {
      const subscriber = this.db.getSubscriber(input.subscriberId)
      if (!subscriber) {
        throw new SubscriberError('not_found', 'Assinante não encontrado.')
      }
      if (subscriber.status !== 'active') {
        throw new SubscriberError(
          'rule_violation',
          `Assinante não está ativo (status: ${subscriber.status}).`
        )
      }
      if (subscriber.validUntil !== null && subscriber.validUntil < now) {
        throw new SubscriberError('rule_violation', 'Assinatura vencida.')
      }

      const openSessions = this.db.listSessions(false)
      if (openSessions.some((session) => session.subscriberId === subscriber.id)) {
        throw new SubscriberError('conflict', 'Assinante já possui uma sessão aberta.')
      }

      const station = this.db.getStation(input.stationId)
      if (!station || station.active !== true) {
        throw new SubscriberError('not_found', 'Estação inexistente ou inativa.')
      }
      if (openSessions.some((session) => session.stationId === station.id)) {
        throw new SubscriberError('conflict', 'Estação já está ocupada por outra sessão.')
      }
      if (
        subscriber.allowedCategories.length > 0 &&
        !subscriber.allowedCategories.includes(station.category)
      ) {
        throw new SubscriberError(
          'rule_violation',
          `Categoria da estação (${station.category}) não permitida para este assinante.`
        )
      }

      const dateKey = getLocalDateKey(now)
      const stored = this.db.getSubscriberDailyUsage(subscriber.id, dateKey)
      const usedMs = stored?.usedMs ?? 0

      let durationMs: number
      let limitedByBooking = false
      if (subscriber.dailyQuotaMs !== null) {
        const remainingMs = subscriber.dailyQuotaMs - usedMs
        if (remainingMs < MIN_DAILY_BALANCE_MS) {
          throw new SubscriberError('rule_violation', 'Cota diária esgotada para hoje.', {
            remainingMs: Math.max(0, remainingMs)
          })
        }
        const check = this.checkAllocation(station.id, now, remainingMs)
        if (!check.allowed) {
          // Reserva futura limita a sessão, mas ainda cabe uma sessão mínima.
          if (check.maxAllocatableMs >= MIN_BOOKING_SESSION_MS) {
            durationMs = check.maxAllocatableMs
            limitedByBooking = true
          } else {
            throw new SubscriberError(
              'rule_violation',
              'Conflito com reserva futura para esta estação.',
              {
                reason: check.reason,
                nextReservationAt: check.nextReservationAt,
                maxAllocatableMs: check.maxAllocatableMs,
                stationIds: [station.id]
              }
            )
          }
        } else {
          durationMs = remainingMs
        }
      } else {
        // "Livre no dia": mesma regra de Ilimitado até 00:00 local.
        const targetMs = Math.max(0, getEndOfLocalDayMs(now) - now)
        const check = this.checkAllocation(station.id, now, targetMs)
        if (!check.allowed) {
          throw new SubscriberError(
            'rule_violation',
            'Conflito com reserva futura para esta estação.',
            {
              reason: check.reason,
              nextReservationAt: check.nextReservationAt,
              maxAllocatableMs: check.maxAllocatableMs,
              stationIds: [station.id]
            }
          )
        }
        durationMs = 0
      }

      const session = this.db.createSession({
        customerName: subscriber.name,
        stationId: station.id,
        durationMs,
        startedAt: now,
        notes: input.notes ?? null,
        groupId: null,
        mode: 'subscriber',
        subscriberId: subscriber.id
      })
      const usage = this.db.upsertSubscriberDailyUsage({
        subscriberId: subscriber.id,
        dateKey,
        quotaMs: subscriber.dailyQuotaMs,
        usedMs,
        activeSessionId: session.id,
        enabledAt: now,
        lastUpdatedAt: now
      })

      return {
        session,
        usage,
        durationMs: session.initialDurationMs,
        limitedByBooking
      }
    })
  }

  // Hook de encerramento: soma o tempo consumido no dia local da sessão.
  recordSessionUsage(session: ClientSession, endedAt?: number): SubscriberDailyUsage | null {
    return this.db.recordSubscriberSessionUsage(session, endedAt ?? this.now())
  }

  // -------------------------------------------------------------------------
  // Helpers internos
  // -------------------------------------------------------------------------

  private checkAllocation(
    stationId: string,
    from: number,
    requestedMs: number
  ): ReturnType<BookingEngine['canAllocateNow']> {
    try {
      return this.bookings.canAllocateNow({
        mode: 'specific_stations',
        stationIds: [stationId],
        from,
        requestedMs
      })
    } catch (error) {
      throw new SubscriberError(
        'rule_violation',
        error instanceof Error ? error.message : 'Falha ao consultar disponibilidade.'
      )
    }
  }

  // Tempo já consumido da sessão aberta até `now` (para exibição ao vivo).
  private liveConsumedMs(session: ClientSession, now: number): number {
    if (session.initialDurationMs === 0) {
      return Math.max(0, now - session.startedAt)
    }
    const remaining =
      session.status === 'paused_incident'
        ? Math.max(0, session.pausedRemainingMs ?? 0)
        : Math.max(0, session.expectedEndAt - now)
    return Math.min(session.initialDurationMs, Math.max(0, session.initialDurationMs - remaining))
  }
}
