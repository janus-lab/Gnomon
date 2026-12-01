/**
 * The note box's time (ready build), end to end in desktop Chromium with a controlled clock:
 *   node scripts/note-time-check.mjs [distDir]
 *
 * Nomie dates a note when typing began. Saved 5 or more minutes later, Save asks which time
 * to use: the time now, or when typing began. Closing the question saves nothing and keeps the
 * text. Under 5 minutes, or with a time chosen in the date picker, Save saves at once as
 * before. Checks read the stored logs (window.NStorage). Exit 1 on any failure.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const outArg = process.argv.indexOf('--out')
const OUT = outArg > -1 ? process.argv[outArg + 1] : undefined
if (OUT) fs.mkdirSync(OUT, { recursive: true })
const dist = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist')
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`
const prefs = { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true, weekStarts: 'monday', use24hour: true, useMetric: true }

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Athens' })
await context.addInitScript((p) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
}, prefs)
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.clock.install({ time: new Date('2026-12-02T10:00:00+02:00') })

const shot = async (name) => OUT && page.screenshot({ path: `${OUT}/${name}.png` })
const closeAwards = async () => {
  for (let i = 0; i < 3 && (await page.locator('#accept-award-button').count()); i++) {
    await page.locator('#accept-award-button').first().click().catch(() => undefined)
    await page.waitForTimeout(500)
  }
}
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
  await page.waitForSelector('#textarea-capture-note', { timeout: 90000 })
  await page.waitForTimeout(1200)
  await closeAwards()
}

const logs = () =>
  page.evaluate(async () => {
    const out = []
    for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last'))) out.push(...((await window.NStorage.get(p)) || []))
    return out.map((l) => ({ ...l, end: new Date(l.end).getTime() })).sort((a, b) => a.end - b.end)
  })
const box = () => page.locator('#textarea-capture-note')
const boxText = async () => (await box().inputValue().catch(() => '')).trim()
const type = async (text) => {
  await box().tap()
  await page.waitForTimeout(300)
  await box().fill(text)
  await page.waitForTimeout(300)
}
const save = async () => {
  await page.locator('#note-capture button', { hasText: /^\s*Save\s*$/ }).first().tap()
  await page.waitForTimeout(900)
}
const question = () => page.locator('.pop-menu2', { hasText: 'You started this note at' })
const answer = async (text) => {
  await page.locator('.pop-menu2 button', { hasText: text }).first().tap()
  await page.waitForTimeout(1500)
}
const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Athens' })
const lastLog = async () => (await logs()).slice(-1)[0]

await page.goto(origin)
await boot()

// A. Saved at once: no question, the time typing began
let t0 = await page.evaluate(() => Date.now())
await type('right away')
await save()
check('saved within 5 minutes: no question, saved at once', (await question().count()) === 0 && (await lastLog())?.note === 'right away')
check('...with the time typing began', Math.abs((await lastLog()).end - t0) < 60_000, hm((await lastLog()).end))

// B. 6 minutes later, "the time now"
t0 = await page.evaluate(() => Date.now())
await type('later, now')
await page.clock.fastForward('06:00')
await save()
check('6 minutes later Save asks which time', (await question().count()) === 1, (await question().textContent().catch(() => ''))?.trim().slice(0, 80))
check('...naming both times', new RegExp(`at ${hm(t0)}`).test((await question().textContent()) || '') && /Now: \d\d:\d\d/.test((await question().textContent()) || '') && new RegExp(`When you started: ${hm(t0)}`).test((await question().textContent()) || ''))
await shot('question-light')
await answer('Now:')
const nowLog = await lastLog()
check('"Now" saves with the time now', nowLog?.note === 'later, now' && nowLog.end - t0 >= 6 * 60_000 - 1000, `${hm(nowLog?.end)} started ${hm(t0)}`)
check('...once, and the box is empty', (await logs()).filter((l) => l.note === 'later, now').length === 1 && (await boxText()) === '')

// C. "when you started"
t0 = await page.evaluate(() => Date.now())
await type('later, started')
await page.clock.fastForward('10:00')
await save()
await answer('When you started')
const keptLog = await lastLog()
check('"When you started" keeps the time typing began (as Nomie always did)', keptLog?.note === 'later, started' && Math.abs(keptLog.end - t0) < 60_000, `${hm(keptLog?.end)} started ${hm(t0)}`)

// D. Closing the question saves nothing, the text stays; asking again works
const before = (await logs()).length
t0 = await page.evaluate(() => Date.now())
await type('not yet')
await page.clock.fastForward('07:00')
await save()
await page.mouse.click(200, 80) // outside the menu
await page.waitForTimeout(1200)
check('closing the question saves nothing and keeps the text', (await logs()).length === before && (await boxText()) === 'not yet' && (await question().count()) === 0, await boxText())
await save()
check('...Save asks again', (await question().count()) === 1)
await answer('When you started')
check('...and one answer saves the note once, at the time typing began', (await logs()).filter((l) => l.note === 'not yet').length === 1 && Math.abs((await lastLog()).end - t0) < 60_000)

// E. 4 minutes: no question
await type('four minutes')
await page.clock.fastForward('04:00')
await save()
check('4 minutes later: no question', (await question().count()) === 0 && (await lastLog())?.note === 'four minutes', `question ${await question().count()}, last ${(await lastLog())?.note}, box "${await boxText()}"`)

// F. A time chosen in the date picker: no question, that time kept
await type('yesterday on purpose')
await page.locator('.time-picker .section button').first().tap().catch(() => undefined)
await page.waitForTimeout(600)
const dayButtons = page.locator('section[aria-label="date-time-setting"] button')
const n = await dayButtons.count()
if (n >= 2) await dayButtons.nth(n - 2).tap()
await page.waitForTimeout(800)
await page.clock.fastForward('08:00')
if (await page.locator('section[aria-label="date-time-setting"]').count()) {
  await save()
  const picked = (await logs()).find((l) => l.note === 'yesterday on purpose') // sorted by time: it is the oldest
  check('a day picked in the date picker: no question, saved on that day', (await question().count()) === 0 && picked?.note === 'yesterday on purpose' && (await page.evaluate(() => Date.now())) - picked.end > 20 * 3600_000, `${new Date(picked?.end).toISOString()}`)
} else check('the date picker opens', false)

// G. The box is re-created (Track -> Timeline -> Track): the note keeps its time and Save still asks
await page.goto(origin)
await boot()
t0 = await page.evaluate(() => Date.now())
await type('across screens')
await page.goto(`${origin}/timeline`)
await page.waitForTimeout(1500)
await page.goto(origin)
await boot()
check('the typed note is still in the box after visiting Timeline', (await boxText()) === 'across screens', await boxText())
await box().tap() // tapping the box again must not re-date the note
await page.waitForTimeout(300)
await page.clock.fastForward('06:00')
await save()
check('...and Save still asks, with the time typing began (was lost when the box was re-created)', (await question().count()) === 1 && new RegExp(`When you started: ${hm(t0)}`).test((await question().textContent()) || ''), (await question().textContent().catch(() => ''))?.slice(0, 80))
await answer('When you started')
check('...saved once at that time', (await logs()).filter((l) => l.note === 'across screens').length === 1 && Math.abs((await logs()).find((l) => l.note === 'across screens').end - t0) < 60_000)

// H. A double tap on Save stores the note once, and text typed right after is kept
await type('double tap')
const saveBtn = page.locator('#note-capture button', { hasText: /^\s*Save\s*$/ }).first()
await saveBtn.tap()
await saveBtn.tap({ timeout: 1000 }).catch(() => undefined)
await page.waitForTimeout(150)
await type('typed right after')
await page.waitForTimeout(1500)
check('a double tap on Save stores the note once', (await logs()).filter((l) => l.note === 'double tap').length === 1, `${(await logs()).filter((l) => l.note === 'double tap').length} copies`)
check('...and what is typed right after the save is kept (was wiped by a delayed clear)', (await boxText()) === 'typed right after', await boxText())
await save()

// I. Left open on Track over midnight, then a tap: the entry is on the new day (was yesterday's time)
await page.evaluate(async () => {
  const t = (await window.NStorage.get('trackers.json')) || {}
  t.coffee = { id: 'coffee', tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕', math: 'sum', uom: 'num' }
  await window.NStorage.put('trackers.json', t)
  await window.NStorage.put('boards.json', [{ id: 'main', label: 'Main', elements: ['#coffee'] }])
})
await page.clock.setSystemTime(new Date('2026-12-02T23:50:00+02:00'))
await page.goto(origin)
await boot()
await page.clock.fastForward('16:00') // past midnight; the app checks the day every 2 minutes on screen
await page.waitForTimeout(2500)
await shot('after-midnight')
await closeAwards()
await page.locator('#tracker-coffee').first().tap({ timeout: 8000 })
await page.waitForTimeout(1500)
const coffee = (await logs()).filter((l) => /#coffee/.test(l.note)).slice(-1)[0]
const coffeeDay = coffee ? new Date(coffee.end).toLocaleDateString('en-CA', { timeZone: 'Europe/Athens' }) : null
check('after midnight with the app open, a tap is stored on the new day', coffeeDay === '2026-12-03', `${coffeeDay} ${coffee ? hm(coffee.end) : ''}`)

// Dark
await page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('data/localDB/preferences'))
  p.state.theme = 'dark'
  localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
})
await page.goto(origin)
await boot()
await type('dark')
await page.clock.fastForward('06:00')
await save()
await shot('question-dark')
await answer('Now:')

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
console.log(`${failed ? failed + ' FAILED' : 'all passed'}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
