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
  errorMessage,
  formatBytes,
  formatDateTime,
  formatDurationMs
} from './format'
import { Badge, Card, EmptyState, SecondaryButton, type Tone } from './ui'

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
          <SecondaryButton onClick={() => setSelectedDate(null)} className="px-2.5 py-1.5 text-xs">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Voltar
          </SecondaryButton>
          <h2 className="font-display text-base font-bold uppercase tracking-wider text-white">
            {selectedDate}.csv
          </h2>
        </div>

        {detailLoading ? (
          <Card className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-gx-cyan" aria-hidden />
            Lendo arquivo…
          </Card>
        ) : null}

        {detail ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Card className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Linhas válidas</p>
                <p className="mt-1 font-display text-xl font-bold text-white">
                  {detail.summary.validRowCount}
                  <span className="text-xs text-slate-500">/{detail.summary.rowCount}</span>
                </p>
              </Card>
              <Card className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Duração total</p>
                <p className="mt-1 font-display text-xl font-bold text-gx-cyan">
                  {formatDurationMs(detail.summary.totals.totalDurationMs)}
                </p>
              </Card>
            </div>

            {detail.warnings.length > 0 ? (
              <Card className="border-amber-500/40 bg-amber-500/5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <AlertTriangle className="h-4 w-4" aria-hidden />
                  Avisos ({detail.warnings.length})
                </p>
                <ul className="mt-2 space-y-1 text-[11px] text-amber-200/80">
                  {detail.warnings.map((warning) => (
                    <li key={warning.lineNumber}>
                      Linha {warning.lineNumber}: {warning.message}
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}

            {detail.summary.errors.length > 0 ? (
              <Card className="border-rose-500/40 bg-rose-500/5">
                <p className="text-xs font-semibold text-rose-200">Erros</p>
                <ul className="mt-2 space-y-1 text-[11px] text-rose-200/80">
                  {detail.summary.errors.map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
              </Card>
            ) : null}

            <Card className="p-3">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-slate-200">
                Registros ({detail.rows.length})
              </h3>
              {detail.rows.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">Nenhuma linha neste arquivo.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {detail.rows.map((row) => (
                    <div key={`${row.lineNumber}-${row.id}`} className="rounded-xl border border-gx-line bg-gx-card p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-white">
                            <span className="mr-1.5 font-mono text-[10px] text-slate-500">
                              #{row.lineNumber}
                            </span>
                            {row.customerName || row.id}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">
                            {row.stationName || '—'} · {row.date}
                          </p>
                        </div>
                        <Badge tone={recordTypeTone(row.recordType)}>
                          {RECORD_TYPE_LABELS[row.recordType]}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                        {row.durationFormatted ? (
                          <span className="font-mono text-gx-cyan">{row.durationFormatted}</span>
                        ) : null}
                        {row.status ? <span>Status: {row.status}</span> : null}
                        {row.sessionMode ? <span>Modo: {row.sessionMode}</span> : null}
                        {row.incidentAction ? <span>Ação: {row.incidentAction}</span> : null}
                      </div>
                      {row.reason || row.notes ? (
                        <p className="mt-1.5 text-[11px] text-slate-400">
                          {row.reason || row.notes}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        ) : null}

        {error ? (
          <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold uppercase tracking-wider text-white">
            Histórico Diário
          </h2>
          <p className="text-xs text-slate-400">Arquivos CSV dos últimos 30 dias</p>
        </div>
        <SecondaryButton
          onClick={() => void loadFiles()}
          disabled={loading}
          className="px-2.5 py-2 text-xs"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
          Atualizar
        </SecondaryButton>
      </div>

      {error ? (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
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
        <div className="space-y-2">
          {files.map((file) => (
            <button
              key={file.fileName}
              type="button"
              onClick={() => void openDay(file.dateKey)}
              className="flex w-full items-center gap-3 rounded-2xl border border-gx-line bg-gx-panel p-3.5 text-left transition hover:border-gx-cyan/50"
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                  file.status === 'corrupt'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                    : file.status === 'warnings'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      : 'border-gx-cyan/40 bg-gx-cyan/10 text-gx-cyan'
                }`}
              >
                {file.status === 'valid' ? (
                  <FileSpreadsheet className="h-4 w-4" aria-hidden />
                ) : (
                  <FileWarning className="h-4 w-4" aria-hidden />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-display text-sm font-bold uppercase tracking-wider text-white">
                    {file.dateKey}
                  </span>
                  <Badge tone={statusTone(file.status)}>{CSV_STATUS_LABELS[file.status]}</Badge>
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-400">
                  {file.rowCount} linhas · {file.totals.sessionsCount} sessões ·{' '}
                  {formatDurationMs(file.totals.totalDurationMs)}
                </span>
                <span className="block text-[10px] text-slate-500">
                  {formatBytes(file.sizeBytes)} · atualizado {formatDateTime(file.updatedAt)}
                  {file.warningCount > 0 ? ` · ${file.warningCount} aviso(s)` : ''}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
