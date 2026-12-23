// Histórico diário em pasta .csv (F7.7): virada de dia, arquivamento atômico,
// leitura/verificação de integridade e anti-CSV-injection.
// Módulo puro Node/TS: NUNCA importa electron (roda no Node/Vitest).
// Em produção a pasta é injetada: path.join(app.getPath('userData'), 'history-daily').
import fs from 'node:fs'
import path from 'node:path'
import type {
  ClientSession,
  DailyCsvFileDetail,
  DailyCsvFileStatus,
  DailyCsvFileSummary,
  DailyCsvRecordType,
  DailyCsvRow,
  DailyCsvVerifyResult,
  DailyCsvWarning
} from '../shared/types'
import { getEndOfLocalDayMs, type GamerXpDatabase } from './db'

// Contratos movidos para shared/types.ts (consumidos também pelo renderer via IPC)
// e re-exportados aqui para manter a API pública do módulo.
export type {
  DailyCsvFileDetail,
  DailyCsvRecordType,
  DailyCsvRow,
  DailyCsvVerifyResult,
  DailyCsvWarning
} from '../shared/types'

// ---------------------------------------------------------------------------
// Formato CSV v1 (Seção 5.6 da documentação)
// ---------------------------------------------------------------------------

export const DAILY_CSV_BOM = '\uFEFF'
export const DAILY_CSV_DELIMITER = ';'
export const DAILY_CSV_LINE_BREAK = '\r\n'

// Cabeçalho canônico de 17 colunas (ordem fixa).
export const DAILY_CSV_HEADERS = [
  'record_type',
  'date',
  'id',
  'customer_name',
  'station_name',
  'station_category',
  'session_mode',
  'subscriber_id',
  'started_at',
  'ended_at',
  'duration_ms',
  'duration_formatted',
  'status',
  'finish_reason',
  'incident_action',
  'reason',
  'notes'
] as const

export type DailyCsvHeader = (typeof DAILY_CSV_HEADERS)[number]
export type DailyCsvCellValue = string | number | null | undefined
export type DailyCsvRowInput = Partial<Record<DailyCsvHeader, DailyCsvCellValue>>

// Limite por arquivo (anti-DoS ao ler CSV arbitrário).
export const MAX_DAILY_CSV_BYTES = 10 * 1024 * 1024
// Chave em app_settings com o último dia já processado pelo rollover.
export const HISTORY_LAST_PROCESSED_DATE_KEY = 'history.lastProcessedDate'

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DAILY_CSV_FILE_PATTERN = /^\d{4}-\d{2}-\d{2}\.csv$/
// Prefixos que o Excel/LibreOffice interpretam como fórmula.
const CSV_INJECTION_PATTERN = /^[=+\-@\t\r]/
const CSV_NEEDS_QUOTES_PATTERN = /[;"\r\n]/
const KNOWN_RECORD_TYPES: ReadonlySet<string> = new Set([
  'session',
  'incident',
  'subscriber_checkin'
])
// Teto de dias regravados por rollover (evita varredura sem fim se o marcador for antigo).
const MAX_ROLLOVER_ARCHIVE_DAYS = 62

// ---------------------------------------------------------------------------
// Data/hora local (nunca UTC)
// ---------------------------------------------------------------------------

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

// Data local 'YYYY-MM-DD'. NUNCA usar toISOString(): no Brasil (-03:00) após as
// 21:00 o dia UTC já virou e o arquivo cairia no dia seguinte.
export function getLocalDateKey(nowMs: number): string {
  const date = new Date(nowMs)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

// Validação estrita anti-path-traversal: padrão exato + data de calendário real.
export function isValidDateKey(value: string): boolean {
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number)
  return getLocalDateKey(new Date(year, month - 1, day + days).getTime())
}

// 00:00:00.000 local do dia seguinte (fim lógico do dia de `nowMs`).
export function getLocalDayEndMs(nowMs: number): number {
  const date = new Date(nowMs)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, 0).getTime()
}

// 'YYYY-MM-DD HH:mm:ss' em horário local (mesmo dia da coluna `date`).
export function formatLocalDateTime(ms: number): string {
  const date = new Date(ms)
  return `${getLocalDateKey(ms)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

// Duração 'HH:MM:SS' (horas podem passar de 24 em sessões longas).
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
}

// ---------------------------------------------------------------------------
// Serialização/parsing CSV (RFC 4180 com ';')
// ---------------------------------------------------------------------------

// Anti-CSV-injection: prefixa "'" antes do escape RFC 4180 quando o campo
// começaria com =, +, -, @, TAB ou CR (fórmula no Excel/LibreOffice).
export function sanitizeCsvCell(value: string): string {
  const guarded = CSV_INJECTION_PATTERN.test(value) ? `'${value}` : value
  if (!CSV_NEEDS_QUOTES_PATTERN.test(guarded)) return guarded
  return `"${guarded.replace(/"/g, '""')}"`
}

function toCellText(value: DailyCsvCellValue): string {
  return value === null || value === undefined ? '' : String(value)
}

// BOM UTF-8 + cabeçalho fixo + linhas com ';' e CRLF.
export function formatDailyCsv(rows: ReadonlyArray<DailyCsvRowInput> = []): string {
  const lines: string[] = [DAILY_CSV_HEADERS.join(DAILY_CSV_DELIMITER)]
  for (const row of rows) {
    lines.push(
      DAILY_CSV_HEADERS.map((header) =>
        sanitizeCsvCell(toCellText(row[header]))
      ).join(DAILY_CSV_DELIMITER)
    )
  }
  return `${DAILY_CSV_BOM}${lines.join(DAILY_CSV_LINE_BREAK)}${DAILY_CSV_LINE_BREAK}`
}

export interface ParsedDailyCsv {
  delimiter: ';' | ','
  headers: string[]
  rows: string[][]
}

// Autodetecção pela linha de cabeçalho (o header canônico não tem aspas).
function detectDelimiter(text: string): ';' | ',' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  let semicolons = 0
  let commas = 0
  for (const char of firstLine) {
    if (char === ';') semicolons += 1
    else if (char === ',') commas += 1
  }
  return commas > semicolons ? ',' : ';'
}

// Parser RFC 4180: campos entre aspas, "" como aspas escapada e quebras
// CRLF/LF/CR (inclusive dentro de campos entre aspas).
function parseCsvRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = []
  let record: string[] = []
  let field = ''
  let inQuotes = false
  let index = 0

  while (index < text.length) {
    const char = text[index]
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 2
          continue
        }
        inQuotes = false
        index += 1
        continue
      }
      field += char
      index += 1
      continue
    }
    if (char === '"') {
      inQuotes = true
      index += 1
      continue
    }
    if (char === delimiter) {
      record.push(field)
      field = ''
      index += 1
      continue
    }
    if (char === '\r' && text[index + 1] === '\n') {
      record.push(field)
      records.push(record)
      record = []
      field = ''
      index += 2
      continue
    }
    if (char === '\n' || char === '\r') {
      record.push(field)
      records.push(record)
      record = []
      field = ''
      index += 1
      continue
    }
    field += char
    index += 1
  }

  if (field.length > 0 || record.length > 0) {
    record.push(field)
    records.push(record)
  }
  return records
}

// Compatível com BOM UTF-8 e delimitadores ';' ou ','.
export function parseDailyCsv(content: string): ParsedDailyCsv {
  const text = content.startsWith(DAILY_CSV_BOM) ? content.slice(DAILY_CSV_BOM.length) : content
  const delimiter = detectDelimiter(text)
  const records = parseCsvRecords(text, delimiter)
  const [headerRecord = [], ...dataRecords] = records
  return {
    delimiter,
    headers: headerRecord.map((header) => header.trim()),
    // Linhas em branco (ex.: CRLF duplo no fim) não são registros.
    rows: dataRecords.filter((record) => !(record.length === 1 && record[0] === ''))
  }
}

// ---------------------------------------------------------------------------
// Contratos do histórico diário
// ---------------------------------------------------------------------------

export interface DayRolloverResult {
  changed: boolean
  previousDateKey: string | null
  todayDateKey: string
  finishedSessionIds: string[]
  generatedFiles: DailyCsvFileSummary[]
}

export interface DailyHistoryManagerOptions {
  // Pasta history-daily/ (injetada: em produção userData, nos testes temporária).
  baseDir: string
  db: GamerXpDatabase
  now?: () => number
}

// ---------------------------------------------------------------------------
// Helpers internos de domínio
// ---------------------------------------------------------------------------

function emptyTotals(): DailyCsvFileSummary['totals'] {
  return {
    sessionsCount: 0,
    unlimitedCount: 0,
    subscriberCount: 0,
    incidentsCount: 0,
    totalDurationMs: 0
  }
}

// Sessões sem contagem regressiva (Ilimitado ou assinante sem cota fixa):
// encerram na virada do dia; as demais seguem a fila de alertas.
function isCountdownless(session: ClientSession): boolean {
  return (
    session.mode === 'unlimited' ||
    (session.mode === 'subscriber' && session.initialDurationMs === 0)
  )
}

// O schema atual não guarda finished_at: o fim é a melhor estimativa possível.
function resolveFinishedEndMs(session: ClientSession, nowMs: number): number {
  const dayEndMs = getLocalDayEndMs(session.startedAt)
  if (session.finishReason === 'day_rollover') return dayEndMs
  const upperBound = Math.min(dayEndMs, Math.max(nowMs, session.startedAt))
  return Math.min(Math.max(session.expectedEndAt, session.startedAt), upperBound)
}

function resolveSessionDurationMs(session: ClientSession, nowMs: number): number {
  if (session.status === 'finished') {
    return Math.max(0, resolveFinishedEndMs(session, nowMs) - session.startedAt)
  }
  // Sessão aberta: usa o menor entre o instante atual e o fim do dia local.
  return Math.max(0, Math.min(nowMs, getLocalDayEndMs(session.startedAt)) - session.startedAt)
}

// ---------------------------------------------------------------------------
// DailyHistoryManager
// ---------------------------------------------------------------------------

export class DailyHistoryManager {
  readonly baseDir: string
  private readonly db: GamerXpDatabase
  private readonly now: () => number

  constructor(options: DailyHistoryManagerOptions) {
    this.baseDir = path.resolve(options.baseDir)
    this.db = options.db
    this.now = options.now ?? (() => Date.now())
  }

  getBaseDir(): string {
    return this.baseDir
  }

  // -------------------------------------------------------------------------
  // Arquivamento
  // -------------------------------------------------------------------------

  // Gera/atualiza atomicamente <dateKey>.csv (.tmp -> renameSync).
  generateDailyCsv(dateKey: string): DailyCsvFileSummary {
    const filePath = this.filePathFor(dateKey)
    fs.mkdirSync(this.baseDir, { recursive: true })
    const content = formatDailyCsv(this.buildDayRows(dateKey, this.now()))
    const tmpPath = `${filePath}.tmp`
    try {
      fs.writeFileSync(tmpPath, content, 'utf8')
      fs.renameSync(tmpPath, filePath)
    } catch (error) {
      try {
        fs.rmSync(tmpPath, { force: true })
      } catch {
        // Limpeza best-effort: o .tmp órfão é ignorado pelo scanner.
      }
      throw error
    }
    return this.inspectFile(filePath, dateKey).summary
  }

  // Botão "Arquivar hoje".
  syncTodayCsv(): DailyCsvFileSummary {
    return this.generateDailyCsv(getLocalDateKey(this.now()))
  }

  // -------------------------------------------------------------------------
  // Leitura/verificação
  // -------------------------------------------------------------------------

  // Arquivos YYYY-MM-DD.csv do mais recente para o mais antigo (.tmp ignorados).
  listDailyCsvFiles(): DailyCsvFileSummary[] {
    if (!fs.existsSync(this.baseDir)) return []
    const summaries: DailyCsvFileSummary[] = []
    for (const name of fs.readdirSync(this.baseDir)) {
      if (!DAILY_CSV_FILE_PATTERN.test(name)) continue
      const dateKey = name.slice(0, 10)
      summaries.push(this.inspectFile(path.join(this.baseDir, name), dateKey).summary)
    }
    return summaries.sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : 0))
  }

  // Alias documentado (DailyHistoryService.scanFolder).
  scanFolder(): DailyCsvFileSummary[] {
    return this.listDailyCsvFiles()
  }

  // Aceita 'YYYY-MM-DD' ou 'YYYY-MM-DD.csv'.
  readDailyCsvFile(dateOrFileName: string): DailyCsvFileDetail {
    const dateKey = this.normalizeDateKey(dateOrFileName)
    return this.inspectFile(this.filePathFor(dateKey), dateKey)
  }

  // Alias documentado (DailyHistoryService.readDayCsv).
  readDayCsv(dateOrFileName: string): DailyCsvFileDetail {
    return this.readDailyCsvFile(dateOrFileName)
  }

  verifyDailyCsvFile(dateKey: string): DailyCsvVerifyResult {
    const detail = this.readDailyCsvFile(dateKey)
    return {
      status: detail.summary.status,
      rowCount: detail.summary.rowCount,
      issues: [
        ...detail.summary.errors,
        ...detail.warnings.map((warning) => `Linha ${warning.lineNumber}: ${warning.message}`)
      ]
    }
  }

  // -------------------------------------------------------------------------
  // Virada do dia
  // -------------------------------------------------------------------------

  // Idempotente: com o marcador já no dia atual não faz nada.
  checkDayRollover(nowMs: number): DayRolloverResult {
    const todayDateKey = getLocalDateKey(nowMs)
    const previousDateKey = this.db.getSetting(HISTORY_LAST_PROCESSED_DATE_KEY)
    const finishedSessionIds = this.finishStaleCountdownlessSessions(todayDateKey)
    const generatedFiles: DailyCsvFileSummary[] = []

    // Primeira execução: apenas inicializa o marcador (nada anterior a arquivar).
    if (previousDateKey === null) {
      this.db.setSetting(HISTORY_LAST_PROCESSED_DATE_KEY, todayDateKey)
      return {
        changed: finishedSessionIds.length > 0,
        previousDateKey,
        todayDateKey,
        finishedSessionIds,
        generatedFiles
      }
    }

    const markerChanged = previousDateKey !== todayDateKey
    if (markerChanged && isValidDateKey(previousDateKey)) {
      const yesterdayDateKey = addDaysToDateKey(todayDateKey, -1)
      if (previousDateKey <= yesterdayDateKey) {
        const daysWithRecords = this.collectDaysWithRecords()
        const earliestDateKey = addDaysToDateKey(
          yesterdayDateKey,
          -(MAX_ROLLOVER_ARCHIVE_DAYS - 1)
        )
        const startDateKey =
          previousDateKey < earliestDateKey ? earliestDateKey : previousDateKey
        for (
          let dateKey = startDateKey;
          dateKey <= yesterdayDateKey;
          dateKey = addDaysToDateKey(dateKey, 1)
        ) {
          // Só cria arquivo para dias com registros (ou já arquivados antes).
          if (!daysWithRecords.has(dateKey) && !fs.existsSync(this.filePathFor(dateKey))) {
            continue
          }
          generatedFiles.push(this.generateDailyCsv(dateKey))
        }
      }
    }

    if (markerChanged) {
      this.db.setSetting(HISTORY_LAST_PROCESSED_DATE_KEY, todayDateKey)
    }

    return {
      changed: markerChanged || finishedSessionIds.length > 0,
      previousDateKey,
      todayDateKey,
      finishedSessionIds,
      generatedFiles
    }
  }

  // -------------------------------------------------------------------------
  // Internos
  // -------------------------------------------------------------------------

  // Encerra sessões sem contagem regressiva iniciadas antes de hoje
  // (Ilimitado / assinante sem cota fixa). Sessões com cota fixa continuam.
  private finishStaleCountdownlessSessions(todayDateKey: string): string[] {
    const stale = this.db
      .listSessions(false)
      .filter(
        (session) =>
          session.status !== 'finished' &&
          getLocalDateKey(session.startedAt) < todayDateKey &&
          isCountdownless(session)
      )
    if (stale.length === 0) return []
    return this.db.transaction(() =>
      stale.map(
        (session) =>
          this.db.finishSession(
            session.id,
            'day_rollover',
            getEndOfLocalDayMs(session.startedAt)
          ).id
      )
    )
  }

  private collectDaysWithRecords(): Set<string> {
    const days = new Set<string>()
    for (const session of this.db.listSessions(true)) days.add(getLocalDateKey(session.startedAt))
    for (const incident of this.db.listIncidents()) days.add(getLocalDateKey(incident.createdAt))
    return days
  }

  private normalizeDateKey(dateOrFileName: string): string {
    const dateKey = dateOrFileName.toLowerCase().endsWith('.csv')
      ? dateOrFileName.slice(0, -4)
      : dateOrFileName
    if (!isValidDateKey(dateKey)) {
      throw new Error(`dateKey inválido: "${dateOrFileName}"`)
    }
    return dateKey
  }

  private filePathFor(dateKey: string): string {
    if (!isValidDateKey(dateKey)) {
      throw new Error(`dateKey inválido: "${dateKey}"`)
    }
    const resolved = path.resolve(this.baseDir, `${dateKey}.csv`)
    // Defesa em profundidade: o caminho resolvido tem que ficar dentro de baseDir.
    if (path.dirname(resolved) !== this.baseDir) {
      throw new Error(`Caminho fora da pasta de histórico: "${dateKey}"`)
    }
    return resolved
  }

  private buildDayRows(dateKey: string, nowMs: number): DailyCsvRowInput[] {
    const stations = new Map(this.db.listStations().map((station) => [station.id, station]))
    const allSessions = this.db.listSessions(true)
    const sessions = allSessions
      .filter((session) => getLocalDateKey(session.startedAt) === dateKey)
      .sort((a, b) => a.startedAt - b.startedAt)
    const incidents = this.db
      .listIncidents()
      .filter((incident) => getLocalDateKey(incident.createdAt) === dateKey)
      .sort((a, b) => a.createdAt - b.createdAt)
    const sessionsById = new Map(allSessions.map((session) => [session.id, session]))

    const rows: DailyCsvRowInput[] = []
    for (const session of sessions) {
      const station = stations.get(session.stationId)
      const endedAtMs =
        session.status === 'finished' ? resolveFinishedEndMs(session, nowMs) : null
      const durationMs = resolveSessionDurationMs(session, nowMs)
      rows.push({
        record_type: 'session',
        date: dateKey,
        id: session.id,
        customer_name: session.customerName,
        station_name: station?.name ?? '',
        station_category: station?.category ?? '',
        session_mode: session.mode,
        subscriber_id: session.subscriberId ?? '',
        started_at: formatLocalDateTime(session.startedAt),
        ended_at: endedAtMs === null ? '' : formatLocalDateTime(endedAtMs),
        duration_ms: durationMs,
        duration_formatted: formatDuration(durationMs),
        status: session.status,
        finish_reason: session.finishReason ?? '',
        incident_action: '',
        reason: '',
        notes: session.notes ?? ''
      })
    }

    for (const incident of incidents) {
      const session = sessionsById.get(incident.sessionId)
      const stationId =
        incident.newStationId ?? incident.previousStationId ?? session?.stationId ?? null
      const station = stationId === null ? undefined : stations.get(stationId)
      const bonusMs = incident.bonusMs ?? 0
      rows.push({
        record_type: 'incident',
        date: dateKey,
        id: incident.id,
        customer_name: session?.customerName ?? '',
        station_name: station?.name ?? '',
        station_category: station?.category ?? '',
        session_mode: session?.mode ?? '',
        subscriber_id: session?.subscriberId ?? '',
        started_at: formatLocalDateTime(incident.createdAt),
        ended_at: '',
        duration_ms: bonusMs,
        duration_formatted: formatDuration(bonusMs),
        status: '',
        finish_reason: '',
        incident_action: incident.action,
        reason: incident.reason,
        notes: ''
      })
    }
    return rows
  }

  // Lê e valida um arquivo: BOM, cabeçalho canônico, colunas e campos por linha.
  private inspectFile(filePath: string, dateKey: string): DailyCsvFileDetail {
    const fileName = `${dateKey}.csv`
    const warnings: DailyCsvWarning[] = []
    const errors: string[] = []

    let stat: fs.Stats
    try {
      stat = fs.statSync(filePath)
    } catch {
      return {
        summary: {
          fileName,
          dateKey,
          sizeBytes: 0,
          updatedAt: 0,
          status: 'corrupt',
          rowCount: 0,
          validRowCount: 0,
          warningCount: 0,
          errors: ['Arquivo não encontrado'],
          totals: emptyTotals()
        },
        headers: [],
        rows: [],
        warnings: []
      }
    }

    if (stat.size > MAX_DAILY_CSV_BYTES) {
      return {
        summary: {
          fileName,
          dateKey,
          sizeBytes: stat.size,
          updatedAt: stat.mtimeMs,
          status: 'corrupt',
          rowCount: 0,
          validRowCount: 0,
          warningCount: 0,
          errors: [`Arquivo excede o limite de ${MAX_DAILY_CSV_BYTES} bytes`],
          totals: emptyTotals()
        },
        headers: [],
        rows: [],
        warnings: []
      }
    }

    const content = fs.readFileSync(filePath, 'utf8')
    if (!content.startsWith(DAILY_CSV_BOM)) {
      warnings.push({ lineNumber: 1, message: 'BOM UTF-8 ausente' })
    }

    const parsed = parseDailyCsv(content)
    const headers = parsed.headers
    const headerOk =
      headers.length === DAILY_CSV_HEADERS.length &&
      DAILY_CSV_HEADERS.every((header, index) => headers[index] === header)
    if (!headerOk) {
      errors.push(`Cabeçalho inválido: "${headers.join(DAILY_CSV_DELIMITER)}"`)
      return {
        summary: {
          fileName,
          dateKey,
          sizeBytes: stat.size,
          updatedAt: stat.mtimeMs,
          status: 'corrupt',
          rowCount: parsed.rows.length,
          validRowCount: 0,
          warningCount: warnings.length,
          errors,
          totals: emptyTotals()
        },
        headers,
        rows: [],
        warnings
      }
    }

    const indexByHeader = new Map(headers.map((header, index) => [header, index]))
    const cell = (record: string[], header: DailyCsvHeader): string => {
      const index = indexByHeader.get(header)
      return index === undefined ? '' : (record[index] ?? '')
    }

    const rows: DailyCsvRow[] = []
    let validRowCount = 0
    for (let index = 0; index < parsed.rows.length; index += 1) {
      const record = parsed.rows[index]
      const lineNumber = index + 2 // linha 1 é o cabeçalho
      const warningsBefore = warnings.length

      if (record.length !== headers.length) {
        warnings.push({
          lineNumber,
          message: `Esperadas ${headers.length} colunas, encontradas ${record.length}`
        })
        continue
      }
      const recordType = cell(record, 'record_type')
      if (!KNOWN_RECORD_TYPES.has(recordType)) {
        warnings.push({ lineNumber, message: `record_type desconhecido: "${recordType}"` })
        continue
      }
      const durationRaw = cell(record, 'duration_ms')
      const durationParsed = Number(durationRaw)
      let durationMs = durationParsed
      if (durationRaw.trim() === '' || !Number.isFinite(durationParsed) || durationParsed < 0) {
        warnings.push({ lineNumber, message: `duration_ms inválido: "${durationRaw}"` })
        durationMs = 0
      }
      if (cell(record, 'date') !== dateKey) {
        warnings.push({
          lineNumber,
          message: `date "${cell(record, 'date')}" difere do nome do arquivo (${dateKey})`
        })
      }
      if (cell(record, 'id') === '') {
        warnings.push({ lineNumber, message: 'id vazio' })
      }
      if (
        (recordType === 'session' || recordType === 'incident') &&
        cell(record, 'started_at') === ''
      ) {
        warnings.push({ lineNumber, message: 'started_at vazio' })
      }

      rows.push({
        lineNumber,
        recordType: recordType as DailyCsvRecordType,
        date: cell(record, 'date'),
        id: cell(record, 'id'),
        customerName: cell(record, 'customer_name'),
        stationName: cell(record, 'station_name'),
        stationCategory: cell(record, 'station_category'),
        sessionMode: cell(record, 'session_mode'),
        subscriberId: cell(record, 'subscriber_id'),
        startedAt: cell(record, 'started_at'),
        endedAt: cell(record, 'ended_at'),
        durationMs,
        durationFormatted: cell(record, 'duration_formatted'),
        status: cell(record, 'status'),
        finishReason: cell(record, 'finish_reason'),
        incidentAction: cell(record, 'incident_action'),
        reason: cell(record, 'reason'),
        notes: cell(record, 'notes')
      })
      if (warnings.length === warningsBefore) validRowCount += 1
    }

    const sessionRows = rows.filter((row) => row.recordType === 'session')
    const totals: DailyCsvFileSummary['totals'] = {
      sessionsCount: sessionRows.length,
      unlimitedCount: sessionRows.filter((row) => row.sessionMode === 'unlimited').length,
      subscriberCount: sessionRows.filter((row) => row.sessionMode === 'subscriber').length,
      incidentsCount: rows.filter((row) => row.recordType === 'incident').length,
      totalDurationMs: sessionRows.reduce((sum, row) => sum + row.durationMs, 0)
    }

    let status: DailyCsvFileStatus = 'valid'
    if (parsed.rows.length > 0 && validRowCount === 0) {
      status = 'corrupt'
      errors.push('Nenhuma linha válida no arquivo')
    } else if (warnings.length > 0) {
      status = 'warnings'
    }

    return {
      summary: {
        fileName,
        dateKey,
        sizeBytes: stat.size,
        updatedAt: stat.mtimeMs,
        status,
        rowCount: parsed.rows.length,
        validRowCount,
        warningCount: warnings.length,
        errors,
        totals
      },
      headers,
      rows,
      warnings
    }
  }
}

// Nome usado pela documentação (Seção 5.6) ao injetar o serviço no PlaceDomainService.
export type DailyHistoryService = DailyHistoryManager
