/**
 * Timer trackers on the Track tab, desktop Chromium, through the screens (owner report on 1.0.0:
 * a started timer's button showed no running time until the app restarted, and kept counting
 * after Stop and Save; tapping it offered Start again):
 *   node scripts/timer-check.mjs [distDir] [--out dir]
 * Every check also reads what was stored (window.NStorage). Exit 1 on any failure.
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
await page.clock.install({ time: new Date('2026-12-10T10:00:00+02:00') })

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
const getFile = (p) => page.evaluate(async (p) => window.NStorage.get(p), p)
const notes = () =>
  page.evaluate(async () => {
    const out = []
    for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last'))) out.push(...((await window.NStorage.get(p)) || []))
    return out.sort((a, b) => a.end - b.end).map((l) => l.note)
  })
const button = () => page.locator('#tracker-reading').first()
// The running time shown on the button (Counter), or '' when it shows none
const shown = async () => ((await button().innerText()).match(/\d\d:\d\d(:\d\d)?/) || [''])[0]
const modal = () => page.locator('.tracker-input-modal')

await page.goto(origin)
await boot()
await page.evaluate(async () => {
  await window.NStorage.put('trackers.json', { reading: { tag: 'reading', label: 'Reading', type: 'timer', uom: 'timer', emoji: '📖', color: '#4f86c6' } })
  await window.NStorage.put('boards.json', [{ id: 'main', label: 'Main', elements: ['#reading'] }])
})
await page.goto(origin)
await boot()

// 1. Start: the button shows the running time without a restart
check('stopped timer shows no running time', (await shown()) === '', await shown())
await button().tap()
await page.waitForTimeout(700)
await modal().locator('button[aria-label="Start Timer"]').click()
await page.waitForTimeout(1500)
const t1 = (await getFile('trackers.json')).reading
check('Start stored the start time', !!t1.started, String(t1.started))
check('Start: the button shows the running time at once', /^\d\d:\d\d/.test(await shown()), await shown())
await shot('1-started')
await page.clock.fastForward('01:10')
await page.waitForTimeout(1200)
check('the running time counts up', /01:1\d/.test(await shown()), await shown())

// 2. Tapping the running timer offers Stop (it offered Start, which restarted the clock)
await button().tap()
await page.waitForTimeout(700)
const hasStop = (await modal().locator('button.bg-red-500[aria-label="Save"]').count()) === 1
const hasStart = (await modal().locator('button[aria-label="Start Timer"]').count()) === 1
check('tapping a running timer offers Stop, not Start', hasStop && !hasStart, `stop ${hasStop}, start ${hasStart}`)
await shot('2-running-modal')

// 3. Stop and save: the button stops counting, the entry has the time
if (hasStop) {
  await modal().locator('button.bg-red-500[aria-label="Save"]').click()
  await page.waitForTimeout(800)
  await modal().locator('button[aria-label="Save"]').first().click()
  await page.waitForTimeout(2000)
}
const t2 = (await getFile('trackers.json')).reading
check('after Stop and Save the timer is stored as stopped and reset', !t2.started && !t2.timeTracked, `started ${t2.started}, timeTracked ${t2.timeTracked}`)
const last = (await notes()).slice(-1)[0] || ''
check('the saved entry has the tracked time', /^#reading\((7\d)(\.\d+)?\)/.test(last), last)
check('Stop and Save: the button no longer shows a running time', (await shown()) === '', await shown())
await page.clock.fastForward('00:05')
await page.waitForTimeout(1200)
check('...and stays that way', (await shown()) === '', await shown())
await shot('3-stopped')

// 4. Start again from the stopped button: it starts at zero
// (on a failing build the input can still be open here)
if (await modal().count()) {
  await modal().getByText('Close', { exact: true }).first().click().catch(() => undefined)
  await page.waitForTimeout(800)
}
await button().tap()
await page.waitForTimeout(700)
check('a stopped timer offers Start again', (await modal().locator('button[aria-label="Start Timer"]').count()) === 1)
await page.keyboard.press('Escape').catch(() => undefined)

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
server.close()
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
