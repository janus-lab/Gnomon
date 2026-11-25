#!/usr/bin/env node
/**
 * Colour scheme screenshots in headless Chromium:
 *   node scripts/theme-shots.mjs [distDir] [--out dir] [--schemes classic,evergreen] [--modes light,dark] [--no-boards]
 *
 * Seeds a few trackers and entries, then for every scheme and Light/Dark mode takes
 * Track, Settings (colour picker), Timeline and the tracker editor, and writes
 * contact sheets (one per screen: schemes down, modes across) to --out.
 * For reviewing designs; desktop Chromium, not the Android WebView.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const sopt = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const out = path.resolve(sopt('out', 'theme-shots'))
const SCHEMES = sopt('schemes', 'classic,evergreen,terracotta,plum,lagoon,ink').split(',')
const MODES = sopt('modes', 'light,dark').split(',')
const BOARDS = !args.includes('--no-boards')
fs.mkdirSync(out, { recursive: true })

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`
const prefs = { storageType: 'local', onboarded: true, alwaysLocate: true, theme: 'light', startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true }

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, permissions: ['geolocation'], geolocation: { latitude: 37.98, longitude: 23.72 } })
await context.addInitScript((p) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
}, prefs)
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
  await page.waitForSelector('#textarea-capture-note', { timeout: 90000, state: 'attached' })
  await page.waitForTimeout(1500)
}
const go = async (route) => {
  await page.evaluate((r) => {
    window.history.pushState({}, '', r)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, route)
  await page.waitForTimeout(1200)
}

await page.goto(origin)
await boot()
await page.evaluate(async (boards) => {
  await window.NStorage.put('trackers.json', {
    coffee: { tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕' },
    water: { tag: 'water', label: 'Water', type: 'value', uom: 'cup', one_tap: true, default: 1, color: '#2b8ac9', emoji: '💧' },
    mood: { tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5, color: '#6a5acd', emoji: '🙂' },
    walk: { tag: 'walk', label: 'Walk', type: 'timer', color: '#3cb371', emoji: '🚶' },
    sleep: { tag: 'sleep', label: 'Sleep', type: 'value', uom: 'hour', color: '#483d8b', emoji: '😴' },
    read: { tag: 'read', label: 'Read', type: 'tick', one_tap: true, color: '#cd853f', emoji: '📚' },
  })
  if (boards) await window.NStorage.put('boards.json', [
    { id: 'health', label: 'Health', elements: ['#water', '#sleep', '#walk'] },
    { id: 'mind', label: 'Mind', elements: ['#mood', '#read'] },
  ])
}, BOARDS)
await page.reload()
await boot()
for (const tag of ['coffee', 'coffee', 'water', 'read']) {
  await page.locator(`#tracker-${tag}`).first().click().catch(() => undefined)
  await page.waitForTimeout(700)
}
await page.waitForTimeout(2500)

const shots = {}
for (const scheme of SCHEMES) {
  for (const mode of MODES) {
    await page.evaluate(({ scheme, mode }) => {
      const raw = JSON.parse(localStorage.getItem('data/localDB/preferences'))
      raw.state = { ...raw.state, theme: mode, colorScheme: scheme }
      localStorage.setItem('data/localDB/preferences', JSON.stringify(raw))
    }, { scheme, mode })
    await page.goto(origin)
    await boot()
    const shoot = async (screen) => {
      const file = path.join(out, `${screen}-${scheme}-${mode}.png`)
      await page.screenshot({ path: file })
      ;(shots[screen] = shots[screen] || []).push({ scheme, mode, file })
    }
    await shoot('track')
    await go('/timeline')
    await shoot('timeline')
    await go('/settings')
    await page.locator('.color-scheme-picker').first().scrollIntoViewIfNeeded().catch(() => undefined)
    await page.evaluate(() => window.scrollBy(0, -140))
    await page.waitForTimeout(400)
    await shoot('settings')
    await go('/track')
    try {
      await page.locator('#tracker-mood').first().click({ timeout: 5000 })
      await page.waitForTimeout(900)
      await shoot('input')
    } catch (e) {
      errors.push(`input modal: ${e.message.split('\n')[0]}`)
    }
  }
}

// Contact sheets: schemes down, modes across
const sheet = await browser.newPage({ viewport: { width: 412 * MODES.length * 0.5 + 20, height: 800 } })
for (const [screen, list] of Object.entries(shots)) {
  const rows = SCHEMES.map(
    (s) => `<div style="display:flex;gap:4px;margin-bottom:4px">${MODES.map((m) => {
      const f = list.find((x) => x.scheme === s && x.mode === m)
      return f ? `<img src="data:image/png;base64,${fs.readFileSync(f.file).toString('base64')}" style="width:206px">` : ''
    }).join('')}<div style="writing-mode:vertical-rl;font:12px sans-serif">${s}</div></div>`
  ).join('')
  await sheet.setContent(`<body style="margin:4px;background:#888">${rows}</body>`)
  await sheet.screenshot({ path: path.join(out, `sheet-${screen}.png`), fullPage: true })
}
await browser.close()
server.close()
if (errors.length) console.log('ERRORS\n' + errors.join('\n'))
console.log(`shots in ${out}`)
