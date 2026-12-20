import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')
const ASSETS_DIR = path.join(ROOT, 'public', 'assets')
const GAMES_DIR = path.join(ASSETS_DIR, 'games')
const SOUNDS_DIR = path.join(ASSETS_DIR, 'sounds')

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function writeFileEnsure(filePath, content) {
  ensureDir(path.dirname(filePath))
  fs.writeFileSync(filePath, content)
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

async function fetchJson(url, timeoutMs = 15000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'GamerXP-AssetsSync/1.0' } })
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

async function downloadBinary(url, destPath, timeoutMs = 20000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'GamerXP-AssetsSync/1.0' } })
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length === 0) throw new Error(`Empty response for ${url}`)
    writeFileEnsure(destPath, buf)
    return buf.length
  } finally {
    clearTimeout(timer)
  }
}

function svgWrap(inner, viewBox = '0 0 64 64') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="128" height="128" fill="none">\n${inner}\n</svg>\n`
}

function buildGameSvgs() {
  const svgs = {
    // 1. Valorant
    'valorant/round-elimination.svg': svgWrap(`
      <circle cx="32" cy="32" r="24" stroke="#ffffff" stroke-width="4" opacity="0.9"/>
      <circle cx="32" cy="32" r="8" fill="#ff4655"/>
      <path d="M32 4v14M32 46v14M4 32h14M46 32h14" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
    `),
    'valorant/round-spike-detonated.svg': svgWrap(`
      <path d="M32 6l7 16 17-3-10 14 10 14-17-3-7 14-7-14-17 3 10-14-10-14 17 3z" fill="#ff4655" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="32" cy="32" r="8" fill="#ffe082"/>
    `),
    'valorant/round-spike-defused.svg': svgWrap(`
      <path d="M32 8l20 8v16c0 12-8 21-20 26C20 53 12 44 12 32V16l20-8z" fill="#17e2b6" fill-opacity="0.2" stroke="#17e2b6" stroke-width="4" stroke-linejoin="round"/>
      <path d="M22 33l7 7 14-15" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    `),
    'valorant/round-time-expired.svg': svgWrap(`
      <circle cx="32" cy="34" r="22" stroke="#ffffff" stroke-width="4"/>
      <path d="M25 6h14M32 6v6M32 21v13l9 6" stroke="#17e2b6" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    `),
    'valorant/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#0f1923" stroke="#ff4655" stroke-width="3"/>
      <path d="M14 18l18 28h10L24 18H14zm36 0L38 37h9l3-5V18z" fill="#ff4655"/>
    `),

    // 2. CS2
    'cs2/round-elimination.svg': svgWrap(`
      <circle cx="32" cy="27" r="15" stroke="#ffffff" stroke-width="4"/>
      <rect x="23" y="40" width="18" height="12" rx="3" stroke="#ffffff" stroke-width="4"/>
      <circle cx="26" cy="27" r="3.5" fill="#de9b35"/>
      <circle cx="38" cy="27" r="3.5" fill="#de9b35"/>
      <path d="M28 46h8" stroke="#de9b35" stroke-width="3.5" stroke-linecap="round"/>
    `),
    'cs2/round-bomb-exploded.svg': svgWrap(`
      <rect x="14" y="20" width="36" height="32" rx="6" fill="#de9b35" stroke="#ffffff" stroke-width="3.5"/>
      <rect x="20" y="26" width="24" height="9" rx="2" fill="#111827"/>
      <path d="M32 6l4 9-9-2 5-7zM47 11l2 9M17 11l-2 9" stroke="#ff5722" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="25" cy="43" r="2.5" fill="#111827"/>
      <circle cx="32" cy="43" r="2.5" fill="#111827"/>
      <circle cx="39" cy="43" r="2.5" fill="#111827"/>
    `),
    'cs2/round-bomb-defused.svg': svgWrap(`
      <path d="M18 46l18-18M34 12l18 18M42 20l10-10" stroke="#5d79ae" stroke-width="5" stroke-linecap="round"/>
      <circle cx="18" cy="46" r="10" stroke="#ffffff" stroke-width="4"/>
      <path d="M34 12l-6 6M52 30l-6 6" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
    `),
    'cs2/round-time-expired.svg': svgWrap(`
      <circle cx="32" cy="34" r="21" stroke="#5d79ae" stroke-width="4.5"/>
      <path d="M24 7h16M32 7v6M32 22v12l10 5" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    `),
    'cs2/side-ct.svg': svgWrap(`
      <path d="M32 6l22 9v17c0 13-9 22-22 26C19 54 10 45 10 32V15L32 6z" fill="#1d4ed8" stroke="#93c5fd" stroke-width="3.5"/>
      <text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="18" fill="#fff">CT</text>
    `),
    'cs2/side-t.svg': svgWrap(`
      <path d="M32 6l22 9v17c0 13-9 22-22 26C19 54 10 45 10 32V15L32 6z" fill="#b45309" stroke="#fcd34d" stroke-width="3.5"/>
      <text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="18" fill="#fff">TR</text>
    `),
    'cs2/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#111827" stroke="#de9b35" stroke-width="3"/>
      <text x="32" y="40" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="22" fill="#de9b35">CS2</text>
    `),

    // 3. League of Legends
    'lol/dragon-infernal.svg': svgWrap(`<path d="M32 8c12 10 18 21 18 32a18 18 0 11-36 0c0-8 4-14 8-20 1 6 5 9 8 11-1-9 0-16 2-23z" fill="#ef4444" stroke="#fecaca" stroke-width="2.5"/>`),
    'lol/dragon-ocean.svg': svgWrap(`<path d="M32 8c9 14 18 23 18 34a18 18 0 11-36 0c0-11 9-20 18-34z" fill="#0ea5e9" stroke="#bae6fd" stroke-width="2.5"/><path d="M22 44c4 4 10 4 14 0" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round"/>`),
    'lol/dragon-mountain.svg': svgWrap(`<path d="M8 50L26 16l11 19 6-9 13 24H8z" fill="#a16207" stroke="#fde68a" stroke-width="2.5" stroke-linejoin="round"/>`),
    'lol/dragon-cloud.svg': svgWrap(`<path d="M18 46h28a10 10 0 002-19 14 14 0 00-27-3A9 9 0 0018 46z" fill="#cbd5e1" stroke="#f8fafc" stroke-width="2.5"/>`),
    'lol/dragon-hextech.svg': svgWrap(`<polygon points="32,6 54,19 54,45 32,58 10,45 10,19" fill="#0284c7" stroke="#67e8f9" stroke-width="3"/><circle cx="32" cy="32" r="9" fill="#e0f2fe"/>`),
    'lol/dragon-chemtech.svg': svgWrap(`<path d="M24 8h16v10l12 24a10 10 0 01-9 14H21a10 10 0 01-9-14l12-24V8z" fill="#65a30d" stroke="#d9f99d" stroke-width="2.5"/><circle cx="28" cy="42" r="3" fill="#ecfccb"/><circle cx="38" cy="36" r="2.5" fill="#ecfccb"/>`),
    'lol/dragon-elder.svg': svgWrap(`<polygon points="32,4 42,20 58,14 48,32 58,50 40,46 32,60 24,46 6,50 16,32 6,14 22,20" fill="#7c3aed" stroke="#fde047" stroke-width="2.5"/><circle cx="32" cy="32" r="9" fill="#fde047"/>`),
    'lol/baron.svg': svgWrap(`<path d="M14 48V24l9 8 9-18 9 18 9-8v24H14z" fill="#a855f7" stroke="#f3e8ff" stroke-width="3" stroke-linejoin="round"/><circle cx="24" cy="37" r="3" fill="#fde047"/><circle cx="32" cy="37" r="3" fill="#fde047"/><circle cx="40" cy="37" r="3" fill="#fde047"/>`),
    'lol/herald.svg': svgWrap(`<ellipse cx="32" cy="32" rx="22" ry="15" fill="#6366f1" stroke="#c7d2fe" stroke-width="3"/><circle cx="32" cy="32" r="8" fill="#e879f9"/>`),
    'lol/voidgrubs.svg': svgWrap(`<circle cx="22" cy="34" r="9" fill="#9333ea" stroke="#e9d5ff" stroke-width="2.5"/><circle cx="42" cy="34" r="9" fill="#9333ea" stroke="#e9d5ff" stroke-width="2.5"/><circle cx="32" cy="22" r="9" fill="#a855f7" stroke="#f3e8ff" stroke-width="2.5"/>`),
    'lol/tower.svg': svgWrap(`<path d="M22 10h6v8h8v-8h6v14l-4 4v18l6 8H20l6-8V28l-4-4V10z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2.5" stroke-linejoin="round"/>`),
    'lol/kill.svg': svgWrap(`<path d="M14 14l36 36M50 14L14 50" stroke="#f8fafc" stroke-width="5" stroke-linecap="round"/><path d="M12 22l10-10M52 22L42 12" stroke="#f59e0b" stroke-width="4" stroke-linecap="round"/>`),
    'lol/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#091428" stroke="#c8aa6e" stroke-width="3"/>
      <text x="32" y="41" text-anchor="middle" font-family="Georgia,serif" font-weight="900" font-size="22" fill="#c8aa6e">LoL</text>
    `),

    // 4. Rocket League
    'rocket-league/ball.svg': svgWrap(`<circle cx="32" cy="32" r="24" fill="#1e293b" stroke="#38bdf8" stroke-width="4"/><polygon points="32,16 44,25 39,40 25,40 20,25" fill="#e2e8f0"/><path d="M32 16V8M44 25l10-4M39 40l8 10M25 40l-8 10M20 25l-10-4" stroke="#94a3b8" stroke-width="2.5"/>`),
    'rocket-league/boost.svg': svgWrap(`<circle cx="32" cy="32" r="24" fill="#0f172a" stroke="#f97316" stroke-width="4"/><path d="M36 12L18 36h13l-3 16 18-24H33l3-16z" fill="#fb923c" stroke="#fff7ed" stroke-width="1.5" stroke-linejoin="round"/>`),
    'rocket-league/goal.svg': svgWrap(`<path d="M10 48V16h44v32M10 26h44M10 37h44M22 16v32M32 16v32M42 16v32" stroke="#ffffff" stroke-width="2.5"/><circle cx="32" cy="32" r="9" fill="#38bdf8" stroke="#fff" stroke-width="2.5"/>`),
    'rocket-league/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#0f172a" stroke="#38bdf8" stroke-width="3"/>
      <text x="32" y="41" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="24" fill="#f97316">RL</text>
    `),

    // 5. Rainbow Six Siege
    'r6/round-elimination.svg': svgWrap(`<circle cx="32" cy="32" r="22" stroke="#facc15" stroke-width="4"/><path d="M22 22l20 20M42 22L22 42" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round"/>`),
    'r6/round-defuser-planted.svg': svgWrap(`<rect x="12" y="18" width="40" height="30" rx="4" fill="#ea580c" stroke="#fff" stroke-width="3"/><path d="M20 28h24M20 36h14" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>`),
    'r6/round-defuser-disabled.svg': svgWrap(`<path d="M32 8l20 8v16c0 12-8 21-20 26C20 53 12 44 12 32V16l20-8z" fill="#2563eb" stroke="#93c5fd" stroke-width="3"/><path d="M23 23l18 18M41 23L23 41" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`),
    'r6/round-time-expired.svg': svgWrap(`<circle cx="32" cy="34" r="21" stroke="#facc15" stroke-width="4"/><path d="M24 7h16M32 7v6M32 22v12l8 6" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`),
    'r6/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#18181b" stroke="#facc15" stroke-width="3"/>
      <text x="32" y="42" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="26" fill="#ffffff">R6</text>
    `),

    // 6. EA FC / FIFA
    'eafc/ball.svg': svgWrap(`<circle cx="32" cy="32" r="24" fill="#f8fafc" stroke="#0f172a" stroke-width="3"/><polygon points="32,20 42,27 38,39 26,39 22,27" fill="#0f172a"/>`),
    'eafc/whistle.svg': svgWrap(`<path d="M12 32a14 14 0 1026-7h14v-8H26a14 14 0 00-14 15z" fill="#e2e8f0" stroke="#0f172a" stroke-width="2.5"/><circle cx="26" cy="33" r="5" fill="#22c55e"/>`),
    'eafc/card-yellow.svg': svgWrap(`<rect x="18" y="8" width="28" height="48" rx="4" fill="#facc15" stroke="#fef08a" stroke-width="3" transform="rotate(-8 32 32)"/>`),
    'eafc/card-red.svg': svgWrap(`<rect x="18" y="8" width="28" height="48" rx="4" fill="#ef4444" stroke="#fecaca" stroke-width="3" transform="rotate(-8 32 32)"/>`),
    'eafc/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#064e3b" stroke="#34d399" stroke-width="3"/>
      <text x="32" y="40" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="22" fill="#fff">FC</text>
    `),

    // 7. Fighting Games
    'fighting/round-win.svg': svgWrap(`<path d="M32 6l7 16 17 2-12 12 3 18-15-9-15 9 3-18L8 24l17-2 7-16z" fill="#f59e0b" stroke="#fef3c7" stroke-width="2.5" stroke-linejoin="round"/>`),
    'fighting/ko.svg': svgWrap(`<rect x="6" y="16" width="52" height="32" rx="8" fill="#dc2626" stroke="#fde047" stroke-width="3"/><text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="22" fill="#fde047">KO</text>`),
    'fighting/perfect.svg': svgWrap(`<rect x="6" y="16" width="52" height="32" rx="8" fill="#2563eb" stroke="#67e8f9" stroke-width="3"/><text x="32" y="39" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="22" fill="#ffffff">P</text>`),
    'fighting/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#450a0a" stroke="#f59e0b" stroke-width="3"/>
      <text x="32" y="40" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="20" fill="#fde047">FT</text>
    `),

    // 8. Generic / Stations
    'generic/trophy.svg': svgWrap(`<path d="M20 10h24v16a12 12 0 01-24 0V10zM20 16h-8c0 9 4 13 8 13M44 16h8c0 9-4 13-8 13M32 38v12M22 50h20" stroke="#facc15" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="#eab308" fill-opacity="0.25"/>`),
    'generic/kart-flag.svg': svgWrap(`<path d="M14 54V12M14 14h34v22H14" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round"/><rect x="14" y="14" width="11" height="11" fill="#fff"/><rect x="36" y="14" width="11" height="11" fill="#fff"/><rect x="25" y="25" width="11" height="11" fill="#fff"/>`),
    'generic/vr-headset.svg': svgWrap(`<rect x="8" y="20" width="48" height="24" rx="8" fill="#1e293b" stroke="#38bdf8" stroke-width="3.5"/><path d="M24 44l6-8h4l6 8" stroke="#38bdf8" stroke-width="3" fill="none"/><circle cx="22" cy="32" r="4" fill="#38bdf8"/><circle cx="42" cy="32" r="4" fill="#38bdf8"/>`),
    'generic/gamepad.svg': svgWrap(`<rect x="8" y="20" width="48" height="26" rx="12" fill="#1e293b" stroke="#a78bfa" stroke-width="3.5"/><path d="M22 28v10M17 33h10" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/><circle cx="42" cy="30" r="2.5" fill="#22c55e"/><circle cx="47" cy="35" r="2.5" fill="#ef4444"/>`),
    'generic/pc-station.svg': svgWrap(`<rect x="10" y="12" width="44" height="30" rx="4" fill="#0f172a" stroke="#10b981" stroke-width="3.5"/><path d="M32 42v8M20 50h24" stroke="#10b981" stroke-width="4" stroke-linecap="round"/>`),

    // 9. Overwatch 2 (OWCS)
    'ow2/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#0b111c" stroke="#f99e1a" stroke-width="3"/>
      <circle cx="32" cy="32" r="18" stroke="#f8fafc" stroke-width="5"/>
      <path d="M19 20a18 18 0 0 1 26 0" stroke="#f99e1a" stroke-width="5" stroke-linecap="butt"/>
      <path d="M22 44l10-14 10 14M22 44v-7M42 44v-7" stroke="#f8fafc" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
    `),
    'ow2/payload.svg': svgWrap(`
      <rect x="10" y="24" width="44" height="22" rx="6" fill="#0ea5e9" fill-opacity="0.22" stroke="#38bdf8" stroke-width="4"/>
      <path d="M20 24l6-10h12l6 10" stroke="#f99e1a" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="20" cy="48" r="5" fill="#f8fafc"/>
      <circle cx="44" cy="48" r="5" fill="#f8fafc"/>
      <path d="M28 35h10M34 31l4 4-4 4" stroke="#f8fafc" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    `),
    'ow2/control.svg': svgWrap(`
      <circle cx="32" cy="32" r="22" stroke="#f99e1a" stroke-width="4" stroke-dasharray="10 6"/>
      <circle cx="32" cy="32" r="11" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8" stroke-width="3.5"/>
      <circle cx="32" cy="32" r="4" fill="#f8fafc"/>
    `),
    'ow2/push.svg': svgWrap(`
      <rect x="20" y="18" width="24" height="28" rx="6" fill="#f99e1a" fill-opacity="0.22" stroke="#f99e1a" stroke-width="4"/>
      <path d="M8 32h10M12 27l-5 5 5 5M56 32H46M52 27l5 5-5 5" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M26 28h12M26 36h12" stroke="#f8fafc" stroke-width="3" stroke-linecap="round"/>
    `),
    'ow2/attack.svg': svgWrap(`
      <path d="M14 50L44 20M38 14h12v12L38 14z" stroke="#f99e1a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M18 36l10 10" stroke="#f8fafc" stroke-width="4" stroke-linecap="round"/>
    `),
    'ow2/defense.svg': svgWrap(`
      <path d="M32 8l20 8v15c0 13-8 22-20 26C20 53 12 44 12 31V16l20-8z" fill="#38bdf8" fill-opacity="0.22" stroke="#38bdf8" stroke-width="4" stroke-linejoin="round"/>
      <path d="M24 31h16M32 23v16" stroke="#f8fafc" stroke-width="4" stroke-linecap="round"/>
    `),

    // 10. Marvel Rivals (MRC)
    'marvel-rivals/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#0d0b16" stroke="#facc15" stroke-width="3"/>
      <path d="M18 48V16h18c7 0 11 4 11 10 0 5-3 9-8 10l9 12h-9l-8-11h-5v11h-8zm8-18h9c3 0 4-1.5 4-4s-1-4-4-4h-9v8z" fill="#facc15"/>
      <path d="M14 14l8-4h18" stroke="#22d3ee" stroke-width="3" stroke-linecap="round"/>
    `),
    'marvel-rivals/convoy.svg': svgWrap(`
      <path d="M10 42l8-18h28l8 18H10z" fill="#ef4444" fill-opacity="0.22" stroke="#facc15" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="20" cy="46" r="5" fill="#22d3ee"/>
      <circle cx="44" cy="46" r="5" fill="#22d3ee"/>
      <path d="M26 33h12M34 29l4 4-4 4" stroke="#f8fafc" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
    `),
    'marvel-rivals/domination.svg': svgWrap(`
      <polygon points="32,8 54,24 46,50 18,50 10,24" fill="#22d3ee" fill-opacity="0.18" stroke="#22d3ee" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="32" cy="32" r="9" fill="#facc15"/>
    `),
    'marvel-rivals/ban.svg': svgWrap(`
      <circle cx="32" cy="32" r="22" fill="#ef4444" fill-opacity="0.18" stroke="#ef4444" stroke-width="5"/>
      <path d="M17 17l30 30" stroke="#f8fafc" stroke-width="5" stroke-linecap="round"/>
    `),

    // 11. Fortnite (FNCS)
    'fortnite/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#080c1f" stroke="#38bdf8" stroke-width="3"/>
      <path d="M20 14h26l-2 10H30v7h12l-2 9H30v12H20V14z" fill="#fbbf24" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
    `),
    'fortnite/elim.svg': svgWrap(`
      <circle cx="32" cy="32" r="20" stroke="#38bdf8" stroke-width="4"/>
      <circle cx="32" cy="32" r="6" fill="#fbbf24"/>
      <path d="M32 6v12M32 46v12M6 32h12M46 32h12" stroke="#f8fafc" stroke-width="4" stroke-linecap="round"/>
    `),
    'fortnite/assist.svg': svgWrap(`
      <circle cx="24" cy="24" r="9" fill="#38bdf8" fill-opacity="0.3" stroke="#38bdf8" stroke-width="3.5"/>
      <circle cx="42" cy="26" r="7" fill="#a855f7" fill-opacity="0.3" stroke="#a855f7" stroke-width="3.5"/>
      <path d="M10 50c0-8 6-13 14-13s14 5 14 13" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M36 49c1-6 5-10 11-10 4 0 7 2 9 6" stroke="#a855f7" stroke-width="3.5" stroke-linecap="round"/>
    `),
    'fortnite/crown.svg': svgWrap(`
      <path d="M10 46L14 18l12 12 6-16 6 16 12-12 4 28H10z" fill="#fbbf24" stroke="#fef3c7" stroke-width="3" stroke-linejoin="round"/>
      <rect x="12" y="48" width="40" height="6" rx="2" fill="#f59e0b"/>
    `),
    'fortnite/storm.svg': svgWrap(`
      <circle cx="32" cy="32" r="22" fill="#a855f7" fill-opacity="0.2" stroke="#a855f7" stroke-width="4"/>
      <path d="M36 14L20 34h12l-4 16 16-20H32l4-16z" fill="#f8fafc" stroke="#c084fc" stroke-width="2" stroke-linejoin="round"/>
    `),

    // 12. Brawlhalla (BCX)
    'brawlhalla/logo.svg': svgWrap(`
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#091326" stroke="#facc15" stroke-width="3"/>
      <path d="M16 46l18-24 14 24M24 38h16" stroke="#facc15" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M18 18l8 8M46 18l-8 8" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round"/>
    `),
    'brawlhalla/stock.svg': svgWrap(`
      <polygon points="32,8 52,22 44,50 20,50 12,22" fill="#facc15" fill-opacity="0.26" stroke="#facc15" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="32" cy="30" r="8" fill="#38bdf8" stroke="#ffffff" stroke-width="2.5"/>
    `),
    'brawlhalla/ko.svg': svgWrap(`
      <path d="M32 6l7 15 17-3-10 14 10 14-17-3-7 15-7-15-17 3 10-14-10-14 17 3z" fill="#f43f5e" stroke="#facc15" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="32" cy="32" r="7" fill="#ffffff"/>
    `),
    'brawlhalla/swords.svg': svgWrap(`
      <path d="M14 50L46 14M40 14h10v10M50 50L18 14M24 14H14v10" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M22 42l-8 8M42 42l8 8" stroke="#facc15" stroke-width="5" stroke-linecap="round"/>
    `)
  }

  for (const [relPath, content] of Object.entries(svgs)) {
    writeFileEnsure(path.join(GAMES_DIR, relPath), content)
  }
  console.log(`[SVG] Gerados ${Object.keys(svgs).length} ícones vetoriais em public/assets/games/`)
}

function writeCs2Meta() {
  const cs2Maps = [
    { slug: 'mirage', name: 'Mirage', pool: 'active' },
    { slug: 'inferno', name: 'Inferno', pool: 'active' },
    { slug: 'dust2', name: 'Dust2', pool: 'active' },
    { slug: 'nuke', name: 'Nuke', pool: 'active' },
    { slug: 'ancient', name: 'Ancient', pool: 'active' },
    { slug: 'anubis', name: 'Anubis', pool: 'active' },
    { slug: 'train', name: 'Train', pool: 'active' },
    { slug: 'vertigo', name: 'Vertigo', pool: 'reserve' },
    { slug: 'overpass', name: 'Overpass', pool: 'reserve' }
  ]
  writeFileEnsure(path.join(GAMES_DIR, 'cs2', 'maps.json'), JSON.stringify(cs2Maps, null, 2))
}

function generateWavBuffer(durationSec, sampleRate, sampleFn) {
  const numSamples = Math.floor(durationSec * sampleRate)
  const dataSize = numSamples * 2
  const buf = Buffer.alloc(44 + dataSize)

  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16) // PCM chunk size
  buf.writeUInt16LE(1, 20)  // PCM format
  buf.writeUInt16LE(1, 22)  // Mono
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28) // Byte rate
  buf.writeUInt16LE(2, 32)  // Block align
  buf.writeUInt16LE(16, 34) // Bits per sample
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate
    const sample = Math.max(-1, Math.min(1, sampleFn(t, durationSec)))
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2)
  }
  return buf
}

function buildSounds() {
  const sampleRate = 22050

  // Alarme persistente de tempo expirado (2.0s, dois tons claros com pausa para loop)
  const alarmBuf = generateWavBuffer(2.0, sampleRate, (t) => {
    const beep = (start, end, freq) => {
      if (t < start || t > end) return 0
      const localT = t - start
      const len = end - start
      const fade = Math.min(1, localT / 0.015, (len - localT) / 0.025)
      return (Math.sin(2 * Math.PI * freq * t) * 0.65 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.15) * fade
    }
    return beep(0.0, 0.28, 880) + beep(0.36, 0.64, 1174.66) + beep(0.85, 1.15, 880) + beep(1.23, 1.55, 1174.66)
  })
  writeFileEnsure(path.join(SOUNDS_DIR, 'alarm-expired.wav'), alarmBuf)

  // Aviso curto para últimos 5 minutos (0.6s)
  const warnBuf = generateWavBuffer(0.6, sampleRate, (t) => {
    if (t > 0.45) return 0
    const fade = Math.min(1, t / 0.02, (0.45 - t) / 0.06)
    return Math.sin(2 * Math.PI * 659.25 * t) * 0.45 * fade
  })
  writeFileEnsure(path.join(SOUNDS_DIR, 'warning-5min.wav'), warnBuf)
  console.log(`[WAV] Gerados alarm-expired.wav (${alarmBuf.length} B) e warning-5min.wav (${warnBuf.length} B)`)
}

async function syncValorantMaps() {
  try {
    const json = await fetchJson('https://valorant-api.com/v1/maps')
    const rawMaps = Array.isArray(json.data) ? json.data : []
    const validMaps = rawMaps.filter((m) => m.displayName && m.listViewIcon && m.tacticalDescription)
    const saved = []

    for (const m of validMaps) {
      const slug = slugify(m.displayName)
      const dest = path.join(GAMES_DIR, 'valorant', 'maps', `${slug}.png`)
      try {
        await downloadBinary(m.listViewIcon, dest)
        saved.push({
          uuid: m.uuid,
          slug,
          name: m.displayName,
          icon: `/assets/games/valorant/maps/${slug}.png`,
          tacticalDescription: m.tacticalDescription
        })
      } catch (err) {
        console.warn(`[Valorant] Falha ao baixar mapa ${m.displayName}: ${err.message}`)
      }
    }

    writeFileEnsure(path.join(GAMES_DIR, 'valorant', 'maps.json'), JSON.stringify(saved, null, 2))
    console.log(`[Valorant] Baixados ${saved.length} mapas PNG em public/assets/games/valorant/maps/`)
  } catch (err) {
    console.warn(`[Valorant] API indisponível (${err.message}); mantendo fallback local.`)
  }
}

async function syncLolMeta() {
  try {
    const versions = await fetchJson('https://ddragon.leagueoflegends.com/api/versions.json')
    const latest = versions[0]
    writeFileEnsure(
      path.join(GAMES_DIR, 'lol', 'ddragon-meta.json'),
      JSON.stringify({ latestVersion: latest, syncedAt: new Date().toISOString(), source: 'https://ddragon.leagueoflegends.com' }, null, 2)
    )
    console.log(`[LoL] Metadata Data Dragon salvo (versão ${latest})`)
  } catch (err) {
    console.warn(`[LoL] Data Dragon indisponível (${err.message}).`)
  }
}

function buildManifest() {
  const entries = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (full !== path.join(ASSETS_DIR, 'manifest.json')) {
        const rel = path.relative(ASSETS_DIR, full).replace(/\\/g, '/')
        const parts = rel.split('/')
        const category = parts[0] === 'games' ? `game:${parts[1]}` : parts[0]
        const stat = fs.statSync(full)
        entries.push({ path: `/assets/${rel}`, category, bytes: stat.size })
      }
    }
  }
  walk(ASSETS_DIR)
  entries.sort((a, b) => a.path.localeCompare(b.path))
  const totalBytes = entries.reduce((sum, e) => sum + e.bytes, 0)
  const manifest = {
    generatedAt: new Date().toISOString(),
    totalFiles: entries.length,
    totalBytes,
    files: entries
  }
  writeFileEnsure(path.join(ASSETS_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2))
  console.log(`[Manifest] ${entries.length} arquivos registrados (${(totalBytes / 1024).toFixed(1)} KB total)`)
}

async function main() {
  ensureDir(GAMES_DIR)
  ensureDir(SOUNDS_DIR)
  buildGameSvgs()
  writeCs2Meta()
  buildSounds()
  await syncValorantMaps()
  await syncLolMeta()
  buildManifest()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
