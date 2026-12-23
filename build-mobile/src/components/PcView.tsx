// Aba "PC": recursos e telemetria do computador da Place.
import { RefreshCw, ScrollText } from 'lucide-react'
import { usePlaceTelemetry } from '../hooks/usePlaceTelemetry'
import type { PlaceTelemetry, PlaceTelemetryPoint, SavedPlace } from '../types/place'
import { formatAge, formatBytesLarge, formatUptime, resourceLevel } from './pcFormat'
import { EmptyState, SecondaryButton } from './ui'

export interface PcViewProps {
  place: SavedPlace
  // Relógio estimado do PC, para a idade da última leitura.
  nowMs: number
  onOpenLogs: () => void
}

const PLATFORMS: Record<string, string> = { win32: 'Windows', linux: 'Linux', darwin: 'macOS' }

const LEVELS = {
  ok: { label: '', text: 'text-ink-50', bar: 'bg-brand-400' },
  warning: { label: 'Atenção', text: 'text-amber-300', bar: 'bg-amber-400' },
  urgent: { label: 'Urgente', text: 'text-rose-300', bar: 'bg-rose-400' }
}

function Meter({ label, pct, detail }: { label: string; pct: number | null; detail?: string }) {
  const level = LEVELS[resourceLevel(pct)]
  return (
    <div className="py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold text-ink-100">{label}</span>
        <span className={`text-right ${level.text}`}>
          {level.label ? <span className="mr-2 text-xs font-bold uppercase">{level.label}</span> : null}
          {pct === null ? (
            <span className="text-sm text-ink-400">sem leitura</span>
          ) : (
            <span className="gx-clock text-2xl">{Math.round(pct)}%</span>
          )}
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-800" aria-hidden>
        <div
          className={`h-full origin-left transition-transform duration-500 ease-gx ${level.bar}`}
          style={{ transform: `scaleX(${Math.min(100, Math.max(0, pct ?? 0)) / 100})` }}
        />
      </div>
      {detail ? <p className="mt-1 text-xs text-ink-400">{detail}</p> : null}
    </div>
  )
}

// Trechos contínuos: uma leitura nula abre um vão em vez de virar zero.
function linePath(values: Array<number | null>): string {
  const step = values.length > 1 ? 100 / (values.length - 1) : 0
  let path = ''
  let drawing = false
  values.forEach((value, index) => {
    if (value === null) {
      drawing = false
      return
    }
    const y = 40 - (Math.min(100, Math.max(0, value)) / 100) * 40
    path += `${drawing ? 'L' : 'M'}${(index * step).toFixed(2)} ${y.toFixed(2)} `
    drawing = true
  })
  return path
}

function HistoryChart({ history }: { history: PlaceTelemetryPoint[] }) {
  if (history.length < 2) {
    return <p className="text-xs text-ink-400">O gráfico aparece após algumas leituras.</p>
  }
  const span = history[history.length - 1].at - history[0].at
  return (
    <figure>
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-28 w-full border-b border-ink-700 text-ink-700"
        role="img"
        aria-label="Histórico de uso de CPU e memória, de 0 a 100%"
      >
        {[0, 20].map((y) => (
          <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="currentColor" vectorEffect="non-scaling-stroke" />
        ))}
        <path
          d={linePath(history.map((point) => point.memoryPct))}
          fill="none"
          className="stroke-royal-300"
          strokeWidth="2"
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={linePath(history.map((point) => point.cpuPct))}
          fill="none"
          className="stroke-brand-400"
          strokeWidth="2"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-300">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-5 bg-brand-400" aria-hidden />
          CPU
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-5 border-t-2 border-dashed border-royal-300" aria-hidden />
          Memória
        </span>
        <span className="ml-auto text-ink-400">{span < 60_000 ? 'menos de 1 min' : `últimos ${formatUptime(span)}`} · 0 a 100%</span>
      </figcaption>
    </figure>
  )
}

function Details({ telemetry }: { telemetry: PlaceTelemetry }) {
  const { host, app, server } = telemetry
  const rows: Array<[string, string]> = [
    ['PC ligado há', formatUptime(host.uptimeMs)],
    ['App aberto há', formatUptime(app.uptimeMs)],
    ['Nome do PC', host.hostname],
    ['Sistema', `${PLATFORMS[host.platform] ?? host.platform} ${host.osRelease} (${host.arch})`],
    ['Processador', `${host.cpuModel} · ${host.cpuCores} threads`],
    ['Versão do GamerXP', app.version],
    ['Banco de dados', app.dbOk ? 'OK' : 'Com falha'],
    ['Memória usada pelo app', formatBytesLarge(app.memoryBytes)],
    ['Celulares conectados', String(server.connectedClients)],
    ['Pedidos / erros', `${server.requestsTotal} / ${server.errorsTotal}`]
  ]
  return (
    <dl className="divide-y divide-ink-700/50 border-y border-ink-700/50">
      {rows.map(([term, value]) => (
        <div key={term} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="shrink-0 text-xs text-ink-400">{term}</dt>
          <dd
            className={`min-w-0 break-words text-right text-sm ${
              term === 'Banco de dados' && !app.dbOk ? 'font-bold text-rose-300' : 'text-ink-100'
            }`}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function PcView({ place, nowMs, onOpenLogs }: PcViewProps) {
  const { telemetry, status, refresh } = usePlaceTelemetry(place, true)

  return (
    <div className="gx-enter flex flex-col gap-4">
      <div className="flex gap-2">
        <SecondaryButton onClick={onOpenLogs} className="flex-1 active:scale-[0.98]">
          <ScrollText className="h-4 w-4" aria-hidden />
          Ver log
        </SecondaryButton>
        <SecondaryButton onClick={refresh} aria-label="Atualizar telemetria" className="w-11 active:scale-90">
          <RefreshCw className="h-4 w-4" aria-hidden />
        </SecondaryButton>
      </div>

      <div aria-live="polite">
        {status === 'unsupported' ? (
          <p className="text-sm font-semibold text-amber-200">Atualize o GamerXP neste PC para ver a telemetria.</p>
        ) : null}
        {status === 'error' ? (
          <p className="text-sm text-amber-200">
            {telemetry
              ? `Sem resposta do PC. Mostrando a leitura de ${formatAge(nowMs - telemetry.sampledAt)} atrás.`
              : 'Não foi possível ler a telemetria deste PC.'}
          </p>
        ) : null}
      </div>

      {telemetry && status !== 'unsupported' ? (
        <>
          <div className="divide-y divide-ink-700/50">
            <Meter label="CPU" pct={telemetry.cpu.usagePct} />
            <Meter
              label="Memória"
              pct={telemetry.memory.usagePct}
              detail={`${formatBytesLarge(telemetry.memory.usedBytes)} de ${formatBytesLarge(telemetry.memory.totalBytes)}`}
            />
            <Meter
              label="Disco"
              pct={telemetry.disk?.usagePct ?? null}
              detail={
                telemetry.disk
                  ? `${formatBytesLarge(telemetry.disk.usedBytes)} de ${formatBytesLarge(telemetry.disk.totalBytes)}`
                  : undefined
              }
            />
          </div>
          <HistoryChart history={telemetry.history} />
          <Details telemetry={telemetry} />
        </>
      ) : status === 'loading' ? (
        <div className="relative h-1 overflow-hidden rounded-full bg-ink-800" role="status" aria-label="Lendo o PC">
          <span className="gx-sweep" />
        </div>
      ) : status !== 'unsupported' ? (
        <EmptyState
          icon={<RefreshCw className="h-6 w-6" aria-hidden />}
          title="Sem leitura"
          description="Verifique se o PC está ligado e toque em atualizar."
        />
      ) : null}
    </div>
  )
}
