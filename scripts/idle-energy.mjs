/**
 * What Nomie does while nobody touches it: on screen and idle, and hidden (screen off or
 * app in the background). Headless Chromium on this machine, not a phone: the numbers
 * show how often the app wakes up and what keeps the screen redrawing, which is what
 * drains a battery; they are not milliwatts.
 *
 *   node scripts/idle-energy.mjs [distDir] --scenario quiet|busy [--idle 20] [--hidden 60] [--only track,dash]
 *
 * Scenarios:
 * - quiet: nothing running (the usual state when the phone is put away).
 * - busy:  a Timer tracker running, a workout running, AI insights switched on.
 *
 * Per screen (Track, Timeline, Dash, Goals, Plan, Workout), idle on screen:
 * - wakeups/min: timer and animation-frame callbacks the app ran, by source;
 * - script ms/min, style recalcs and layouts/min (CDP Performance metrics);
 * - endless animations: running CSS/Web animations with infinite iterations on a visible
 *   element. Each one makes the screen redraw at its full refresh rate for as long as it
 *   is shown (a still screen lets the phone drop to a low refresh rate).
 * Hidden: document.visibilityState is set to 'hidden' (and 'visibilitychange' sent, as
 * Android's WebView does when the screen goes off or the app goes to the background), then
 * the same counts over --hidden seconds. Chromium's own throttling of hidden pages is not
 * reproduced: this measures what the app itself asks for.
 *
 * --sync: sync turned on first (a local home-server relay, set up through the Sync screen). Hidden
 *   must then also mean no request to the relay and no live-connection traffic (SYNC.md §12).
 *
 * With --sync, the hidden phase also includes a network change (offline, then online) halfway.
 * --check: exit 1 when the app wakes up at all while hidden, shows an endless animation on
 * any screen, or sends any request off the device (the rules of CLAUDE.md I35; the
 * scenarios use no map, AI or installed plugin, which are allowed to use the network). Without it the exit code is always 0.
 * The JSON report is printed at the end.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import os from 'node:os'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const arg = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const SCENARIO = arg('scenario', 'quiet')
const IDLE_S = Number(arg('idle', 20))
const HIDDEN_S = Number(arg('hidden', 60))
const CHECK = args.includes('--check')
const SYNC = args.includes('--sync')
const only = arg('only', '') ? arg('only', '').split(',') : null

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
const prefs = {
  state: {
    storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'dark', startPage: 'track', language: 'en-us',
    hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true,
    ...(SCENARIO === 'busy' ? { ai: { enabled: true } } : {}),
  },
}

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 905 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await context.addInitScript(({ p, v }) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
  localStorage.setItem('usage-rebuilt-version', v)
}, { p: prefs, v: VERSION })
// Count every timer / animation-frame callback the page runs, by where it was scheduled
await context.addInitScript(() => {
  const w = window
  w.__wk = { on: false, by: {}, raf: 0 }
  const where = () => {
    const lines = (new Error().stack || '').split('\n').slice(3)
    const l = lines.find((x) => /\/assets\//.test(x)) || lines[0] || '?'
    return l.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+\/assets\//, '').replace(/\)$/, '')
  }
  const count = (key) => {
    if (!w.__wk.on) return
    w.__wk.by[key] = (w.__wk.by[key] || 0) + 1
  }
  const st = w.setTimeout.bind(w)
  const si = w.setInterval.bind(w)
  const raf = w.requestAnimationFrame.bind(w)
  w.setTimeout = (fn, ms, ...a) => {
    if (typeof fn !== 'function') return st(fn, ms, ...a)
    const key = `timeout ${ms || 0}ms ${where()}`
    return st((...x) => (count(key), fn(...x)), ms, ...a)
  }
  w.setInterval = (fn, ms, ...a) => {
    if (typeof fn !== 'function') return si(fn, ms, ...a)
    const key = `interval ${ms || 0}ms ${where()}`
    return si((...x) => (count(key), fn(...x)), ms, ...a)
  }
  w.requestAnimationFrame = (fn) => {
    const key = `raf ${where()}`
    return raf((t) => (count(key), w.__wk.on && w.__wk.raf++, fn(t)))
  }
  // Hidden, as when the screen goes off: our code reads these two
  w.__vis = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w.__vis })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => w.__vis === 'hidden' })
})

const page = await context.newPage()
const cdp = await context.newCDPSession(page)
await cdp.send('Performance.enable')
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('dialog', (d) => d.dismiss().catch(() => undefined))
// Requests that leave the device (the app is offline-first: there should be none)
const external = []
page.on('request', (r) => {
  const u = new URL(r.url())
  if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) external.push(u.hostname)
})

const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 120000 })
  await page.waitForSelector('#textarea-capture-note', { state: 'attached', timeout: 120000 })
  await page.waitForTimeout(800)
}
await page.goto(origin)
await boot()

await page.evaluate(async (busy) => {
  const now = Date.now()
  const day = 86400000
  const trackers = {
    coffee: { id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕' },
    water: { id: 't-water', tag: 'water', label: 'Water', type: 'value', uom: 'cup', default: 1, math: 'sum', color: '#2b8ac9', emoji: '💧' },
    mood: { id: 't-mood', tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 10, math: 'mean', color: '#6a5acd', emoji: '🙂' },
    focus: { id: 't-focus', tag: 'focus', label: 'Deep work', type: 'timer', uom: 'timer', color: '#0f766e', emoji: '🎯', ...(busy ? { started: now - 20 * 60000, timeTracked: 0 } : {}) },
    weight: { id: 't-weight', tag: 'weight', label: 'Weight', type: 'value', uom: 'kg', math: 'mean', color: '#475569', emoji: '⚖️' },
    curls: { id: 't-curls', tag: 'curls', label: 'Curls', type: 'exercise', uom: 'reps', math: 'sum', color: '#dc2626', emoji: '💪', exercise: { measures: ['reps', 'weight'], sets: true, weightUnit: 'kg', distanceUnit: 'km', defaults: { sets: 3, reps: 12, weight: 8 } } },
    upper: { id: 't-upper', tag: 'upper_body', label: 'Upper body', type: 'timer', uom: 'timer', color: '#7c3aed', emoji: '🏋️', ...(busy ? { started: now - 15 * 60000, timeTracked: 0 } : {}) },
  }
  await window.NStorage.put('trackers.json', trackers)
  await window.NStorage.put('boards.json', [{ id: 'daily', label: 'Daily', elements: ['#coffee', '#water', '#mood', '#focus', '#weight', '#curls', '#upper_body'] }])
  const bookId = (t) => {
    const d = new Date(t)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
  }
  const books = {}
  const add = (log) => (books[bookId(log.end)] = books[bookId(log.end)] || []).push(log)
  for (let d = 0; d < 60; d++) {
    const base = now - d * day
    add({ _id: `c${d}`, note: '#coffee', end: base - 3600000 * 3, start: base - 3600000 * 3 })
    add({ _id: `w${d}`, note: `#water(${(d % 4) + 2})`, end: base - 3600000 * 2, start: base - 3600000 * 2 })
    add({ _id: `m${d}`, note: `#mood(${(d % 7) + 3}) +work`, end: base - 3600000, start: base - 3600000 })
    add({ _id: `wt${d}`, note: `#weight(${(80 - (d % 9) / 3).toFixed(1)})`, end: base - 3600000 * 5, start: base - 3600000 * 5 })
  }
  for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
  const tok = (id) => ({ type: 'tracker', prefix: '#', id, raw: `#${id}` })
  const w = (id, type, tag, timeRange, size = 'sm') => ({ id, type, token: tok(tag), timeRange, size })
  await window.NStorage.put('dashboards.json', [
    { id: 'dash1', label: 'My Stats', widgets: [w('w1', 'value', 'water', 'today'), w('w2', 'value', 'mood', 'last-7'), w('w3', 'barchart', 'water', 'last-30', 'md'), w('w4', 'linechart', 'weight', 'last-30', 'md'), w('w5', 'habit', 'coffee', 'this-month', 'md'), { id: 'w9', type: 'workouts', timeRange: 'last-30', size: 'sm' }] },
  ])
  await window.NStorage.put('goals.json', [{ id: 'g1', tag: '#water', duration: 'day', target: 8, comparison: 'gte' }])
  const A = (id, tag, start, duration) => ({ id, trackerId: trackers[tag].id, trackerTag: tag, start, duration, days: 127, from: '2026-01-01', created: 1, updated: 1 })
  await window.NStorage.put('plan.json', { schema: 1, activities: { a1: A('a1', 'coffee', 7 * 60, 10), a2: A('a2', 'focus', 9 * 60, 120) } })
  await window.NStorage.put('exercise.json', {
    schema: 1,
    sessions: busy ? { s1: { id: 's1', routineId: 'r1', timer: { trackerId: 't-upper', tag: 'upper_body' }, startedAt: now - 15 * 60000, pausedMs: 0, entries: [], updated: now } } : {},
    recent: {},
    settings: {},
    routines: { r1: { id: 'r1', timer: { trackerId: 't-upper', tag: 'upper_body' }, exercises: [{ trackerId: 't-curls', tag: 'curls' }], created: now - day, updated: now - day } },
  })
  localStorage.setItem('last-known-board', 'daily')
}, SCENARIO === 'busy')
await page.reload()
await boot()
await page.reload()
await boot()

// --sync: turn sync on through the Sync screen, with a local relay
let syncRelay = null
const relayTraffic = []
if (SYNC) {
  const { startRelay } = await import('../relay/node/server.mjs')
  syncRelay = await startRelay({ data: fs.mkdtempSync(path.join(os.tmpdir(), 'nomie-energy-relay-')), port: 0, host: '127.0.0.1', quiet: true })
  page.on('request', (r) => r.url().startsWith(syncRelay.url) && relayTraffic.push({ t: Date.now(), what: `${r.method()} ${new URL(r.url()).pathname}` }))
  page.on('websocket', (ws) => {
    relayTraffic.push({ t: Date.now(), what: 'WS open' })
    ws.on('framesent', () => relayTraffic.push({ t: Date.now(), what: 'WS sent' }))
    ws.on('framereceived', () => relayTraffic.push({ t: Date.now(), what: 'WS received' }))
  })
  await page.goto(`${origin}/settings`)
  await page.waitForSelector('#settings-sync', { timeout: 60000 })
  await page.waitForTimeout(1200)
  await page.locator('#settings-sync').tap()
  await page.locator('[data-sync-view="off"]').waitFor({ timeout: 15000 })
  await page.locator('[data-sync-view]').getByText('Set up on this device', { exact: true }).tap()
  await page.locator('input[placeholder^="https://nomie-sync"]').fill(syncRelay.url)
  await page.locator('[data-sync-view] button', { hasText: 'Set up sync' }).tap()
  await page.locator('[data-sync-view="on"]').waitFor({ timeout: 30000 })
  await page.waitForFunction(() => /Up to date/.test(document.querySelector('[data-sync-view]')?.textContent || ''), null, { timeout: 30000 })
  console.error('sync: on (local relay)')
  await page.goto(origin)
  await boot()
}

const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
const endless = () =>
  page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect && a.effect.getComputedTiming().iterations === Infinity)
      .filter((a) => {
        const el = a.effect.target
        if (!el || !el.isConnected) return false
        const r = el.getBoundingClientRect()
        const visible = el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true
        return visible && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight
      })
      .map((a) => `${a.animationName || a.id || 'animation'} on ${(a.effect.target.className?.baseVal ?? a.effect.target.className) || a.effect.target.tagName}`.slice(0, 90))
  )
const window_ = async (seconds) => {
  await page.evaluate(() => {
    window.__wk.by = {}
    window.__wk.raf = 0
    window.__wk.on = true
  })
  const m0 = await metrics()
  await page.waitForTimeout(seconds * 1000)
  const m1 = await metrics()
  const wk = await page.evaluate(() => {
    window.__wk.on = false
    return window.__wk.by
  })
  const perMin = (v) => Math.round((v * 60) / seconds * 10) / 10
  const total = Object.values(wk).reduce((n, v) => n + v, 0)
  return {
    wakeupsPerMin: perMin(total),
    scriptMsPerMin: perMin((m1.ScriptDuration - m0.ScriptDuration) * 1000),
    taskMsPerMin: perMin((m1.TaskDuration - m0.TaskDuration) * 1000),
    recalcPerMin: perMin(m1.RecalcStyleCount - m0.RecalcStyleCount),
    layoutsPerMin: perMin(m1.LayoutCount - m0.LayoutCount),
    sources: Object.fromEntries(Object.entries(wk).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k.slice(0, 110), perMin(v)])),
  }
}

const TAB_OF = { timeline: 'Timeline', dash: 'Dash', goals: 'Goals', plan: 'Plan', workout: 'Workout' }
const screens = ['track', 'timeline', 'dash', 'goals', 'plan', 'workout'].filter((s) => !only || only.includes(s))
const report = { scenario: SCENARIO, dist: path.basename(dist), idleSeconds: IDLE_S, hiddenSeconds: HIDDEN_S, screens: {}, hidden: null, errors }
for (const s of screens) {
  await page.goto(origin)
  await boot()
  if (TAB_OF[s]) {
    const tab = page.locator('#app-tabs .tab-wrap', { hasText: TAB_OF[s] }).first()
    await tab.tap({ timeout: 8000 }).catch(async (e) => {
      // something covers the tab bar (a start-up popup): note it, close it, try again
      await page.screenshot({ path: `/tmp/idle-energy-${s}-blocked.png` })
      errors.push(`${s}: tab tap blocked (${e.message.split('\n')[0]})`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(800)
      await tab.tap({ timeout: 8000, force: true })
    })
  }
  await page.waitForTimeout(4000) // loaded and settled
  const r = await window_(IDLE_S)
  r.endlessAnimations = await endless()
  report.screens[s] = r
  console.error(`${s}: ${r.wakeupsPerMin} wakeups/min, ${r.scriptMsPerMin} script ms/min, ${r.endlessAnimations.length} endless animations`)
}
// Hidden on Track (where the app usually is when the phone is put away)
await page.goto(origin)
await boot()
await page.waitForTimeout(3000)
await page.evaluate(() => {
  window.__vis = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
})
await page.waitForTimeout(500)
const hiddenFrom = Date.now()
// With --sync: halfway, the network changes (Wi-Fi <-> mobile data) while the screen is off.
// Sent from here, not a page timer; the app must not sync until it is shown (ready build)
const netSwitch = SYNC
  ? setTimeout(() => page.evaluate(() => { window.dispatchEvent(new Event('offline')); window.dispatchEvent(new Event('online')) }).catch(() => undefined), (HIDDEN_S * 1000) / 2)
  : null
report.hidden = await window_(HIDDEN_S)
clearTimeout(netSwitch)
const hiddenTo = Date.now()
if (SYNC) report.hidden.relayTraffic = relayTraffic.filter((x) => x.t >= hiddenFrom && x.t <= hiddenTo).map((x) => x.what)
// Coming back (screen on): what the app does in the first 5 s
await page.evaluate(() => {
  window.__wk.by = {}
  window.__wk.on = true
})
const r0 = await metrics()
await page.evaluate(() => {
  window.__vis = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
})
await page.waitForTimeout(5000)
const r1 = await metrics()
report.resume = {
  scriptMs: Math.round((r1.ScriptDuration - r0.ScriptDuration) * 1000),
  recalcs: r1.RecalcStyleCount - r0.RecalcStyleCount,
  layouts: r1.LayoutCount - r0.LayoutCount,
  callbacks: await page.evaluate(() => ((window.__wk.on = false), window.__wk.by)),
}
report.externalRequests = [...new Set(external)]
if (SYNC) {
  report.resume.relayTraffic = relayTraffic.filter((x) => x.t > hiddenTo).map((x) => x.what)
  console.error(`sync: hidden ${report.hidden.relayTraffic.length} relay messages; on resume: ${[...new Set(report.resume.relayTraffic)].join(', ')}`)
}
console.error(`resume: ${report.resume.scriptMs} script ms in 5 s; external hosts: ${report.externalRequests.join(', ') || 'none'}`)
console.error(`hidden: ${report.hidden.wakeupsPerMin} wakeups/min, ${report.hidden.scriptMsPerMin} script ms/min`)
const problems = []
if (report.hidden.wakeupsPerMin > 0) problems.push(`hidden: ${report.hidden.wakeupsPerMin} wakeups/min (${Object.keys(report.hidden.sources).join('; ')})`)
if (SYNC && report.hidden.relayTraffic.length) problems.push(`hidden: relay traffic ${report.hidden.relayTraffic.join(', ')}`)
if (report.externalRequests.length) problems.push(`requests that leave the device: ${report.externalRequests.join(', ')}`)
for (const [s, r] of Object.entries(report.screens)) if (r.endlessAnimations.length) problems.push(`${s}: endless animations: ${r.endlessAnimations.join('; ')}`)
report.problems = problems
console.log(JSON.stringify(report, null, 1))
for (const p of problems) console.error(`PROBLEM ${p}`)
await browser.close()
if (syncRelay) await syncRelay.close()
server.close()
if (CHECK && problems.length) process.exit(1)
