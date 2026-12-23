// Autenticação, configuração e pareamento do micro-servidor Place (F8.1).
// Módulo puro Node: ZERO imports de electron (roda no Node/Vitest).
// Invariante de segurança: tokens em claro só existem na resposta do pareamento;
// o banco guarda apenas o hash SHA-256 (hex) em place_devices.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import type {
  PairedDeviceInfo,
  PairingPayload,
  PairingQrInfo,
  PairingRequest,
  PairingResponse,
  PlaceConfig
} from '../shared/place'
import type { GamerXpDatabase, PlaceDeviceRecord } from './db'

export const PAIRING_TTL_MS = 5 * 60 * 1000
export const PAIRING_CODE_DIGITS = 6
export const PAIR_RATE_LIMIT_MAX_ATTEMPTS = 5
export const PAIR_RATE_LIMIT_WINDOW_MS = 60 * 1000
export const BEARER_TOKEN_BYTES = 32
export const DEVICE_LAST_SEEN_THROTTLE_MS = 60 * 1000

// SHA-256 do token em hex: formato persistido em place_devices.token_hash.
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

// Comparação em tempo constante de dois hashes hex. Valida o tamanho antes:
// timingSafeEqual lança quando os buffers têm tamanhos diferentes.
export function safeEqualHex(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, 'hex')
  const bufferB = Buffer.from(b, 'hex')
  if (bufferA.length === 0 || bufferA.length !== bufferB.length) return false
  return timingSafeEqual(bufferA, bufferB)
}

export type PlaceAuthErrorCode =
  | 'invalid_payload'
  | 'invalid_pairing_code'
  | 'pairing_expired'
  | 'rate_limited'

export class PlaceAuthError extends Error {
  readonly code: PlaceAuthErrorCode
  readonly retryAfterMs: number | null

  constructor(code: PlaceAuthErrorCode, message: string, retryAfterMs: number | null = null) {
    super(message)
    this.name = 'PlaceAuthError'
    this.code = code
    this.retryAfterMs = retryAfterMs
  }
}

export interface PlaceAuthServiceOptions {
  db: GamerXpDatabase
  now?: () => number
  appVersion?: string
  pairingTtlMs?: number
}

// PairingRequest + plataforma opcional informada pelo cliente no POST /pair.
export interface PlacePairingRequest extends PairingRequest {
  platform?: string
}

// Payload público do QR + texto pronto para gerar o QR code.
// `svg` fica vazio neste módulo: a renderização visual é da UI (sem dependência
// de QR no processo main); qualquer leitor usa `qrText`.
export interface PairingSessionInfo extends PairingQrInfo {
  qrText: string
}

interface PairRateBucket {
  windowStart: number
  failures: number
}

export class PlaceAuthService {
  private readonly db: GamerXpDatabase
  private readonly now: () => number
  private readonly appVersion: string
  private readonly pairingTtlMs: number
  // Sessões de pareamento pendentes em memória: hash do código -> expiração.
  private readonly pendingPairings = new Map<string, number>()
  // Rate limit por IP do /api/v1/pair (contador em memória, sem dependência).
  private readonly pairRateBuckets = new Map<string, PairRateBucket>()

  constructor(options: PlaceAuthServiceOptions) {
    this.db = options.db
    this.now = options.now ?? (() => Date.now())
    this.appVersion = options.appVersion ?? '0.1.0'
    this.pairingTtlMs = options.pairingTtlMs ?? PAIRING_TTL_MS
  }

  // -------------------------------------------------------------------------
  // Configuração
  // -------------------------------------------------------------------------

  // appVersion é informação de runtime: sempre a do processo, nunca a persistida.
  getConfig(): PlaceConfig {
    return { ...this.db.getPlaceConfig(), appVersion: this.appVersion }
  }

  updateConfig(patch: Partial<PlaceConfig>): PlaceConfig {
    const updated = this.db.updatePlaceConfig(patch)
    return { ...updated, appVersion: this.appVersion }
  }

  // -------------------------------------------------------------------------
  // Pareamento
  // -------------------------------------------------------------------------

  createPairingSession(ttlMs = this.pairingTtlMs): PairingSessionInfo {
    this.prunePendingPairings()
    const code = this.generateUniqueCode()
    const expiresAt = this.now() + Math.max(1, Math.floor(ttlMs))
    this.pendingPairings.set(hashToken(code), expiresAt)

    const config = this.getConfig()
    const payload: PairingPayload = {
      v: 1,
      type: 'gamerxp-pair',
      placeId: config.placeId,
      name: config.name,
      code,
      host: config.tailscaleHost ?? config.lanHosts[0] ?? config.host,
      port: config.port,
      scheme: config.scheme,
      exp: expiresAt
    }
    return { code, expiresAt, payload, qrText: JSON.stringify(payload), svg: '' }
  }

  // Consome o código de uso único e devolve o Bearer token em claro UMA vez.
  // O token é de 32 bytes hex; o banco persiste apenas hashToken(token).
  redeemPairing(req: PlacePairingRequest, ip = 'unknown'): PairingResponse {
    const retryAfterMs = this.getPairRetryAfterMs(ip)
    if (retryAfterMs > 0) {
      throw new PlaceAuthError(
        'rate_limited',
        'Muitas tentativas de pareamento. Tente novamente mais tarde.',
        retryAfterMs
      )
    }

    try {
      const code = typeof req?.code === 'string' ? req.code.trim() : ''
      const deviceName = typeof req?.deviceName === 'string' ? req.deviceName.trim() : ''
      if (!code || !deviceName) {
        throw new PlaceAuthError('invalid_payload', 'Código e nome do dispositivo são obrigatórios.')
      }

      this.takePendingPairing(code)

      const token = randomBytes(BEARER_TOKEN_BYTES).toString('hex')
      const tokenId = `dev_${randomUUID()}`
      const platform =
        typeof req.platform === 'string' && req.platform.trim().length > 0
          ? req.platform.trim()
          : 'unknown'
      this.db.insertPlaceDevice({
        id: tokenId,
        deviceName,
        platform,
        tokenHash: hashToken(token),
        createdAt: this.now()
      })

      this.pairRateBuckets.delete(ip)
      return {
        token,
        tokenId,
        placeId: this.getConfig().placeId,
        scopes: ['read'],
        expiresAt: null
      }
    } catch (error) {
      this.recordPairFailure(ip)
      throw error
    }
  }

  // -------------------------------------------------------------------------
  // Autenticação Bearer
  // -------------------------------------------------------------------------

  authenticateBearer(authHeader: string | undefined | null): PairedDeviceInfo | null {
    const match =
      typeof authHeader === 'string' ? /^Bearer\s+(\S+)$/i.exec(authHeader.trim()) : null
    if (!match) return null

    const tokenHash = hashToken(match[1])
    const device = this.db.findActivePlaceDeviceByTokenHash(tokenHash)
    // Defesa em profundidade: além do lookup indexado, confirma o hash em
    // tempo constante (nunca compara o token com ===).
    if (!device || !safeEqualHex(device.tokenHash, tokenHash)) return null

    const now = this.now()
    let lastSeenAt = device.lastSeenAt
    // Evita gravar o arquivo do banco a cada request autenticado.
    if (lastSeenAt === null || now - lastSeenAt >= DEVICE_LAST_SEEN_THROTTLE_MS) {
      if (this.db.touchPlaceDeviceLastSeen(device.id, now)) lastSeenAt = now
    }
    return this.toDeviceInfo(device, lastSeenAt)
  }

  // -------------------------------------------------------------------------
  // Dispositivos
  // -------------------------------------------------------------------------

  listDevices(): PairedDeviceInfo[] {
    return this.db.listPlaceDevices().map((device) => this.toDeviceInfo(device))
  }

  revokeDevice(id: string): boolean {
    return this.db.revokePlaceDevice(id, this.now())
  }

  // -------------------------------------------------------------------------
  // Rate limit do /pair (em memória)
  // -------------------------------------------------------------------------

  // 0 = permitido; > 0 = bloqueado até o fim da janela (para Retry-After).
  getPairRetryAfterMs(ip: string): number {
    const bucket = this.pairRateBuckets.get(ip)
    if (!bucket) return 0
    const now = this.now()
    if (now - bucket.windowStart >= PAIR_RATE_LIMIT_WINDOW_MS) {
      this.pairRateBuckets.delete(ip)
      return 0
    }
    if (bucket.failures < PAIR_RATE_LIMIT_MAX_ATTEMPTS) return 0
    return bucket.windowStart + PAIR_RATE_LIMIT_WINDOW_MS - now
  }

  private recordPairFailure(ip: string): void {
    const now = this.now()
    this.prunePairRateBuckets(now)
    const bucket = this.pairRateBuckets.get(ip)
    if (!bucket || now - bucket.windowStart >= PAIR_RATE_LIMIT_WINDOW_MS) {
      this.pairRateBuckets.set(ip, { windowStart: now, failures: 1 })
      return
    }
    bucket.failures += 1
  }

  private prunePairRateBuckets(now: number): void {
    for (const [key, bucket] of this.pairRateBuckets) {
      if (now - bucket.windowStart >= PAIR_RATE_LIMIT_WINDOW_MS) this.pairRateBuckets.delete(key)
    }
  }

  // -------------------------------------------------------------------------
  // Internos
  // -------------------------------------------------------------------------

  private toDeviceInfo(
    device: PlaceDeviceRecord,
    lastSeenAt: number | null = device.lastSeenAt
  ): PairedDeviceInfo {
    return {
      tokenId: device.id,
      deviceName: device.deviceName,
      createdAt: device.createdAt,
      lastSeenAt,
      scopes: ['read']
    }
  }

  private generatePairingCode(): string {
    const max = 10 ** PAIRING_CODE_DIGITS
    return String(randomInt(0, max)).padStart(PAIRING_CODE_DIGITS, '0')
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = this.generatePairingCode()
      if (!this.pendingPairings.has(hashToken(code))) return code
    }
    // Colisão improvável: cai para um token aleatório seguro.
    return randomBytes(8).toString('hex')
  }

  private prunePendingPairings(): void {
    const now = this.now()
    for (const [codeHash, expiresAt] of this.pendingPairings) {
      if (expiresAt <= now) this.pendingPairings.delete(codeHash)
    }
  }

  // Uso único: remove a sessão ANTES de qualquer persistência; código expirado
  // também é consumido. Comparação sempre em tempo constante.
  private takePendingPairing(code: string): void {
    const codeHash = hashToken(code)
    const now = this.now()
    for (const [storedHash, expiresAt] of this.pendingPairings) {
      if (!safeEqualHex(storedHash, codeHash)) continue
      this.pendingPairings.delete(storedHash)
      if (expiresAt <= now) {
        throw new PlaceAuthError('pairing_expired', 'Código de pareamento expirado.')
      }
      return
    }
    throw new PlaceAuthError('invalid_pairing_code', 'Código de pareamento inválido.')
  }
}
