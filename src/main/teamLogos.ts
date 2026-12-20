// Armazenamento local de logos de times: puro Node/TS, sem imports de electron.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { TeamLogoAsset } from '../shared/types'

const MAX_LOGO_BYTES = 2 * 1024 * 1024

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
}

const UNSAFE_SVG_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /<script/i, label: '<script' },
  { pattern: /<foreignObject/i, label: '<foreignObject' },
  { pattern: /<animate/i, label: '<animate' },
  { pattern: /<set\b/i, label: '<set' },
  { pattern: /<iframe/i, label: '<iframe' },
  { pattern: /<embed/i, label: '<embed' },
  { pattern: /<object/i, label: '<object' },
  { pattern: /javascript:/i, label: 'javascript:' },
  { pattern: /on[a-z]+\s*=/i, label: 'atributo inline on*=' }
]

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#([0-9]+);?/g, (_m, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10))
    )
}

interface LogoIndexEntry {
  id: string
  name: string
  fileName: string
  mimeType: string
  bytes: number
  createdAt: number
}

function isLogoIndexEntry(value: unknown): value is LogoIndexEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry.id === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.fileName === 'string' &&
    typeof entry.mimeType === 'string' &&
    typeof entry.bytes === 'number' &&
    typeof entry.createdAt === 'number'
  )
}

function assertSafeSvg(content: string): void {
  const decoded = decodeHtmlEntities(content)
  for (const { pattern, label } of UNSAFE_SVG_PATTERNS) {
    if (pattern.test(content) || pattern.test(decoded)) {
      throw new Error(`SVG de logo rejeitado: conteúdo inseguro detectado (${label}).`)
    }
  }
}

function dataUrlFor(mimeType: string, buffer: Buffer): string {
  return `data:${mimeType};base64,${buffer.toString('base64')}`
}

export class TeamLogoStore {
  private readonly logosDir: string
  private readonly indexPath: string

  constructor(logosDir: string) {
    this.logosDir = logosDir
    this.indexPath = path.join(logosDir, 'index.json')
  }

  importFromPath(sourcePath: string, customName?: string): TeamLogoAsset {
    fs.mkdirSync(this.logosDir, { recursive: true })

    if (!fs.existsSync(sourcePath)) {
      throw new Error(`Arquivo de logo não encontrado: ${sourcePath}`)
    }
    const stats = fs.statSync(sourcePath)
    if (!stats.isFile()) {
      throw new Error(`O caminho informado não é um arquivo: ${sourcePath}`)
    }

    const rawExt = path.extname(sourcePath)
    const ext = rawExt.toLowerCase()
    const mimeType = MIME_BY_EXT[ext]
    if (!mimeType) {
      throw new Error(
        `Extensão de logo não suportada: ${rawExt || '(sem extensão)'}. ` +
          'Use .png, .jpg, .jpeg, .webp ou .svg.'
      )
    }
    if (stats.size === 0) {
      throw new Error('Arquivo de logo vazio não é permitido (0 B).')
    }
    if (stats.size > MAX_LOGO_BYTES) {
      throw new Error('Logo excede o tamanho máximo de 2 MB.')
    }

    const buffer = fs.readFileSync(sourcePath)
    if (buffer.length === 0) {
      throw new Error('Arquivo de logo vazio não é permitido (0 B).')
    }
    if (buffer.length > MAX_LOGO_BYTES) {
      throw new Error('Logo excede o tamanho máximo de 2 MB.')
    }
    if (ext === '.svg') {
      assertSafeSvg(buffer.toString('utf8'))
    }

    const id = randomUUID()
    const fileName = `${id}${ext}`
    fs.writeFileSync(path.resolve(this.logosDir, fileName), buffer)

    const entry: LogoIndexEntry = {
      id,
      name: customName?.trim() || path.basename(sourcePath, rawExt),
      fileName,
      mimeType,
      bytes: buffer.length,
      createdAt: Date.now()
    }
    const entries = this.readIndex()
    entries.push(entry)
    this.writeIndex(entries)

    return {
      id: entry.id,
      name: entry.name,
      fileName: entry.fileName,
      dataUrl: dataUrlFor(entry.mimeType, buffer),
      bytes: entry.bytes,
      createdAt: entry.createdAt
    }
  }

  listLogos(): TeamLogoAsset[] {
    const base = path.resolve(this.logosDir)
    const assets: TeamLogoAsset[] = []

    for (const entry of this.readIndex()) {
      const resolved = path.resolve(base, entry.fileName)
      if (!resolved.startsWith(base + path.sep)) continue
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) continue

      let buffer: Buffer
      try {
        buffer = fs.readFileSync(resolved)
      } catch {
        continue
      }
      assets.push({
        id: entry.id,
        name: entry.name,
        fileName: entry.fileName,
        dataUrl: dataUrlFor(entry.mimeType, buffer),
        bytes: buffer.length,
        createdAt: entry.createdAt
      })
    }

    return assets.sort((a, b) => b.createdAt - a.createdAt)
  }

  deleteLogo(id: string): boolean {
    const entries = this.readIndex()
    const position = entries.findIndex((entry) => entry.id === id)
    if (position === -1) return false

    const base = path.resolve(this.logosDir)
    const resolved = path.resolve(base, entries[position].fileName)
    if (resolved.startsWith(base + path.sep)) {
      try {
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          fs.unlinkSync(resolved)
        }
      } catch {
        // Arquivo ausente/inacessível: remove a entrada do índice mesmo assim.
      }
    }

    entries.splice(position, 1)
    this.writeIndex(entries)
    return true
  }

  private readIndex(): LogoIndexEntry[] {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'))
      if (!Array.isArray(parsed)) return []
      return parsed.filter(isLogoIndexEntry)
    } catch {
      return []
    }
  }

  private writeIndex(entries: LogoIndexEntry[]): void {
    const tmpPath = `${this.indexPath}.tmp`
    fs.writeFileSync(tmpPath, JSON.stringify(entries, null, 2), 'utf8')
    fs.renameSync(tmpPath, this.indexPath)
  }
}
