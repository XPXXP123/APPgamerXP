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
import { useDraft, useModal } from '../hooks/useModal'
import type { UsePlaceActionsResult } from '../hooks/usePlaceActions'
import type { PlaceSnapshot, SubscriberWithTodayUsage } from '../types/place'
import { CATEGORY_LABELS, formatClock, formatDurationMs, SUBSCRIBER_STATUS_LABELS } from './format'
import {
  Badge,
  EmptyState,
  ErrorBox,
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
  cached,
  snapshot,
  nowMs,
  actions
}: {
  snapshot: PlaceSnapshot
  nowMs: number
  actions: UsePlaceActionsResult
  cached: boolean
}) {
  const [query, setQuery] = useState('')
  const { modal, open, close } = useModal()
  const selected = modal?.kind === 'enable'
    ? snapshot.subscribersToday.find((item) => item.subscriber.id === modal.id)
    : null
  const { values, update, clear } = useDraft(`enable:${selected?.subscriber.id}`, () => ({ stationId: '' }))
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

  const stationId = values.stationId || allowedFreeStations[0]?.id || ''

  const openEnable = (item: SubscriberWithTodayUsage): void => {
    actions.clearError()
    open({ kind: 'enable', id: item.subscriber.id })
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
      clear()
      close()
    }
  }

  return (
    <div className="space-y-4">
      <div className="px-1">
        <h2 className="gx-title text-xl">Assinantes</h2>
        <p className="text-xs text-ink-400">
          {snapshot.subscribersToday.length} assinante{snapshot.subscribersToday.length === 1 ? '' : 's'} ·{' '}
          {cached ? 'saldo da última atualização' : 'saldo atualizado ao vivo'}
        </p>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por nome, plano ou telefone"
          className={`${INPUT_CLASS} pl-9`}
          aria-label="Buscar assinante"
        />
      </div>

      {limitedNotice ? (
        <div className="flex items-start gap-2 rounded-control border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{limitedNotice}</span>
          <button
            type="button"
            onClick={() => setLimitedNotice(null)}
            className="-my-2 min-h-11 px-2 text-xs font-semibold text-amber-300 hover:text-amber-100"
          >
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
        <div className="gx-panel divide-y divide-ink-700/50 overflow-hidden">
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
              <article key={item.subscriber.id} className="px-4 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink-50">
                      <Crown className="h-4 w-4 shrink-0 text-brand-400" aria-hidden />
                      {item.subscriber.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-ink-400">
                      {item.subscriber.planName}
                      {item.subscriber.phone ? ` · ${item.subscriber.phone}` : ''}
                    </p>
                  </div>
                  <Badge tone={statusTone(item.subscriber.status)}>
                    {SUBSCRIBER_STATUS_LABELS[item.subscriber.status]}
                  </Badge>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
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

                <div className="mt-3 rounded-control border border-ink-700/60 bg-ink-800/40 px-3 py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-ink-400">Saldo de hoje</span>
                    <span
                      className={`gx-clock text-base ${unlimited ? 'text-royal-300' : 'text-brand-300'}`}
                    >
                      {unlimited
                        ? 'Ilimitado'
                        : `${formatDurationMs(item.remainingMs ?? 0)} restantes`}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-xs text-ink-500">
                    <span>Usado: {formatDurationMs(used)}</span>
                    <span className="truncate">
                      {item.today.enabledAt
                        ? `Habilitado às ${formatClock(item.today.enabledAt)}`
                        : 'Ainda não habilitado hoje'}
                    </span>
                  </div>
                  {!unlimited ? (
                    <div
                      className="mt-2 h-1 overflow-hidden rounded-full bg-ink-700/70"
                      role="progressbar"
                      aria-label={`Saldo diário de ${item.subscriber.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(progress)}
                    >
                      <div
                        className="h-full rounded-full bg-brand-400 transition-[width] duration-1000"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  ) : null}
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <p className="min-w-0 text-xs text-ink-500">
                    {item.subscriber.status !== 'active'
                      ? `Assinatura ${SUBSCRIBER_STATUS_LABELS[item.subscriber.status].toLowerCase()}.`
                      : !canEnable && !item.isEnabledNow
                        ? 'Sem estação livre na categoria permitida.'
                        : ''}
                  </p>
                  <button
                    type="button"
                    disabled={!canEnable || actions.busyKey !== null || !!actions.blockedReason}
                    onClick={() => openEnable(item)}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-control bg-brand-400 px-3 text-xs font-bold text-ink-950 transition-colors hover:bg-brand-300 disabled:cursor-not-allowed disabled:bg-ink-800 disabled:text-ink-500"
                  >
                    <Play className="h-4 w-4" aria-hidden />
                    Habilitar
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {actions.error && !selected ? (
        <p className="rounded-control border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {actions.error}
        </p>
      ) : null}

      {selected ? (
        <ModalShell
          title="Habilitar tempo diário"
          subtitle={`${selected.subscriber.name} · ${selected.subscriber.planName}`}
          onClose={close}
        >
          <div className="space-y-3">
            <div>
              <span className={LABEL_CLASS}>Estação livre ({allowedFreeStations.length})</span>
              {allowedFreeStations.length === 0 ? (
                <p className="rounded-control border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Nenhuma estação livre nas categorias permitidas para este assinante.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {allowedFreeStations.map((station) => (
                    <button
                      key={station.id}
                      type="button"
                      onClick={() => update({ stationId: station.id })}
                      className={`flex min-h-11 items-center gap-2 rounded-control border px-2.5 py-2 text-left text-xs transition-colors ${
                        stationId === station.id
                          ? 'border-brand-400/60 bg-brand-400/10 text-brand-300'
                          : 'border-ink-700 bg-ink-800/40 text-ink-300'
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 truncate">
                        <span className="block truncate font-semibold">{station.name}</span>
                        <span className="block text-xs text-ink-500">
                          {CATEGORY_LABELS[station.category]}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <p className="text-xs leading-relaxed text-ink-400">
              A duração pode ser reduzida automaticamente se houver uma reserva futura na estação.
            </p>

            {actions.blockedReason || actions.error ? (
              <ErrorBox message={actions.blockedReason ?? actions.error ?? ''} />
            ) : null}
            <div className="flex gap-2">
              <SecondaryButton onClick={close} className="flex-1">
                Cancelar
              </SecondaryButton>
              <PrimaryButton
                onClick={() => void submitEnable()}
                disabled={!allowedFreeStations.some((station) => station.id === stationId) ||
                  actions.busyKey !== null || !!actions.blockedReason}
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
