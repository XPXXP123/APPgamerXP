import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TeamLogoStore } from '../teamLogos'

const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
)
const SAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="#fff"/></svg>'

let logosDir: string
let store: TeamLogoStore

function writeSource(name: string, content: Buffer | string): string {
  const source = path.join(logosDir, 'sources', name)
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, content)
  return source
}

function readIndex(): Array<{ id: string; fileName: string }> {
  return JSON.parse(fs.readFileSync(path.join(logosDir, 'library', 'index.json'), 'utf8'))
}

beforeEach(() => {
  logosDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamerxp-logos-'))
  store = new TeamLogoStore(path.join(logosDir, 'library'))
})

afterEach(() => {
  fs.rmSync(logosDir, { recursive: true, force: true })
})

describe('TeamLogoStore', () => {
  it('importa PNG real, gera dataUrl e lista o logo', () => {
    const source = writeSource('team.png', ONE_PIXEL_PNG)

    const asset = store.importFromPath(source)

    expect(asset.name).toBe('team')
    expect(asset.fileName).toMatch(/^[0-9a-f-]{36}\.png$/i)
    expect(asset.bytes).toBe(ONE_PIXEL_PNG.length)
    expect(asset.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
    expect(asset.dataUrl).toBe(`data:image/png;base64,${ONE_PIXEL_PNG.toString('base64')}`)
    expect(fs.existsSync(path.join(logosDir, 'library', asset.fileName))).toBe(true)
    expect(store.listLogos()).toEqual([asset])
  })

  it('usa customName com trim e ordena por createdAt DESC', () => {
    const first = store.importFromPath(writeSource('a.png', ONE_PIXEL_PNG), '  Time A  ')
    const second = store.importFromPath(writeSource('b.png', ONE_PIXEL_PNG), 'Time B')
    const toEntry = (asset: typeof first, createdAt: number) => ({
      id: asset.id,
      name: asset.name,
      fileName: asset.fileName,
      mimeType: 'image/png',
      bytes: asset.bytes,
      createdAt
    })
    fs.writeFileSync(
      path.join(logosDir, 'library', 'index.json'),
      JSON.stringify([toEntry(first, 1), toEntry(second, 2)])
    )

    expect(store.listLogos().map((item) => item.name)).toEqual(['Time B', 'Time A'])
  })

  it('rejeita extensões inválidas (.exe e .txt)', () => {
    expect(() => store.importFromPath(writeSource('malware.exe', ONE_PIXEL_PNG))).toThrow(
      /Extensão de logo não suportada/
    )
    expect(() => store.importFromPath(writeSource('notas.txt', 'olá'))).toThrow(
      /Extensão de logo não suportada/
    )
  })

  it('rejeita arquivo maior que 2 MB e arquivo vazio', () => {
    const tooBig = writeSource('grande.png', Buffer.alloc(2 * 1024 * 1024 + 1, 1))
    expect(() => store.importFromPath(tooBig)).toThrow(/2 MB/)

    const empty = writeSource('vazio.png', Buffer.alloc(0))
    expect(() => store.importFromPath(empty)).toThrow(/vazio/)
  })

  it('rejeita SVG malicioso com <script>, onload=, <foreignObject> e javascript:', () => {
    const cases = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject>oi</foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a xlink:href="javascript:alert(1)">x</a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a xlink:href="&#106;avascript:alert(1)">x</a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="onload" to="alert(1)"/></svg>'
    ]

    cases.forEach((content, index) => {
      const source = writeSource(`malicioso-${index}.svg`, content)
      expect(() => store.importFromPath(source, `svg-${index}`)).toThrow(/SVG de logo rejeitado/)
    })
  })

  it('aceita SVG seguro, remove com deleteLogo(id) e retorna false para id inexistente', () => {
    const asset = store.importFromPath(writeSource('seguro.svg', SAFE_SVG), 'Seguro')

    expect(asset.dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(store.listLogos()).toEqual([asset])
    expect(store.deleteLogo('id-inexistente')).toBe(false)

    expect(store.deleteLogo(asset.id)).toBe(true)
    expect(store.listLogos()).toEqual([])
    expect(readIndex()).toEqual([])
    expect(fs.existsSync(path.join(logosDir, 'library', asset.fileName))).toBe(false)
  })

  it('listLogos ignora entradas sem arquivo no disco e retorna [] sem índice', () => {
    expect(store.listLogos()).toEqual([])

    const asset = store.importFromPath(writeSource('sumido.png', ONE_PIXEL_PNG))
    fs.unlinkSync(path.join(logosDir, 'library', asset.fileName))

    expect(store.listLogos()).toEqual([])
  })
})
