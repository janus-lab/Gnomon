#!/usr/bin/env node
/**
 * Opening the Timeline and Track tabs with a large history, in headless Chromium:
 *   node scripts/profile-views.mjs [distDir] --dataset clean|inflated [--runs 3] [--throttle 4] [--profile out.cpuprofile]
 *
 * Datasets (kept apart, as asked after device test D18/D19):
 * - clean:    3 years x 10 ordinary logs a day (10,950 logs)
 * - inflated: 90 days x 10 ordinary logs, plus the last 7 days filled the way the
 *             D5 bug filled them: 20 bursts a day of 25 taps on a tracker that
 *             includes two others, tap k saving k copies (3,500 extra logs with
 *             up to 75 tags each)
 * For each tab switch: firstContent (the tab shows its content) and busy (until the
 * main thread had no long task for 500 ms). Median of --runs.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const arg = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const DATASET = arg('dataset', 'clean')
const RUNS = Number(arg('runs', 3))
const THROTTLE = Number(arg('throttle', 4))
const PROFILE = arg('profile', null)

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
  window.__long = []
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push({ start: e.startTime, end: e.startTime + e.duration }))).observe({ type: 'longtask', buffered: true })
  } catch (e) {}
}, { p: prefs, v: VERSION })
const page = await context.newPage()
page.on('pageerror', (e) => console.error('[page error]', e.message))
const cdp = await context.newCDPSession(page)
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 180000 })
  await page.waitForSelector('#textarea-capture-note', { state: 'attached', timeout: 180000 })
}
await page.goto(origin)
await boot()
const seeded = await page.evaluate(async (dataset) => {
  const bookId = (t) => {
    const d = new Date(t)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
  }
  const books = {}
  const add = (log) => (books[bookId(log.end)] = books[bookId(log.end)] || []).push(log)
  const now = Date.now()
  const days = dataset === 'clean' ? 1095 : 90
  for (let d = 0; d < days; d++)
    for (let i = 0; i < 10; i++) {
      const end = now - d * 86400000 - i * 3600000 - 60000
      add({ _id: `s${d}-${i}`, note: `#mood(${(i % 5) + 1}) #water(${i}) @bob +home a short note about the day`, end, start: end - 1000 })
    }
  if (dataset === 'inflated') {
    const unit = '#morning #water #mood(3)'
    for (let d = 0; d < 7; d++)
      for (let b = 0; b < 20; b++)
        for (let k = 1; k <= 25; k++) {
          const end = now - d * 86400000 - b * 1800000 - k * 1000
          add({ _id: `x${d}-${b}-${k}`, note: Array(k).fill(unit).join(' '), end, start: end })
        }
  }
  for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
  await window.NStorage.put('trackers.json', {
    morning: { tag: 'morning', label: 'Morning', type: 'tick', one_tap: true, include: '#water #mood(3)' },
    mood: { tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5 },
    water: { tag: 'water', label: 'Water', type: 'value' },
  })
  return Object.values(books).reduce((n, b) => n + b.length, 0)
}, DATASET)

// Pop-ups that open by themselves (for example "New Awards!") are closed first
const dismissOverlays = async () => {
  for (let i = 0; i < 3; i++) {
    const open = await page.evaluate(() => !!document.querySelector('.backdrop2 .backdrop-modal'))
    if (!open) return
    await page.locator('.backdrop2').getByText('Close', { exact: true }).last().click({ timeout: 3000 }).catch(() => page.keyboard.press('Escape'))
    await page.waitForTimeout(800)
  }
}
const measure = async (name, ready) => {
  await dismissOverlays()
  const t0 = await page.evaluate(() => {
    window.__long = []
    return performance.now()
  })
  // Route change through the app's router (what a tab tap does), so a busy page cannot
  // block the measurement start
  await page.evaluate((route) => {
    window.history.pushState({}, '', route)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, name === 'Timeline' ? '/timeline' : '/track')
  await page.waitForFunction(ready, null, { timeout: 120000, polling: 'raf' })
  const first = (await page.evaluate(() => performance.now())) - t0
  // busy: until no long task for 500 ms
  await page.waitForFunction(() => {
    const last = window.__long.length ? window.__long[window.__long.length - 1].end : 0
    return performance.now() - Math.max(last, window.__lastCheck || 0) > 500 || ((window.__lastCheck = window.__lastCheck || performance.now()), false)
  }, null, { timeout: 120000, polling: 100 })
  const busy = await page.evaluate((t) => {
    window.__lastCheck = 0
    const tasks = window.__long.filter((l) => l.end > t)
    return { busy: tasks.length ? Math.max(...tasks.map((l) => l.end)) - t : 0, longTaskMs: tasks.reduce((n, l) => n + (l.end - Math.max(l.start, t)), 0) }
  }, t0)
  return { firstContent: Math.round(first), busy: Math.round(busy.busy), longTaskMs: Math.round(busy.longTaskMs) }
}
const timelineReady = () => !!document.querySelector('.notes .px-4, .timeline-30')
const trackReady = () => !!document.querySelector('.tracker-board-button')

const runs = []
for (let r = 0; r < RUNS; r++) {
  await page.reload()
  await boot()
  await page.waitForTimeout(3000)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  if (PROFILE && r === RUNS - 1) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.start')
  }
  const timeline = await measure('Timeline', timelineReady)
  const track = await measure('Track', trackReady)
  if (PROFILE && r === RUNS - 1) fs.writeFileSync(PROFILE, JSON.stringify((await cdp.send('Profiler.stop')).profile))
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  runs.push({ timeline, track })
}
const med = (f) => {
  const v = runs.map(f).sort((a, b) => a - b)
  return v[Math.floor(v.length / 2)]
}
console.log(
  JSON.stringify(
    {
      dist,
      dataset: DATASET,
      logs: seeded,
      throttle: THROTTLE,
      median: {
        timeline: { firstContent: med((r) => r.timeline.firstContent), busy: med((r) => r.timeline.busy), longTaskMs: med((r) => r.timeline.longTaskMs) },
        track: { firstContent: med((r) => r.track.firstContent), busy: med((r) => r.track.busy), longTaskMs: med((r) => r.track.longTaskMs) },
      },
      runs,
    },
    null,
    1
  )
)
await browser.close()
server.close()
