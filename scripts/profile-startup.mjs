#!/usr/bin/env node
/**
 * Startup and save profiling in headless Chromium (Playwright).
 *
 *   node scripts/profile-startup.mjs <distDir> [--days 1095] [--per-day 10] [--runs 5] [--throttle 4]
 *
 * Serves <distDir>, seeds Nomie with <days> x <per-day> logs through the app's own
 * storage (window.NStorage), then reloads <runs> times and reports, per run:
 * - boot: navigation start until the splash screen is gone and the app is shown
 * - interactive: until the capture box is usable
 * - heap: JS heap in MB 5 s after boot
 * - longTasks: number and total time of main-thread tasks over 50 ms during boot
 * - save: Ctrl+Enter in the capture box until the "Saved" toast appears
 * CPU throttling (default 4x) roughly approximates a mid-range phone. This is a
 * desktop Chromium, not the Android WebView: use it to compare builds, and
 * confirm on a device (see docs/TESTING.md).
 * Needs PLAYWRIGHT_BROWSERS_PATH with chromium-headless-shell installed.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] || 'dist')
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i > -1 ? Number(args[i + 1]) : def
}
const DAYS = opt('days', 1095)
const PER_DAY = opt('per-day', 10)
const RUNS = opt('runs', 5)
const THROTTLE = opt('throttle', 4)
// --rebuild 1: measure the first start after an app update (5-year usage rebuild runs)
const REBUILD = opt('rebuild', 0) === 1
const VERSION = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')).version

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown' }
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const prefs = {
  state: { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', language: 'en-us', weekStarts: 'sunday', hideBackupMessage: true, backupDays: -1 },
}

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 915 } })
await context.addInitScript(({ p, version, rebuild }) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
  // normal start: the once-per-version usage rebuild is already done
  if (rebuild) localStorage.removeItem('usage-rebuilt-version')
  else localStorage.setItem('usage-rebuilt-version', version)
  window.__longTasks = []
  try {
    new PerformanceObserver((list) => list.getEntries().forEach((e) => window.__longTasks.push(e.duration))).observe({ type: 'longtask', buffered: true })
  } catch (e) {}
}, { p: prefs, version: VERSION, rebuild: REBUILD })
const page = await context.newPage()
const cdp = await context.newCDPSession(page)
page.on('pageerror', (e) => console.error('[page error]', e.message))
page.on('console', (m) => m.type() === 'error' && console.error('[console error]', m.text().slice(0, 300)))

const waitBoot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 120000 })
  const boot = await page.evaluate(() => performance.now())
  await page.waitForSelector('#textarea-capture-note', { timeout: 120000 })
  const interactive = await page.evaluate(() => performance.now())
  return { boot, interactive }
}

// Seed
await page.goto(origin)
await waitBoot()
const seeded = await page.evaluate(
  async ({ days, perDay }) => {
    const bookId = (t) => {
      const d = new Date(t)
      const p = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
    }
    const books = {}
    const now = Date.now()
    for (let d = 0; d < days; d++) {
      const day = now - d * 86400000
      for (let i = 0; i < perDay; i++) {
        const end = day - i * 3600000
        const id = bookId(end)
        ;(books[id] = books[id] || []).push({ _id: `s${d}-${i}`, note: `#mood(${(i % 5) + 1}) #water(${i}) @bob +home a short note`, end, start: end - 1000, source: 'n6' })
      }
    }
    for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
    await window.NStorage.put('trackers.json', { mood: { tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5 }, water: { tag: 'water', label: 'Water', type: 'tick' } })
    return Object.values(books).reduce((n, b) => n + b.length, 0)
  },
  { days: DAYS, perDay: PER_DAY }
)

await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
const runs = []
for (let r = 0; r < RUNS; r++) {
  await page.reload()
  const { boot, interactive } = await waitBoot()
  await page.waitForTimeout(5000)
  const after = await page.evaluate(() => ({
    heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
    longTasks: window.__longTasks.length,
    longTaskMs: window.__longTasks.reduce((a, b) => a + b, 0),
  }))
  // Save one log through the capture box
  // (the capture box auto-resizes, so Playwright never sees it as stable: force)
  let save = null
  try {
    await page.fill('#textarea-capture-note', `#mood(4) profile run ${r}`, { force: true, timeout: 10000 })
    await page.focus('#textarea-capture-note', { timeout: 5000 })
    const t0 = Date.now()
    await page.keyboard.press('Control+Enter')
    await page.waitForSelector('text=/Saved:/', { timeout: 30000 })
    save = Date.now() - t0
  } catch (e) {
    console.error('save measurement skipped:', e.message.split('\n')[0])
  }
  runs.push({ boot: Math.round(boot), interactive: Math.round(interactive), heapMB: after.heap && +after.heap.toFixed(1), longTasks: after.longTasks, longTaskMs: Math.round(after.longTaskMs), saveMs: save })
}
const median = (k) => {
  const v = runs.map((r) => r[k]).filter((x) => x !== null).sort((a, b) => a - b)
  return v.length ? v[Math.floor(v.length / 2)] : null
}
if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT })
console.log(JSON.stringify({ dist, logs: seeded, throttle: THROTTLE, rebuild: REBUILD, runs, median: Object.fromEntries(['boot', 'interactive', 'heapMB', 'longTasks', 'longTaskMs', 'saveMs'].map((k) => [k, median(k)])) }, null, 1))
await browser.close()
server.close()
