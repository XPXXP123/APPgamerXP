// Aba Assinantes: busca, saldo diário ao vivo e habilitação em estação livre.
import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Crown,
  Loader2,
  Monitor,
  Play,
  Search,
  Users
} from 'lucide-react'
import type { UsePlaceActionsResult } from '../hooks/usePlaceActions'
import type { PlaceSnapshot, SubscriberWithTodayUsage } from '../types/place'
import { CATEGORY_LABELS, formatClock, formatDurationMs } from './format'
import {
  Badge,
  Card,
  EmptyState,
  INPUT_CLASS,
  LABEL_CLASS,
  ModalShell,
  PrimaryButton,
  SecondaryButton,
  type Tone
} from './ui'

function statusTone(status: SubscriberWithTodayUsage['subscriber']['status']): Tone {
  switch (status) {
    case 'active':
      return 'green'
    case 'paused':
      return 'amber'
    case 'expired':
      return 'red'
  }
}

export function SubscribersView({
  snapshot,
  nowMs,
  actions
}: {
  snapshot: PlaceSnapshot
  nowMs: number
  actions: UsePlaceActionsResult
}) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<SubscriberWithTodayUsage | null>(null)
  const [stationId, setStationId] = useState<string>('')
  const [limitedNotice, setLimitedNotice] = useState<string | null>(null)

  const freeStations = useMemo(() => {
    const occupied = new Set(
      snapshot.sessions
        .filter((session) => session.status !== 'finished')
        .map((session) => session.stationId)
    )
    const reserved = new Set<string>()
    for (const booking of snapshot.bookings) {
      if (
        (booking.status === 'scheduled' || booking.status === 'active' || booking.status === 'late_unacked') &&
        booking.startsAt <= nowMs &&
        booking.endsAt > nowMs
      ) {
        for (const id of booking.stationIds) reserved.add(id)
      }
    }
    return snapshot.stations.filter(
      (station) => station.active && !occupied.has(station.id) && !reserved.has(station.id)
    )
  }, [snapshot.stations, snapshot.sessions, snapshot.bookings, nowMs])

  const subscribers = useMemo(() => {
    const term = query.trim().toLowerCase()
    const list = snapshot.subscribersToday
    if (term === '') return list
    return list.filter((item) =>
      [item.subscriber.name, item.subscriber.planName, item.subscriber.phone ?? '']
        .some((field) => field.toLowerCase().includes(term))
    )
  }, [snapshot.subscribersToday, query])

  const allowedFreeStations = selected
    ? allowedFreeStationsFor(selected, freeStations)
    : []

  const openEnable = (item: SubscriberWithTodayUsage): void => {
    setSelected(item)
    setStationId(allowedFreeStationsFor(item, freeStations)[0]?.id ?? '')
  }

  const submitEnable = async (): Promise<void> => {
    if (!selected || stationId === '') return
    const result = await actions.enableSubscriber({
      subscriberId: selected.subscriber.id,
      stationId
    })
    if (result) {
      setLimitedNotice(
        result.limitedByBooking
          ? `${selected.subscriber.name} limitado por reserva futura: ${formatDurationMs(result.durationMs)} concedidos.`
          : null
      )
      setSelected(null)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold uppercase tracking-wider text-white">
          Assinantes
        </h2>
        <p className="text-xs text-slate-400">
          {snapshot.subscribersToday.length} assinante{snapshot.subscribersToday.length === 1 ? '' : 's'} · saldo atualizado ao vivo
        </p>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por nome, plano ou telefone"
          className={`${INPUT_CLASS} pl-9`}
        />
      </div>

      {limitedNotice ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{limitedNotice}</span>
          <button type="button" onClick={() => setLimitedNotice(null)} className="text-amber-300/80 hover:text-amber-100">
            OK
          </button>
        </div>
      ) : null}

      {subscribers.length === 0 ? (
        <EmptyState
          icon={<Users className="h-7 w-7" aria-hidden />}
          title="Nenhum assinante encontrado"
          description="Cadastre assinantes no PC da Place ou ajuste a busca."
        />
      ) : (
        <div className="space-y-2">
          {subscribers.map((item) => {
            const unlimited = item.remainingMs === null
            const quotaMs = item.today.quotaMs
            const used = item.liveUsedMs
            const progress =
              unlimited || quotaMs === null || quotaMs <= 0
                ? 100
                : Math.min(100, Math.max(0, ((quotaMs - item.remainingMs!) / quotaMs) * 100))
            const canEnable =
              item.subscriber.status === 'active' && !item.isEnabledNow && allowedFreeStationsFor(item, freeStations).length > 0

            return (
              <Card key={item.subscriber.id} className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-sm font-bold text-white">
                      <Crown className="h-4 w-4 shrink-0 text-gx-cyan" aria-hidden />
                      {item.subscriber.name}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                      {item.subscriber.planName}
                      {item.subscriber.phone ? ` · ${item.subscriber.phone}` : ''}
                    </p>
                  </div>
                  <Badge tone={statusTone(item.subscriber.status)}>
                    {item.subscriber.status}
                  </Badge>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {item.subscriber.allowedCategories.map((category) => (
                    <Badge key={category} tone="slate">
                      {CATEGORY_LABELS[category]}
                    </Badge>
                  ))}
                  {item.isEnabledNow ? (
                    <Badge tone="cyan">
                      Em sessão{item.activeStationName ? ` · ${item.activeStationName}` : ''}
                    </Badge>
                  ) : null}
                </div>

                <div className="mt-3 rounded-xl border border-gx-line bg-gx-card px-3 py-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Saldo de hoje</span>
                    <span
                      className={`font-semibold ${unlimited ? 'text-violet-300' : 'text-gx-cyan'}`}
                    >
                      {unlimited
                        ? 'Ilimitado'
                        : `${formatDurationMs(item.remainingMs ?? 0)} restantes`}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                    <span>Usado: {formatDurationMs(used)}</span>
                    <span>
                      {item.today.enabledAt
                        ? `Habilitado às ${formatClock(item.today.enabledAt)}`
                        : 'Ainda não habilitado hoje'}
                    </span>
                  </div>
                  {!unlimited ? (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gx-line">
                      <div
                        className="h-full rounded-full bg-gx-cyan transition-[width] duration-1000"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  ) : null}
                </div>

                <div className="mt-2.5 flex justify-end">
                  <button
                    type="button"
                    disabled={!canEnable || actions.busyKey !== null}
                    onClick={() => openEnable(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gx-cyan px-3 py-1.5 text-xs font-bold text-gx-dark transition hover:bg-gx-glow disabled:cursor-not-allowed disabled:bg-gx-line disabled:text-slate-500"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden />
                    Habilitar
                  </button>
                </div>
                {item.subscriber.status !== 'active' ? (
                  <p className="mt-1.5 text-right text-[10px] text-amber-300/80">
                    Assinatura {item.subscriber.status}.
                  </p>
                ) : !canEnable && !item.isEnabledNow ? (
                  <p className="mt-1.5 text-right text-[10px] text-slate-500">
                    Sem estação livre na categoria permitida.
                  </p>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}

      {actions.error ? (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {actions.error}
        </p>
      ) : null}

      {selected ? (
        <ModalShell
          title="Habilitar tempo diário"
          subtitle={`${selected.subscriber.name} · ${selected.subscriber.planName}`}
          onClose={() => setSelected(null)}
        >
          <div className="space-y-3">
            <div>
              <span className={LABEL_CLASS}>Estação livre ({allowedFreeStations.length})</span>
              {allowedFreeStations.length === 0 ? (
                <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Nenhuma estação livre nas categorias permitidas para este assinante.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {allowedFreeStations.map((station) => (
                    <button
                      key={station.id}
                      type="button"
                      onClick={() => setStationId(station.id)}
                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                        stationId === station.id
                          ? 'border-gx-cyan/60 bg-gx-cyan/10 text-gx-cyan'
                          : 'border-gx-line bg-gx-card text-slate-300'
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 truncate">
                        <span className="block truncate font-semibold">{station.name}</span>
                        <span className="block text-[10px] text-slate-500">
                          {CATEGORY_LABELS[station.category]}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <p className="text-[11px] leading-relaxed text-slate-400">
              A duração pode ser reduzida automaticamente se houver uma reserva futura na estação.
            </p>

            <div className="flex gap-2">
              <SecondaryButton onClick={() => setSelected(null)} className="flex-1">
                Cancelar
              </SecondaryButton>
              <PrimaryButton
                onClick={() => void submitEnable()}
                disabled={stationId === '' || actions.busyKey !== null}
                className="flex-[2]"
              >
                {actions.busyKey?.startsWith('enable:') ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : null}
                Habilitar sessão
              </PrimaryButton>
            </div>
          </div>
        </ModalShell>
      ) : null}
    </div>
  )
}

function allowedFreeStationsFor(
  item: SubscriberWithTodayUsage,
  freeStations: PlaceSnapshot['stations']
): PlaceSnapshot['stations'] {
  return freeStations.filter((station) =>
    item.subscriber.allowedCategories.includes(station.category)
  )
}
