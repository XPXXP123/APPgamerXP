// Formatação compartilhada entre as telas mobile (datas, durações e rótulos).
import type {
  BookingStatus,
  ClientSession,
  DailyCsvFileStatus,
  IncidentAction,
  SessionMode,
  SessionStatus,
  StationCategory,
  SubscriberStatus
} from '../types/place'

const pad = (value: number): string => String(Math.floor(value)).padStart(2, '0')

export function formatClock(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatDateTime(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatDurationMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60_000))
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  if (hours === 0) return `${minutes}min`
  if (minutes === 0) return `${hours}h`
  return `${hours}h ${pad(minutes)}min`
}

export function formatCountdown(remainingMs: number): string {
  const overtime = remainingMs < 0
  const totalSeconds = Math.floor(Math.abs(remainingMs) / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const clock = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
  return overtime ? `+${clock}` : clock
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}

// Converte timestamp local para o valor aceito por <input type="datetime-local">.
export function toDateTimeLocalValue(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// Interpreta o valor de <input type="datetime-local"> no fuso local do dispositivo.
export function fromDateTimeLocalValue(value: string): number | null {
  if (!value.trim()) return null
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) ? parsed.getTime() : null
}

export const CATEGORY_LABELS: Record<StationCategory, string> = {
  pc: 'PC',
  console: 'Console',
  vr: 'VR',
  vr_console: 'VR Console',
  kart_kard: 'Kart / Kard'
}

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  scheduled: 'Agendada',
  active: 'Ativa',
  late_unacked: 'Atrasada',
  completed: 'Concluída',
  canceled: 'Cancelada',
  no_show: 'No-Show',
  expired_unacked: 'Expirada'
}

export const CSV_STATUS_LABELS: Record<DailyCsvFileStatus, string> = {
  valid: 'Válido',
  warnings: 'Avisos',
  corrupt: 'Corrompido'
}

export const SUBSCRIBER_STATUS_LABELS: Record<SubscriberStatus, string> = {
  active: 'Ativa',
  paused: 'Pausada',
  expired: 'Vencida'
}

export const INCIDENT_ACTION_LABELS: Record<IncidentAction, string> = {
  reset_initial_time: 'Repor tempo inicial',
  pause: 'Pausa',
  resume: 'Retomada',
  station_swap: 'Troca de estação',
  bonus_time: 'Tempo bônus'
}

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  active: 'Em andamento',
  paused_incident: 'Pausada por incidente',
  expired_unacked: 'Expirada sem confirmação',
  finished: 'Encerrada'
}

export const SESSION_MODE_LABELS: Record<SessionMode, string> = {
  timed: 'Tempo controlado',
  unlimited: 'Ilimitada',
  subscriber: 'Assinante'
}

/** Traduz um valor cru da API; valores desconhecidos aparecem como vieram. */
export function enumLabel(labels: Record<string, string>, raw: string): string {
  return labels[raw] ?? raw
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return 'Ocorreu um erro inesperado.'
}

export function isUnlimitedSession(session: ClientSession): boolean {
  return (
    session.mode === 'unlimited' ||
    (session.mode === 'subscriber' && session.initialDurationMs === 0)
  )
}

export function sessionRemainingMs(session: ClientSession, nowMs: number): number {
  if (session.status === 'paused_incident' && session.pausedRemainingMs !== null) {
    return session.pausedRemainingMs
  }
  return session.expectedEndAt - nowMs
}
