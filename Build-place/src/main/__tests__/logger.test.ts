import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOG_REDACTED, Logger } from '../logger'

let dir: string
const silent = { warn: vi.fn(), error: vi.fn() }

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gxp-log-'))
  silent.warn.mockClear()
  silent.error.mockClear()
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

function readAll(): string {
  return fs
    .readdirSync(dir)
    .map((file) => fs.readFileSync(path.join(dir, file), 'utf8'))
    .join('')
}

describe('Logger', () => {
  it('grava JSONL com ids crescentes e espelha só warn/error no console', async () => {
    const logger = new Logger({ dir, now: () => 42, console: silent })
    logger.info('app', 'um')
    logger.warn('server', 'dois', { port: 1 })
    logger.error('api', 'três', undefined, new Error('boom'))
    await logger.flush()

    const lines = readAll().trim().split('\n').map((line) => JSON.parse(line))
    expect(lines.map((line) => line.id)).toEqual([1, 2, 3])
    expect(lines[0]).toEqual({ id: 1, at: 42, level: 'info', scope: 'app', message: 'um' })
    expect(lines[2].detail).toContain('boom')
    expect(logger.entries()[0]).not.toHaveProperty('detail')
    expect(silent.warn).toHaveBeenCalledTimes(1)
    expect(silent.error).toHaveBeenCalledTimes(1)
  })

  it('rotaciona por tamanho e mantém no máximo maxFiles', async () => {
    const logger = new Logger({ dir, maxFileBytes: 300, maxFiles: 3, console: silent })
    for (let index = 0; index < 40; index += 1) {
      logger.info('app', `linha ${index} ${'x'.repeat(40)}`)
      if (index % 7 === 0) await logger.flush()
    }
    await logger.flush()

    expect(fs.readdirSync(dir).sort()).toEqual(['place.1.log', 'place.2.log', 'place.log'])
    for (const file of fs.readdirSync(dir)) {
      expect(fs.statSync(path.join(dir, file)).size).toBeLessThanOrEqual(300)
    }
    expect(fs.readFileSync(path.join(dir, 'place.log'), 'utf8')).toContain('linha 39 ')
  })

  it('oculta segredos em chaves, mensagens e detalhe', async () => {
    const logger = new Logger({ dir, console: silent })
    const token = 'a1'.repeat(32)
    logger.error(
      'pairing',
      `Authorization: Bearer ${token} código 123456`,
      { token, pairingCode: '654321', password: 'hunter2', deviceName: 'Fulano', note: `token=abc123` },
      new Error(`secret=xyz789 ${token}`)
    )
    await logger.flush()

    const output = readAll() + JSON.stringify(logger.entries())
    for (const secret of [token, '123456', '654321', 'hunter2', 'Fulano', 'abc123', 'xyz789']) {
      expect(output).not.toContain(secret)
    }
    expect(logger.entries()[0].data?.token).toBe(LOG_REDACTED)
  })

  it('limita o anel e filtra por level, since e limit (mais recente primeiro)', async () => {
    const logger = new Logger({ dir, ringSize: 3, console: silent })
    logger.info('app', '1')
    logger.debug('app', '2')
    logger.warn('app', '3')
    logger.info('app', '4')
    logger.error('app', '5')

    const messages = (query?: Parameters<Logger['entries']>[0]): string[] =>
      logger.entries(query).map((entry) => entry.message)
    expect(messages()).toEqual(['5', '4', '3'])
    expect(messages({ level: 'warn' })).toEqual(['5', '3'])
    expect(messages({ since: 4 })).toEqual(['5'])
    expect(messages({ limit: 2 })).toEqual(['5', '4'])
    expect(logger.lastId).toBe(5)
    await logger.flush()
  })

  it('não derruba o app quando o disco falha', async () => {
    const blocked = path.join(dir, 'arquivo')
    fs.writeFileSync(blocked, 'x')
    const logger = new Logger({ dir: blocked, console: silent })
    logger.info('app', 'um')
    await expect(logger.flush()).resolves.toBeUndefined()
    logger.info('app', 'dois')
    expect(() => logger.flushSync()).not.toThrow()
    await logger.flush()
    expect(logger.entries()).toHaveLength(2)
    expect(silent.warn).toHaveBeenCalledTimes(1)
  })

  it('flushSync grava o que ainda está na fila', () => {
    const logger = new Logger({ dir, console: silent })
    logger.info('app', 'último suspiro')
    logger.flushSync()
    expect(readAll()).toContain('último suspiro')
  })
})
