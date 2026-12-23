import { afterEach, describe, expect, it, vi } from 'vitest'
import { TelemetrySampler, type TelemetryOptions } from '../telemetry'

function fakeOs(times: { busy: number; idle: number }): NonNullable<TelemetryOptions['os']> {
  return {
    arch: () => 'x64',
    cpus: () => [
      {
        model: ' CPU Teste ',
        speed: 1,
        times: { user: times.busy, nice: 0, sys: 0, idle: times.idle, irq: 0 }
      }
    ],
    freemem: () => 250,
    hostname: () => 'pc-teste',
    platform: () => 'win32',
    release: () => '10.0',
    totalmem: () => 1000,
    uptime: () => 12
  }
}

const proc = { uptime: () => 3, memoryUsage: () => ({ rss: 99 }) }
const statfs = async (): Promise<{ bsize: number; blocks: number; bavail: number }> => ({
  bsize: 10,
  blocks: 100,
  bavail: 40
})

afterEach(() => {
  vi.useRealTimers()
})

describe('TelemetrySampler', () => {
  it('mede CPU pela diferença entre amostras (null na primeira)', async () => {
    const times = { busy: 100, idle: 100 }
    const sampler = new TelemetrySampler({ diskPath: '.', os: fakeOs(times), statfs, proc })

    const first = await sampler.read()
    expect(first.cpu.usagePct).toBeNull()
    expect(first.memory).toEqual({ totalBytes: 1000, usedBytes: 750, usagePct: 75 })
    expect(first.disk).toEqual({ totalBytes: 1000, usedBytes: 600, usagePct: 60 })
    expect(first.host).toMatchObject({ cpuModel: 'CPU Teste', cpuCores: 1, uptimeMs: 12_000 })
    expect(first.process).toEqual({ uptimeMs: 3000, memoryBytes: 99 })

    times.busy += 30
    times.idle += 70
    sampler.sample()
    const second = await sampler.read()
    expect(second.cpu.usagePct).toBe(30)
    expect(second.history.map((point) => point.cpuPct)).toEqual([null, 30])
  })

  it('amostra a cada 5 s, com histórico de 60 e start/stop idempotentes', async () => {
    vi.useFakeTimers()
    const sampler = new TelemetrySampler({
      diskPath: '.',
      os: fakeOs({ busy: 1, idle: 1 }),
      statfs,
      proc
    })
    sampler.start()
    sampler.start()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(5_000 * 70)
    expect((await sampler.read()).history).toHaveLength(60)
    sampler.stop()
    sampler.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('devolve disco null quando statfs falha e guarda o resultado por 60 s', async () => {
    let now = 0
    const failing = vi.fn(async () => {
      throw new Error('sem volume')
    })
    const sampler = new TelemetrySampler({
      diskPath: '.',
      os: fakeOs({ busy: 1, idle: 1 }),
      statfs: failing,
      proc,
      now: () => now
    })
    expect((await sampler.read()).disk).toBeNull()
    now = 59_999
    expect((await sampler.read()).disk).toBeNull()
    expect(failing).toHaveBeenCalledTimes(1)
    now = 60_000
    await sampler.read()
    expect(failing).toHaveBeenCalledTimes(2)
  })
})
