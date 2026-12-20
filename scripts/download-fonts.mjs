import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')
const FONTS_DIR = path.join(ROOT, 'src', 'renderer', 'src', 'assets', 'fonts')

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

const FONT_TARGETS = [
  { file: 'teko-700.woff2', family: 'Teko', weight: '700', style: 'normal' },
  { file: 'barlow-condensed-600.woff2', family: 'Barlow Condensed', weight: '600', style: 'normal' },
  { file: 'barlow-condensed-700.woff2', family: 'Barlow Condensed', weight: '700', style: 'normal' },
  { file: 'barlow-condensed-800.woff2', family: 'Barlow Condensed', weight: '800', style: 'normal' },
  { file: 'rajdhani-600.woff2', family: 'Rajdhani', weight: '600', style: 'normal' },
  { file: 'rajdhani-700.woff2', family: 'Rajdhani', weight: '700', style: 'normal' },
  { file: 'chakra-petch-600.woff2', family: 'Chakra Petch', weight: '600', style: 'normal' },
  { file: 'chakra-petch-700.woff2', family: 'Chakra Petch', weight: '700', style: 'normal' },
  { file: 'cinzel-700.woff2', family: 'Cinzel', weight: '700', style: 'normal' },
  { file: 'cinzel-900.woff2', family: 'Cinzel', weight: '900', style: 'normal' },
  { file: 'montserrat-800.woff2', family: 'Montserrat', weight: '800', style: 'normal' },
  { file: 'montserrat-900.woff2', family: 'Montserrat', weight: '900', style: 'normal' },
  { file: 'exo2-700.woff2', family: 'Exo 2', weight: '700', style: 'normal' },
  { file: 'exo2-800.woff2', family: 'Exo 2', weight: '800', style: 'normal' },
  { file: 'exo2-800-italic.woff2', family: 'Exo 2', weight: '800', style: 'italic' },
  { file: 'oswald-600.woff2', family: 'Oswald', weight: '600', style: 'normal' },
  { file: 'oswald-700.woff2', family: 'Oswald', weight: '700', style: 'normal' },
  { file: 'kanit-700.woff2', family: 'Kanit', weight: '700', style: 'normal' },
  { file: 'kanit-800-italic.woff2', family: 'Kanit', weight: '800', style: 'italic' },
  { file: 'russo-one-400.woff2', family: 'Russo One', weight: '400', style: 'normal' },
  { file: 'bebas-neue-400.woff2', family: 'Bebas Neue', weight: '400', style: 'normal' },
  { file: 'anton-400.woff2', family: 'Anton', weight: '400', style: 'normal' },
  { file: 'orbitron-700.woff2', family: 'Orbitron', weight: '700', style: 'normal' },
  { file: 'orbitron-800.woff2', family: 'Orbitron', weight: '800', style: 'normal' },
  { file: 'lilita-one-400.woff2', family: 'Lilita One', weight: '400', style: 'normal' },
  { file: 'bungee-400.woff2', family: 'Bungee', weight: '400', style: 'normal' }
]

function buildCssUrl({ family, weight, style }) {
  const fam = family.replace(/ /g, '+')
  if (style === 'italic') {
    return `https://fonts.googleapis.com/css2?family=${fam}:ital,wght@1,${weight}&display=swap`
  }
  return `https://fonts.googleapis.com/css2?family=${fam}:wght@${weight}&display=swap`
}

function extractLatinWoff2Url(css) {
  const blocks = css.split('/*')
  for (const block of blocks) {
    if (/^\s*latin\s*\*\//.test(block)) {
      const match = block.match(/url\((https:\/\/[^)]+\.woff2)\)/)
      if (match) return match[1]
    }
  }
  // Fallback when Google Fonts omits subset comment (single block)
  const fallback = css.match(/url\((https:\/\/[^)]+\.woff2)\)/)
  return fallback ? fallback[1] : null
}

async function downloadFont(target) {
  const cssUrl = buildCssUrl(target)
  const cssRes = await fetch(cssUrl, { headers: { 'User-Agent': USER_AGENT } })
  if (!cssRes.ok) {
    throw new Error(`CSS HTTP ${cssRes.status} for ${target.family} ${target.weight} ${target.style}`)
  }
  const css = await cssRes.text()
  const woffUrl = extractLatinWoff2Url(css)
  if (!woffUrl) {
    throw new Error(`No latin woff2 URL found in CSS for ${target.file}`)
  }

  const fontRes = await fetch(woffUrl, { headers: { 'User-Agent': USER_AGENT } })
  if (!fontRes.ok) {
    throw new Error(`WOFF2 HTTP ${fontRes.status} for ${target.file}`)
  }
  const buf = Buffer.from(await fontRes.arrayBuffer())
  if (buf.length <= 4096) {
    throw new Error(`Downloaded font too small (${buf.length} B) for ${target.file}`)
  }
  if (buf.subarray(0, 4).toString('ascii') !== 'wOF2') {
    throw new Error(`Invalid wOF2 magic bytes for ${target.file}`)
  }

  const outPath = path.join(FONTS_DIR, target.file)
  fs.writeFileSync(outPath, buf)
  return buf.length
}

async function main() {
  fs.mkdirSync(FONTS_DIR, { recursive: true })
  let totalBytes = 0
  for (const target of FONT_TARGETS) {
    const bytes = await downloadFont(target)
    totalBytes += bytes
    console.log(`[FONT] ${target.file} (${(bytes / 1024).toFixed(1)} KB)`)
  }
  console.log(
    `[FONT] Concluído: ${FONT_TARGETS.length} arquivos .woff2 válidos (${(totalBytes / 1024).toFixed(1)} KB total)`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
