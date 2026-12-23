// Salão ao vivo: uma placa por estação, que esvazia conforme o tempo da sessão acaba.
import { useState } from 'react'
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
  playing: { state: 'em jogo', plate: 'bg-brand-950 text-ink-50', level: 'bg-brand-700 border-brand-300' },
  warn: { state: 'acabando', plate: 'gx-heartbeat bg-amber-400 text-ink-950', level: '' },
  expired: { state: 'vencida', plate: 'gx-alarm bg-rose-400 text-ink-950', level: '' },
  paused: { state: 'pausada', plate: 'bg-ink-800 text-amber-300', level: 'bg-amber-900 border-amber-400' },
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

/** Texto do tempo no mostrador que aparece ao passar o mouse. */
function readClock(session: ClientSession, tone: PlateTone, now: number): string {
  const ms =
    tone === 'open'
      ? now - session.startedAt
      : tone === 'paused'
        ? (session.pausedRemainingMs ?? 0)
        : Math.abs(session.expectedEndAt - now)
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  const text = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}min` : `${minutes} min`
  if (tone === 'expired') return `passou ${text}`
  if (tone === 'open') return `${text} de jogo`
  return `${text} restantes`
}

export default function ArenaStrip({
  stations,
  sessions,
  now,
  live,
  linkedStations,
  onLink,
  onLocate
}: {
  stations: Station[]
  sessions: ClientSession[]
  now: number
  /** Falso durante a abertura; ao virar verdadeiro, uma onda percorre as placas. */
  live: boolean
  /** Estações da sessão sob o mouse na lista. */
  linkedStations: readonly string[]
  onLink: (stationId: string | null) => void
  onLocate: (stationId: string) => void
}) {
  const [readout, setReadout] = useState<{ id: string; x: number; y: number } | null>(null)
  const active = stations.filter((station) => station.active)
  if (active.length === 0) return null
  const byStation = new Map(
    sessions.filter((session) => session.status !== 'finished').map((session) => [session.stationId, session])
  )
  const order = new Map(
    GROUPS.flatMap((group) => active.filter((station) => station.category === group.key)).map((s, i) => [s.id, i])
  )
  const shown = readout ? active.find((station) => station.id === readout.id) : undefined
  const shownSession = shown && byStation.get(shown.id)
  const shownTone = readPlate(shownSession, now).tone

  const show = (id: string, element: HTMLElement): void => {
    const box = element.getBoundingClientRect()
    const x = Math.min(window.innerWidth - 124, Math.max(124, box.left + box.width / 2))
    setReadout({ id, x, y: box.bottom + 8 })
    onLink(id)
  }
  const hide = (): void => {
    setReadout(null)
    onLink(null)
  }

  return (
    <div
      role="group"
      aria-label="Salão ao vivo"
      onScroll={hide}
      className="-my-2 flex min-w-0 gap-3 overflow-x-auto py-2 [scrollbar-width:none] max-[999px]:order-last max-[999px]:w-full xl:gap-5"
    >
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
                    className={cn(live && 'gx-wave')}
                    style={{ animationDelay: `${(order.get(station.id) ?? 0) * 26}ms` }}
                  >
                    <button
                      type="button"
                      aria-disabled={!session}
                      aria-label={session ? `${description}. Ir para a sessão` : description}
                      onClick={() => {
                        hide()
                        if (session) onLocate(station.id)
                      }}
                      onKeyDown={(event) => event.key === 'Escape' && hide()}
                      onPointerEnter={(event) => event.pointerType === 'mouse' && show(station.id, event.currentTarget)}
                      onPointerLeave={hide}
                      onFocus={(event) => show(station.id, event.currentTarget)}
                      onBlur={hide}
                      className={cn(
                        'block transition-transform duration-200 ease-gx hover:-translate-y-1',
                        session ? 'active:scale-90' : 'cursor-default',
                        linkedStations.includes(station.id) && '-translate-y-1'
                      )}
                    >
                      {/* A chave é o estado: mudar de estado refaz a batida de entrada da placa. */}
                      <span key={tone} className={cn('gx-cut relative block h-9 w-8 [--cut:7px] xl:w-9', meta.plate)}>
                        {meta.level && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              'absolute inset-0 border-t-2 transition-transform duration-700 ease-gx',
                              meta.level
                            )}
                            style={{ transform: `translateY(${(1 - level) * 100}%)` }}
                          />
                        )}
                        <span
                          aria-hidden="true"
                          className="gx-stamp relative flex h-full items-center justify-center font-display text-sm font-bold"
                        >
                          {plateNumber(station.name, index)}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}

      {readout && shown && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 w-58 -translate-x-1/2"
          style={{ left: readout.x, top: readout.y }}
        >
          <div className="gx-readout rounded-control border border-ink-600 bg-ink-900 px-3 py-2 text-sm">
            <p className="truncate font-semibold text-ink-50">{shown.name}</p>
            <p className="truncate text-xs text-ink-300">
              {shownSession ? shownSession.customerName : 'Livre agora'}
            </p>
            {shownSession && (
              <p className="mt-1 text-xs font-semibold text-brand-300">{readClock(shownSession, shownTone, now)}</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
