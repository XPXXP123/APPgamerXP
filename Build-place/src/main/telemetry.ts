// Amostrador de telemetria do PC (GET /api/v1/telemetry).
// Só node:os, node:fs/promises e process. O que não foi medido vem como null.
import { statfs as nodeStatfs } from 'node:fs/promises'
import nodeOs from 'node:os'
import type { PlaceTelemetry, PlaceTelemetryPoint } from '../shared/place'

export const TELEMETRY_INTERVAL_MS = 5_000
export const TELEMETRY_HISTORY_SIZE = 60
export const DISK_CACHE_MS = 60_000

export interface TelemetryOptions {
  // Pasta cujo volume é medido (userData no app).
  diskPath: string
  intervalMs?: number
  now?: () => number
  os?: Pick<
    typeof nodeOs,
    'arch' | 'cpus' | 'freemem' | 'hostname' | 'platform' | 'release' | 'totalmem' | 'uptime'
  >
  statfs?: (path: string) => Promise<{ bsize: number; blocks: number; bavail: number }>
  proc?: { uptime: () => number; memoryUsage: () => { rss: number } }
}

// PlaceTelemetry sem o que só o servidor sabe (versão, banco e contadores).
export type TelemetryReading = Omit<PlaceTelemetry, 'app' | 'server'> & {
  process: { uptimeMs: number; memoryBytes: number }
}

interface CpuTimes {
  idle: number
  total: number
}

interface Sample {
  at: number
  cpuPct: number | null
  memory: PlaceTelemetry['memory']
}

function percent(used: number, total: number): number {
  if (total <= 0) return 0
  return Math.round(Math.min(100, Math.max(0, (used / total) * 100)) * 10) / 10
}

export class TelemetrySampler {
  private readonly diskPath: string
  private readonly intervalMs: number
  private readonly now: () => number
  private readonly os: NonNullable<TelemetryOptions['os']>
  private readonly statfs: NonNullable<TelemetryOptions['statfs']>
  private readonly proc: NonNullable<TelemetryOptions['proc']>

  private timer: ReturnType<typeof setInterval> | null = null
  private previousCpu: CpuTimes | null = null
  private latest: Sample | null = null
  private history: PlaceTelemetryPoint[] = []
  private disk: { at: number; value: Promise<PlaceTelemetry['disk']> } | null = null

  constructor(options: TelemetryOptions) {
    this.diskPath = options.diskPath
    this.intervalMs = options.intervalMs ?? TELEMETRY_INTERVAL_MS
    this.now = options.now ?? (() => Date.now())
    this.os = options.os ?? nodeOs
    this.statfs = options.statfs ?? nodeStatfs
    this.proc = options.proc ?? process
  }

  start(): void {
    if (this.timer !== null) return
    this.trySample()
    this.timer = setInterval(() => this.trySample(), this.intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer === null) return
    clearInterval(this.timer)
    this.timer = null
    // Uma diferença de CPU atravessando a pausa não diria nada sobre o agora.
    this.previousCpu = null
    this.latest = null
  }

  sample(): void {
    const at = this.now()
    const cpus = this.os.cpus()
    const current = cpus.reduce<CpuTimes>(
      (sum, { times }) => ({
        idle: sum.idle + times.idle,
        total: sum.total + times.user + times.nice + times.sys + times.idle + times.irq
      }),
      { idle: 0, total: 0 }
    )
    let cpuPct: number | null = null
    if (this.previousCpu) {
      const total = current.total - this.previousCpu.total
      if (total > 0) cpuPct = percent(total - (current.idle - this.previousCpu.idle), total)
    }
    this.previousCpu = current

    const totalBytes = this.os.totalmem()
    const usedBytes = Math.max(0, totalBytes - this.os.freemem())
    const memory = { totalBytes, usedBytes, usagePct: percent(usedBytes, totalBytes) }

    this.latest = { at, cpuPct, memory }
    this.history.push({ at, cpuPct, memoryPct: memory.usagePct })
    if (this.history.length > TELEMETRY_HISTORY_SIZE) this.history.shift()
  }

  async read(): Promise<TelemetryReading> {
    if (!this.latest) this.sample()
    const disk = await this.readDisk()
    const latest = this.latest!
    const cpus = this.os.cpus()
    return {
      sampledAt: latest.at,
      host: {
        hostname: this.os.hostname(),
        platform: this.os.platform(),
        osRelease: this.os.release(),
        arch: this.os.arch(),
        cpuModel: cpus[0]?.model.trim() ?? '',
        cpuCores: cpus.length,
        uptimeMs: Math.round(this.os.uptime() * 1000)
      },
      cpu: { usagePct: latest.cpuPct },
      memory: latest.memory,
      disk,
      process: {
        uptimeMs: Math.round(this.proc.uptime() * 1000),
        memoryBytes: this.proc.memoryUsage().rss
      },
      history: [...this.history]
    }
  }

  private trySample(): void {
    try {
      this.sample()
    } catch {
      // Amostra perdida não derruba o app; a próxima tenta de novo.
    }
  }

  // Cache de 60 s, inclusive da falha (null).
  private readDisk(): Promise<PlaceTelemetry['disk']> {
    const now = this.now()
    if (this.disk && now - this.disk.at < DISK_CACHE_MS) return this.disk.value
    const value = (async (): Promise<PlaceTelemetry['disk']> => {
      try {
        const { bsize, blocks, bavail } = await this.statfs(this.diskPath)
        const totalBytes = bsize * blocks
        if (!(totalBytes > 0)) return null
        const usedBytes = Math.max(0, totalBytes - bsize * bavail)
        return { totalBytes, usedBytes, usagePct: percent(usedBytes, totalBytes) }
      } catch {
        return null
      }
    })()
    this.disk = { at: now, value }
    return value
  }
}
