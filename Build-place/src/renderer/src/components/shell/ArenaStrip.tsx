// Salão ao vivo: uma placa por estação, que esvazia conforme o tempo da sessão acaba.
import type { ClientSession, Station, StationCategory } from '@shared/types'
import { cn } from '../../lib/cn'

const GROUPS: ReadonlyArray<{ key: StationCategory; label: string }> = [
  { key: 'pc', label: 'PC' },
  { key: 'console', label: 'Console' },
  { key: 'vr', label: 'VR' },
  { key: 'vr_console', label: 'VR+C' },
  { key: 'kart_kard', label: 'Kart' }
]

const WARN_MS = 5 * 60_000

type PlateTone = 'free' | 'playing' | 'warn' | 'expired' | 'paused' | 'open'

const TONE: Record<PlateTone, { state: string; plate: string; level: string }> = {
  free: { state: 'livre', plate: 'bg-ink-800 text-ink-400', level: '' },
  playing: { state: 'em jogo', plate: 'bg-brand-950 text-ink-50', level: 'bg-brand-700' },
  warn: { state: 'acabando', plate: 'bg-amber-400 text-ink-950', level: '' },
  expired: { state: 'vencida', plate: 'bg-rose-400 text-ink-950', level: '' },
  paused: { state: 'pausada', plate: 'bg-ink-800 text-amber-300', level: 'bg-amber-900' },
  open: { state: 'sem limite de tempo', plate: 'bg-royal-700 text-ink-50', level: '' }
}

function readPlate(session: ClientSession | undefined, now: number): { tone: PlateTone; level: number } {
  if (!session) return { tone: 'free', level: 0 }
  const countdownless =
    session.mode === 'unlimited' || (session.mode === 'subscriber' && session.initialDurationMs === 0)
  const paused = session.status === 'paused_incident'
  if (countdownless) return { tone: paused ? 'paused' : 'open', level: 0 }

  const left = paused ? (session.pausedRemainingMs ?? 0) : session.expectedEndAt - now
  const total = Math.max(1, session.initialDurationMs)
  const level = Math.min(1, Math.max(0, left / total))
  if (paused) return { tone: 'paused', level }
  if (session.status === 'expired_unacked' || left <= 0) return { tone: 'expired', level: 0 }
  return { tone: left <= WARN_MS ? 'warn' : 'playing', level }
}

/** Número da máquina no próprio nome ("PC-07 · RTX 4090" vira 07); sem número, usa a posição. */
function plateNumber(name: string, index: number): string {
  const digits = /\d+/.exec(name.split('·')[0])?.[0]
  return (digits ?? String(index + 1)).padStart(2, '0').slice(-3)
}

export default function ArenaStrip({
  stations,
  sessions,
  now
}: {
  stations: Station[]
  sessions: ClientSession[]
  now: number
}) {
  const active = stations.filter((station) => station.active)
  if (active.length === 0) return null
  const byStation = new Map(
    sessions.filter((session) => session.status !== 'finished').map((session) => [session.stationId, session])
  )

  return (
    <div role="group" aria-label="Salão ao vivo" className="flex min-w-0 gap-3 overflow-x-auto xl:gap-5">
      {GROUPS.map((group) => {
        const members = active.filter((station) => station.category === group.key)
        if (members.length === 0) return null
        return (
          <div key={group.key} className="shrink-0">
            <p className="mb-1.5 text-xs leading-none text-ink-400">{group.label}</p>
            <ul className="flex gap-1">
              {members.map((station, index) => {
                const session = byStation.get(station.id)
                const { tone, level } = readPlate(session, now)
                const meta = TONE[tone]
                const description = `${station.name}: ${meta.state}${session ? `, ${session.customerName}` : ''}`
                return (
                  <li
                    key={station.id}
                    title={description}
                    className={cn('gx-cut relative h-9 w-7 [--cut:7px] xl:w-9', meta.plate)}
                  >
                    {meta.level && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute inset-0 origin-bottom transition-transform duration-500 ease-gx',
                          meta.level
                        )}
                        style={{ transform: `scaleY(${level})` }}
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className="relative flex h-full items-center justify-center font-display text-sm font-bold"
                    >
                      {plateNumber(station.name, index)}
                    </span>
                    <span className="sr-only">{description}</span>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
