import { useEffect, useState } from 'react'
import { CircleAlert, MonitorPlay, Radio, WifiOff } from 'lucide-react'
import type { GamerXpApi } from '@shared/ipc'
import type { HudState } from '@shared/types'

/** API exposta pelo preload. Cast local evita depender do .d.ts da Fase F1.2. */
function getApi(): GamerXpApi | undefined {
  return (window as unknown as { gamerxp?: GamerXpApi }).gamerxp
}

function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

export default function HudOutput() {
  const [hud, setHud] = useState<HudState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const api = getApi()

    if (!api) {
      setError('API local indisponível — saída de HUD em modo isolado.')
      return
    }

    let cancelled = false
    api
      .getHudState()
      .then((state) => {
        if (!cancelled) setHud(state)
      })
      .catch(() => {
        if (!cancelled) setError('Não foi possível carregar o estado do HUD.')
      })

    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-black text-slate-100">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(16,185,129,0.07),transparent_60%)]" />

      <div className="relative aspect-video w-full max-w-[96vw] overflow-hidden rounded-sm border border-slate-800 bg-slate-950 shadow-2xl shadow-black">
        <div className="flex h-12 items-center gap-3 border-b border-slate-800 bg-slate-900/60 px-6">
          <Radio size={15} className="shrink-0 text-emerald-400" />
          <span className="truncate text-[11px] font-semibold uppercase tracking-widest text-slate-300">
            HUD ao vivo · {hud?.templateId ?? '—'}
          </span>
          <span className="ml-auto shrink-0 text-[11px] text-slate-500">{hud?.seriesFormat ?? '—'}</span>
          <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-200">
            {formatClock(hud?.clockSeconds ?? 0)}
          </span>
        </div>

        <div className="flex h-[calc(100%-3rem-2.5rem)] flex-col items-center justify-center gap-6 px-8">
          <p className="text-center text-xs uppercase tracking-[0.3em] text-slate-500">
            {hud?.tournamentName || 'Aguardando dados da partida'}
          </p>

          <div className="flex w-full max-w-4xl items-center justify-center gap-6">
            <div className="min-w-0 flex-1 text-right">
              <p className="truncate text-xl font-bold tracking-tight text-slate-100 sm:text-3xl">
                {hud?.teamA.name ?? 'TIME A'}
              </p>
              <p className="truncate text-[11px] uppercase tracking-widest text-slate-500">{hud?.teamA.tag ?? 'AAA'}</p>
            </div>
            <div className="flex shrink-0 items-center gap-4">
              <span className="text-4xl font-black tabular-nums text-emerald-300 sm:text-6xl">
                {hud?.teamA.score ?? 0}
              </span>
              <span className="text-xl text-slate-700">:</span>
              <span className="text-4xl font-black tabular-nums text-sky-300 sm:text-6xl">
                {hud?.teamB.score ?? 0}
              </span>
            </div>
            <div className="min-w-0 flex-1 text-left">
              <p className="truncate text-xl font-bold tracking-tight text-slate-100 sm:text-3xl">
                {hud?.teamB.name ?? 'TIME B'}
              </p>
              <p className="truncate text-[11px] uppercase tracking-widest text-slate-500">{hud?.teamB.tag ?? 'BBB'}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <MonitorPlay size={13} />
            <span>{hud?.currentMap || 'Mapa não definido'}</span>
            <span className="text-slate-700">•</span>
            <span>Rodada {hud?.currentRound ?? 0}</span>
          </div>
        </div>

        <div className="flex h-10 items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/60 px-6 text-[10px] text-slate-500">
          <span className="truncate">Templates esports isolados · Fase 4</span>
          <span className="flex shrink-0 items-center gap-1.5">
            <WifiOff size={11} className="text-emerald-400" /> 100% local
          </span>
        </div>
      </div>

      {error && (
        <div className="absolute bottom-3 left-1/2 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-full border border-amber-500/20 bg-amber-500/5 px-4 py-1.5 text-[11px] text-amber-200/80">
          <CircleAlert size={12} className="shrink-0" />
          <span className="truncate">{error}</span>
        </div>
      )}
    </div>
  )
}
