import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')
const BUILD_DIR = path.join(ROOT, 'build')

const ICO_SIZES = [16, 32, 48, 64, 256]

const LOGO_CANDIDATES = [
  path.resolve(ROOT, '..', 'assets', 'brand', 'gamerxp-logo.png'),
  path.resolve(ROOT, 'public', 'assets', 'brand', 'gamerxp-logo.png')
]

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function paethPredictor(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

function decodePng(filePath) {
  const buf = fs.readFileSync(filePath)

  if (buf.length < 8) {
    throw new Error(`PNG inválido (${filePath}): arquivo menor que a assinatura de 8 bytes`)
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buf[i] !== PNG_SIGNATURE[i]) {
      throw new Error(`PNG inválido (${filePath}): assinatura não corresponde ao padrão PNG`)
    }
  }

  let offset = 8
  let ihdr = null
  const idatChunks = []
  let sawIend = false

  while (offset < buf.length) {
    if (offset + 8 > buf.length) {
      throw new Error(`PNG inválido (${filePath}): cabeçalho de chunk truncado no offset ${offset}`)
    }
    const length = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    const crcEnd = dataEnd + 4
    if (crcEnd > buf.length) {
      throw new Error(`PNG inválido (${filePath}): chunk ${type} truncado (declara ${length} bytes)`)
    }
    const data = buf.subarray(dataStart, dataEnd)

    if (type === 'IHDR') {
      if (ihdr) {
        throw new Error(`PNG inválido (${filePath}): IHDR duplicado`)
      }
      if (length !== 13) {
        throw new Error(`PNG inválido (${filePath}): IHDR deve ter 13 bytes, encontrado ${length}`)
      }
      ihdr = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        compression: data[10],
        filter: data[11],
        interlace: data[12]
      }
    } else if (type === 'IDAT') {
      if (!ihdr) {
        throw new Error(`PNG inválido (${filePath}): IDAT antes do IHDR`)
      }
      idatChunks.push(data)
    } else if (type === 'IEND') {
      sawIend = true
      break
    }

    offset = crcEnd
  }

  if (!ihdr) {
    throw new Error(`PNG inválido (${filePath}): nenhum chunk IHDR encontrado`)
  }
  if (!sawIend) {
    throw new Error(`PNG inválido (${filePath}): nenhum chunk IEND encontrado`)
  }
  if (idatChunks.length === 0) {
    throw new Error(`PNG inválido (${filePath}): nenhum chunk IDAT encontrado`)
  }
  if (ihdr.width === 0 || ihdr.height === 0) {
    throw new Error(`PNG inválido (${filePath}): dimensões ${ihdr.width}x${ihdr.height}`)
  }
  if (ihdr.bitDepth !== 8) {
    throw new Error(`PNG não suportado (${filePath}): bitDepth=${ihdr.bitDepth} (esperado 8)`)
  }
  if (ihdr.colorType !== 2 && ihdr.colorType !== 6) {
    throw new Error(`PNG não suportado (${filePath}): colorType=${ihdr.colorType} (esperado 2 ou 6)`)
  }
  if (ihdr.compression !== 0) {
    throw new Error(`PNG não suportado (${filePath}): compression=${ihdr.compression} (esperado 0)`)
  }
  if (ihdr.filter !== 0) {
    throw new Error(`PNG não suportado (${filePath}): filter=${ihdr.filter} (esperado 0)`)
  }
  if (ihdr.interlace !== 0) {
    throw new Error(`PNG não suportado (${filePath}): interlace=${ihdr.interlace} (esperado 0)`)
  }

  const bpp = ihdr.colorType === 6 ? 4 : 3
  const stride = ihdr.width * bpp
  const expectedLength = ihdr.height * (1 + stride)

  let raw
  try {
    raw = zlib.inflateSync(Buffer.concat(idatChunks))
  } catch (err) {
    throw new Error(`PNG inválido (${filePath}): falha ao descomprimir IDAT (${err.message})`)
  }
  if (raw.length !== expectedLength) {
    throw new Error(
      `PNG inválido (${filePath}): dados descomprimidos com ${raw.length} bytes, esperado ${expectedLength}`
    )
  }

  const pixels = Buffer.alloc(ihdr.height * stride)
  for (let y = 0; y < ihdr.height; y++) {
    const filterType = raw[y * (stride + 1)]
    const srcOffset = y * (stride + 1) + 1
    const dstOffset = y * stride
    const prevOffset = dstOffset - stride

    for (let x = 0; x < stride; x++) {
      const value = raw[srcOffset + x]
      const left = x >= bpp ? pixels[dstOffset + x - bpp] : 0
      const up = y > 0 ? pixels[prevOffset + x] : 0
      const upLeft = y > 0 && x >= bpp ? pixels[prevOffset + x - bpp] : 0

      let out
      switch (filterType) {
        case 0:
          out = value
          break
        case 1:
          out = value + left
          break
        case 2:
          out = value + up
          break
        case 3:
          out = value + ((left + up) >> 1)
          break
        case 4:
          out = value + paethPredictor(left, up, upLeft)
          break
        default:
          throw new Error(`PNG inválido (${filePath}): filtro de scanline desconhecido ${filterType} na linha ${y}`)
      }
      pixels[dstOffset + x] = out & 0xff
    }
  }

  const rgba = new Uint8Array(ihdr.width * ihdr.height * 4)
  let src = 0
  for (let i = 0; i < ihdr.width * ihdr.height; i++) {
    const dst = i * 4
    rgba[dst] = pixels[src++]
    rgba[dst + 1] = pixels[src++]
    rgba[dst + 2] = pixels[src++]
    rgba[dst + 3] = ihdr.colorType === 6 ? pixels[src++] : 255
  }

  return { width: ihdr.width, height: ihdr.height, rgba }
}

function downscaleArea(srcRgba, srcW, srcH, dstSize) {
  if (srcW === dstSize && srcH === dstSize) {
    return new Uint8Array(srcRgba)
  }

  const dst = new Uint8Array(dstSize * dstSize * 4)
  const scaleX = srcW / dstSize
  const scaleY = srcH / dstSize

  for (let dy = 0; dy < dstSize; dy++) {
    const y0 = dy * scaleY
    const y1 = (dy + 1) * scaleY
    const syStart = Math.floor(y0)
    const syEnd = Math.min(srcH, Math.ceil(y1))

    for (let dx = 0; dx < dstSize; dx++) {
      const x0 = dx * scaleX
      const x1 = (dx + 1) * scaleX
      const sxStart = Math.floor(x0)
      const sxEnd = Math.min(srcW, Math.ceil(x1))

      let sumR = 0
      let sumG = 0
      let sumB = 0
      let sumA = 0
      let sumW = 0

      for (let sy = syStart; sy < syEnd; sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy)
        if (wy <= 0) continue
        for (let sx = sxStart; sx < sxEnd; sx++) {
          const wx = Math.min(x1, sx + 1) - Math.max(x0, sx)
          if (wx <= 0) continue

          const w = wx * wy
          const idx = (sy * srcW + sx) * 4
          const a = srcRgba[idx + 3] / 255

          sumR += srcRgba[idx] * a * w
          sumG += srcRgba[idx + 1] * a * w
          sumB += srcRgba[idx + 2] * a * w
          sumA += a * w
          sumW += w
        }
      }

      const outIdx = (dy * dstSize + dx) * 4
      if (sumA > 1e-9) {
        const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))
        dst[outIdx] = clamp255(sumR / sumA)
        dst[outIdx + 1] = clamp255(sumG / sumA)
        dst[outIdx + 2] = clamp255(sumB / sumA)
        dst[outIdx + 3] = clamp255((sumA / sumW) * 255)
      }
    }
  }

  return dst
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
  const signature = Buffer.from(PNG_SIGNATURE)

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

function resolveLogoPath() {
  for (const candidate of LOGO_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate
    }
  }
  throw new Error(
    `Logo do GamerXP não encontrado. Caminhos verificados:\n${LOGO_CANDIDATES.map((p) => `  - ${p}`).join('\n')}`
  )
}

function main() {
  fs.mkdirSync(BUILD_DIR, { recursive: true })

  const logoPath = resolveLogoPath()
  const { width, height, rgba } = decodePng(logoPath)
  console.log(`Logo: ${logoPath} (${width}x${height})`)

  let png256 = null
  const icoEntries = []

  for (const size of ICO_SIZES) {
    const frameRgba = downscaleArea(rgba, width, height, size)
    if (size === 256) {
      png256 = encodePng(size, size, frameRgba)
      icoEntries.push({ size, data: png256 })
    } else {
      icoEntries.push({ size, data: encodeDibFrame(size, frameRgba) })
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
