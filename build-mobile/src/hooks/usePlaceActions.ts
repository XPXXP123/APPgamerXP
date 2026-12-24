// Ações de escrita (v1.1 / allowRemoteWrites) com feedback de erro e 401.
import { useCallback, useRef, useState } from 'react'
import {
  cancelBooking,
  checkInBooking,
  createBooking,
  enableSubscriberDailyTime,
  isUnauthorizedError,
  markBookingNoShow,
  PlaceApiError
} from '../lib/placeClient'
import type {
  Booking,
  CheckInBookingInput,
  CreateBookingInput,
  EnableSubscriberDailyTimeInput,
  EnableSubscriberDailyTimeResult,
  SavedPlace
} from '../types/place'

export interface UsePlaceActionsOptions {
  onSuccess?: () => void
  onUnauthorized?: (place: SavedPlace) => void
}

export interface UsePlaceActionsResult {
  blockedReason: string | null
  busyKey: string | null
  error: string | null
  clearError: () => void
  create: (input: CreateBookingInput) => Promise<Booking | null>
  checkIn: (input: CheckInBookingInput) => Promise<boolean>
  cancel: (bookingId: string) => Promise<boolean>
  noShow: (bookingId: string) => Promise<boolean>
  enableSubscriber: (
    input: EnableSubscriberDailyTimeInput
  ) => Promise<EnableSubscriberDailyTimeResult | null>
}

function is401(error: unknown): boolean {
  return isUnauthorizedError(error) || (error instanceof PlaceApiError && error.status === 401)
}

export function usePlaceActions(
  place: SavedPlace | null,
  options: UsePlaceActionsOptions = {}
): UsePlaceActionsResult {
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const blockedReason = place ? null : 'Sem acesso ao PC. Só é possível consultar os dados.'
  const [error, setError] = useState<string | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options

  const run = useCallback(
    async <T,>(
      key: string,
      action: (target: SavedPlace) => Promise<T>
    ): Promise<T | null> => {
      if (!place) {
        setError(blockedReason)
        return null
      }
      setBusyKey(key)
      setError(null)
      try {
        const result = await action(place)
        optionsRef.current.onSuccess?.()
        return result
      } catch (cause: unknown) {
        if (is401(cause)) {
          setError('Token revogado. Re-pareie o dispositivo.')
          optionsRef.current.onUnauthorized?.(place)
        } else {
          setError(cause instanceof Error && cause.message
            ? `Não foi possível salvar. ${cause.message}`
            : 'Não foi possível salvar. Tente de novo.')
        }
        return null
      } finally {
        setBusyKey(null)
      }
    },
    [place, blockedReason]
  )

  const create = useCallback(
    (input: CreateBookingInput) => run('create-booking', (target) => createBooking(target, input)),
    [run]
  )

  const checkIn = useCallback(
    async (input: CheckInBookingInput): Promise<boolean> =>
      (await run(`checkin:${input.bookingId}`, (target) => checkInBooking(target, input))) !== null,
    [run]
  )

  const cancel = useCallback(
    async (bookingId: string): Promise<boolean> =>
      (await run(`cancel:${bookingId}`, (target) => cancelBooking(target, bookingId))) !== null,
    [run]
  )

  const noShow = useCallback(
    async (bookingId: string): Promise<boolean> =>
      (await run(`no-show:${bookingId}`, (target) => markBookingNoShow(target, bookingId))) !== null,
    [run]
  )

  const enableSubscriber = useCallback(
    (input: EnableSubscriberDailyTimeInput) =>
      run(`enable:${input.subscriberId}`, (target) => enableSubscriberDailyTime(target, input)),
    [run]
  )

  return {
    blockedReason,
    busyKey,
    error,
    clearError: () => setError(null),
    create,
    checkIn,
    cancel,
    noShow,
    enableSubscriber
  }
}
