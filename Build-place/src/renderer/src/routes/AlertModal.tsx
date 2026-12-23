import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CheckCircle2,
  CircleAlert,
  Loader2,
  Monitor,
  Plus,
  ShieldAlert,
  TriangleAlert,
  UserX,
  Volume2,
  VolumeX,
  Wrench,
  X
} from 'lucide-react'
import { BOOKING_LATE_ALERT_MS, type BookingAlertItem } from '@shared/place'
import type { AlertQueueItem, StationCategory } from '@shared/types'
import { cn } from '../lib/cn'

const ALARM_SOUND_SRC = './assets/sounds/alarm-expired.wav'
const EXTEND_15_MIN = 15 * 60 * 1000
const EXTEND_30_MIN = 30 * 60 * 1000
const EXTEND_60_MIN = 60 * 60 * 1000
const QUICK_REASONS = ['PC travou', 'Queda de energia', 'Falha técnica'] as const

const CATEGORY_LABELS: Record<StationCategory, string> = {
  pc: 'PC',
  console: 'Console',
  vr: 'VR',
  vr_console: 'VR/Console',
  kart_kard: 'Kart / Kard'
}

function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
}

/** Formata atraso em +MM:SS (minutos podem passar de 99). */
function formatDelay(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `+${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function omitKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record
  const next = { ...record }
  delete next[key]
  return next
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    // Remove o prefixo técnico do IPC do Electron, mantendo a mensagem de negócio.
    return error.message.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '')
  }
  return fallback
}

type AlertTone = 'urgent' | 'attention'

/** Bloco de um alerta: quem, onde e há quanto tempo, legível de longe; ações logo abaixo. */
function AlertEntry({
  tone,
  name,
  tag,
  place,
  detail,
  clockLabel,
  clock,
  children
}: {
  tone: AlertTone
  name: string
  tag?: string
  place: string
  detail: string
  clockLabel: string
  clock: string
  children: ReactNode
}) {
  const accent = tone === 'urgent' ? 'text-rose-300' : 'text-amber-300'
  return (
    <li className="px-5 py-3">
      <div className="flex items-start gap-5">
        <div className="min-w-0 flex-1">
          <p title={name} className="line-clamp-2 break-words font-display text-3xl font-bold leading-tight text-ink-50">
            {name}
          </p>
          <p title={place} className="mt-1 flex items-center gap-2 text-xl font-semibold text-ink-100">
            <Monitor size={20} aria-hidden="true" className="shrink-0 text-ink-400" />
            <span className="truncate">{place}</span>
          </p>
          <p className="mt-1 text-sm text-ink-300">
            {tag && <span className={cn('mr-2 font-semibold', accent)}>{tag}</span>}
            {detail}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-medium text-ink-300">{clockLabel}</p>
          <p className={cn('gx-clock mt-1 text-6xl', accent)}>{clock}</p>
        </div>
      </div>
      {children}
    </li>
  )
}

function EntryError({ message }: { message: string }) {
  return (
    <p role="alert" className="mt-3 flex items-center gap-2 text-sm font-medium text-rose-200">
      <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-rose-300" /> {message}
    </p>
  )
}

export default function AlertModal() {
  const [alerts, setAlerts] = useState<AlertQueueItem[]>([])
  const [bookingAlerts, setBookingAlerts] = useState<BookingAlertItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  // Estado por sessionId.
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({})
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({})
  const [incidentOpenIds, setIncidentOpenIds] = useState<Record<string, boolean>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})

  // Estado por bookingId (ações diretas de agendamento).
  const [bookingBusyKeys, setBookingBusyKeys] = useState<Record<string, boolean>>({})
  const [bookingErrors, setBookingErrors] = useState<Record<string, string>>({})

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const seenIdsRef = useRef<Set<string>>(new Set())
  const seenBookingIdsRef = useRef<Set<string>>(new Set())

  // Carrega a fila inicial (sessões + agendamentos) e assina atualizações push do main.
  useEffect(() => {
    const api = window.gamerxp
    if (!api) {
      setError('API local indisponível — janela de alerta em modo isolado.')
      return
    }

    let cancelled = false
    let receivedSessionPush = false
    let receivedBookingPush = false

    api
      .listAlerts()
      .then((items) => {
        if (!cancelled && !receivedSessionPush) {
          setAlerts(items)
          setError(null)
        }
      })
      .catch(() => {
        if (!cancelled && !receivedSessionPush) setError('Não foi possível carregar a fila de alertas.')
      })

    api
      .listBookingAlerts()
      .then((items) => {
        if (!cancelled && !receivedBookingPush) {
          setBookingAlerts(Array.isArray(items) ? items : [])
          setError(null)
        }
      })
      .catch(() => {
        if (!cancelled && !receivedBookingPush) setError('Não foi possível carregar os alertas de reserva.')
      })

    const unsubscribe = api.onAlertsUpdate((items) => {
      receivedSessionPush = true
      setAlerts(Array.isArray(items) ? items : [])
      setError(null)
    })

    const unsubscribeBookingAlerts = api.onBookingAlertsUpdate((items) => {
      receivedBookingPush = true
      setBookingAlerts(Array.isArray(items) ? items : [])
      setError(null)
    })

    return () => {
      cancelled = true
      if (typeof unsubscribe === 'function') unsubscribe()
      if (typeof unsubscribeBookingAlerts === 'function') unsubscribeBookingAlerts()
    }
  }, [])

  // Alarme sonoro em loop (asset relativo — funciona sob file:// no .exe).
  useEffect(() => {
    const audio = new Audio(ALARM_SOUND_SRC)
    audio.loop = true
    audio.preload = 'auto'
    audioRef.current = audio

    return () => {
      audio.pause()
      try {
        audio.currentTime = 0
      } catch {
        /* noop */
      }
      audioRef.current = null
    }
  }, [])

  // Toca enquanto houver alertas e o som não estiver silenciado.
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    if (alerts.length + bookingAlerts.length > 0 && !muted) {
      if (audio.paused) {
        try {
          const playPromise = audio.play()
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
              /* autoplay bloqueado: falha silenciosa */
            })
          }
        } catch {
          /* noop */
        }
      }
    } else {
      audio.pause()
    }
  }, [alerts.length, bookingAlerts.length, muted])

  // Novo sessionId ou bookingId na fila reativa automaticamente o alarme.
  useEffect(() => {
    let hasNew = false
    for (const alert of alerts) {
      if (!seenIdsRef.current.has(alert.sessionId)) {
        seenIdsRef.current.add(alert.sessionId)
        hasNew = true
      }
    }
    for (const alert of bookingAlerts) {
      if (!seenBookingIdsRef.current.has(alert.bookingId)) {
        seenBookingIdsRef.current.add(alert.bookingId)
        hasNew = true
      }
    }
    if (hasNew) setMuted(false)
  }, [alerts, bookingAlerts])

  // Relógio local de 1s para o contador ao vivo de atraso.
  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const handleAck = useCallback(
    async (sessionId: string, resolution: 'finish' | 'extend', addMs?: number) => {
      const api = window.gamerxp
      if (!api) return

      setBusyIds((prev) => ({ ...prev, [sessionId]: true }))
      setItemErrors((prev) => omitKey(prev, sessionId))

      try {
        const result = await api.ackAlert(
          resolution === 'extend' ? { sessionId, resolution, addMs } : { sessionId, resolution }
        )
        if (result && Array.isArray(result.remainingAlerts)) {
          setAlerts(result.remainingAlerts)
        } else {
          setAlerts((prev) => prev.filter((alert) => alert.sessionId !== sessionId))
        }
        setIncidentOpenIds((prev) => omitKey(prev, sessionId))
        setReasons((prev) => omitKey(prev, sessionId))
      } catch (err) {
        setItemErrors((prev) => ({
          ...prev,
          [sessionId]: describeError(err, 'Não foi possível confirmar o alerta.')
        }))
      } finally {
        setBusyIds((prev) => omitKey(prev, sessionId))
      }
    },
    []
  )

  const handleIncident = useCallback(async (sessionId: string) => {
    const api = window.gamerxp
    if (!api) return

    const reason = (reasons[sessionId] ?? '').trim()
    if (!reason) {
      setItemErrors((prev) => ({ ...prev, [sessionId]: 'Informe o motivo do incidente.' }))
      return
    }

    setBusyIds((prev) => ({ ...prev, [sessionId]: true }))
    setItemErrors((prev) => omitKey(prev, sessionId))

    try {
      await api.applyIncident({ sessionId, action: 'reset_initial_time', reason })
      // Sessão voltou ao tempo inicial: o alerta sai da fila.
      setAlerts((prev) => prev.filter((alert) => alert.sessionId !== sessionId))
      setIncidentOpenIds((prev) => omitKey(prev, sessionId))
      setReasons((prev) => omitKey(prev, sessionId))
    } catch (err) {
      setItemErrors((prev) => ({
        ...prev,
        [sessionId]: describeError(err, 'Não foi possível registrar o incidente.')
      }))
    } finally {
      setBusyIds((prev) => omitKey(prev, sessionId))
    }
  }, [reasons])

  const handleBookingAction = useCallback(
    async (
      bookingId: string,
      action: 'checkin' | 'no_show' | 'cancel',
      mode: BookingAlertItem['mode'],
      stationIds: string[]
    ) => {
      const api = window.gamerxp
      if (!api) return

      const key = `${bookingId}:${action}`
      setBookingBusyKeys((prev) => ({ ...prev, [key]: true }))
      setBookingErrors((prev) => omitKey(prev, bookingId))

      try {
        if (action === 'checkin') {
          await api.checkInBooking({
            bookingId,
            stationIds: mode === 'specific_stations' ? stationIds : []
          })
        } else if (action === 'no_show') {
          await api.markBookingNoShow(bookingId)
        } else {
          await api.cancelBooking(bookingId)
        }
        setBookingAlerts((prev) => prev.filter((alert) => alert.bookingId !== bookingId))
      } catch (err) {
        setBookingErrors((prev) => ({
          ...prev,
          [bookingId]: describeError(err, 'Não foi possível concluir a ação sobre o agendamento.')
        }))
      } finally {
        setBookingBusyKeys((prev) => omitKey(prev, key))
      }
    },
    []
  )

  const totalAlerts = alerts.length + bookingAlerts.length

  return (
    <div className="gx-ui flex h-screen w-screen flex-col overflow-hidden">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-rose-500/50 bg-rose-950 px-5">
        <TriangleAlert size={28} aria-hidden="true" className="shrink-0 text-rose-300" />
        <div className="min-w-0 flex-1">
          <h1 className="gx-title truncate">Tempo Esgotado — Aguardando Confirmação</h1>
          <p className="truncate text-xs text-rose-100">
            <span className="font-bold">
              {totalAlerts} {totalAlerts === 1 ? 'alerta' : 'alertas'} na fila
            </span>{' '}
            · confirme todos os alertas para fechá-la
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMuted((prev) => !prev)}
          className={cn('gx-btn shrink-0', muted && 'border-amber-400 text-amber-200')}
        >
          {muted ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
          {muted ? 'Reativar Som' : 'Silenciar Som'}
        </button>
      </header>

      {muted && totalAlerts > 0 && (
        <p className="flex shrink-0 items-center gap-2 border-b border-amber-500/40 bg-amber-950 px-5 py-2 text-sm font-medium text-amber-100">
          <VolumeX size={16} aria-hidden="true" className="shrink-0 text-amber-300" />
          Som silenciado — confirme todos os alertas abaixo para fechar esta janela
        </p>
      )}

      <main className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <p className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-5 py-2.5 text-sm text-amber-100">
            <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-amber-300" /> {error}
          </p>
        )}

        {totalAlerts === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <ShieldAlert size={32} aria-hidden="true" className="text-ink-400" />
            <p className="gx-title">Nenhum alerta pendente</p>
            <p className="max-w-sm text-sm leading-relaxed text-ink-300">
              Esta janela fecha automaticamente quando não há sessões vencidas nem reservas aguardando decisão.
            </p>
          </div>
        ) : (
          <>
            {alerts.length > 0 && (
              <section aria-label="Sessões com tempo esgotado">
                {bookingAlerts.length > 0 && (
                  <h2 className="px-5 pt-3 text-sm font-semibold text-rose-200">Sessões com tempo esgotado</h2>
                )}
                <ul className="divide-y divide-ink-700">
                  {alerts.map((alert) => {
                    const busy = Boolean(busyIds[alert.sessionId])
                    const itemError = itemErrors[alert.sessionId]
                    const incidentOpen = Boolean(incidentOpenIds[alert.sessionId])
                    const reason = reasons[alert.sessionId] ?? ''
                    const delayMs = Math.max(0, now - alert.expectedEndAt)

                    return (
                      <AlertEntry
                        key={alert.sessionId}
                        tone="urgent"
                        name={alert.customerName}
                        place={`${alert.stationName} • ${CATEGORY_LABELS[alert.stationCategory]}`}
                        detail={`expirado às ${formatTime(alert.expectedEndAt)}`}
                        clockLabel="Atraso"
                        clock={formatDelay(delayMs)}
                      >
                        <div className="mt-3 grid grid-cols-[minmax(0,2.4fr)_repeat(3,minmax(0,1fr))] gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAck(alert.sessionId, 'finish')}
                            className="gx-btn gx-btn-primary min-h-13 text-lg"
                          >
                            {busy ? (
                              <Loader2 size={20} aria-hidden="true" className="animate-spin" />
                            ) : (
                              <CheckCircle2 size={20} aria-hidden="true" />
                            )}
                            Confirmar e Encerrar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAck(alert.sessionId, 'extend', EXTEND_15_MIN)}
                            className="gx-btn min-h-13 gap-1 px-2 text-lg"
                          >
                            <Plus size={18} aria-hidden="true" /> 15 min
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAck(alert.sessionId, 'extend', EXTEND_30_MIN)}
                            className="gx-btn min-h-13 gap-1 px-2 text-lg"
                          >
                            <Plus size={18} aria-hidden="true" /> 30 min
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleAck(alert.sessionId, 'extend', EXTEND_60_MIN)}
                            className="gx-btn min-h-13 gap-1 px-2 text-lg"
                          >
                            <Plus size={18} aria-hidden="true" /> 1 hora
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          aria-expanded={incidentOpen}
                          onClick={() =>
                            setIncidentOpenIds((prev) => ({
                              ...prev,
                              [alert.sessionId]: !prev[alert.sessionId]
                            }))
                          }
                          className="gx-btn gx-btn-ghost -ml-3.5 mt-1 text-amber-200"
                        >
                          <Wrench size={16} aria-hidden="true" />
                          Incidente (Repor Tempo Inicial)
                        </button>

                        {incidentOpen && (
                          <div className="mt-2 space-y-3 border-t border-ink-800 pt-3">
                            <p className="text-sm font-medium text-amber-200">
                              Motivo do incidente · repõe o tempo inicial da sessão
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {QUICK_REASONS.map((quickReason) => {
                                const selected = reason === quickReason
                                return (
                                  <button
                                    key={quickReason}
                                    type="button"
                                    disabled={busy}
                                    aria-pressed={selected}
                                    onClick={() =>
                                      setReasons((prev) => ({ ...prev, [alert.sessionId]: quickReason }))
                                    }
                                    className={cn('gx-btn', selected && 'border-amber-400 bg-amber-950 text-amber-100')}
                                  >
                                    {quickReason}
                                  </button>
                                )
                              })}
                            </div>
                            <input
                              type="text"
                              value={reason}
                              disabled={busy}
                              maxLength={200}
                              aria-label="Motivo do incidente"
                              placeholder="Descreva o incidente ou escolha um motivo acima"
                              onChange={(event) =>
                                setReasons((prev) => ({ ...prev, [alert.sessionId]: event.target.value }))
                              }
                              className="gx-field min-h-11 text-base disabled:opacity-50"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={busy || reason.trim().length === 0}
                                onClick={() => void handleIncident(alert.sessionId)}
                                className="gx-btn min-h-11 border-amber-400 bg-amber-400 text-base text-ink-950 enabled:hover:border-amber-300 enabled:hover:bg-amber-300"
                              >
                                {busy ? (
                                  <Loader2 size={18} aria-hidden="true" className="animate-spin" />
                                ) : (
                                  <Wrench size={18} aria-hidden="true" />
                                )}
                                Confirmar Incidente
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setIncidentOpenIds((prev) => omitKey(prev, alert.sessionId))}
                                className="gx-btn gx-btn-ghost min-h-11 text-base"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        )}

                        {itemError && <EntryError message={itemError} />}
                      </AlertEntry>
                    )
                  })}
                </ul>
              </section>
            )}

            {bookingAlerts.length > 0 && (
              <section
                aria-label="Agendamentos aguardando decisão"
                className={cn(alerts.length > 0 && 'border-t border-ink-700')}
              >
                {alerts.length > 0 && (
                  <h2 className="px-5 pt-3 text-sm font-semibold text-amber-200">Agendamentos aguardando decisão</h2>
                )}
                <ul className="divide-y divide-ink-700">
                  {bookingAlerts.map((alert) => {
                    const late = alert.status === 'late_unacked'
                    const busyCheckIn = Boolean(bookingBusyKeys[`${alert.bookingId}:checkin`])
                    const busyNoShow = Boolean(bookingBusyKeys[`${alert.bookingId}:no_show`])
                    const busyCancel = Boolean(bookingBusyKeys[`${alert.bookingId}:cancel`])
                    const busyAny = busyCheckIn || busyNoShow || busyCancel
                    const itemError = bookingErrors[alert.bookingId]
                    const delayMs = Math.max(
                      0,
                      now - (late ? alert.startsAt + BOOKING_LATE_ALERT_MS : alert.endsAt)
                    )
                    const scopeLabel =
                      alert.mode === 'specific_stations'
                        ? alert.stationIds.join(', ') || 'Estações reservadas'
                        : `${alert.quantity} × ${alert.category ? CATEGORY_LABELS[alert.category] : 'Estação'}`

                    return (
                      <AlertEntry
                        key={alert.bookingId}
                        tone={late ? 'attention' : 'urgent'}
                        name={alert.customerName}
                        tag={late ? 'Atraso ≥ 15 min' : 'Janela expirada'}
                        place={scopeLabel}
                        detail={`reserva ${formatTime(alert.startsAt)} – ${formatTime(alert.endsAt)}`}
                        clockLabel={late ? 'Atraso' : 'Expirada há'}
                        clock={formatDelay(delayMs)}
                      >
                        <div className="mt-3 flex gap-2">
                          {late && (
                            <button
                              type="button"
                              disabled={busyAny}
                              onClick={() =>
                                void handleBookingAction(alert.bookingId, 'checkin', alert.mode, alert.stationIds)
                              }
                              className="gx-btn gx-btn-primary min-h-13 flex-1 text-lg"
                            >
                              {busyCheckIn ? (
                                <Loader2 size={20} aria-hidden="true" className="animate-spin" />
                              ) : (
                                <CheckCircle2 size={20} aria-hidden="true" />
                              )}
                              Check-in
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyAny}
                            onClick={() =>
                              void handleBookingAction(alert.bookingId, 'no_show', alert.mode, alert.stationIds)
                            }
                            className="gx-btn min-h-13 flex-1 text-lg"
                          >
                            {busyNoShow ? (
                              <Loader2 size={20} aria-hidden="true" className="animate-spin" />
                            ) : (
                              <UserX size={20} aria-hidden="true" />
                            )}
                            No-Show
                          </button>
                          <button
                            type="button"
                            disabled={busyAny}
                            onClick={() =>
                              void handleBookingAction(alert.bookingId, 'cancel', alert.mode, alert.stationIds)
                            }
                            className="gx-btn gx-btn-ghost ml-4 min-h-13 text-base text-rose-200"
                          >
                            {busyCancel ? (
                              <Loader2 size={18} aria-hidden="true" className="animate-spin" />
                            ) : (
                              <X size={18} aria-hidden="true" />
                            )}
                            Cancelar
                          </button>
                        </div>

                        {itemError && <EntryError message={itemError} />}
                      </AlertEntry>
                    )
                  })}
                </ul>
              </section>
            )}
          </>
        )}
      </main>

      <footer className="flex h-8 shrink-0 items-center justify-between gap-3 border-t border-ink-800 px-5 text-xs text-ink-400">
        <span className="truncate">Janela bloqueante · monitor primário · sempre no topo</span>
        <span className="shrink-0">Alarme sonoro · GamerXP</span>
      </footer>
    </div>
  )
}
