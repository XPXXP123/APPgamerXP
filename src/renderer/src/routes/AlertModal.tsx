import { useEffect, useState } from 'react'
import {
  CircleAlert,
  Clock,
  Flag,
  Monitor,
  ShieldCheck,
  TriangleAlert,
  Users,
  VolumeX
} from 'lucide-react'
import type { GamerXpApi } from '@shared/ipc'
import type { AlertQueueItem } from '@shared/types'
import { cn } from '../lib/cn'

/** API exposta pelo preload. Cast local evita depender do .d.ts da Fase F1.2. */
function getApi(): GamerXpApi | undefined {
  return (window as unknown as { gamerxp?: GamerXpApi }).gamerxp
}

function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts))
}

export default function AlertModal() {
  const [alerts, setAlerts] = useState<AlertQueueItem[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const api = getApi()

    if (!api) {
      setError('API local indisponível — janela de alerta em modo isolado.')
      return
    }

    let cancelled = false
    api
      .listAlerts()
      .then((items) => {
        if (!cancelled) setAlerts(items)
      })
      .catch(() => {
        if (!cancelled) setError('Não foi possível carregar a fila de alertas.')
      })

    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-rose-500/30 bg-rose-950/30 px-6">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
          <TriangleAlert size={22} />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-base font-bold tracking-tight text-rose-100">
            Tempo Esgotado — Aguardando Confirmação
          </h1>
          <p className="truncate text-[11px] text-rose-200/60">
            Janela de prioridade máxima · confirmação obrigatória do operador
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-200">
            {alerts.length} {alerts.length === 1 ? 'alerta' : 'alertas'} na fila
          </span>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(244,63,94,0.07),transparent_60%)]" />

        <main className="relative h-full overflow-y-auto p-6">
          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-4 py-2 text-xs text-amber-200/80">
              <CircleAlert size={13} className="shrink-0" /> {error}
            </div>
          )}

          <div className="mx-auto max-w-3xl space-y-4">
            <section className="gx-panel border-rose-500/20">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold">Fila de alertas</h2>
                  <p className="text-xs text-slate-500">Sessões com tempo esgotado aguardando decisão</p>
                </div>
                <span className="gx-badge">
                  <ShieldCheck size={12} /> Pronto para Fase 2
                </span>
              </div>

              <div className="p-5">
                {alerts.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-500">
                      <Users size={22} />
                    </div>
                    <p className="text-sm font-medium text-slate-300">Nenhum alerta pendente</p>
                    <p className="max-w-sm text-xs leading-relaxed text-slate-500">
                      Quando uma sessão expirar sem confirmação, ela aparecerá aqui para tratamento imediato.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {alerts.map((alert) => (
                      <li
                        key={alert.sessionId}
                        className="flex flex-wrap items-center gap-3 rounded-lg border border-rose-500/20 bg-rose-500/5 px-4 py-3"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-rose-500/10 text-rose-300">
                          <Flag size={16} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-rose-100">{alert.customerName}</p>
                          <p className="truncate text-xs text-slate-400">
                            {alert.stationName} · {alert.stationCategory}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-rose-200/80">
                          <Clock size={12} /> expirado às {formatTime(alert.expectedEndAt)}
                        </div>
                        <span
                          className={cn(
                            'shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                            'border-rose-500/30 bg-rose-500/10 text-rose-200'
                          )}
                        >
                          +{Math.floor(alert.expiredSinceMs / 60000)} min
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/50 px-4 py-3 text-xs text-slate-500">
              <Monitor size={14} className="shrink-0 text-sky-300" />
              <span className="flex-1">Janela sempre no topo · áudio de alarme local e ações de confirmação na Fase 2.</span>
              <span className="gx-badge shrink-0">
                <VolumeX size={12} /> Silenciar (Fase 2)
              </span>
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
