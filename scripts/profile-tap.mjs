#!/usr/bin/env node
/**
 * Tracker tap timing and duplicate check in headless Chromium:
 *   node scripts/profile-tap.mjs [distDir] [--days 90] [--per-day 10] [--taps 20] [--throttle 4]
 *        [--kind simple|complex|location] [--profile out.cpuprofile] [--no-rapid] [--warm 60]
 *
 * --warm N: save N entries first (one every 300 ms), like a longer session, then measure.
 * idleBusyMs: main-thread work during 5 idle seconds after the taps (should be near 0).
 *
 * --kind simple: a tick tracker with Save on tap (#coffee)
 * --kind complex: Save on tap with included tags, a value, a person and a context
 * --kind location: the simple tracker with "always locate" on (geolocation answered by
 *   Chromium at once: the phone's GPS time is not part of this measurement)
 * --locate on: "always locate" on for any kind (the app's default setting is on)
 * --geo-delay N: answer location requests like the Android WebView does: a new fix after
 *   N ms, or a timeout error when N is longer than the request's timeout. A position younger
 *   than the request's maximumAge is answered at once (as Chromium does).
 * --geo-cold: before every tap, forget all cached positions (a save made more than two
 *   minutes after the last location lookup)
 * Per-step times come from the app's own Save timings (Settings > Data > Save timings).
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
const sopt = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const KIND = sopt('kind', 'simple')
const PROFILE = sopt('profile', null)
const RAPID = !args.includes('--no-rapid')
const WARM = opt('warm', 0)
const TRACE = sopt('trace', null)
const TAG = KIND === 'complex' ? 'meal' : 'coffee'
const LOCATE = KIND === 'location' || sopt('locate', 'off') === 'on'
const GEO_DELAY = opt('geo-delay', -1)
const GEO_COLD = args.includes('--geo-cold')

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
const prefs = { state: { storageType: 'local', onboarded: true, alwaysLocate: LOCATE, theme: 'light', startPage: 'track', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true } }

const browser = await chromium.launch()
const context = await browser.newContext({
  serviceWorkers: 'block',
  viewport: { width: 412, height: 905 },
  isMobile: true,
  hasTouch: true,
  permissions: ['geolocation'],
  geolocation: { latitude: 37.9838, longitude: 23.7275 },
})
await context.addInitScript(({ p, v }) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
  localStorage.setItem('usage-rebuilt-version', v)
}, { p: prefs, v: VERSION })
if (GEO_DELAY >= 0) {
  await context.addInitScript((delay) => {
    let last = null
    const geo = {
      getCurrentPosition(ok, fail, options = {}) {
        const now = Date.now()
        if (last && options.maximumAge && now - last.timestamp <= options.maximumAge) return setTimeout(() => ok(last), 0)
        const timeout = options.timeout ?? Infinity
        if (delay > timeout) return setTimeout(() => fail && fail({ code: 3, message: 'Timeout expired' }), timeout)
        setTimeout(() => {
          last = { coords: { latitude: 37.9838, longitude: 23.7275, accuracy: 30 }, timestamp: Date.now() }
          ok(last)
        }, delay)
      },
      watchPosition() { return 0 },
      clearWatch() {},
    }
    Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true })
    window.__forgetPositions = () => { last = null; localStorage.removeItem('loc-cache') }
  }, GEO_DELAY)
}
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
    meal: { tag: 'meal', label: 'Meal', type: 'tick', one_tap: true, emoji: '🍽', include: '#water #protein(25) #mood(4) @bob +home ate together' },
    protein: { tag: 'protein', label: 'Protein', type: 'value', uom: 'num' },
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
if (WARM) {
  const warmButton = page.locator(`#tracker-${TAG}`).first()
  await warmButton.waitFor({ timeout: 20000 })
  for (let i = 0; i < WARM; i++) {
    await warmButton.tap()
    await page.waitForTimeout(300)
  }
  await page.waitForTimeout(4000)
}
await page.evaluate(() => {
  localStorage.removeItem('nomie-save-timings')
  // Tap to feedback: from the click event's own time until the frame that shows the
  // pending badge (builds without the badge report nothing)
  window.__feedback = []
  let clickAt = 0
  document.addEventListener('click', (e) => (clickAt = e.timeStamp), true)
  new MutationObserver(() => {
    if (!clickAt || !document.querySelector('.save-badge.pending')) return
    const from = clickAt
    clickAt = 0
    requestAnimationFrame(() => setTimeout(() => window.__feedback.push(performance.now() - from), 0))
  }).observe(document.body, { childList: true, subtree: true, characterData: true })
})
await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
if (PROFILE) {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  await cdp.send('Profiler.start')
}
if (TRACE) await browser.startTracing(page, { path: TRACE, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing'] })
const button = page.locator(`#tracker-${TAG}`).first()
await button.waitFor({ timeout: 20000 })

// Stored entries with the tracker's tag (and how many have a position)
const count = async () =>
  page.evaluate(async (re) => {
    const keys = (await window.NStorage.list()).filter((k) => /^data\/books\/[^_]+$/.test(`${k}`.replace(/^.*?(data\/books)/, '$1')))
    let logs = 0
    let tagged = 0
    let located = 0
    for (const k of keys) {
      const book = (await window.NStorage.get(`${k}`.replace(/^.*?(data\/books)/, '$1'))) || []
      for (const l of book) if (new RegExp(re, 'g').test(l.note)) {
        logs++
        if (l.lat && l.lng) located++
        tagged += (l.note.match(new RegExp(re, 'g')) || []).length
      }
    }
    return { logs, tagged, located }
  }, `#${TAG}\\b`)
const beforeTaps = await count()
const writes = []
const saved = []
for (let i = 0; i < TAPS; i++) {
  const before = await page.evaluate(() => window.__puts.length)
  if (GEO_COLD) await page.evaluate(() => window.__forgetPositions && window.__forgetPositions())
  await page.evaluate(() => (window.__tap = performance.now()))
  await button.tap()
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
if (TRACE) await browser.stopTracing()
if (PROFILE) {
  const { profile } = await cdp.send('Profiler.stop')
  fs.writeFileSync(PROFILE, JSON.stringify(profile))
}
await page.waitForTimeout(500)
await cdp.send('Performance.enable')
const taskMs = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000
const idleStart = await taskMs()
await page.waitForTimeout(5000)
const idleBusyMs = Math.round((await taskMs()) - idleStart)
const recorded = await page.evaluate(() => JSON.parse(localStorage.getItem('nomie-save-timings') || '[]'))
const feedback = await page.evaluate(() => window.__feedback)
const stat = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return { median: Math.round(s[Math.floor(s.length / 2)]), p95: Math.round(s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]) }
}

// Entries from the timed taps that have a position (stored, after the idle wait)
const afterTaps = await count()
// Rapid taps: 10 as fast as possible
let rapid10 = null
if (RAPID) {
  const before = await count()
  for (let i = 0; i < 10; i++) await button.click({ delay: 0 })
  await page.waitForTimeout(8000)
  const after = await count()
  rapid10 = { entries: after.logs - before.logs, instances: after.tagged - before.tagged }
}
const steps = {}
for (const r of recorded) for (const [k, v] of Object.entries(r.steps || {})) (steps[k] = steps[k] || []).push(v)

const result = {
      dist,
      kind: KIND,
      locate: LOCATE,
      geoDelayMs: GEO_DELAY >= 0 ? GEO_DELAY : 'instant',
      geoCold: GEO_COLD,
      throttle: THROTTLE,
      warm: WARM,
      idleBusyMs,
      taps: TAPS,
      tapToFeedbackPaintedMs: feedback.length ? stat(feedback) : null,
      tapToWriteMs: stat(writes),
      tapToSavedMs: stat(saved),
      appRecordedTotalMs: recorded.length ? stat(recorded.map((r) => r.total)) : null,
      stepsMs: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, stat(v)])),
      storedWithPosition: LOCATE ? `${afterTaps.located - beforeTaps.located} of ${afterTaps.logs - beforeTaps.logs}` : 'lookup off',
      rapid10,
    }
// One line per value: easy to compare and to paste into reports
console.log(Object.entries(result).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n'))
await browser.close()
server.close()
