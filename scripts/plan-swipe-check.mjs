#!/usr/bin/env node
/**
 * Swiping between days in Plan (ready build), with real touch input (desktop Chromium,
 * Chrome DevTools touch events through the browser's input pipeline):
 *   node scripts/plan-swipe-check.mjs <distDir> [--out dir]
 * Finger left = next day, right = the day before, across weeks (the strip follows); a short
 * slow drag snaps back, a flick moves; vertical drags scroll and change no day; a swipe that
 * starts on a card opens and records nothing, a tap still opens it; a mouse drag does nothing;
 * on an empty day the whole area above the tabs takes the swipe. Exit 1 on any failure.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const sopt = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const out = path.resolve(sopt('out', 'plan-swipe-shots'))
const SCHEMES = sopt('schemes', 'classic,evergreen').split(',')
const MANY = parseInt(sopt('many', '300'), 10)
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
const prefs = { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true, weekStarts: 'monday', use24hour: true }

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, timezoneId: 'Europe/Athens' })
await context.addInitScript((p) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
}, prefs)
const page = await context.newPage()
await page.clock.install({ time: new Date('2026-11-26T10:40:00+02:00') }) // a Thursday
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
  await page.waitForSelector('#textarea-capture-note', { timeout: 90000, state: 'attached' })
  await page.waitForTimeout(1200)
}
const go = async (route) => {
  await page.evaluate((r) => {
    window.history.pushState({}, '', r)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, route)
  await page.waitForTimeout(900)
}
const getFile = (p) => page.evaluate((p) => window.NStorage.get(p), p)
const allLogs = () =>
  page.evaluate(async () => {
    const paths = (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last'))
    const out = []
    for (const p of paths) out.push(...((await window.NStorage.get(p)) || []))
    return out
  })
const setPrefs = (patch) =>
  page.evaluate((patch) => {
    const k = 'data/localDB/preferences'
    const v = JSON.parse(localStorage.getItem(k))
    v.state = { ...v.state, ...patch }
    localStorage.setItem(k, JSON.stringify(v))
  }, patch)

const OUT_SHOTS = args.includes('--out')
const TRACKERS = {
  coffee: { id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', color: '#a0522d', emoji: '☕' },
  water: { id: 't-water', tag: 'water', label: 'Water', type: 'value', uom: 'cup', default: 1, color: '#2b8ac9', emoji: '💧' },
  mood: { id: 't-mood', tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5, color: '#6a5acd', emoji: '🙂' },
  focus: { id: 't-focus', tag: 'focus', label: 'Deep work', type: 'timer', color: '#0f766e', emoji: '🎯' },
  work: { id: 't-work', tag: 'work', label: 'Work', type: 'timer', color: '#475569', emoji: '💼' },
  gym: { id: 't-gym', tag: 'gym', label: 'Gym', type: 'tick', color: '#dc2626', emoji: '🏋️' },
  read: { id: 't-read', tag: 'read', label: 'Reading', type: 'tick', color: '#cd853f', emoji: '📚' },
  lunch: { id: 't-lunch', tag: 'lunch', label: 'Lunch', type: 'picker', picks: ['salad', 'pasta'], color: '#ca8a04', emoji: '🥗' },
  shop: { id: 't-shop', tag: 'shop', label: 'Shopping', type: 'tick', color: '#db2777', emoji: '🛒' },
}
const A = (id, tag, start, duration, days, extra = {}) => ({ id, trackerId: TRACKERS[tag]?.id || `gone-${tag}`, trackerTag: tag, start, duration, days, from: '2026-11-01', created: 1, updated: 1, ...extra })
const WEEKDAYS = 0b0111110
const EVERY = 0b1111111
const PLAN = {
  schema: 1,
  activities: {
    a1: A('a1', 'coffee', 7 * 60, 10, EVERY, { done: { '2026-11-26': { at: Date.parse('2026-11-26T07:04:00+02:00') } } }),
    a2: A('a2', 'work', 9 * 60, 480, WEEKDAYS),
    a3: A('a3', 'focus', 9 * 60 + 30, 90, WEEKDAYS),
    a4: A('a4', 'lunch', 13 * 60, 45, EVERY),
    a5: A('a5', 'gym', 18 * 60, 60, 0b0101010),
    a6: A('a6', 'read', 21 * 60 + 30, 30, EVERY),
    a7: A('a7', 'water', 11 * 60, 5, EVERY),
    a8: A('a8', 'shop', 10 * 60, 90, 0b1000000),
    a9: A('a9', 'meditation', 6 * 60 + 30, 15, EVERY), // its tracker was deleted
  },
}


await page.goto(origin)
await boot()
await page.evaluate(async ({ trackers, plan }) => {
  await window.NStorage.put('trackers.json', trackers)
  await window.NStorage.put('plan.json', plan)
}, { trackers: TRACKERS, plan: PLAN })
await page.reload()
await boot()
await page.locator('#app-tabs .tab-plan a').click()
await page.waitForTimeout(1200)

// Real touch input through Chrome's input pipeline (touch-action, scrolling, clicks)
const cdp = await context.newCDPSession(page)
const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
const drag = async (x0, y0, x1, y1, { steps = 10, ms = 250 } = {}) => {
  await touch('touchStart', x0, y0)
  for (let i = 1; i <= steps; i++) {
    await page.waitForTimeout(ms / steps)
    await touch('touchMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps)
  }
  await touch('touchEnd')
  await page.waitForTimeout(700) // the slide (2 x 160 ms)
}
const state = () =>
  page.evaluate(() => ({
    title: document.querySelector('.plan-header h1')?.textContent.trim(),
    sub: document.querySelector('.plan-header p')?.textContent.trim(),
    selected: document.querySelector('.plan-strip-day.selected')?.getAttribute('aria-label'),
    transform: document.querySelector('.plan-body')?.style.transform || '',
    scroll: document.scrollingElement.scrollTop + (document.querySelector('#nomie-main')?.scrollTop || 0),
    popup: document.querySelectorAll('.pop-menu2, .alert-dialog-window, .bd-modal').length,
    cardsY: document.querySelector('.plan-card')?.getBoundingClientRect().top,
  }))
const mid = { x: 206, y: 520 }

if (OUT_SHOTS) {
  // Halfway through a swipe: the day follows the finger, the header stays
  await touch('touchStart', 330, mid.y)
  for (let i = 1; i <= 6; i++) await touch('touchMove', 330 - i * 25, mid.y)
  await page.waitForTimeout(100)
  await page.screenshot({ path: `${out}/mid-swipe.png` })
  for (let i = 1; i <= 6; i++) await touch('touchMove', 180 + i * 25, mid.y)
  await touch('touchEnd')
  await page.waitForTimeout(700)
}
let s = await state()
check('starts on today', s.title === 'My Day', s.sub)
await drag(330, mid.y, 80, mid.y)
s = await state()
check('finger to the left: the next day', s.title === 'Friday' && /27/.test(s.sub), `${s.title} ${s.sub}`)
check('the day strip follows', /Friday/.test(s.selected || '') && /27/.test(s.selected || ''), s.selected)
check('the content is back in place after the slide', s.transform === '', s.transform)
await drag(80, mid.y, 330, mid.y)
s = await state()
check('finger to the right: back to today', s.title === 'My Day', s.title)
for (let i = 0; i < 4; i++) await drag(80, mid.y, 330, mid.y)
s = await state()
check('four days back crosses into the week before (Sunday 22), the strip shows that week', s.title === 'Sunday' && /22/.test(s.selected || ''), `${s.title} / ${s.selected}`)
await page.locator('.plan-today-btn').click()
await page.waitForTimeout(800)

// A short, slow drag stays (snaps back)
await drag(206, mid.y, 256, mid.y, { steps: 10, ms: 600 })
s = await state()
check('a short slow drag (50 px) stays on the day and snaps back', s.title === 'My Day' && s.transform === '', `${s.title} '${s.transform}'`)
// A quick flick moves even when short
await drag(260, mid.y, 180, mid.y, { steps: 4, ms: 60 })
s = await state()
check('a quick short flick (80 px in 60 ms) moves a day', s.title === 'Friday', s.title)
await page.locator('.plan-today-btn').click()
await page.waitForTimeout(800)

// Vertical scrolling is the browser's and changes no day
const before = await state()
await drag(206, 700, 216, 300, { steps: 12, ms: 300 })
s = await state()
check('an up-and-down drag scrolls the day (and changes nothing else)', s.title === 'My Day' && s.cardsY !== before.cardsY && s.transform === '', `card top ${before.cardsY} -> ${s.cardsY}`)
// slightly diagonal, mostly vertical
await drag(206, 300, 246, 650, { steps: 12, ms: 300 })
s = await state()
check('a mostly vertical drag with some sideways movement stays on the day', s.title === 'My Day', s.title)

// A swipe that starts on a card does not tap it; a tap still does
const card = await page.locator('.plan-card').nth(2).boundingBox()
const logsBefore = (await allLogs()).length
await drag(card.x + card.width - 30, card.y + card.height / 2, card.x + 20, card.y + card.height / 2)
s = await state()
check('a swipe starting on a card moves the day and opens nothing', s.title === 'Friday' && s.popup === 0, `${s.title}, ${s.popup} open`)
check('… and records nothing', (await allLogs()).length === logsBefore)
await drag(80, mid.y, 330, mid.y)
const card2 = await page.locator('.plan-card .plan-card-title').nth(2).boundingBox()
await touch('touchStart', card2.x + 10, card2.y + 5)
await touch('touchEnd')
await page.waitForTimeout(900)
s = await state()
check('a tap on a card still opens it', s.popup > 0, `${s.popup}`)
await page.keyboard.press('Escape')
await page.mouse.click(5, 5)
await page.waitForTimeout(600)

// Mouse: the arrows and dates only (a mouse drag selects or does nothing)
const t0 = (await state()).title
await page.mouse.move(330, mid.y)
await page.mouse.down()
await page.mouse.move(80, mid.y, { steps: 10 })
await page.mouse.up()
await page.waitForTimeout(600)
check('a mouse drag does not change the day', (await state()).title === t0)

// An empty day: the whole screen below the header still takes the swipe
await page.evaluate(async (plan) => {
  await window.NStorage.put('plan.json', plan)
}, { schema: 1, activities: { a5: A('a5', 'gym', 18 * 60, 60, 0b0000010) } })
await page.reload()
await boot()
await page.locator('#app-tabs .tab-plan a').click()
await page.waitForTimeout(1200)
const tabsTop = await page.evaluate(() => Math.min(document.querySelector('#note-capture')?.getBoundingClientRect().top || innerHeight, document.querySelector('#app-tabs')?.getBoundingClientRect().top || innerHeight))
const lowY = Math.round(tabsTop - 40)
const emptyHit = await page.evaluate(({ y }) => !!document.elementFromPoint(206, y)?.closest('.plan-layout .layout-frame'), { y: lowY })
const chain = await page.evaluate(({ y }) => { const out = []; let e = document.elementFromPoint(206, y); while (e && out.length < 7) { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); out.push(`${e.tagName}.${[...e.classList].slice(0, 3).join('.')}#${e.id} top=${Math.round(r.top)} h=${Math.round(r.height)} ${cs.display} ${cs.overflowY} ${cs.flexDirection}`); e = e.parentElement } return out.join('\n') }, { y: lowY })
if (!emptyHit) console.log(chain)
check('on an empty day the area just above the note bar is part of the swipe surface', emptyHit, `y ${lowY}`)
await drag(330, lowY, 80, lowY)
s = await state()
check('… and a swipe there moves a day', s.title === 'Friday', s.title)
if (OUT_SHOTS) await page.screenshot({ path: `${out}/empty-friday.png` })

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
server.close()
const failed = results.filter((r) => !r.ok).length
console.log(failed ? `${failed} of ${results.length} checks FAILED` : `${results.length}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
