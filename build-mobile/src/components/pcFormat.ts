// Formatação e limiares da aba PC.
import { formatDurationMs } from './format'

export function resourceLevel(pct: number | null): 'ok' | 'warning' | 'urgent' {
  if (pct === null || pct < 85) return 'ok'
  return pct >= 95 ? 'urgent' : 'warning'
}

export function formatBytesLarge(bytes: number): string {
  const gb = bytes / 1024 ** 3
  if (gb >= 1) return `${gb.toFixed(1).replace('.', ',')} GB`
  return `${Math.round(bytes / 1024 ** 2)} MB`
}

export function formatUptime(ms: number): string {
  const days = Math.floor(ms / 86_400_000)
  if (days === 0) return formatDurationMs(ms)
  return `${days}d ${Math.floor(ms / 3_600_000) % 24}h`
}

export function formatAge(ms: number): string {
  const safe = Math.max(0, ms)
  return safe < 60_000 ? `${Math.floor(safe / 1000)} s` : formatUptime(safe)
}
