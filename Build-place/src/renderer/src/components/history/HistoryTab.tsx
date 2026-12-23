import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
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
    className: 'border-sky-500/30 bg-sky-500/10 text-sky-300'
  },
  pause: {
    label: 'Pausa',
    className: 'border-amber-500/30 bg-amber-500/10 text-amber-300'
  },
  resume: {
    label: 'Retomada',
    className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
  },
  station_swap: {
    label: 'Troca de estação',
    className: 'border-violet-500/30 bg-violet-500/10 text-violet-300'
  },
  bonus_time: {
    label: 'Bônus',
    className: 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300'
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
    className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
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
  session: { label: 'Sessão', className: 'border-sky-500/30 bg-sky-500/10 text-sky-300' },
  incident: { label: 'Incidente', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  subscriber_checkin: {
    label: 'Check-in',
    className: 'border-violet-500/30 bg-violet-500/10 text-violet-300'
  }
}

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

function formatDateTime(ts: number): string {
  return dateTimeFormatter.format(new Date(ts))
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
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-500">
        <Icon size={22} />
      </div>
      <p className="text-sm font-medium text-slate-300">{title}</p>
      <p className="max-w-sm text-xs leading-relaxed text-slate-500">{message}</p>
    </div>
  )
}

function SectionHeader({
  title,
  subtitle,
  badge
}: {
  title: string
  subtitle: string
  badge: string
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <span className="gx-badge">{badge}</span>
    </div>
  )
}

function DailyStatusBadge({ status }: { status: DailyCsvFileStatus }) {
  const meta = DAILY_STATUS_META[status]
  const Icon = meta.icon
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
        meta.className
      )}
    >
      <Icon size={11} /> {meta.label}
    </span>
  )
}

function DailyKpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className="text-sm font-semibold text-slate-100">{value}</p>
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
      <div className="p-5">
        <EmptyState
          icon={FileSpreadsheet}
          title="Histórico diário indisponível"
          message="Abra o app pelo Electron para acessar os arquivos CSV do histórico diário."
        />
      </div>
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
        className={cn(
          'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition',
          'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-slate-700 disabled:hover:text-slate-300'
        )}
      >
        <Icon size={14} className={isBusy ? 'animate-spin' : undefined} />
        {isBusy ? 'Aguarde...' : label}
      </button>
    )
  }

  return (
    <>
      <SectionHeader
        title="Histórico diário em CSV"
        subtitle="Um arquivo por dia local em userData/history-daily, com verificação de integridade"
        badge={`${files.length} ${files.length === 1 ? 'arquivo' : 'arquivos'}`}
      />
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          {toolbarButton('refresh', 'Atualizar', RefreshCw, handleRefresh)}
          {toolbarButton('generate', 'Gerar Hoje', CalendarClock, handleGenerateToday)}
          {toolbarButton('folder', 'Abrir Pasta', FolderOpen, handleOpenFolder)}
          {toolbarButton(
            'export',
            'Exportar Cópia',
            Download,
            handleExportCopy,
            !selectedDateKey
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-200">
            <XCircle size={14} className="mt-0.5 shrink-0" />
            <span className="flex-1">{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200">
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
          <div className="grid gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
            <ul className="max-h-[32rem] space-y-2 overflow-y-auto pr-1">
              {files.map((file) => {
                const active = file.dateKey === selectedDateKey
                return (
                  <li key={file.dateKey}>
                    <button
                      type="button"
                      onClick={() => void openDay(file.dateKey)}
                      className={cn(
                        'w-full rounded-lg border px-3 py-2.5 text-left transition',
                        active
                          ? 'border-emerald-500/40 bg-emerald-500/5'
                          : 'border-slate-800 bg-slate-900/40 hover:border-slate-700'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-medium text-slate-100">
                          {file.dateKey}
                        </span>
                        <DailyStatusBadge status={file.status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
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
                <p className="py-12 text-center text-xs text-slate-500">Carregando arquivo...</p>
              ) : !detail ? (
                <EmptyState
                  icon={FileSpreadsheet}
                  title="Selecione um dia"
                  message="Clique em um arquivo da lista para ver as linhas verificadas e os avisos de integridade."
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3">
                    <div>
                      <p className="font-mono text-sm font-semibold text-slate-100">
                        {detail.summary.fileName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {detail.summary.rowCount} linhas · {detail.summary.validRowCount} válidas ·{' '}
                        {formatBytes(detail.summary.sizeBytes)} · atualizado{' '}
                        {detail.summary.updatedAt > 0
                          ? formatDateTime(detail.summary.updatedAt)
                          : '—'}
                      </p>
                    </div>
                    <DailyStatusBadge status={detail.summary.status} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                    <DailyKpi label="Sessões" value={String(detail.summary.totals.sessionsCount)} />
                    <DailyKpi
                      label="Ilimitado"
                      value={String(detail.summary.totals.unlimitedCount)}
                    />
                    <DailyKpi
                      label="Assinantes"
                      value={String(detail.summary.totals.subscriberCount)}
                    />
                    <DailyKpi
                      label="Incidentes"
                      value={String(detail.summary.totals.incidentsCount)}
                    />
                    <DailyKpi
                      label="Tempo total"
                      value={formatDuration(detail.summary.totals.totalDurationMs)}
                    />
                  </div>

                  {(detail.summary.errors.length > 0 || detail.warnings.length > 0) && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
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
                    <div className="overflow-x-auto rounded-lg border border-slate-800">
                      <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                            <th className="px-3 py-2 font-semibold">Linha</th>
                            <th className="px-3 py-2 font-semibold">Tipo</th>
                            <th className="px-3 py-2 font-semibold">Início</th>
                            <th className="px-3 py-2 font-semibold">Cliente</th>
                            <th className="px-3 py-2 font-semibold">Estação</th>
                            <th className="px-3 py-2 font-semibold">Duração</th>
                            <th className="px-3 py-2 font-semibold">Detalhe</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.rows.map((row) => {
                            const typeMeta = RECORD_TYPE_META[row.recordType]
                            const rowKey = `${row.lineNumber}-${row.recordType}-${row.id}`
                            return (
                              <tr
                                key={rowKey}
                                className="border-b border-slate-800/60 transition hover:bg-slate-800/30"
                              >
                                <td className="px-3 py-2 align-top text-xs tabular-nums text-slate-500">
                                  {row.lineNumber}
                                </td>
                                <td className="px-3 py-2 align-top">
                                  <span
                                    className={cn(
                                      'inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium',
                                      typeMeta.className
                                    )}
                                  >
                                    {typeMeta.label}
                                  </span>
                                </td>
                                <td className="whitespace-nowrap px-3 py-2 align-top text-xs text-slate-400">
                                  {row.startedAt || '—'}
                                </td>
                                <td className="max-w-[10rem] truncate px-3 py-2 align-top text-xs text-slate-200">
                                  {row.customerName || '—'}
                                </td>
                                <td className="max-w-[8rem] truncate px-3 py-2 align-top text-xs text-slate-300">
                                  {row.stationName || '—'}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2 align-top text-xs tabular-nums text-slate-300">
                                  {row.durationFormatted || '—'}
                                </td>
                                <td className="max-w-[14rem] px-3 py-2 align-top text-xs text-slate-400">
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
    </>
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
        type="button"
        onClick={() => setSubTab(key)}
        className={cn(
          'inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition',
          active
            ? 'border-emerald-400 text-emerald-300'
            : 'border-transparent text-slate-400 hover:text-slate-200'
        )}
      >
        <Icon size={16} /> {label}
        {count !== undefined && (
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[11px] tabular-nums',
              active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
            )}
          >
            {count}
          </span>
        )}
      </button>
    )
  }

  return (
    <section className="space-y-5">
      <div className="gx-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {tabButton('incidents', 'Incidentes', ClipboardList, incidents.length)}
            {tabButton('sessions', 'Sessões (SQLite)', Database, finishedSessions.length)}
            {tabButton('daily', 'Histórico Diário (CSV)', FileSpreadsheet)}
          </div>
          <span className="gx-badge">
            {subTab === 'daily'
              ? 'Arquivos CSV · history-daily'
              : `Registro SQLite · ${sessions.length} ${sessions.length === 1 ? 'sessão' : 'sessões'}`}
          </span>
        </div>

        {subTab === 'incidents' ? (
          <>
            <SectionHeader
              title="Histórico de incidentes"
              subtitle="Ações sobre sessões: pausa, retomada, troca de máquina e bônus"
              badge={`${incidents.length} ${incidents.length === 1 ? 'registro' : 'registros'}`}
            />
            <div className="space-y-4 p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <label className="relative w-full max-w-sm">
                  <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar motivo, cliente ou estação..."
                    className="w-full rounded-md border border-slate-700 bg-slate-950/60 py-2 pl-9 pr-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-500/50"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  {ACTION_FILTERS.map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActionFilter(key)}
                      className={cn(
                        'rounded-md border px-2.5 py-1.5 text-xs font-medium transition',
                        actionFilter === key
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-800 bg-slate-900/40 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      )}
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
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                        <th className="px-3 py-2 font-semibold">Data/Hora</th>
                        <th className="px-3 py-2 font-semibold">Ação</th>
                        <th className="px-3 py-2 font-semibold">Cliente</th>
                        <th className="px-3 py-2 font-semibold">Motivo</th>
                        <th className="px-3 py-2 font-semibold">Estação</th>
                        <th className="px-3 py-2 font-semibold">Bônus</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredIncidents.map((incident) => {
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
                            className="border-b border-slate-800/60 transition hover:bg-slate-800/30"
                          >
                            <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-slate-400">
                              {formatDateTime(incident.createdAt)}
                            </td>
                            <td className="px-3 py-3 align-top">
                              <span
                                className={cn('inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium', meta.className)}
                              >
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-3 py-3 align-top text-xs font-medium text-slate-200">{customer}</td>
                            <td className="max-w-xs px-3 py-3 align-top text-xs leading-relaxed text-slate-300">
                              {incident.reason || '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-slate-300">
                              {showSwap ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="text-slate-400">{previous ?? '—'}</span>
                                  <ArrowRight size={13} className="text-slate-500" />
                                  <span className="text-slate-100">{next ?? '—'}</span>
                                </span>
                              ) : (
                                <span className="text-slate-600">—</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 align-top text-xs">
                              {bonus ? (
                                <span className="font-semibold text-fuchsia-300">{bonus}</span>
                              ) : (
                                <span className="text-slate-600">—</span>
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
          </>
        ) : subTab === 'sessions' ? (
          <>
            <SectionHeader
              title="Sessões encerradas"
              subtitle="Atendimentos finalizados, ordenados pelo término mais recente"
              badge={`${finishedSessions.length} ${finishedSessions.length === 1 ? 'sessão' : 'sessões'}`}
            />
            <div className="space-y-4 p-5">
              <label className="relative block w-full max-w-sm">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  value={sessionSearch}
                  onChange={(event) => setSessionSearch(event.target.value)}
                  placeholder="Buscar cliente ou estação..."
                  className="w-full rounded-md border border-slate-700 bg-slate-950/60 py-2 pl-9 pr-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-500/50"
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
                <ul className="space-y-2">
                  {filteredSessions.map((session) => {
                    const station = stationById.get(session.stationId)
                    const incidentCount = incidentCountBySession.get(session.id) ?? 0
                    return (
                      <li
                        key={session.id}
                        className="rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3 transition hover:border-slate-700"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-100">{session.customerName}</p>
                            <p className="truncate text-xs text-slate-500">{station?.name ?? session.stationId}</p>
                          </div>
                          <span className="gx-badge shrink-0 border-slate-700 bg-slate-800/60 text-slate-400">
                            Encerrada
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                          <div className="flex items-start gap-2">
                            <CalendarClock size={14} className="mt-0.5 shrink-0 text-slate-500" />
                            <div className="min-w-0">
                              <p className="text-slate-500">Início original</p>
                              <p className="text-slate-300">{formatDateTime(session.originalStartedAt)}</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2">
                            <Clock size={14} className="mt-0.5 shrink-0 text-slate-500" />
                            <div className="min-w-0">
                              <p className="text-slate-500">Término</p>
                              <p className="text-slate-300">{formatDateTime(session.expectedEndAt)}</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2">
                            <Timer size={14} className="mt-0.5 shrink-0 text-slate-500" />
                            <div className="min-w-0">
                              <p className="text-slate-500">Duração inicial</p>
                              <p className="text-slate-300">{formatDuration(session.initialDurationMs)}</p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2">
                            <ClipboardList size={14} className="mt-0.5 shrink-0 text-slate-500" />
                            <div className="min-w-0">
                              <p className="text-slate-500">Incidentes</p>
                              <p className="text-slate-300">
                                {incidentCount} {incidentCount === 1 ? 'registro' : 'registros'}
                              </p>
                            </div>
                          </div>
                        </div>

                        {session.notes && (
                          <p className="mt-3 flex items-start gap-2 border-t border-slate-800 pt-2 text-xs leading-relaxed text-slate-400">
                            <StickyNote size={14} className="mt-0.5 shrink-0 text-slate-500" />
                            <span className="min-w-0 flex-1">{session.notes}</span>
                          </p>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </>
        ) : (
          <DailyHistorySection />
        )}
      </div>
    </section>
  )
}
