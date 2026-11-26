#!/usr/bin/env node
/**
 * Track tabs: tab switching speed and swipe behaviour in headless Chromium (mobile
 * viewport, real touch input through the browser's gesture pipeline):
 *   node scripts/track-tabs-check.mjs [distDir] [--throttle 4] [--per-board 20]
 *
 * Seeds 5 boards (tabs) with --per-board trackers each, then measures and checks:
 * - touch-action of a tracker button (must allow horizontal panning)
 * - tab title tap -> new tab's buttons painted (first visit and revisit)
 * - swipe left starting ON a tracker button -> next tab; swipe right -> previous
 * - 3 rapid swipes -> 3 tabs further, and it stays there (no snap back)
 * - vertical scroll starting on a button -> same tab, page scrolled
 * - after every step: selected tab title == tab in view == active board
 * - no swipe produced a tap (capture box stays empty) or a long press
 * - the tab title follows the content: it changes in the frame the next tab is more than
 *   half in view (not when the snap animation ends), and a drag past halfway and back
 *   leaves the title and the active board where they were
 * Desktop Chromium: compare builds here; confirm feel on the phone.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const opt = (n, d) => (args.indexOf(`--${n}`) > -1 ? Number(args[args.indexOf(`--${n}`) + 1]) : d)
const THROTTLE = opt('throttle', 4)
const PER_BOARD = opt('per-board', 20)
const PROFILE = args.indexOf('--profile') > -1 ? args[args.indexOf('--profile') + 1] : null
const BOARDS = ['daily', 'exercise', 'food', 'misc', 'nutrition']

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
const prefs = { state: { storageType: 'local', onboarded: true, theme: 'dark', startPage: 'track', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true } }

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 905 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
await context.addInitScript(({ p, v }) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
  localStorage.setItem('usage-rebuilt-version', v)
}, { p: prefs, v: VERSION })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const cdp = await context.newCDPSession(page)
await page.goto(origin)
await page.waitForSelector('#textarea-capture-note', { state: 'attached', timeout: 120000 })
await page.evaluate(async ({ boards, perBoard }) => {
  const trackers = {}
  const saved = []
  for (const b of boards) {
    const elements = []
    for (let i = 0; i < perBoard; i++) {
      const tag = `${b}${i}`
      trackers[tag] = { tag, label: `${b} ${i}`, type: 'tick', emoji: '⭐', color: '#3366CC' }
      elements.push(`#${tag}`)
    }
    saved.push({ id: b, label: b[0].toUpperCase() + b.slice(1), elements })
  }
  await window.NStorage.put('trackers.json', trackers)
  await window.NStorage.put('boards.json', saved)
  // Some history so the buttons show values and "last used"
  const bookId = (t) => {
    const d = new Date(t)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
  }
  const books = {}
  for (let d = 0; d < 30; d++)
    for (let i = 0; i < 10; i++) {
      const end = Date.now() - d * 86400000 - i * 3000000
      const tag = `${boards[i % boards.length]}${(d + i) % perBoard}`
      ;(books[bookId(end)] = books[bookId(end)] || []).push({ _id: `h${d}-${i}`, note: `#${tag}`, end })
    }
  for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
  localStorage.setItem('last-known-board', boards[0])
}, { boards: BOARDS, perBoard: PER_BOARD })
await page.reload()
await page.waitForSelector(`#b-${BOARDS[0]} .tracker-board-button`, { timeout: 120000 })
await page.waitForTimeout(2500)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })

// What the user sees: selected tab title, tab section in view, active board, buttons in view
const state = () =>
  page.evaluate((boards) => {
    const wrapper = document.querySelector('#uniboard-swiper .wrapper')
    const inView = wrapper ? Math.round(wrapper.scrollLeft / wrapper.clientWidth) : -1
    const selected = [...document.querySelectorAll('.n-board-tabs button.tab.selected')].map((b) => [...b.classList].find((c) => c.startsWith('board-'))?.slice(6))
    const viewId = wrapper?.children[inView]?.id?.replace(/^b-/, '')
    const buttons = document.querySelectorAll(`#b-${viewId} .tracker-board-button`).length
    const tabEl = document.querySelector(`.n-board-tabs button.board-${selected[0]}`)
    const strip = tabEl?.closest('.wrapper')
    const tabVisible = tabEl && strip ? tabEl.getBoundingClientRect().left >= strip.getBoundingClientRect().left - 1 && tabEl.getBoundingClientRect().right <= strip.getBoundingClientRect().right + 1 : false
    const order = wrapper ? [...wrapper.children].map((c) => c.id.replace(/^b-/, '')).join(',') : ''
    return { order, inView: viewId, selected: selected[0], active: localStorage.getItem('last-known-board'), buttons, tabVisible, scrollY: Math.round(window.scrollY || document.scrollingElement.scrollTop), note: document.querySelector('#textarea-capture-note')?.value || '' }
  }, BOARDS)
const consistent = (s) => s.inView === s.selected && s.selected === s.active && s.buttons > 0

// Real touch input through Chromium's gesture pipeline
const touchSwipe = async (x0, y0, x1, y1, ms = 160, steps = 8) => {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] })
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps }] })
    await new Promise((r) => setTimeout(r, ms / steps))
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}
const buttonPoint = async (board) => {
  const box = await page.locator(`#b-${board} .tracker-board-button`).nth(2).boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
// Until the board in view has its buttons and the tab bar agrees; then one painted frame
const settle = async (expect, timeout = 8000) => {
  const t0 = Date.now()
  await page
    .waitForFunction(
      ({ id }) => {
        const wrapper = document.querySelector('#uniboard-swiper .wrapper')
        const sel = document.querySelector(`.n-board-tabs button.board-${id}.selected`)
        const sec = document.querySelector(`#b-${id}`)
        if (!wrapper || !sel || !sec) return false
        const aligned = Math.abs(sec.getBoundingClientRect().left - wrapper.getBoundingClientRect().left) < 2
        return aligned && sec.querySelectorAll('.tracker-board-button').length > 0
      },
      { id: expect },
      { timeout, polling: 'raf' }
    )
    .catch(() => null)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))))
  return Date.now() - t0
}

// In-page timing: from t0 (performance.now) until the board is in view with its buttons and
// the tab bar agrees, then one painted frame. Excludes Playwright's own latency.
const inPageWait = (id, t0Expr) =>
  page.evaluate(
    ({ id, t0Expr }) =>
      new Promise((resolve) => {
        const t0 = t0Expr === 'now' ? performance.now() : window[t0Expr]
        const deadline = performance.now() + 8000
        const poll = () => {
          const wrapper = document.querySelector('#uniboard-swiper .wrapper')
          const sel = document.querySelector(`.n-board-tabs button.board-${id}.selected`)
          const sec = document.querySelector(`#b-${id}`)
          const ok = wrapper && sel && sec && Math.abs(sec.getBoundingClientRect().left - wrapper.getBoundingClientRect().left) < 2 && sec.querySelectorAll('.tracker-board-button').length > 0
          if (ok) return requestAnimationFrame(() => setTimeout(() => resolve(Math.round(performance.now() - t0)), 0))
          if (performance.now() > deadline) return resolve(null)
          requestAnimationFrame(poll)
        }
        poll()
      }),
    { id, t0Expr }
  )
const indexOf = (id) => BOARDS.indexOf(id)

const results = { dist, throttle: THROTTLE, perBoard: PER_BOARD, checks: [], tabTapMs: { first: [], revisit: [] }, swipeToContentMs: [] }
const check = (name, ok, detail) => {
  results.checks.push({ name, ok, ...(detail ? { detail } : {}) })
}

results.trackerButtonTouchAction = await page.evaluate(() => getComputedStyle(document.querySelector('.tracker-board-button')).touchAction)
check('tracker buttons allow horizontal panning', !/pan-y/.test(results.trackerButtonTouchAction) || /pan-x/.test(results.trackerButtonTouchAction), results.trackerButtonTouchAction)

if (PROFILE) {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 100 })
  await cdp.send('Profiler.start')
}
// 1. Tab title taps: first visits, then revisits
const visited = new Set([BOARDS[0]])
for (const id of [1, 2, 3, 4, 0, 2, 4, 1, 3, 0].map((i) => BOARDS[i])) {
  const first = !visited.has(id)
  visited.add(id)
  // Tap the title in the page itself and time until the buttons are painted
  const waited = page.evaluate((id) => {
    window.__t0 = performance.now()
    document.querySelector(`.n-board-tabs button.board-${id}`).click()
  }, id)
  await waited
  const ms = await inPageWait(id, '__t0')
  ;(first ? results.tabTapMs.first : results.tabTapMs.revisit).push(ms)
  await page.waitForTimeout(700)
  const s = await state()
  if (!consistent(s)) check(`tab tap ${id}: tab, content and active board agree`, false, s)
}
check('tab taps: selected tab, content and active board always agreed', !results.checks.some((c) => c.name.startsWith('tab tap') && !c.ok))

if (PROFILE) fs.writeFileSync(PROFILE, JSON.stringify((await cdp.send('Profiler.stop')).profile))
// Back to the first tab
await page.locator(`.n-board-tabs button.board-${BOARDS[0]}`).click()
await settle(BOARDS[0])
await page.waitForTimeout(800)

// 2. Swipe left starting on a tracker button -> next tab
let p = await buttonPoint(BOARDS[0])
await touchSwipe(330, p.y, 70, p.y + 6)
results.swipeToContentMs.push(await inPageWait(BOARDS[1], 'now'))
await page.waitForTimeout(1200)
let s = await state()
check('swipe left from a tracker button goes to the next tab', s.inView === BOARDS[1] && consistent(s), s)

// 3. Swipe right -> previous tab
p = await buttonPoint(s.inView || BOARDS[1])
await touchSwipe(70, p.y, 330, p.y - 4)
await settle(BOARDS[0], 5000)
await page.waitForTimeout(1200)
s = await state()
check('swipe right goes back to the previous tab', s.inView === BOARDS[0] && consistent(s), s)

// 4. Three rapid swipes -> 3 tabs further, and it stays there
const rapidStart = indexOf((await state()).inView)
const rapidTarget = BOARDS[Math.min(BOARDS.length - 1, rapidStart + 3)]
for (let i = 0; i < 3; i++) {
  const q = await page.evaluate(() => ({ x: 330, y: 420 }))
  await touchSwipe(q.x, q.y, q.x - 260, q.y + 4, 110, 6)
  await page.waitForTimeout(260)
}
await settle(rapidTarget, 6000)
await page.waitForTimeout(400)
const afterRapid = await state()
await page.waitForTimeout(1600)
s = await state()
check('3 rapid swipes go 3 tabs further', afterRapid.inView === rapidTarget && consistent(afterRapid), { from: BOARDS[rapidStart], ...afterRapid })
check('after rapid swipes it stays (no snap back)', s.inView === afterRapid.inView && consistent(s), s)

// 5. Vertical scroll starting on a button: same tab, page scrolled
const before = await state()
p = await buttonPoint(before.inView)
await touchSwipe(p.x, p.y + 150, p.x + 8, p.y - 250, 200, 10)
await page.waitForTimeout(1200)
s = await state()
check('vertical scroll keeps the tab', s.inView === before.inView && consistent(s), s)
check('vertical scroll scrolls the page', s.scrollY > before.scrollY, { before: before.scrollY, after: s.scrollY })

// 6. Tab strip shows the selected tab
check('the selected tab title is visible in the tab strip', s.tabVisible, s)

// 6b. The tab title follows the content during a swipe (frame by frame)
const frameLog = () =>
  page.evaluate(() => {
    window.__frames = []
    const t0 = performance.now()
    const loop = () => {
      const w = document.querySelector('#uniboard-swiper .wrapper')
      const sel = document.querySelector('.n-board-tabs button.tab.selected')
      window.__frames.push({ t: performance.now() - t0, x: w ? w.scrollLeft / w.clientWidth : -1, sel: sel ? [...sel.classList].find((c) => c.startsWith('board-')).slice(6) : '' })
      if (performance.now() - t0 < 2500) requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  })
{
  await page.evaluate(() => (document.scrollingElement || document.documentElement).scrollTo(0, 0))
  await page.waitForTimeout(600)
  const from = (await state()).inView
  const to = BOARDS[indexOf(from) + 1] ? BOARDS[indexOf(from) + 1] : BOARDS[indexOf(from) - 1]
  const forward = indexOf(to) > indexOf(from)
  await frameLog()
  p = await buttonPoint(from)
  if (forward) await touchSwipe(330, p.y, 60, p.y)
  else await touchSwipe(80, p.y, 360, p.y)
  await page.waitForTimeout(2700)
  const f = await page.evaluate(() => window.__frames)
  const half = f.findIndex((r) => Math.round(r.x) === indexOf(to))
  const title = f.findIndex((r) => r.sel === to)
  const landed = f.findIndex((r) => Math.abs(r.x - indexOf(to)) < 0.005)
  results.titleLag = { halfMs: Math.round(f[half]?.t), titleMs: Math.round(f[title]?.t), landedMs: Math.round(f[landed]?.t) }
  check('the tab title changes within a frame of the next tab being half in view (not after the snap)', half > -1 && title > -1 && title - half <= 1 && title < landed, results.titleLag)
  s = await state()
  check('after that swipe, title, tab in view and active board agree', s.inView === to && consistent(s), s)

  // Drag past halfway, hold, come back, release: nothing changes
  const start = await state()
  p = await buttonPoint(start.inView)
  const dir = BOARDS[indexOf(start.inView) + 1] ? -1 : 1
  const x0 = dir < 0 ? 330 : 80
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: p.y }] })
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dir * 26 * i, y: p.y }] })
    await new Promise((r) => setTimeout(r, 30))
  }
  await page.waitForTimeout(400)
  const mid = await page.evaluate(() => [...document.querySelector('.n-board-tabs button.tab.selected').classList].find((c) => c.startsWith('board-')).slice(6))
  for (let i = 9; i >= 0; i--) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dir * 26 * i, y: p.y }] })
    await new Promise((r) => setTimeout(r, 60))
  }
  await page.waitForTimeout(400)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(1500)
  s = await state()
  check('dragging past halfway shows the next title while held', mid !== start.inView, { start: start.inView, mid })
  check('dragging back and releasing: same tab, title and active board', s.inView === start.inView && consistent(s), s)
}

// 7. No swipe was taken as a tap or long press
check('no swipe turned into a tap (capture box empty)', !s.note.trim(), s.note)
const dialogs = await page.evaluate(() => document.querySelectorAll('[role="dialog"]').length)
check('no swipe turned into a long press (no dialog)', dialogs === 0, dialogs)
check('no page errors', errors.length === 0, errors.slice(0, 3))

const stat = (a) => {
  if (!a.length) return null
  const v = [...a].sort((x, y) => x - y)
  return { median: v[Math.floor(v.length / 2)], p95: v[Math.min(v.length - 1, Math.ceil(0.95 * v.length) - 1)], n: v.length }
}
console.log(`dist: ${dist}\nthrottle: ${THROTTLE}, trackers per tab: ${PER_BOARD}`)
console.log(`touch-action on tracker buttons: ${results.trackerButtonTouchAction}`)
console.log(`tab tap -> buttons painted, first visit: ${JSON.stringify(stat(results.tabTapMs.first))}`)
console.log(`tab tap -> buttons painted, revisit: ${JSON.stringify(stat(results.tabTapMs.revisit))}`)
console.log(`swipe end -> next tab in place with buttons painted (includes the snap animation): ${JSON.stringify(results.swipeToContentMs)}`)
console.log(`swipe: content half in view / title changed / landed (ms after the swipe started): ${JSON.stringify(results.titleLag)}`)
for (const c of results.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${!c.ok && c.detail ? ` ${JSON.stringify(c.detail)}` : ''}`)
await browser.close()
server.close()
process.exit(results.checks.some((c) => !c.ok) ? 1 : 0)
