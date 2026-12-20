import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  CircleAlert,
  Clock,
  Flag,
  Loader2,
  Monitor,
  Plus,
  ShieldAlert,
  Timer,
  TriangleAlert,
  Volume2,
  VolumeX,
  Wrench
} from 'lucide-react'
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

export default function AlertModal() {
  const [alerts, setAlerts] = useState<AlertQueueItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  // Estado por sessionId.
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({})
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({})
  const [incidentOpenIds, setIncidentOpenIds] = useState<Record<string, boolean>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const seenIdsRef = useRef<Set<string>>(new Set())

  // Carrega a fila inicial e assina atualizações push do main.
  useEffect(() => {
    const api = window.gamerxp
    if (!api) {
      setError('API local indisponível — janela de alerta em modo isolado.')
      return
    }

    let cancelled = false
    let receivedPush = false
    api
      .listAlerts()
      .then((items) => {
        if (!cancelled && !receivedPush) {
          setAlerts(items)
          setError(null)
        }
      })
      .catch(() => {
        if (!cancelled && !receivedPush) setError('Não foi possível carregar a fila de alertas.')
      })

    const unsubscribe = api.onAlertsUpdate((items) => {
      receivedPush = true
      setAlerts(Array.isArray(items) ? items : [])
      setError(null)
    })

    return () => {
      cancelled = true
      if (typeof unsubscribe === 'function') unsubscribe()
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

    if (alerts.length > 0 && !muted) {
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
  }, [alerts.length, muted])

  // Novo sessionId na fila reativa automaticamente o alarme.
  useEffect(() => {
    let hasNew = false
    for (const alert of alerts) {
      if (!seenIdsRef.current.has(alert.sessionId)) {
        seenIdsRef.current.add(alert.sessionId)
        hasNew = true
      }
    }
    if (hasNew) setMuted(false)
  }, [alerts])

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

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-rose-500/40 bg-gradient-to-r from-rose-950/80 via-rose-950/40 to-slate-950 px-5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-300">
          <TriangleAlert size={22} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-bold tracking-tight text-rose-50">
            Tempo Esgotado — Aguardando Confirmação
          </h1>
          <p className="truncate text-[11px] text-rose-200/70">
            Janela bloqueante · confirme todos os alertas para fechá-la
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-rose-400/40 bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-100">
            {alerts.length} {alerts.length === 1 ? 'alerta' : 'alertas'} na fila
          </span>
          <button
            type="button"
            onClick={() => setMuted((prev) => !prev)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
              muted
                ? 'border-amber-400/50 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
                : 'border-slate-600 bg-slate-800/80 text-slate-100 hover:bg-slate-700/80'
            )}
          >
            {muted ? <Volume2 size={14} /> : <VolumeX size={14} />}
            {muted ? 'Reativar Som' : 'Silenciar Som'}
          </button>
        </div>
      </header>

      {muted && alerts.length > 0 && (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-400/40 bg-amber-500/15 px-5 py-2 text-xs font-semibold text-amber-100">
          <TriangleAlert size={14} className="shrink-0 text-amber-300" />
          <span>Som silenciado — confirme todos os alertas abaixo para fechar esta janela</span>
        </div>
      )}

      <main className="min-h-0 flex-1 overflow-y-auto p-4">
        {error && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-100">
            <CircleAlert size={14} className="shrink-0" /> {error}
          </div>
        )}

        {alerts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-400">
              <ShieldAlert size={22} />
            </div>
            <p className="text-sm font-semibold text-slate-200">Nenhum alerta pendente</p>
            <p className="max-w-sm text-xs leading-relaxed text-slate-400">
              Esta janela fecha automaticamente quando não há sessões com tempo esgotado aguardando decisão.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {alerts.map((alert) => {
              const busy = Boolean(busyIds[alert.sessionId])
              const itemError = itemErrors[alert.sessionId]
              const incidentOpen = Boolean(incidentOpenIds[alert.sessionId])
              const reason = reasons[alert.sessionId] ?? ''
              const delayMs = Math.max(0, now - alert.expectedEndAt)

              return (
                <li
                  key={alert.sessionId}
                  className="rounded-xl border border-rose-500/40 bg-gradient-to-br from-rose-950/45 via-slate-900 to-slate-900 p-4 shadow-lg shadow-black/40"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-200">
                      <Flag size={18} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-bold leading-tight text-rose-50">
                        {alert.customerName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-300">
                        <Monitor size={12} className="shrink-0 text-slate-400" />
                        <span className="truncate font-medium">{alert.stationName}</span>
                        <span className="text-slate-600">•</span>
                        <span className="shrink-0">{CATEGORY_LABELS[alert.stationCategory]}</span>
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 text-[11px] text-rose-200/80">
                        <Clock size={12} className="shrink-0" /> expirado às {formatTime(alert.expectedEndAt)}
                      </p>
                    </div>

                    <div className="shrink-0 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-right">
                      <p className="flex items-center justify-end gap-1 text-[10px] font-semibold uppercase tracking-wider text-rose-200/80">
                        <Timer size={11} /> Atraso
                      </p>
                      <p className="text-2xl font-black leading-none tabular-nums text-rose-100">
                        {formatDelay(delayMs)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAck(alert.sessionId, 'finish')}
                      className={cn(
                        'col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400',
                        busy && 'cursor-not-allowed opacity-50'
                      )}
                    >
                      {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                      Confirmar e Encerrar
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAck(alert.sessionId, 'extend', EXTEND_15_MIN)}
                      className={cn(
                        'inline-flex items-center justify-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/15 px-2 py-2.5 text-xs font-semibold text-rose-50 transition-colors hover:bg-rose-500/30',
                        busy && 'cursor-not-allowed opacity-50'
                      )}
                    >
                      <Plus size={13} /> 15 min
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAck(alert.sessionId, 'extend', EXTEND_30_MIN)}
                      className={cn(
                        'inline-flex items-center justify-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/15 px-2 py-2.5 text-xs font-semibold text-rose-50 transition-colors hover:bg-rose-500/30',
                        busy && 'cursor-not-allowed opacity-50'
                      )}
                    >
                      <Plus size={13} /> 30 min
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAck(alert.sessionId, 'extend', EXTEND_60_MIN)}
                      className={cn(
                        'inline-flex items-center justify-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/15 px-2 py-2.5 text-xs font-semibold text-rose-50 transition-colors hover:bg-rose-500/30',
                        busy && 'cursor-not-allowed opacity-50'
                      )}
                    >
                      <Plus size={13} /> 1 hora
                    </button>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setIncidentOpenIds((prev) => ({
                          ...prev,
                          [alert.sessionId]: !prev[alert.sessionId]
                        }))
                      }
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/20',
                        busy && 'cursor-not-allowed opacity-50'
                      )}
                    >
                      <Wrench size={13} />
                      Incidente (Repor Tempo Inicial)
                    </button>
                  </div>

                  {incidentOpen && (
                    <div className="mt-3 space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/90">
                        Motivo do incidente · repõe o tempo inicial da sessão
                      </p>

                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_REASONS.map((quickReason) => {
                          const selected = reason === quickReason
                          return (
                            <button
                              key={quickReason}
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                setReasons((prev) => ({ ...prev, [alert.sessionId]: quickReason }))
                              }
                              className={cn(
                                'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                                selected
                                  ? 'border-amber-300 bg-amber-400/25 text-amber-50'
                                  : 'border-amber-500/30 bg-slate-900/60 text-amber-100/85 hover:bg-amber-500/15',
                                busy && 'cursor-not-allowed opacity-50'
                              )}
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
                        placeholder="Descreva o incidente ou escolha um motivo acima"
                        onChange={(event) =>
                          setReasons((prev) => ({ ...prev, [alert.sessionId]: event.target.value }))
                        }
                        className="w-full rounded-md border border-amber-500/30 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-amber-400/70 disabled:opacity-50"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy || reason.trim().length === 0}
                          onClick={() => void handleIncident(alert.sessionId)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300',
                            (busy || reason.trim().length === 0) && 'cursor-not-allowed opacity-50'
                          )}
                        >
                          {busy ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />}
                          Confirmar Incidente
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setIncidentOpenIds((prev) => omitKey(prev, alert.sessionId))}
                          className={cn(
                            'rounded-lg border border-slate-600 bg-slate-800/70 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700/70',
                            busy && 'cursor-not-allowed opacity-50'
                          )}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  {itemError && (
                    <div className="mt-2 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
                      <CircleAlert size={13} className="shrink-0" /> {itemError}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </main>

      <footer className="flex h-8 shrink-0 items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/70 px-5 text-[10px] text-slate-400">
        <span className="truncate">Janela bloqueante · monitor primário · sempre no topo</span>
        <span className="shrink-0">Alarme local · 100% offline</span>
      </footer>
    </div>
  )
}
