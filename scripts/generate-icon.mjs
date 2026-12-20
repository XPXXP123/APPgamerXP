import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')
const BUILD_DIR = path.join(ROOT, 'build')

const ICO_SIZES = [16, 32, 48, 64, 256]

const G_SEGMENTS = [
  [0.42, 0.31, 0.25, 0.31], // topo
  [0.25, 0.31, 0.20, 0.36], // chanfro superior esquerdo
  [0.20, 0.36, 0.20, 0.64], // vertical esquerda
  [0.20, 0.64, 0.25, 0.69], // chanfro inferior esquerdo
  [0.25, 0.69, 0.42, 0.69], // base
  [0.42, 0.69, 0.42, 0.52], // vertical direita inferior
  [0.42, 0.52, 0.33, 0.52] // barra interna do G
]

const X_SEGMENTS = [
  [0.57, 0.31, 0.80, 0.69], // diagonal \
  [0.80, 0.31, 0.57, 0.69] // diagonal /
]

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function mixRgb(c0, c1, t) {
  const k = clamp(t, 0, 1)
  return [lerp(c0[0], c1[0], k), lerp(c0[1], c1[1], k), lerp(c0[2], c1[2], k)]
}

function blendOver(dstR, dstG, dstB, dstA, srcR, srcG, srcB, srcA) {
  const a = clamp(srcA, 0, 1)
  const outA = a + dstA * (1 - a)
  if (outA <= 1e-6) {
    return [0, 0, 0, 0]
  }
  const outR = (srcR * a + dstR * dstA * (1 - a)) / outA
  const outG = (srcG * a + dstG * dstA * (1 - a)) / outA
  const outB = (srcB * a + dstB * dstA * (1 - a)) / outA
  return [outR, outG, outB, outA]
}

function sdRoundedRect(x, y, halfW, halfH, radius) {
  const qx = Math.abs(x) - (halfW - radius)
  const qy = Math.abs(y) - (halfH - radius)
  const ox = Math.max(qx, 0)
  const oy = Math.max(qy, 0)
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - radius
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax
  const vy = by - ay
  const wx = px - ax
  const wy = py - ay
  const lenSq = vx * vx + vy * vy
  const t = lenSq > 0 ? clamp((wx * vx + wy * vy) / lenSq, 0, 1) : 0
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy))
}

function distToPolyline(px, py, segments) {
  let minDist = Infinity
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]
    const d = distToSegment(px, py, s[0], s[1], s[2], s[3])
    if (d < minDist) minDist = d
  }
  return minDist
}

// Paleta GamerXP
const BG_DARK = [7, 13, 25] // #070d19
const BG_NAVY = [13, 28, 54] // #0d1c36
const BG_EMERALD = [10, 36, 38] // #0a2426
const EMERALD = [16, 185, 129] // #10b981
const EMERALD_LIGHT = [52, 211, 153] // #34d399
const SKY = [56, 189, 248] // #38bdf8
const WHITE_TOP = [248, 250, 252] // #f8fafc
const WHITE_BOT = [226, 232, 240] // #e2e8f0

function sampleIcon(u, v, size, aa) {
  const borderWidth = Math.max(0.052, 1.15 / size)
  const strokeHalf = Math.max(0.040, 0.72 / size)

  // Fundo card arredondado centralizado (margem 5%)
  const dCard = sdRoundedRect(u - 0.5, v - 0.5, 0.45, 0.45, 0.21)
  const cardAlpha = 1 - smoothstep(-aa, aa, dCard)

  if (cardAlpha <= 0) {
    return [0, 0, 0, 0]
  }

  // Gradiente sutil azul/esmeralda no fundo
  const diag = clamp((u + v - 0.1) / 1.8, 0, 1)
  let bg = mixRgb(BG_NAVY, BG_DARK, smoothstep(0.0, 0.7, diag))
  bg = mixRgb(bg, BG_EMERALD, smoothstep(0.45, 1.0, diag) * 0.65)

  // Brilho radial suave atrás do monograma
  const rCenter = Math.hypot((u - 0.5) * 0.95, (v - 0.5) * 1.1)
  const glow = Math.exp(-rCenter * rCenter * 8.5) * 0.22
  const glowTint = mixRgb(EMERALD, SKY, clamp(u, 0, 1))
  bg = mixRgb(bg, glowTint, glow)

  // Glow interno suave junto à borda neon
  const borderGradT = clamp((u * 0.65 + v * 0.35 - 0.08) / 0.84, 0, 1)
  const neonColor = mixRgb(EMERALD, SKY, borderGradT)
  if (dCard < -borderWidth) {
    const innerDist = -(dCard + borderWidth)
    const innerGlow = Math.exp(-innerDist * 16) * 0.24
    bg = mixRgb(bg, neonColor, innerGlow)
  }

  let r = bg[0]
  let g = bg[1]
  let b = bg[2]
  let a = cardAlpha

  // Borda neon em gradiente #10b981 -> #38bdf8
  const dBorder = Math.abs(dCard + borderWidth * 0.5) - borderWidth * 0.5
  const borderMask = (1 - smoothstep(-aa, aa, dBorder)) * cardAlpha
  if (borderMask > 0) {
    ;[r, g, b, a] = blendOver(r, g, b, a, neonColor[0], neonColor[1], neonColor[2], borderMask)
  }

  // Monograma geométrico 'G' (branco nítido)
  const dG = distToPolyline(u, v, G_SEGMENTS) - strokeHalf
  const gMask = (1 - smoothstep(-aa, aa, dG)) * cardAlpha
  if (gMask > 0) {
    const gGradT = clamp((v - 0.27) / 0.46, 0, 1)
    const gColor = mixRgb(WHITE_TOP, WHITE_BOT, gGradT)
    ;[r, g, b, a] = blendOver(r, g, b, a, gColor[0], gColor[1], gColor[2], gMask)
  }

  // Monograma geométrico 'X' (esmeralda -> esmeralda claro -> sky)
  const dX = distToPolyline(u, v, X_SEGMENTS) - strokeHalf
  const xMask = (1 - smoothstep(-aa, aa, dX)) * cardAlpha
  if (xMask > 0) {
    const xGradT = clamp(((u - 0.53) * 0.55 + (v - 0.27) * 0.45) / 0.38, 0, 1)
    const xColor =
      xGradT < 0.5
        ? mixRgb(EMERALD, EMERALD_LIGHT, xGradT * 2)
        : mixRgb(EMERALD_LIGHT, SKY, (xGradT - 0.5) * 2)
    ;[r, g, b, a] = blendOver(r, g, b, a, xColor[0], xColor[1], xColor[2], xMask)
  }

  return [r, g, b, a]
}

function renderIconRgba(size) {
  const ss = size >= 128 ? 2 : 4
  const aa = 0.65 / (size * ss)
  const samples = ss * ss
  const rgba = new Uint8Array(size * size * 4)

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let sumR = 0
      let sumG = 0
      let sumB = 0
      let sumA = 0

      for (let sy = 0; sy < ss; sy++) {
        const v = (py + (sy + 0.5) / ss) / size
        for (let sx = 0; sx < ss; sx++) {
          const u = (px + (sx + 0.5) / ss) / size
          const [sr, sg, sb, sa] = sampleIcon(u, v, size, aa)
          sumR += sr * sa
          sumG += sg * sa
          sumB += sb * sa
          sumA += sa
        }
      }

      const outIdx = (py * size + px) * 4
      const outA = sumA / samples
      if (sumA > 1e-6) {
        rgba[outIdx] = clamp(Math.round(sumR / sumA), 0, 255)
        rgba[outIdx + 1] = clamp(Math.round(sumG / sumA), 0, 255)
        rgba[outIdx + 2] = clamp(Math.round(sumB / sumA), 0, 255)
        rgba[outIdx + 3] = clamp(Math.round(outA * 255), 0, 255)
      }
    }
  }

  return rgba
}

// Tabela CRC32 (IEEE 802.3)
const CRC32_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC32_TABLE[i] = c >>> 0
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)

  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const rowStride = width * 4
  const raw = Buffer.alloc((rowStride + 1) * height)
  for (let y = 0; y < height; y++) {
    const rawOffset = y * (rowStride + 1)
    raw[rawOffset] = 0 // filter type: None
    const srcOffset = y * rowStride
    raw.set(rgba.subarray(srcOffset, srcOffset + rowStride), rawOffset + 1)
  }

  const compressed = zlib.deflateSync(raw, { level: 9 })

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

function encodeDibFrame(size, rgba) {
  const header = Buffer.alloc(40)
  const xorBuf = Buffer.alloc(size * size * 4)
  const andRowStride = Math.ceil(size / 32) * 4
  const andBuf = Buffer.alloc(andRowStride * size)

  // BITMAPINFOHEADER
  header.writeUInt32LE(40, 0) // biSize
  header.writeInt32LE(size, 4) // biWidth
  header.writeInt32LE(size * 2, 8) // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12) // biPlanes
  header.writeUInt16LE(32, 14) // biBitCount
  header.writeUInt32LE(0, 16) // biCompression (BI_RGB)
  header.writeUInt32LE(xorBuf.length + andBuf.length, 20) // biSizeImage
  header.writeInt32LE(0, 24) // biXPelsPerMeter
  header.writeInt32LE(0, 28) // biYPelsPerMeter
  header.writeUInt32LE(0, 32) // biClrUsed
  header.writeUInt32LE(0, 36) // biClrImportant

  // Pixels bottom-up em ordem BGRA + AND mask bottom-up MSB-first
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y
    for (let x = 0; x < size; x++) {
      const srcIdx = (srcY * size + x) * 4
      const dstIdx = (y * size + x) * 4
      const r = rgba[srcIdx]
      const g = rgba[srcIdx + 1]
      const b = rgba[srcIdx + 2]
      const a = rgba[srcIdx + 3]

      xorBuf[dstIdx] = b
      xorBuf[dstIdx + 1] = g
      xorBuf[dstIdx + 2] = r
      xorBuf[dstIdx + 3] = a

      if (a < 128) {
        const byteIdx = y * andRowStride + (x >> 3)
        andBuf[byteIdx] |= 1 << (7 - (x & 7))
      }
    }
  }

  return Buffer.concat([header, xorBuf, andBuf])
}

function encodeIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(entries.length, 4) // image count

  const dirBuffers = []
  const dataBuffers = []
  let offset = 6 + entries.length * 16

  for (const { size, data } of entries) {
    const entry = Buffer.alloc(16)
    entry[0] = size === 256 ? 0 : size // bWidth
    entry[1] = size === 256 ? 0 : size // bHeight
    entry[2] = 0 // bColorCount
    entry[3] = 0 // bReserved
    entry.writeUInt16LE(1, 4) // wPlanes
    entry.writeUInt16LE(32, 6) // wBitCount
    entry.writeUInt32LE(data.length, 8) // dwBytesInRes
    entry.writeUInt32LE(offset, 12) // dwImageOffset

    dirBuffers.push(entry)
    dataBuffers.push(data)
    offset += data.length
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers])
}

function main() {
  fs.mkdirSync(BUILD_DIR, { recursive: true })

  let png256 = null
  const icoEntries = []

  for (const size of ICO_SIZES) {
    const rgba = renderIconRgba(size)
    if (size === 256) {
      png256 = encodePng(size, size, rgba)
      icoEntries.push({ size, data: png256 })
    } else {
      icoEntries.push({ size, data: encodeDibFrame(size, rgba) })
    }
  }

  const iconPngPath = path.join(BUILD_DIR, 'icon.png')
  const iconIcoPath = path.join(BUILD_DIR, 'icon.ico')
  const icoBuf = encodeIco(icoEntries)

  fs.writeFileSync(iconPngPath, png256)
  fs.writeFileSync(iconIcoPath, icoBuf)

  console.log(`Generated ${iconPngPath} (${png256.length} bytes)`)
  console.log(`Generated ${iconIcoPath} (${icoBuf.length} bytes, ${icoEntries.length} frames: ${ICO_SIZES.join(', ')})`)
}

main()
