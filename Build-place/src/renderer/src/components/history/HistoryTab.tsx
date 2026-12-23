import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Database,
  Download,
  FileSpreadsheet,
  FolderOpen,
  History,
  RefreshCw,
  Search,
  StickyNote,
  Timer,
  XCircle,
  type LucideIcon
} from 'lucide-react'
import type {
  ClientSession,
  DailyCsvFileDetail,
  DailyCsvFileStatus,
  DailyCsvFileSummary,
  DailyCsvRecordType,
  IncidentAction,
  IncidentLog,
  Station
} from '@shared/types'
import { cn } from '../../lib/cn'

export interface HistoryTabProps {
  incidents: IncidentLog[]
  sessions: ClientSession[]
  stations: Station[]
}

type SubTab = 'incidents' | 'sessions' | 'daily'

const ACTION_META: Record<IncidentAction, { label: string; className: string }> = {
  reset_initial_time: {
    label: 'Repor tempo inicial',
    className: 'border-tide-500/30 bg-tide-500/10 text-tide-300'
  },
  pause: {
    label: 'Pausa',
    className: 'border-amber-500/30 bg-amber-500/10 text-amber-300'
  },
  resume: {
    label: 'Retomada',
    className: 'border-brand-500/30 bg-brand-500/10 text-brand-300'
  },
  station_swap: {
    label: 'Troca de estação',
    className: 'border-royal-500/30 bg-royal-500/10 text-royal-300'
  },
  bonus_time: {
    label: 'Bônus',
    className: 'border-royal-500/30 bg-royal-500/10 text-royal-300'
  }
}

const ACTION_FILTERS: ReadonlyArray<{ key: IncidentAction | 'all'; label: string }> = [
  { key: 'all', label: 'Todas' },
  { key: 'reset_initial_time', label: 'Repor tempo inicial' },
  { key: 'pause', label: 'Pausa' },
  { key: 'resume', label: 'Retomada' },
  { key: 'station_swap', label: 'Troca de estação' },
  { key: 'bonus_time', label: 'Bônus' }
]

const DAILY_STATUS_META: Record<
  DailyCsvFileStatus,
  { label: string; className: string; icon: LucideIcon }
> = {
  valid: {
    label: 'Válido',
    className: 'border-brand-500/30 bg-brand-500/10 text-brand-300',
    icon: CheckCircle2
  },
  warnings: {
    label: 'Avisos',
    className: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    icon: AlertTriangle
  },
  corrupt: {
    label: 'Corrompido',
    className: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    icon: XCircle
  }
}

const RECORD_TYPE_META: Record<DailyCsvRecordType, { label: string; className: string }> = {
  session: { label: 'Sessão', className: 'border-tide-500/30 bg-tide-500/10 text-tide-300' },
  incident: { label: 'Incidente', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  subscriber_checkin: {
    label: 'Check-in',
    className: 'border-royal-500/30 bg-royal-500/10 text-royal-300'
  }
}

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

const dayFormatter = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric'
})

function formatDateTime(ts: number): string {
  return dateTimeFormatter.format(new Date(ts))
}

function formatDay(ts: number): string {
  return dayFormatter.format(new Date(ts))
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} min`
  if (minutes === 0) return `${hours}h`
  return `${hours}h ${String(minutes).padStart(2, '0')}min`
}

function formatBonus(ms: number | null): string | null {
  if (ms === null || ms <= 0) return null
  return `+${Math.max(1, Math.round(ms / 60000))} min`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return fallback
}

function EmptyState({
  icon: Icon,
  title,
  message
}: {
  icon: LucideIcon
  title: string
  message: string
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-panel border border-ink-800 bg-ink-900 text-ink-500">
        <Icon size={22} />
      </div>
      <p className="text-sm font-medium text-ink-300">{title}</p>
      <p className="max-w-sm text-xs leading-relaxed text-ink-500">{message}</p>
    </div>
  )
}

function TabHeader({
  title,
  subtitle,
  badge
}: {
  title: string
  subtitle: string
  badge: string
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h2 className="gx-title text-base">{title}</h2>
        <p className="text-xs text-ink-400">{subtitle}</p>
      </div>
      <span className="gx-badge shrink-0 tabular-nums">{badge}</span>
    </div>
  )
}

function DailyStatusBadge({ status }: { status: DailyCsvFileStatus }) {
  const meta = DAILY_STATUS_META[status]
  const Icon = meta.icon
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        meta.className
      )}
    >
      <Icon size={12} /> {meta.label}
    </span>
  )
}

function DailyKpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-3 py-2">
      <p className="truncate text-xs text-ink-400">{label}</p>
      <p className="truncate font-display text-sm font-semibold tabular-nums text-ink-100">{value}</p>
    </div>
  )
}

type DailyAction = 'refresh' | 'generate' | 'folder' | 'export'

// Sub-aba "Histórico Diário (CSV)": lista os arquivos do dia, mostra a tabela
// verificada e expõe as ações de arquivar/abrir pasta/exportar cópia.
function DailyHistorySection() {
  const api = typeof window === 'undefined' ? undefined : window.gamerxp
  const [files, setFiles] = useState<DailyCsvFileSummary[]>([])
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null)
  const [detail, setDetail] = useState<DailyCsvFileDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<DailyAction | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  const refresh = useCallback(async (): Promise<DailyCsvFileSummary[]> => {
    if (!api) return []
    const list = await api.listDailyCsvFiles()
    setFiles(list)
    return list
  }, [api])

  const openDay = useCallback(
    async (dateKey: string): Promise<void> => {
      if (!api) return
      setSelectedDateKey(dateKey)
      setLoadingDetail(true)
      try {
        const nextDetail = await api.readDailyCsvFile(dateKey)
        setDetail(nextDetail)
        setError(null)
      } catch (err) {
        setDetail(null)
        setError(toErrorMessage(err, 'Falha ao ler o arquivo do dia.'))
      } finally {
        setLoadingDetail(false)
      }
    },
    [api]
  )

  useEffect(() => {
    if (!api) return
    let cancelled = false
    void refresh()
      .then((list) => {
        if (cancelled) return
        if (list.length > 0) void openDay(list[0].dateKey)
      })
      .catch((err) => {
        if (!cancelled) setError(toErrorMessage(err, 'Falha ao listar o histórico diário.'))
      })
    const unsubscribe = api.onDailyHistoryUpdate((next) => setFiles(next))
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [api, refresh, openDay])

  const runAction = async (kind: DailyAction, action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(kind)
    setError(null)
    setNotice(null)
    try {
      await action()
    } catch (err) {
      setError(toErrorMessage(err, 'Falha na ação do histórico diário.'))
    } finally {
      setBusy(null)
    }
  }

  const handleRefresh = (): void => {
    void runAction('refresh', async () => {
      const list = await refresh()
      if (selectedDateKey && list.some((file) => file.dateKey === selectedDateKey)) {
        await openDay(selectedDateKey)
      } else if (list.length > 0) {
        await openDay(list[0].dateKey)
      } else {
        setSelectedDateKey(null)
        setDetail(null)
      }
    })
  }

  const handleGenerateToday = (): void => {
    void runAction('generate', async () => {
      if (!api) return
      const summary = await api.generateDailyCsvToday()
      await refresh()
      await openDay(summary.dateKey)
      setNotice(`Arquivo de hoje (${summary.dateKey}) gerado/atualizado.`)
    })
  }

  const handleOpenFolder = (): void => {
    void runAction('folder', async () => {
      await api?.openDailyCsvFolder()
    })
  }

  const handleExportCopy = (): void => {
    void runAction('export', async () => {
      if (!api || !selectedDateKey) return
      const result = await api.exportDailyCsvCopy(selectedDateKey)
      setNotice(result.saved ? `Cópia salva em ${result.filePath}` : 'Exportação cancelada.')
    })
  }

  if (!api) {
    return (
      <EmptyState
        icon={FileSpreadsheet}
        title="Histórico diário indisponível"
        message="Abra o app pelo Electron para acessar os arquivos CSV do histórico diário."
      />
    )
  }

  const toolbarButton = (
    kind: DailyAction,
    label: string,
    icon: LucideIcon,
    onClick: () => void,
    disabled = false
  ): ReactNode => {
    const Icon = icon
    const isBusy = busy === kind
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || busy !== null}
        className="gx-btn min-h-8 px-2.5 text-xs"
      >
        <Icon size={14} className={isBusy ? 'animate-spin' : undefined} />
        {isBusy ? 'Aguarde...' : label}
      </button>
    )
  }

  return (
    <div className="space-y-3">
      <TabHeader
        title="Histórico diário em CSV"
        subtitle="Um arquivo por dia local em userData/history-daily, com verificação de integridade"
        badge={`${files.length} ${files.length === 1 ? 'arquivo' : 'arquivos'}`}
      />

      <div className="flex flex-wrap items-center gap-2">
        {toolbarButton('refresh', 'Atualizar', RefreshCw, handleRefresh)}
        {toolbarButton('generate', 'Gerar Hoje', CalendarClock, handleGenerateToday)}
        {toolbarButton('folder', 'Abrir Pasta', FolderOpen, handleOpenFolder)}
        {toolbarButton('export', 'Exportar Cópia', Download, handleExportCopy, !selectedDateKey)}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-control border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-200">
          <XCircle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-control border border-brand-500/30 bg-brand-500/5 px-3 py-2 text-xs text-brand-200">
          <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{notice}</span>
        </div>
      )}

      {files.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="Nenhum arquivo diário"
          message="Use “Gerar Hoje” para arquivar o dia atual ou aguarde a virada automática do dia."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
          <ul className="max-h-[32rem] space-y-1 overflow-y-auto pr-1">
            {files.map((file) => {
              const active = file.dateKey === selectedDateKey
              return (
                <li key={file.dateKey}>
                  <button
                    type="button"
                    onClick={() => void openDay(file.dateKey)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'w-full rounded-control border px-3 py-2 text-left transition',
                      active
                        ? 'border-brand-400/40 bg-brand-500/[0.07]'
                        : 'border-ink-800 bg-ink-900/40 hover:border-ink-700'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-display text-sm font-semibold tabular-nums text-ink-100">
                        {file.dateKey}
                      </span>
                      <DailyStatusBadge status={file.status} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
                      <span>{file.rowCount} linhas</span>
                      <span>{file.totals.sessionsCount} sessões</span>
                      <span>{file.totals.incidentsCount} incidentes</span>
                      <span>{formatBytes(file.sizeBytes)}</span>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="min-w-0 space-y-3">
            {loadingDetail ? (
              <p className="py-12 text-center text-xs text-ink-500">Carregando arquivo...</p>
            ) : !detail ? (
              <EmptyState
                icon={FileSpreadsheet}
                title="Selecione um dia"
                message="Clique em um arquivo da lista para ver as linhas verificadas e os avisos de integridade."
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-ink-800 bg-ink-900/40 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-semibold text-ink-100">
                      {detail.summary.fileName}
                    </p>
                    <p className="text-xs text-ink-400">
                      {detail.summary.rowCount} linhas · {detail.summary.validRowCount} válidas ·{' '}
                      {formatBytes(detail.summary.sizeBytes)} · atualizado{' '}
                      {detail.summary.updatedAt > 0
                        ? formatDateTime(detail.summary.updatedAt)
                        : '—'}
                    </p>
                  </div>
                  <DailyStatusBadge status={detail.summary.status} />
                </div>

                <div className="grid grid-cols-2 divide-x divide-ink-800 rounded-control border border-ink-800 bg-ink-900/30 sm:grid-cols-3 lg:grid-cols-5">
                  <DailyKpi label="Sessões" value={String(detail.summary.totals.sessionsCount)} />
                  <DailyKpi label="Ilimitado" value={String(detail.summary.totals.unlimitedCount)} />
                  <DailyKpi label="Assinantes" value={String(detail.summary.totals.subscriberCount)} />
                  <DailyKpi label="Incidentes" value={String(detail.summary.totals.incidentsCount)} />
                  <DailyKpi
                    label="Tempo total"
                    value={formatDuration(detail.summary.totals.totalDurationMs)}
                  />
                </div>

                {(detail.summary.errors.length > 0 || detail.warnings.length > 0) && (
                  <div className="rounded-control border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
                    <p className="font-semibold text-amber-300">Avisos de integridade</p>
                    <ul className="mt-1 space-y-1 text-amber-200/80">
                      {detail.summary.errors.map((message, index) => (
                        <li key={`error-${index}`} className="flex items-start gap-1.5">
                          <XCircle size={12} className="mt-0.5 shrink-0" />
                          <span>{message}</span>
                        </li>
                      ))}
                      {detail.warnings.map((warning) => (
                        <li
                          key={`warning-${warning.lineNumber}-${warning.message}`}
                          className="flex items-start gap-1.5"
                        >
                          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                          <span>
                            Linha {warning.lineNumber}: {warning.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {detail.rows.length === 0 ? (
                  <EmptyState
                    icon={ClipboardList}
                    title="Sem linhas verificadas"
                    message="O arquivo não possui registros legíveis ou todas as linhas foram descartadas."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-control border border-ink-800">
                    <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
                      <thead className="bg-ink-900 text-xs text-ink-400">
                        <tr className="border-b border-ink-800">
                          <th className="px-3 py-2 font-medium">Linha</th>
                          <th className="px-3 py-2 font-medium">Tipo</th>
                          <th className="px-3 py-2 font-medium">Início</th>
                          <th className="px-3 py-2 font-medium">Cliente</th>
                          <th className="px-3 py-2 font-medium">Estação</th>
                          <th className="px-3 py-2 font-medium">Duração</th>
                          <th className="px-3 py-2 font-medium">Detalhe</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.rows.map((row) => {
                          const typeMeta = RECORD_TYPE_META[row.recordType]
                          const rowKey = `${row.lineNumber}-${row.recordType}-${row.id}`
                          return (
                            <tr
                              key={rowKey}
                              className="border-b border-ink-800/60 transition-colors hover:bg-ink-800/30"
                            >
                              <td className="px-3 py-2 align-top text-xs tabular-nums text-ink-500">
                                {row.lineNumber}
                              </td>
                              <td className="px-3 py-2 align-top">
                                <span
                                  className={cn(
                                    'inline-flex rounded-full border px-2 py-0.5 text-xs font-medium',
                                    typeMeta.className
                                  )}
                                >
                                  {typeMeta.label}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 align-top text-xs tabular-nums text-ink-300">
                                {row.startedAt || '—'}
                              </td>
                              <td className="max-w-[10rem] truncate px-3 py-2 align-top text-xs text-ink-100">
                                {row.customerName || '—'}
                              </td>
                              <td className="max-w-[8rem] truncate px-3 py-2 align-top text-xs text-ink-300">
                                {row.stationName || '—'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 align-top text-xs tabular-nums text-ink-300">
                                {row.durationFormatted || '—'}
                              </td>
                              <td className="max-w-[14rem] px-3 py-2 align-top text-xs text-ink-400">
                                {[row.status, row.incidentAction, row.reason, row.notes]
                                  .filter((value) => Boolean(value))
                                  .join(' · ') || '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function HistoryTab({ incidents, sessions, stations }: HistoryTabProps) {
  const [subTab, setSubTab] = useState<SubTab>('incidents')
  const [search, setSearch] = useState('')
  const [actionFilter, setActionFilter] = useState<IncidentAction | 'all'>('all')
  const [sessionSearch, setSessionSearch] = useState('')

  const sessionById = useMemo(() => new Map(sessions.map((session) => [session.id, session])), [sessions])
  const stationById = useMemo(() => new Map(stations.map((station) => [station.id, station])), [stations])

  const finishedSessions = useMemo(
    () => sessions.filter((session) => session.status === 'finished').sort((a, b) => b.expectedEndAt - a.expectedEndAt),
    [sessions]
  )

  const incidentCountBySession = useMemo(() => {
    const counts = new Map<string, number>()
    for (const incident of incidents) {
      counts.set(incident.sessionId, (counts.get(incident.sessionId) ?? 0) + 1)
    }
    return counts
  }, [incidents])

  const filteredIncidents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR')
    return incidents
      .filter((incident) => actionFilter === 'all' || incident.action === actionFilter)
      .filter((incident) => {
        if (!query) return true
        const session = sessionById.get(incident.sessionId)
        const previous = incident.previousStationId ? stationById.get(incident.previousStationId) : undefined
        const next = incident.newStationId ? stationById.get(incident.newStationId) : undefined
        const haystack = [incident.reason, session?.customerName, previous?.name, next?.name]
          .filter((value): value is string => Boolean(value))
          .join(' ')
          .toLocaleLowerCase('pt-BR')
        return haystack.includes(query)
      })
      .sort((a, b) => b.createdAt - a.createdAt)
  }, [incidents, actionFilter, search, sessionById, stationById])

  /** Agrupa os incidentes filtrados por dia para separar os registros na tabela. */
  const incidentGroups = useMemo(() => {
    const groups = new Map<string, { label: string; items: IncidentLog[] }>()
    for (const incident of filteredIncidents) {
      const date = new Date(incident.createdAt)
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
      const group = groups.get(key)
      if (group) group.items.push(incident)
      else groups.set(key, { label: formatDay(incident.createdAt), items: [incident] })
    }
    return [...groups.values()]
  }, [filteredIncidents])

  const filteredSessions = useMemo(() => {
    const query = sessionSearch.trim().toLocaleLowerCase('pt-BR')
    if (!query) return finishedSessions
    return finishedSessions.filter((session) => {
      const station = session.stationId ? stationById.get(session.stationId) : undefined
      const haystack = [session.customerName, station?.name]
        .filter((value): value is string => Boolean(value))
        .join(' ')
        .toLocaleLowerCase('pt-BR')
      return haystack.includes(query)
    })
  }, [finishedSessions, sessionSearch, stationById])

  const tabButton = (
    key: SubTab,
    label: string,
    icon: LucideIcon,
    count?: number
  ): ReactNode => {
    const Icon = icon
    const active = subTab === key
    return (
      <button
        key={key}
        type="button"
        role="tab"
        aria-selected={active}
        onClick={() => setSubTab(key)}
        className={cn(
          'inline-flex min-h-9 items-center gap-2 rounded-control px-3 text-sm font-medium transition-colors',
          active
            ? 'bg-ink-800 text-brand-200'
            : 'text-ink-400 hover:bg-ink-900 hover:text-ink-200'
        )}
      >
        <Icon size={16} /> {label}
        {count !== undefined && (
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-xs tabular-nums',
              active ? 'bg-brand-500/15 text-brand-300' : 'bg-ink-800 text-ink-400'
            )}
          >
            {count}
          </span>
        )}
      </button>
    )
  }

  const filterChip = (active: boolean): string =>
    cn(
      'inline-flex min-h-8 items-center rounded-control border px-2.5 text-xs font-medium transition-colors',
      active
        ? 'border-brand-400/40 bg-brand-500/10 text-brand-300'
        : 'border-ink-800 bg-transparent text-ink-400 hover:border-ink-700 hover:text-ink-200'
    )

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Seções do histórico" className="inline-flex flex-wrap gap-1 rounded-panel border border-ink-800 bg-ink-900 p-1">
          {tabButton('incidents', 'Incidentes', ClipboardList, incidents.length)}
          {tabButton('sessions', 'Sessões (SQLite)', Database, finishedSessions.length)}
          {tabButton('daily', 'Histórico Diário (CSV)', FileSpreadsheet)}
        </div>
        <span className="text-xs text-ink-500">
          {subTab === 'daily'
            ? 'Arquivos CSV · history-daily'
            : `Registro SQLite · ${sessions.length} ${sessions.length === 1 ? 'sessão' : 'sessões'}`}
        </span>
      </div>

      {subTab === 'incidents' ? (
        <div className="space-y-3">
          <TabHeader
            title="Histórico de incidentes"
            subtitle="Ações sobre sessões: pausa, retomada, troca de máquina e bônus"
            badge={`${incidents.length} ${incidents.length === 1 ? 'registro' : 'registros'}`}
          />

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[14rem] flex-1 sm:max-w-sm">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar motivo, cliente ou estação..."
                aria-label="Buscar incidentes"
                className="gx-field pl-9"
              />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por ação">
              {ACTION_FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActionFilter(key)}
                  aria-pressed={actionFilter === key}
                  className={filterChip(actionFilter === key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {incidents.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="Nenhum incidente registrado"
              message="Ações como pausar, trocar máquina ou repor tempo aparecerão aqui automaticamente."
            />
          ) : filteredIncidents.length === 0 ? (
            <EmptyState
              icon={Search}
              title="Nenhum incidente encontrado"
              message="Nenhum registro corresponde à busca ou ao filtro de ação selecionado."
            />
          ) : (
            <div className="overflow-x-auto rounded-panel border border-ink-800">
              <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
                <thead className="bg-ink-900 text-xs text-ink-400">
                  <tr className="border-b border-ink-800">
                    <th className="px-3 py-2 font-medium">Data/Hora</th>
                    <th className="px-3 py-2 font-medium">Ação</th>
                    <th className="px-3 py-2 font-medium">Cliente</th>
                    <th className="px-3 py-2 font-medium">Motivo</th>
                    <th className="px-3 py-2 font-medium">Estação</th>
                    <th className="px-3 py-2 font-medium">Bônus</th>
                  </tr>
                </thead>
                <tbody>
                  {incidentGroups.map((group) => (
                    <Fragment key={group.label}>
                      <tr className="border-b border-ink-800 bg-ink-900/70">
                        <th
                          colSpan={6}
                          scope="colgroup"
                          className="px-3 py-1.5 text-left text-xs font-medium text-ink-400"
                        >
                          {group.label} · {group.items.length}{' '}
                          {group.items.length === 1 ? 'incidente' : 'incidentes'}
                        </th>
                      </tr>
                      {group.items.map((incident) => {
                        const meta = ACTION_META[incident.action]
                        const customer = sessionById.get(incident.sessionId)?.customerName ?? '—'
                        const previous = incident.previousStationId
                          ? (stationById.get(incident.previousStationId)?.name ?? incident.previousStationId)
                          : null
                        const next = incident.newStationId
                          ? (stationById.get(incident.newStationId)?.name ?? incident.newStationId)
                          : null
                        const showSwap =
                          incident.action === 'station_swap' ||
                          (incident.previousStationId !== null &&
                            incident.newStationId !== null &&
                            incident.previousStationId !== incident.newStationId)
                        const bonus = formatBonus(incident.bonusMs)

                        return (
                          <tr
                            key={incident.id}
                            className="border-b border-ink-800/60 transition-colors last:border-0 hover:bg-ink-800/30"
                          >
                            <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs tabular-nums text-ink-400">
                              {formatDateTime(incident.createdAt)}
                            </td>
                            <td className="px-3 py-2.5 align-top">
                              <span
                                className={cn(
                                  'inline-flex rounded-full border px-2 py-0.5 text-xs font-medium',
                                  meta.className
                                )}
                              >
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 align-top text-xs font-medium text-ink-100">
                              {customer}
                            </td>
                            <td className="max-w-xs px-3 py-2.5 align-top text-xs leading-relaxed text-ink-300">
                              {incident.reason || '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs text-ink-300">
                              {showSwap ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="text-ink-400">{previous ?? '—'}</span>
                                  <ArrowRight size={13} className="text-ink-500" />
                                  <span className="text-ink-100">{next ?? '—'}</span>
                                </span>
                              ) : (
                                <span className="text-ink-500">—</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs">
                              {bonus ? (
                                <span className="font-semibold text-royal-300">{bonus}</span>
                              ) : (
                                <span className="text-ink-500">—</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subTab === 'sessions' ? (
        <div className="space-y-3">
          <TabHeader
            title="Sessões encerradas"
            subtitle="Atendimentos finalizados, ordenados pelo término mais recente"
            badge={`${finishedSessions.length} ${finishedSessions.length === 1 ? 'sessão' : 'sessões'}`}
          />

          <label className="relative block w-full max-w-sm">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input
              value={sessionSearch}
              onChange={(event) => setSessionSearch(event.target.value)}
              placeholder="Buscar cliente ou estação..."
              aria-label="Buscar sessões encerradas"
              className="gx-field pl-9"
            />
          </label>

          {finishedSessions.length === 0 ? (
            <EmptyState
              icon={History}
              title="Nenhuma sessão encerrada"
              message="Sessões finalizadas aparecerão aqui com seus horários, notas e incidentes registrados."
            />
          ) : filteredSessions.length === 0 ? (
            <EmptyState
              icon={Search}
              title="Nenhuma sessão encontrada"
              message="Nenhuma sessão corresponde ao nome do cliente ou da estação buscado."
            />
          ) : (
            <div className="overflow-x-auto rounded-panel border border-ink-800">
              <table className="w-full min-w-[46rem] border-collapse text-left text-sm">
                <thead className="bg-ink-900 text-xs text-ink-400">
                  <tr className="border-b border-ink-800">
                    <th className="px-3 py-2 font-medium">Cliente</th>
                    <th className="px-3 py-2 font-medium">Estação</th>
                    <th className="px-3 py-2 font-medium">Início original</th>
                    <th className="px-3 py-2 font-medium">Término</th>
                    <th className="px-3 py-2 font-medium">Duração inicial</th>
                    <th className="px-3 py-2 font-medium">Incidentes</th>
                    <th className="px-3 py-2 font-medium">Notas</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSessions.map((session) => {
                    const station = stationById.get(session.stationId)
                    const incidentCount = incidentCountBySession.get(session.id) ?? 0
                    return (
                      <tr
                        key={session.id}
                        className="border-b border-ink-800/60 transition-colors last:border-0 hover:bg-ink-800/30"
                      >
                        <td className="max-w-[12rem] px-3 py-2.5 align-top">
                          <p className="truncate text-xs font-medium text-ink-100" title={session.customerName}>
                            {session.customerName}
                          </p>
                          <span className="mt-1 inline-flex rounded-full border border-ink-700 bg-ink-800/60 px-2 py-0.5 text-xs text-ink-400">
                            Encerrada
                          </span>
                        </td>
                        <td className="max-w-[10rem] truncate px-3 py-2.5 align-top text-xs text-ink-300">
                          {station?.name ?? session.stationId}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs tabular-nums text-ink-300">
                          <span className="inline-flex items-center gap-1.5">
                            <CalendarClock size={13} className="text-ink-500" />
                            {formatDateTime(session.originalStartedAt)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs tabular-nums text-ink-300">
                          <span className="inline-flex items-center gap-1.5">
                            <Clock size={13} className="text-ink-500" />
                            {formatDateTime(session.expectedEndAt)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs tabular-nums text-ink-300">
                          <span className="inline-flex items-center gap-1.5">
                            <Timer size={13} className="text-ink-500" />
                            {formatDuration(session.initialDurationMs)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-xs text-ink-300">
                          <span className="inline-flex items-center gap-1.5">
                            <ClipboardList size={13} className="text-ink-500" />
                            {incidentCount} {incidentCount === 1 ? 'registro' : 'registros'}
                          </span>
                        </td>
                        <td className="max-w-[16rem] px-3 py-2.5 align-top text-xs leading-relaxed text-ink-400">
                          {session.notes ? (
                            <span className="flex items-start gap-1.5">
                              <StickyNote size={13} className="mt-0.5 shrink-0 text-ink-500" />
                              <span className="min-w-0 truncate" title={session.notes}>
                                {session.notes}
                              </span>
                            </span>
                          ) : (
                            <span className="text-ink-500">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <DailyHistorySection />
      )}
    </section>
  )
}
