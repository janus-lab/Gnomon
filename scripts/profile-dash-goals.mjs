#!/usr/bin/env node
/**
 * Opening Dash and Goals with a large history, in headless Chromium (desktop, CPU throttled):
 *   node scripts/profile-dash-goals.mjs [distDir] [--runs 3] [--throttle 4] [--profile out.cpuprofile]
 *
 * Data: 2 years x 12 logs a day (8,760 logs) over 6 trackers, a dashboard of 12 widgets
 * (value, bar/line charts over week/month/year, streak, last used, min/max, what time,
 * positivity, habit) and 8 goals (day/week/month).
 * For each: allContent = every widget/goal shows its content (no spinner), busy = until
 * the main thread had no long task for 500 ms. Median of --runs. Not phone numbers.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const arg = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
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
page.on('pageerror', (e) => console.error('[page error]', e.message, (e.stack || '').split('\n').slice(1, 3).join(' | ')))
const cdp = await context.newCDPSession(page)
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 180000 })
  await page.waitForSelector('#textarea-capture-note', { state: 'attached', timeout: 180000 })
}
await page.goto(origin)
await page.goto(origin)
await boot()
const seeded = await page.evaluate(async () => {
  const bookId = (t) => {
    const d = new Date(t)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
  }
  const books = {}
  const add = (log) => (books[bookId(log.end)] = books[bookId(log.end)] || []).push(log)
  const now = Date.now()
  for (let d = 0; d < 730; d++)
    for (let i = 0; i < 12; i++) {
      const end = now - d * 86400000 - i * 3000000 - 60000
      const notes = [`#mood(${(i % 5) + 1}) feeling ok`, `#water(${i % 4 + 1})`, '#coffee', `#sleep(${25000 + i * 100})`, `#steps(${3000 + i * 400}) +walk`, `#weight(${80 - (d % 30) / 10})`]
      add({ _id: `s${d}-${i}`, note: notes[i % 6], end, start: end - 1000, score: i % 3 - 1 })
    }
  for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
  await window.NStorage.put('trackers.json', {
    mood: { tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5, math: 'mean' },
    water: { tag: 'water', label: 'Water', type: 'value', math: 'sum' },
    coffee: { tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true },
    sleep: { tag: 'sleep', label: 'Sleep', type: 'timer', uom: 'timer' },
    steps: { tag: 'steps', label: 'Steps', type: 'value', math: 'sum' },
    weight: { tag: 'weight', label: 'Weight', type: 'value', math: 'mean', uom: 'kg' },
  })
  const tok = (id) => ({ type: 'tracker', prefix: '#', id, raw: `#${id}` })
  const w = (id, type, tag, timeRange, size = 'sm') => ({ id, type, token: tok(tag), timeRange, size })
  await window.NStorage.put('dashboards.json', [
    {
      id: 'dash1',
      label: 'My Stats',
      widgets: [
        w('w1', 'value', 'water', 'today'),
        w('w2', 'value', 'mood', 'last-7'),
        w('w3', 'barchart', 'steps', 'last-30', 'md'),
        w('w4', 'linechart', 'weight', 'last-365', 'lg'),
        w('w5', 'habit', 'coffee', 'this-month', 'md'),
        w('w6', 'last-used', 'sleep', 'today'),
        w('w7', 'min-max', 'mood', 'last-90'),
        w('w8', 'note', 'mood', 'last-30'),
        { id: 'w9', type: 'positivity', timeRange: 'last-30', size: 'sm' },
        w('w10', 'habit', 'water', 'this-week', 'md'),
        w('w11', 'barchart', 'sleep', 'this-year', 'md'),
        w('w12', 'value', 'steps', 'this-month'),
      ],
    },
  ])
  await window.NStorage.put('goals.json', [
    { id: 'g1', tag: '#water', duration: 'day', target: 8, comparison: 'gte' },
    { id: 'g2', tag: '#coffee', duration: 'day', target: 3, comparison: 'lte' },
    { id: 'g3', tag: '#steps', duration: 'day', target: 10000, comparison: 'gte' },
    { id: 'g4', tag: '#mood', duration: 'day', target: 3, comparison: 'gte', usedailyaverage: true },
    { id: 'g5', tag: '#water', duration: 'week', target: 50, comparison: 'gte' },
    { id: 'g6', tag: '#steps', duration: 'week', target: 70000, comparison: 'gte' },
    { id: 'g7', tag: '#coffee', duration: 'month', target: 60, comparison: 'lte' },
    { id: 'g8', tag: '#sleep', duration: 'day', target: 25000, comparison: 'gte' },
  ])
  return Object.values(books).reduce((n, b) => n + b.length, 0)
})

const dismissOverlays = async () => {
  for (let i = 0; i < 3; i++) {
    const open = await page.evaluate(() => !!document.querySelector('.backdrop2 .backdrop-modal'))
    if (!open) return
    await page.locator('.backdrop2').getByText('Close', { exact: true }).last().click({ timeout: 3000 }).catch(() => page.keyboard.press('Escape'))
    await page.waitForTimeout(800)
  }
}
const measure = async (route, ready) => {
  await dismissOverlays()
  const t0 = await page.evaluate(() => {
    window.__long = []
    return performance.now()
  })
  await page.evaluate((route) => {
    window.history.pushState({}, '', route)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, route)
  await page.waitForFunction(ready, null, { timeout: 120000, polling: 'raf' })
  const first = (await page.evaluate(() => performance.now())) - t0
  await page.waitForFunction(() => {
    const last = window.__long.length ? window.__long[window.__long.length - 1].end : 0
    return performance.now() - Math.max(last, window.__lastCheck || 0) > 500 || ((window.__lastCheck = window.__lastCheck || performance.now()), false)
  }, null, { timeout: 120000, polling: 100 })
  const busy = await page.evaluate((t) => {
    window.__lastCheck = 0
    const tasks = window.__long.filter((l) => l.end > t)
    return { busy: tasks.length ? Math.max(...tasks.map((l) => l.end)) - t : 0, longTaskMs: tasks.reduce((n, l) => n + (l.end - Math.max(l.start, t)), 0) }
  }, t0)
  return { allContent: Math.round(first), busy: Math.round(busy.busy), longTaskMs: Math.round(busy.longTaskMs) }
}
// Every widget shows content: a widget frame without a spinner, 12 of them
const dashReady = () => {
  const ws = document.querySelectorAll('#widget-grid .widget-main')
  return ws.length === 12 && [...ws].every((w) => !w.querySelector(':scope > div > .wrapper') && w.textContent.trim().length + w.querySelectorAll('svg,canvas').length > 0)
}
const goalsReady = () => document.querySelectorAll('main .title-progress').length === 5
const off = async () => {
  await page.evaluate(() => {
    window.history.pushState({}, '', '/track')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.waitForTimeout(1500)
}
const runs = []
for (let r = 0; r < RUNS; r++) {
  await page.goto(origin + '/track')
  await boot()
  await page.waitForTimeout(3000)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  if (PROFILE && r === RUNS - 1) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.start')
  }
  const dash = await measure('/dashboard', dashReady)
  await off()
  const goals = await measure('/goals', goalsReady)
  await off()
  const dashAgain = await measure('/dashboard', dashReady)
  if (PROFILE && r === RUNS - 1) fs.writeFileSync(PROFILE, JSON.stringify((await cdp.send('Profiler.stop')).profile))
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  runs.push({ dash, goals, dashAgain })
}
const med = (k, f) => {
  const v = runs.map((r) => r[k][f]).sort((a, b) => a - b)
  return v[Math.floor(v.length / 2)]
}
const summary = {}
for (const k of ['dash', 'goals', 'dashAgain']) summary[k] = { allContent: med(k, 'allContent'), busy: med(k, 'busy'), longTaskMs: med(k, 'longTaskMs') }
console.log(JSON.stringify({ dist, logs: seeded, throttle: THROTTLE, median: summary, runs }, null, 1))
await page.screenshot({ path: '/tmp/dash-after.png' })
await browser.close()
server.close()
