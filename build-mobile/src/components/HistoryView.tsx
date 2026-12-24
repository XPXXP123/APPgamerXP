// Aba Histórico: arquivos CSV diários (valid/warnings/corrupt) e leitura de linhas.
import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  FileSpreadsheet,
  FileWarning,
  Loader2,
  RefreshCw
} from 'lucide-react'
import {
  isUnauthorizedError,
  listDailyHistory,
  PlaceApiError,
  readDailyHistory
} from '../lib/placeClient'
import type {
  DailyCsvFileDetail,
  DailyCsvFileSummary,
  DailyCsvRow,
  SavedPlace
} from '../types/place'
import {
  CSV_STATUS_LABELS,
  enumLabel,
  errorMessage,
  formatBytes,
  formatDateTime,
  formatDurationMs,
  INCIDENT_ACTION_LABELS,
  SESSION_MODE_LABELS,
  SESSION_STATUS_LABELS
} from './format'
import { Badge, EmptyState, type Tone } from './ui'

function statusTone(status: DailyCsvFileSummary['status']): Tone {
  switch (status) {
    case 'valid':
      return 'green'
    case 'warnings':
      return 'amber'
    case 'corrupt':
      return 'red'
  }
}

function recordTypeTone(type: DailyCsvRow['recordType']): Tone {
  switch (type) {
    case 'session':
      return 'cyan'
    case 'incident':
      return 'amber'
    case 'subscriber_checkin':
      return 'violet'
  }
}

const RECORD_TYPE_LABELS: Record<DailyCsvRow['recordType'], string> = {
  session: 'Sessão',
  incident: 'Incidente',
  subscriber_checkin: 'Assinante'
}

export function HistoryView({
  place,
  initialFiles,
  onUnauthorized
}: {
  place: SavedPlace
  initialFiles: DailyCsvFileSummary[]
  onUnauthorized: () => void
}) {
  const [files, setFiles] = useState<DailyCsvFileSummary[]>(initialFiles)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [detail, setDetail] = useState<DailyCsvFileDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const handleFailure = (cause: unknown): void => {
    if (isUnauthorizedError(cause) || (cause instanceof PlaceApiError && cause.status === 401)) {
      onUnauthorized()
      return
    }
    setError(errorMessage(cause))
  }

  const loadFiles = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      setFiles(await listDailyHistory(place))
    } catch (cause) {
      handleFailure(cause)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setFiles(initialFiles)
    setSelectedDate(null)
    setDetail(null)
    setError(null)
    void loadFiles()
    // Recarrega apenas quando a Place ativa muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.id, place.baseUrl, place.token])

  // Mantém a lista sincronizada com o snapshot (evento dailyHistory) sem nova chamada.
  useEffect(() => {
    setFiles(initialFiles)
  }, [initialFiles])

  const openDay = async (dateKey: string): Promise<void> => {
    setSelectedDate(dateKey)
    setDetail(null)
    setError(null)
    setDetailLoading(true)
    try {
      setDetail(await readDailyHistory(place, dateKey))
    } catch (cause) {
      handleFailure(cause)
    } finally {
      setDetailLoading(false)
    }
  }

  if (selectedDate !== null) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(null)}
            aria-label="Voltar para a lista de arquivos"
            className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-control border border-ink-700 px-3 text-xs font-semibold text-ink-200 transition-colors hover:border-brand-400/50 hover:text-brand-300"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Voltar
          </button>
          <h2 className="gx-title min-w-0 truncate text-lg">{selectedDate}.csv</h2>
        </div>

        {detailLoading ? (
          <div className="gx-panel flex items-center justify-center gap-2 py-10 text-sm text-ink-400">
            <Loader2 className="h-4 w-4 animate-spin text-brand-400" aria-hidden />
            Lendo arquivo…
          </div>
        ) : null}

        {detail ? (
          <>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-ink-700/60 bg-ink-700/50">
              <div className="bg-ink-900 px-4 py-3">
                <p className="text-xs text-ink-400">Linhas válidas</p>
                <p className="gx-clock mt-1 text-xl text-ink-100">
                  {detail.summary.validRowCount}
                  <span className="ml-1 font-body text-xs font-medium text-ink-500">
                    /{detail.summary.rowCount}
                  </span>
                </p>
              </div>
              <div className="bg-ink-900 px-4 py-3">
                <p className="text-xs text-ink-400">Duração total</p>
                <p className="gx-clock mt-1 text-xl text-brand-300">
                  {formatDurationMs(detail.summary.totals.totalDurationMs)}
                </p>
              </div>
            </div>

            {detail.warnings.length > 0 ? (
              <div className="rounded-panel border border-amber-500/40 bg-amber-500/[0.07] p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <AlertTriangle className="h-4 w-4" aria-hidden />
                  Avisos ({detail.warnings.length})
                </p>
                <ul className="mt-2 space-y-1 text-xs leading-relaxed text-amber-200/80">
                  {detail.warnings.map((warning) => (
                    <li key={warning.lineNumber}>
                      Linha {warning.lineNumber}: {warning.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {detail.summary.errors.length > 0 ? (
              <div className="rounded-panel border border-rose-500/40 bg-rose-500/[0.07] p-3.5">
                <p className="text-xs font-semibold text-rose-200">Erros</p>
                <ul className="mt-2 space-y-1 text-xs leading-relaxed text-rose-200/80">
                  {detail.summary.errors.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <section className="gx-panel overflow-hidden">
              <h3 className="gx-section-title border-b border-ink-700/60 px-4 py-3">
                Registros <span className="text-ink-400">({detail.rows.length})</span>
              </h3>
              {detail.rows.length === 0 ? (
                <p className="px-4 py-4 text-xs text-ink-500">Nenhuma linha neste arquivo.</p>
              ) : (
                <div className="divide-y divide-ink-700/50">
                  {detail.rows.map((row) => (
                    <article key={`${row.lineNumber}-${row.id}`} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-ink-100">
                            <span className="mr-1.5 text-ink-500">#{row.lineNumber}</span>
                            {row.customerName || row.id}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-ink-400">
                            {row.stationName || '—'} · {row.date}
                          </p>
                        </div>
                        <Badge tone={recordTypeTone(row.recordType)}>
                          {RECORD_TYPE_LABELS[row.recordType]}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-400">
                        {row.durationFormatted ? (
                          <span className="gx-clock text-brand-300">{row.durationFormatted}</span>
                        ) : null}
                        {row.status ? (
                          <span>Status: {enumLabel(SESSION_STATUS_LABELS, row.status)}</span>
                        ) : null}
                        {row.sessionMode ? (
                          <span>Modo: {enumLabel(SESSION_MODE_LABELS, row.sessionMode)}</span>
                        ) : null}
                        {row.incidentAction ? (
                          <span>Ação: {enumLabel(INCIDENT_ACTION_LABELS, row.incidentAction)}</span>
                        ) : null}
                      </div>
                      {row.reason || row.notes ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-ink-400">
                          {row.reason || row.notes}
                        </p>
                      ) : null}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}

        {error ? (
          <p className="rounded-control border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 px-1">
        <div>
          <h2 className="gx-title text-xl">Histórico</h2>
          <p className="text-xs text-ink-400">Arquivos CSV dos últimos 30 dias</p>
        </div>
        <button
          type="button"
          onClick={() => void loadFiles()}
          disabled={loading}
          aria-label="Atualizar histórico"
          className="flex min-h-11 items-center gap-1.5 rounded-control border border-ink-700 px-3 text-xs font-semibold text-ink-200 transition-colors hover:border-brand-400/50 hover:text-brand-300 disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden />
          )}
          Atualizar
        </button>
      </div>

      {error ? (
        <p className="rounded-control border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {error} {files.length > 0 ? '· Exibindo último cache recebido.' : ''}
        </p>
      ) : null}

      {files.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet className="h-7 w-7" aria-hidden />}
          title="Nenhum arquivo diário"
          description="Os arquivos CSV aparecem aqui assim que houver sessões registradas na Place."
        />
      ) : (
        <div className="gx-panel divide-y divide-ink-700/50 overflow-hidden">
          {files.map((file) => (
            <button
              key={file.fileName}
              type="button"
              onClick={() => void openDay(file.dateKey)}
              className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-ink-800/50"
            >
              {file.status === 'valid' ? (
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-brand-400" aria-hidden />
              ) : (
                <FileWarning
                  className={`h-4 w-4 shrink-0 ${
                    file.status === 'corrupt' ? 'text-rose-400' : 'text-amber-400'
                  }`}
                  aria-hidden
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-display text-sm font-bold uppercase tracking-wide text-ink-50">
                    {file.dateKey}
                  </span>
                  <Badge tone={statusTone(file.status)}>{CSV_STATUS_LABELS[file.status]}</Badge>
                </span>
                <span className="mt-0.5 block text-xs text-ink-400">
                  {file.rowCount} linhas · {file.totals.sessionsCount} sessões ·{' '}
                  {formatDurationMs(file.totals.totalDurationMs)}
                </span>
                <span className="block text-xs text-ink-500">
                  {formatBytes(file.sizeBytes)} · atualizado {formatDateTime(file.updatedAt)}
                  {file.warningCount > 0 ? ` · ${file.warningCount} aviso(s)` : ''}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-500" aria-hidden />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
