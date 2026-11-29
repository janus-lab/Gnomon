#!/usr/bin/env node
/**
 * Plan (day planner) check in headless Chromium:
 *   node scripts/plan-check.mjs [distDir] [--out dir] [--schemes classic,evergreen] [--many 300]
 *
 * 1. Screens: My Day with a realistic week (overlaps, long free time, a deleted
 *    tracker, a running timer) in Light/Dark and the given colour schemes.
 * 2. Flows, checked in storage (not on screen): plan an activity through the
 *    editor; record a tick and a value tracker from their cards; reload (restart)
 *    and check done + logs; hide/show Plan in Settings; "only this day" change.
 * 3. A large plan (--many activities on one day): day switching and layout time.
 * Desktop Chromium numbers, not phone numbers. Exits 1 on any failure or page error.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const sopt = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const out = path.resolve(sopt('out', 'plan-shots'))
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

// --- Navigation ---
const tabLabels = () => page.$$eval('#app-tabs .tab-wrap .label', (els) => els.map((e) => e.textContent.trim()))
const tabs = await tabLabels()
check('bottom navigation shows Plan with the other sections', JSON.stringify(tabs) === JSON.stringify(['Timeline', 'Dash', 'Track', 'Goals', 'Plan', 'Workout', 'More']), tabs.join(','))
const widths = await page.$$eval('#app-tabs .tab-wrap a .label', (els) => els.map((e) => e.scrollWidth <= e.clientWidth + 1))
check('tab labels fit at 412 px', widths.every(Boolean))
await page.setViewportSize({ width: 320, height: 700 })
await page.waitForTimeout(300)
const fit320 = await page.$$eval('#app-tabs .tab-wrap', (els) => els.every((e) => e.getBoundingClientRect().right <= 321))
check('six tabs fit at 320 px', fit320)
await page.screenshot({ path: `${out}/tabs-320.png`, clip: { x: 0, y: 600, width: 320, height: 100 } })
await page.setViewportSize({ width: 412, height: 860 })

// --- Screens ---
await page.locator('#app-tabs .tab-plan a').click()
await page.waitForTimeout(1200)
const title = await page.locator('.plan-header h1').textContent()
check('Plan opens as "My Day" on today', title.trim() === 'My Day', title)
const cards = await page.$$eval('.plan-card', (els) => els.map((e) => e.querySelector('.plan-card-title').textContent.trim()))
check('today shows its activities in time order (overlaps kept)', JSON.stringify(cards) === JSON.stringify(['#meditation', 'Coffee', 'Work', 'Deep work', 'Water', 'Lunch', 'Reading']), cards.join(',')) // Gym is Mon/Wed/Fri; today is Thursday
const nowInView = await page.evaluate(() => {
  const r = document.querySelector('.plan-now')?.getBoundingClientRect()
  return !!r && r.top > 0 && r.top < window.innerHeight
})
check('the current-time line is shown and scrolled into view', nowInView)
const nowPassThrough = await page.evaluate(() => getComputedStyle(document.querySelector('.plan-now')).pointerEvents === 'none')
check('the current-time line ignores touches', nowPassThrough)
const overlapLanes = await page.$$eval('.plan-item', (els) => els.map((e) => Math.round(e.getBoundingClientRect().width)))
check('overlapping Work / Deep work / Water sit side by side', new Set(overlapLanes).size > 1, overlapLanes.join(','))
const freeText = await page.$$eval('.plan-free-text', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()))
check('free time is labelled with its length', freeText.some((t) => /Free · 4 h 30 min/.test(t)) && freeText.some((t) => /Free until 06:30/.test(t)), freeText.join(' | '))
const height = await page.evaluate(() => document.querySelector('.plan-timeline').getBoundingClientRect().height)
check('a full day stays compact', height < 2200, `${Math.round(height)} px`)
const missing = await page.locator('.plan-card.missing').count()
check('an activity whose tracker was deleted is shown as unavailable', missing === 1)

for (const scheme of SCHEMES) {
  for (const mode of ['light', 'dark']) {
    await setPrefs({ theme: mode, colorScheme: scheme })
    await page.reload()
    await boot()
    await go('/plan')
    await page.waitForTimeout(600)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.evaluate(() => document.querySelector('.plan-now')?.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${out}/plan-${scheme}-${mode}.png` })
  }
}
await setPrefs({ theme: 'light', colorScheme: 'classic' })
await page.reload()
await boot()
await go('/plan')

// Another day: Saturday has shopping, no work
await page.locator('.plan-strip-day', { hasText: '28' }).click()
await page.waitForTimeout(400)
const sat = await page.$$eval('.plan-card .plan-card-title', (els) => els.map((e) => e.textContent.trim()))
check('Saturday shows its own plan (shopping, no work)', JSON.stringify(sat) === JSON.stringify(['#meditation', 'Coffee', 'Shopping', 'Water', 'Lunch', 'Reading']), sat.join(','))
await page.locator('.plan-strip-day', { hasText: '27' }).click()
await page.waitForTimeout(400)
const fri = await page.$$eval('.plan-card .plan-card-title', (els) => els.map((e) => e.textContent.trim()))
check('Friday shows Gym (Mon/Wed/Fri) and Work', fri.includes('Gym') && fri.includes('Work') && !fri.includes('Shopping'), fri.join(','))
check('no current-time line on other days', (await page.locator('.plan-now').count()) === 0)
check('no record buttons on other days', (await page.locator('.plan-card-action').count()) === 0)
await page.locator('.plan-today-btn', { hasText: 'Today' }).click()
await page.waitForTimeout(500)

// --- Record a tick (coffee is done; record Reading) ---
const logsBefore = (await allLogs()).length
await page.locator('.plan-card', { hasText: 'Reading' }).locator('.plan-card-action').click()
await page.waitForTimeout(1500)
let plan = await getFile('plan.json')
let logs = await allLogs()
const readLog = logs.find((l) => l.note === '#read')
check('tick: recording saves one normal log', logs.length === logsBefore + 1 && !!readLog, logs.map((l) => l.note).join(','))
check('tick: the day is marked done with that log', plan.activities.a6.done?.['2026-11-26']?.logId === readLog?._id)
check('tick: the card shows done', (await page.locator('.plan-card.done', { hasText: 'Reading' }).count()) === 1)

// --- Record a value tracker: its input screen opens; Save ---
await page.locator('.plan-card', { hasText: 'Water' }).locator('.plan-card-action').click()
await page.waitForSelector('.tracker-input-modal', { timeout: 5000 })
check('value: the tracker\'s own input screen opens', true)
plan = await getFile('plan.json')
check('value: nothing is marked before Save', !plan.activities.a7.done)
await page.locator('.tracker-input-modal button', { hasText: /^\s*Save\s*$/ }).first().click()
await page.waitForTimeout(1500)
plan = await getFile('plan.json')
logs = await allLogs()
const waterLog = logs.find((l) => /^#water(\(1\))?$/.test(l.note))
check('value: Save stores the normal log and marks done', !!waterLog && plan.activities.a7.done?.['2026-11-26']?.logId === waterLog._id, logs.map((l) => l.note).join(','))

// --- Restart: done and logs persist ---
await page.reload()
await boot()
await go('/plan')
const doneAfter = await page.$$eval('.plan-card.done .plan-card-title', (els) => els.map((e) => e.textContent.trim()))
check('after a restart the done activities are still done', ['Coffee', 'Water', 'Reading'].every((t) => doneAfter.includes(t)), doneAfter.join(','))
check('after a restart the logs are still there (no duplicates)', (await allLogs()).length === logsBefore + 2)

// --- Plan an activity in a free slot through the editor ---
await page.locator('.plan-free', { hasText: '4 h 30 min' }).click()
// Round 11: free time and + ask what to add (a one-time Task or a repeating Activity)
await page.waitForSelector('.pop-menu2', { timeout: 5000 })
const asks = await page.$$eval('.pop-menu2 .pm2-button .title', (els) => els.map((e) => e.textContent.trim()))
check('free time asks Task or Activity', JSON.stringify(asks) === JSON.stringify(['Task', 'Activity']), asks.join(','))
await page.locator('.pop-menu2 .pm2-button', { hasText: 'Activity' }).click()
await page.waitForSelector('.plan-editor', { timeout: 5000 })
await page.locator('.plan-editor button', { hasText: 'Choose a tracker' }).click()
await page.waitForTimeout(900)
await page.screenshot({ path: `${out}/picker.png` })
// Nomie's list items react to touch taps (not mouse clicks), as on the phone
await page.locator('#trackable-selector button.n-item', { hasText: 'Mood' }).tap()
await page.waitForSelector('#trackable-selector', { state: 'detached', timeout: 5000 })
await page.waitForTimeout(300)
await page.locator('.plan-editor .plan-segment', { hasText: 'Mon–Fri' }).click()
await page.locator('.plan-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(1200)
plan = await getFile('plan.json')
const mood = Object.values(plan.activities).find((a) => a.trackerTag === 'mood')
check('editor: a new activity is stored with the tracker id, time and weekdays', !!mood && mood.trackerId === 't-mood' && mood.days === WEEKDAYS && mood.start === 17 * 60 && mood.duration === 60, JSON.stringify(mood || {}))
await page.screenshot({ path: `${out}/after-create.png` })

// --- Change only this day ---
if (mood) {
  await page.locator('.plan-card', { hasText: 'Mood' }).locator('.plan-card-body').click()
  await page.waitForTimeout(600)
  await page.getByText('Change time or days…').click()
  await page.waitForTimeout(800)
  await page.getByText(/^Only on /).click()
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${out}/editor-day.png` })
  await page.locator('.plan-editor button', { hasText: '+15' }).click()
  await page.locator('.plan-editor button', { hasText: /^\s*Save\s*$/ }).click()
  await page.waitForTimeout(1000)
  plan = await getFile('plan.json')
  const m2 = plan.activities[mood.id]
  check('only this day: an exception, the schedule unchanged', m2.start === mood.start && m2.exceptions?.['2026-11-26']?.start === mood.start + 15, JSON.stringify(m2.exceptions || {}))
}

// --- Editor screenshot (new) ---
await page.locator('.plan-new-btn').click()
await page.locator('.pop-menu2 .pm2-button', { hasText: 'Activity' }).click()
await page.waitForSelector('.plan-editor')
await page.waitForTimeout(400)
await page.screenshot({ path: `${out}/editor-new.png` })
await page.keyboard.press('Escape')
await page.locator('.plan-editor button', { hasText: 'Cancel' }).click().catch(() => undefined)
await page.waitForTimeout(500)

// --- Hide Plan in Settings, then show it again ---
await go('/settings')
await page.waitForTimeout(800)
await page.locator('.nav-tab-chip[data-tab="plan"]').scrollIntoViewIfNeeded()
await page.screenshot({ path: `${out}/settings-nav.png` })
await page.locator('.nav-tab-chip[data-tab="plan"]').click()
await page.waitForTimeout(400)
const tabsHidden = await tabLabels()
check('hiding Plan removes only its tab', JSON.stringify(tabsHidden) === JSON.stringify(['Timeline', 'Dash', 'Track', 'Goals', 'Workout', 'More']), tabsHidden.join(','))
const planKept = await getFile('plan.json')
check('hiding Plan keeps the plan data', JSON.stringify(planKept) === JSON.stringify(plan))
const moreLink = await page.locator('.page-settings', { hasText: 'Plan' }).count()
check('a hidden section is listed in More', moreLink > 0)
await page.locator('.nav-tab-chip[data-tab="plan"]').click()
await page.waitForTimeout(300)
check('showing Plan brings the tab back', (await page.$$eval('#app-tabs .tab-wrap', (els) => els.length)) === 7)

// --- A large plan ---
await page.evaluate(async (n) => {
  const p = await window.NStorage.get('plan.json')
  for (let i = 0; i < n; i++) {
    const id = `many${i}`
    p.activities[id] = { id, trackerId: 't-water', trackerTag: 'water', start: (i * 47) % 1380, duration: 15 + (i % 5) * 15, days: 0b1111111, from: '2026-11-01', created: 1, updated: 1 }
  }
  await window.NStorage.put('plan.json', p)
}, MANY)
await page.goto(origin)
await boot()
await go('/plan')
await page.waitForTimeout(800)
const switchMs = []
for (const d of ['27', '28', '29', '24', '25', '26']) {
  const t = await page.evaluate(async (d) => {
    const btn = [...document.querySelectorAll('.plan-strip-day')].find((b) => b.textContent.includes(d))
    const t0 = performance.now()
    btn.click()
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    return performance.now() - t0
  }, d)
  switchMs.push(Math.round(t))
}
const cardsMany = await page.locator('.plan-card').count()
switchMs.sort((a, b) => a - b)
check(`large plan (${cardsMany} cards on a day): switching days`, switchMs[Math.floor(switchMs.length / 2)] < 400, `median ${switchMs[Math.floor(switchMs.length / 2)]} ms, max ${switchMs[switchMs.length - 1]} ms, desktop Chromium`)

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
server.close()
fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2))
process.exit(results.every((r) => r.ok) ? 0 : 1)
