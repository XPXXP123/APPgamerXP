// Testes do histórico diário em CSV: data local (nunca UTC), anti-CSV-injection,
// round-trip RFC 4180 com BOM, anti-path-traversal, verificador e virada do dia.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GamerXpDatabase } from '../db'
import {
  DAILY_CSV_HEADERS,
  DailyHistoryManager,
  formatDailyCsv,
  getLocalDateKey,
  isValidDateKey,
  parseDailyCsv,
  sanitizeCsvCell,
  type DailyCsvRowInput
} from '../dailyHistory'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

let tmpDir: string
let historyDir: string
let db: GamerXpDatabase

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-daily-'))
  historyDir = path.join(tmpDir, 'history-daily')
  db = await GamerXpDatabase.open({ dbPath: path.join(tmpDir, 'gamerxp.sqlite') })
})

afterEach(() => {
  db.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

function createManager(nowMs?: number): DailyHistoryManager {
  return new DailyHistoryManager({
    baseDir: historyDir,
    db,
    now: () => nowMs ?? Date.now()
  })
}

describe('getLocalDateKey', () => {
  it('usa o fuso local e só vira o dia à meia-noite local', () => {
    // Datas construídas no fuso local: o teste vale em qualquer timezone.
    expect(getLocalDateKey(new Date(2026, 0, 15, 21, 30).getTime())).toBe('2026-01-15')
    expect(getLocalDateKey(new Date(2026, 0, 15, 23, 59, 59).getTime())).toBe('2026-01-15')
    expect(getLocalDateKey(new Date(2026, 0, 16, 0, 0, 1).getTime())).toBe('2026-01-16')
    expect(getLocalDateKey(new Date(2026, 11, 31, 22, 0).getTime())).toBe('2026-12-31')
    expect(getLocalDateKey(new Date(2026, 2, 1, 0, 0).getTime())).toBe('2026-03-01')
  })

  it('valida dateKey de forma estrita', () => {
    expect(isValidDateKey('2026-01-15')).toBe(true)
    expect(isValidDateKey('2026-1-1')).toBe(false)
    expect(isValidDateKey('2026-02-31')).toBe(false)
    expect(isValidDateKey('../secret')).toBe(false)
  })
})

describe('sanitizeCsvCell', () => {
  it('neutraliza injeção de fórmula com prefixo apostrofo', () => {
    expect(sanitizeCsvCell('=CMD|calc')).toBe("'=CMD|calc")
    expect(sanitizeCsvCell('+1')).toBe("'+1")
    expect(sanitizeCsvCell('-1')).toBe("'-1")
    expect(sanitizeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(sanitizeCsvCell('\tvalor')).toBe("'\tvalor")
    expect(sanitizeCsvCell('normal')).toBe('normal')
  })

  it('aplica escape RFC 4180 para separador, aspas e quebras', () => {
    expect(sanitizeCsvCell('a;b')).toBe('"a;b"')
    expect(sanitizeCsvCell('diz "oi"')).toBe('"diz ""oi"""')
    expect(sanitizeCsvCell('linha1\r\nlinha2')).toBe('"linha1\r\nlinha2"')
    // Prefixo de injeção + aspas: os dois tratamentos juntos.
    expect(sanitizeCsvCell('=a;b')).toBe(`"'=a;b"`)
  })
})

describe('formatDailyCsv -> parseDailyCsv', () => {
  it('faz round-trip com BOM, ;, aspas escapadas, quebras e acentos', () => {
    const rows: DailyCsvRowInput[] = [
      {
        record_type: 'session',
        date: '2026-03-04',
        id: 's1',
        customer_name: 'João "Jota"; Silva',
        station_name: 'PC-01',
        station_category: 'pc',
        session_mode: 'timed',
        subscriber_id: '',
        started_at: '2026-03-04 10:00:00',
        ended_at: '2026-03-04 11:00:00',
        duration_ms: 3_600_000,
        duration_formatted: '01:00:00',
        status: 'finished',
        finish_reason: 'manual',
        incident_action: '',
        reason: '',
        notes: 'linha1\r\nlinha2'
      },
      {
        record_type: 'incident',
        date: '2026-03-04',
        id: 'i1',
        customer_name: 'João',
        reason: '=1+1',
        incident_action: 'pause'
      }
    ]

    const content = formatDailyCsv(rows)
    expect(content.charCodeAt(0)).toBe(0xfeff)
    expect(content).toContain('\r\n')

    const parsed = parseDailyCsv(content)
    expect(parsed.delimiter).toBe(';')
    expect(parsed.headers).toEqual([...DAILY_CSV_HEADERS])
    expect(parsed.rows).toHaveLength(2)
    expect(parsed.rows[0]).toHaveLength(DAILY_CSV_HEADERS.length)
    expect(parsed.rows[0][3]).toBe('João "Jota"; Silva')
    expect(parsed.rows[0][16]).toBe('linha1\r\nlinha2')
    // Célula perigosa entra no arquivo prefixada e volta assim na leitura.
    expect(parsed.rows[1][15]).toBe("'=1+1")
  })

  it('autodetecta delimitador vírgula a partir do cabeçalho', () => {
    const parsed = parseDailyCsv('a,b\r\n1,"x,y"\r\n2,3\r\n')
    expect(parsed.delimiter).toBe(',')
    expect(parsed.headers).toEqual(['a', 'b'])
    expect(parsed.rows).toEqual([
      ['1', 'x,y'],
      ['2', '3']
    ])
  })
})

describe('anti-path-traversal', () => {
  it('rejeita dateKey fora do padrão estrito', () => {
    const manager = createManager()
    const invalid = [
      '../secret',
      '..\\secret',
      '2026-1-1',
      '2026-01-01/../../x',
      'abc',
      '2026-01-01.csvx',
      '2026-02-31'
    ]
    for (const key of invalid) {
      expect(() => manager.readDailyCsvFile(key)).toThrow()
      expect(() => manager.verifyDailyCsvFile(key)).toThrow()
      expect(() => manager.generateDailyCsv(key)).toThrow()
    }
    // Nada foi criado fora da pasta de histórico.
    expect(fs.existsSync(path.join(tmpDir, 'secret.csv'))).toBe(false)
    expect(fs.existsSync(path.join(tmpDir, 'x.csv'))).toBe(false)
  })
})

describe('DailyHistoryManager: arquivos', () => {
  it('grava atomicamente e lista do mais recente para o mais antigo', () => {
    const manager = createManager()
    manager.generateDailyCsv('2026-03-04')
    manager.generateDailyCsv('2026-03-06')
    manager.generateDailyCsv('2026-03-05')

    const files = manager.listDailyCsvFiles()
    expect(files.map((file) => file.dateKey)).toEqual(['2026-03-06', '2026-03-05', '2026-03-04'])
    // Dia sem registros: arquivo só com cabeçalho continua válido.
    expect(files.every((file) => file.status === 'valid')).toBe(true)
    expect(files.every((file) => file.rowCount === 0)).toBe(true)
    // Escrita atômica: nenhum .tmp órfão.
    expect(fs.readdirSync(historyDir).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('classifica valid, warnings e corrupt', () => {
    const manager = createManager()
    const station = db.listStations()[0]
    db.createSession({
      customerName: 'Cliente',
      stationId: station.id,
      durationMs: 30 * MINUTE,
      startedAt: new Date(2026, 2, 4, 10, 0).getTime()
    })

    const summary = manager.generateDailyCsv('2026-03-04')
    expect(summary.status).toBe('valid')
    expect(summary.rowCount).toBe(1)
    expect(summary.validRowCount).toBe(1)
    expect(summary.totals.sessionsCount).toBe(1)

    const detail = manager.readDailyCsvFile('2026-03-04.csv')
    expect(detail.headers).toEqual([...DAILY_CSV_HEADERS])
    expect(detail.rows[0]?.recordType).toBe('session')
    expect(detail.rows[0]?.customerName).toBe('Cliente')
    expect(detail.warnings).toEqual([])
    expect(manager.verifyDailyCsvFile('2026-03-04')).toEqual({
      status: 'valid',
      rowCount: 1,
      issues: []
    })

    // Remove o BOM: vira aviso (não corrompido).
    const file = path.join(historyDir, '2026-03-04.csv')
    const withoutBom = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    fs.writeFileSync(file, withoutBom, 'utf8')
    const withWarnings = manager.verifyDailyCsvFile('2026-03-04')
    expect(withWarnings.status).toBe('warnings')
    expect(withWarnings.issues.join(' ')).toContain('BOM')

    // Cabeçalho inválido: corrompido.
    fs.writeFileSync(path.join(historyDir, '2026-03-05.csv'), 'lixo;lixo\r\n1;2\r\n', 'utf8')
    const corrupt = manager.verifyDailyCsvFile('2026-03-05')
    expect(corrupt.status).toBe('corrupt')
    expect(corrupt.issues.length).toBeGreaterThan(0)
  })
})

describe('checkDayRollover', () => {
  it('inicializa o marcador sem arquivar nada na primeira execução', () => {
    const manager = createManager()
    const nowMs = new Date(2026, 5, 11, 9, 0).getTime()
    const result = manager.checkDayRollover(nowMs)
    expect(result.generatedFiles).toEqual([])
    expect(db.getSetting('history.lastProcessedDate')).toBe('2026-06-11')
  })

  it('encerra sessões sem contagem do dia anterior, gera o CSV e é idempotente', () => {
    const dayMs = new Date(2026, 5, 10, 22, 0).getTime()
    const rolloverMs = new Date(2026, 5, 11, 0, 5).getTime()
    const station = db.listStations()[0]

    const unlimited = db.createSession({
      customerName: 'Ilimitado',
      stationId: station.id,
      durationMs: 0,
      startedAt: dayMs,
      mode: 'unlimited'
    })
    const subscriberFree = db.createSession({
      customerName: 'Assinante livre',
      stationId: station.id,
      durationMs: 0,
      startedAt: dayMs,
      mode: 'subscriber',
      subscriberId: 'sub-1'
    })
    const subscriberFixed = db.createSession({
      customerName: 'Assinante cota',
      stationId: station.id,
      durationMs: HOUR,
      startedAt: dayMs,
      mode: 'subscriber',
      subscriberId: 'sub-2'
    })
    const timed = db.createSession({
      customerName: 'Cronometrado',
      stationId: station.id,
      durationMs: HOUR,
      startedAt: dayMs
    })
    db.setSetting('history.lastProcessedDate', '2026-06-10')

    const manager = createManager(rolloverMs)
    const result = manager.checkDayRollover(rolloverMs)

    expect(result.changed).toBe(true)
    expect(result.todayDateKey).toBe('2026-06-11')
    expect([...result.finishedSessionIds].sort()).toEqual([unlimited.id, subscriberFree.id].sort())
    expect(result.generatedFiles.map((file) => file.dateKey)).toEqual(['2026-06-10'])

    // Sem contagem regressiva: encerradas na virada com motivo day_rollover.
    expect(db.getSession(unlimited.id)?.status).toBe('finished')
    expect(db.getSession(unlimited.id)?.finishReason).toBe('day_rollover')
    expect(db.getSession(subscriberFree.id)?.finishReason).toBe('day_rollover')
    // Com contagem/cota fixa: continuam na fila de alertas (Seção 5.6).
    expect(db.getSession(subscriberFixed.id)?.status).toBe('active')
    expect(db.getSession(timed.id)?.status).toBe('active')
    expect(db.getSetting('history.lastProcessedDate')).toBe('2026-06-11')

    const file = path.join(historyDir, '2026-06-10.csv')
    expect(fs.existsSync(file)).toBe(true)
    const content = fs.readFileSync(file, 'utf8')
    expect(content.startsWith('\uFEFF')).toBe(true)
    expect(content).toContain('Ilimitado')

    // Idempotência: segunda chamada no mesmo dia não altera nada.
    const again = manager.checkDayRollover(rolloverMs)
    expect(again.changed).toBe(false)
    expect(again.finishedSessionIds).toEqual([])
    expect(again.generatedFiles).toEqual([])
    expect(fs.readFileSync(file, 'utf8')).toBe(content)
  })
})
