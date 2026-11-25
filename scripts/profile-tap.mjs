#!/usr/bin/env node
/**
 * Tracker tap timing and duplicate check in headless Chromium:
 *   node scripts/profile-tap.mjs [distDir] [--days 90] [--per-day 10] [--taps 20] [--throttle 4]
 *
 * Seeds history, adds a Save-on-tap tracker, then:
 * 1. taps its button --taps times, one at a time, and measures per tap
 *    - write: tap until the book write finished (Storage.put resolved)
 *    - saved: tap until the "Saved" message is visible
 * 2. taps it 10 times as fast as possible and counts the stored entries and
 *    #coffee instances (device test D5 end to end).
 * Prints median and 95th percentile. Desktop Chromium with CPU throttling: compare
 * builds here, confirm on the phone with Settings > Data > Save timings.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const opt = (n, d) => (args.indexOf(`--${n}`) > -1 ? Number(args[args.indexOf(`--${n}`) + 1]) : d)
const DAYS = opt('days', 90)
const PER_DAY = opt('per-day', 10)
const TAPS = opt('taps', 20)
const THROTTLE = opt('throttle', 4)

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const prefs = { state: { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true } }

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 905 }, isMobile: true, hasTouch: true })
await context.addInitScript(({ p, v }) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
  localStorage.setItem('usage-rebuilt-version', v)
}, { p: prefs, v: VERSION })
const page = await context.newPage()
page.on('pageerror', (e) => console.error('[page error]', e.message))
const cdp = await context.newCDPSession(page)
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 120000 })
  await page.waitForSelector('#textarea-capture-note', { state: 'attached', timeout: 120000 })
  await page.waitForTimeout(1500)
}
await page.goto(origin)
await boot()
await page.evaluate(async ({ days, perDay }) => {
  const bookId = (t) => {
    const d = new Date(t)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
  }
  const books = {}
  const now = Date.now()
  for (let d = 1; d < days; d++)
    for (let i = 0; i < perDay; i++) {
      const end = now - d * 86400000 - i * 3600000
      ;(books[bookId(end)] = books[bookId(end)] || []).push({ _id: `s${d}-${i}`, note: `#mood(${(i % 5) + 1}) #water note ${i}`, end })
    }
  for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
  await window.NStorage.put('trackers.json', {
    coffee: { tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, emoji: '☕' },
    mood: { tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5 },
    water: { tag: 'water', label: 'Water', type: 'tick' },
  })
}, { days: DAYS, perDay: PER_DAY })
await page.reload()
await boot()
// Record when each book write finishes (LedgerStore uses the same Storage object)
await page.evaluate(() => {
  window.__puts = []
  const put = window.NStorage.put.bind(window.NStorage)
  window.NStorage.put = async (p, v) => {
    const r = await put(p, v)
    if (/^data\/books\/[^_]+$/.test(p)) window.__puts.push(performance.now())
    return r
  }
})
await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
const button = page.locator('#tracker-coffee').first()
await button.waitFor({ timeout: 20000 })

const writes = []
const saved = []
for (let i = 0; i < TAPS; i++) {
  const before = await page.evaluate(() => window.__puts.length)
  await page.evaluate(() => (window.__tap = performance.now()))
  await button.click()
  const t = await page.waitForFunction(
    (n) => {
      const toast = [...document.querySelectorAll('*')].some((e) => e.childElementCount === 0 && /^Saved:/.test(e.textContent || '') && e.getBoundingClientRect().height > 0)
      return window.__puts.length > n && toast ? { write: window.__puts[n] - window.__tap, saved: performance.now() - window.__tap } : false
    },
    before,
    { timeout: 30000, polling: 'raf' }
  )
  const v = await t.jsonValue()
  writes.push(v.write)
  saved.push(v.saved)
  await page.waitForTimeout(2600) // let the toast go
}
const stat = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return { median: Math.round(s[Math.floor(s.length / 2)]), p95: Math.round(s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]) }
}

// Rapid taps: 10 as fast as possible
const count = async () =>
  page.evaluate(async () => {
    const keys = (await window.NStorage.list()).filter((k) => /^data\/books\/[^_]+$/.test(`${k}`.replace(/^.*?(data\/books)/, '$1')))
    let logs = 0
    let coffee = 0
    for (const k of keys) {
      const book = (await window.NStorage.get(`${k}`.replace(/^.*?(data\/books)/, '$1'))) || []
      for (const l of book) if (/#coffee\b/.test(l.note)) {
        logs++
        coffee += (l.note.match(/#coffee\b/g) || []).length
      }
    }
    return { logs, coffee }
  })
const beforeRapid = await count()
for (let i = 0; i < 10; i++) await button.click({ delay: 0 })
await page.waitForTimeout(8000)
const afterRapid = await count()

console.log(
  JSON.stringify(
    {
      dist,
      throttle: THROTTLE,
      taps: TAPS,
      tapToWriteMs: stat(writes),
      tapToSavedMs: stat(saved),
      rapid10: { entries: afterRapid.logs - beforeRapid.logs, coffeeInstances: afterRapid.coffee - beforeRapid.coffee },
    },
    null,
    1
  )
)
await browser.close()
server.close()
