// Testes do PlaceAuthService (F8.1): PlaceConfig persistente, pareamento de
// uso único, expiração, revogação imediata do Bearer e rate limit em memória.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GamerXpDatabase, PLACE_CONFIG_SETTING_KEY } from '../db'
import {
  PAIR_RATE_LIMIT_MAX_ATTEMPTS,
  PAIR_RATE_LIMIT_WINDOW_MS,
  PlaceAuthError,
  PlaceAuthService,
  hashToken,
  safeEqualHex
} from '../placeAuth'

let tmpDir: string
let db: GamerXpDatabase | null
let nowValue: number
let service: PlaceAuthService

function dbPath(): string {
  return path.join(tmpDir, 'gamerxp.sqlite')
}

function makeService(database: GamerXpDatabase): PlaceAuthService {
  return new PlaceAuthService({ db: database, now: () => nowValue })
}

function captureError(fn: () => unknown): unknown {
  try {
    fn()
  } catch (error) {
    return error
  }
  return null
}

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-place-auth-'))
  nowValue = new Date(2026, 0, 15, 14, 0, 0, 0).getTime()
  db = await GamerXpDatabase.open({ dbPath: dbPath() })
  service = makeService(db)
})

afterEach(() => {
  db?.close()
  db = null
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('hashToken/safeEqualHex', () => {
  it('gera SHA-256 hex determinístico e compara em tempo constante', () => {
    const hash = hashToken('segredo')
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hashToken('segredo')).toBe(hash)
    expect(hashToken('outro')).not.toBe(hash)
    expect(safeEqualHex(hash, hash)).toBe(true)
    expect(safeEqualHex(hash, hashToken('outro'))).toBe(false)
    expect(safeEqualHex(hash, '')).toBe(false)
  })
})

describe('PlaceConfig', () => {
  it('gera placeId uma única vez e persiste entre leituras e reaberturas do banco', async () => {
    const first = service.getConfig()
    expect(first.placeId).toMatch(/^plc_/)
    expect(first.name).toBe('GamerXP Arena')
    expect(first.mode).toBe('standalone')
    expect(first.port).toBe(4646)
    expect(first.publicUrl).toBeNull()
    expect(first.allowRemoteWrites).toBe(false)

    expect(service.getConfig()).toEqual(first)
    expect(db!.getSetting(PLACE_CONFIG_SETTING_KEY)).toContain(first.placeId)

    db!.close()
    db = await GamerXpDatabase.open({ dbPath: dbPath() })
    const reopened = makeService(db)
    expect(reopened.getConfig().placeId).toBe(first.placeId)
  })

  it('updateConfig persiste o patch, preserva placeId/createdAt e ignora valores inválidos', () => {
    const original = service.getConfig()
    const updated = service.updateConfig({ name: 'GamerXP Centro', mode: 'server', port: 5000 })
    expect(updated.name).toBe('GamerXP Centro')
    expect(updated.mode).toBe('server')
    expect(updated.port).toBe(5000)
    expect(updated.placeId).toBe(original.placeId)
    expect(updated.createdAt).toBe(original.createdAt)

    const persisted = service.getConfig()
    expect(persisted.name).toBe('GamerXP Centro')
    expect(persisted.port).toBe(5000)

    // Patch inválido não derruba a configuração: mantém o valor anterior.
    expect(service.updateConfig({ port: -1 }).port).toBe(5000)
    expect(service.updateConfig({ mode: 'local_only' as never }).mode).toBe('server')
  })
})

describe('pareamento', () => {
  it('cria sessão, resgata uma única vez e autentica pelo Bearer', () => {
    const session = service.createPairingSession()
    expect(session.code).toMatch(/^\d{6}$/)
    expect(session.payload).toMatchObject({ v: 1, type: 'gamerxp-pair', code: session.code })
    expect(session.expiresAt).toBe(nowValue + 5 * 60 * 1000)
    expect(JSON.parse(session.qrText)).toEqual(session.payload)

    const response = service.redeemPairing({
      code: session.code,
      deviceName: '  iPhone do gestor  ',
      platform: 'ios'
    })
    expect(response.token).toMatch(/^[0-9a-f]{64}$/)
    expect(response.scopes).toEqual(['read'])
    expect(response.placeId).toBe(service.getConfig().placeId)
    expect(response.expiresAt).toBeNull()

    // Apenas o hash é persistido: o token em claro existe só na resposta.
    const stored = db!.listPlaceDevices()
    expect(stored).toHaveLength(1)
    expect(stored[0].tokenHash).toBe(hashToken(response.token))
    expect(stored[0].tokenHash).not.toBe(response.token)
    expect(stored[0].deviceName).toBe('iPhone do gestor')
    expect(stored[0].platform).toBe('ios')

    const info = service.authenticateBearer(`Bearer ${response.token}`)
    expect(info).toMatchObject({
      tokenId: response.tokenId,
      deviceName: 'iPhone do gestor',
      scopes: ['read']
    })
    expect(info?.lastSeenAt).toBe(nowValue)

    // Uso único: o mesmo código não pareia de novo.
    const reuseError = captureError(() =>
      service.redeemPairing({ code: session.code, deviceName: 'Outro' })
    )
    expect(reuseError).toBeInstanceOf(PlaceAuthError)
    expect((reuseError as PlaceAuthError).code).toBe('invalid_pairing_code')

    // Header Bearer malformado ou token desconhecido nunca autentica.
    expect(service.authenticateBearer(undefined)).toBeNull()
    expect(service.authenticateBearer('Token abc')).toBeNull()
    expect(service.authenticateBearer('Bearer token-invalido')).toBeNull()
  })

  it('rejeita pareamento expirado sem criar dispositivo', () => {
    const session = service.createPairingSession(1000)
    nowValue += 1001

    const error = captureError(() =>
      service.redeemPairing({ code: session.code, deviceName: 'Celular' })
    )
    expect(error).toBeInstanceOf(PlaceAuthError)
    expect((error as PlaceAuthError).code).toBe('pairing_expired')
    expect(db!.listPlaceDevices()).toHaveLength(0)
  })

  it('revoga o dispositivo e invalida o Bearer imediatamente', () => {
    const session = service.createPairingSession()
    const response = service.redeemPairing({ code: session.code, deviceName: 'Android' })
    expect(service.authenticateBearer(`Bearer ${response.token}`)).not.toBeNull()
    expect(service.listDevices()).toHaveLength(1)

    expect(service.revokeDevice(response.tokenId)).toBe(true)
    expect(service.authenticateBearer(`Bearer ${response.token}`)).toBeNull()
    expect(service.listDevices()).toHaveLength(0)
    expect(service.revokeDevice(response.tokenId)).toBe(false)
  })

  it('bloqueia /pair após excesso de tentativas inválidas e libera na janela seguinte', () => {
    for (let attempt = 0; attempt < PAIR_RATE_LIMIT_MAX_ATTEMPTS; attempt++) {
      expect(() => service.redeemPairing({ code: '000000', deviceName: 'X' })).toThrowError(
        PlaceAuthError
      )
    }
    expect(service.getPairRetryAfterMs('unknown')).toBeGreaterThan(0)

    const blocked = captureError(() =>
      service.redeemPairing({ code: '000000', deviceName: 'X' })
    )
    expect(blocked).toBeInstanceOf(PlaceAuthError)
    expect((blocked as PlaceAuthError).code).toBe('rate_limited')
    expect((blocked as PlaceAuthError).retryAfterMs).toBeGreaterThan(0)
    expect(db!.listPlaceDevices()).toHaveLength(0)

    // O bloqueio é por IP.
    expect(service.getPairRetryAfterMs('192.168.0.10')).toBe(0)

    nowValue += PAIR_RATE_LIMIT_WINDOW_MS + 1
    const session = service.createPairingSession()
    const response = service.redeemPairing({ code: session.code, deviceName: 'Após bloqueio' })
    expect(service.authenticateBearer(`Bearer ${response.token}`)).not.toBeNull()
  })
})
