#!/usr/bin/env node
/**
 * Plan speed in headless Chromium (desktop numbers, not a phone):
 *   node scripts/profile-plan.mjs <distDir> [--activities 60] [--tasks 120] [--runs 3] [--throttle 4]
 *
 * Seeds a plan with repeating activities and one-time tasks spread over two weeks
 * (a build without tasks ignores them), then measures: tap on Plan's tab → cards
 * painted (first open of the session, plan.json maybe already read when idle), and
 * switching days on the strip (tap → the new day's cards painted), median of 6.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const nopt = (n, d) => (args.indexOf(`--${n}`) > -1 ? Number(args[args.indexOf(`--${n}`) + 1]) : d)
const ACTIVITIES = nopt('activities', 60)
const TASKS = nopt('tasks', 120)
const RUNS = nopt('runs', 3)
const THROTTLE = nopt('throttle', 4)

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
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]

const browser = await chromium.launch()
const opens = []
const switches = []
for (let run = 0; run < RUNS; run++) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Athens' })
  await context.addInitScript((p) => {
    if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
  }, prefs)
  const page = await context.newPage()
  await page.clock.install({ time: new Date('2026-12-03T10:07:00+02:00') })
  const boot = async () => {
    await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
    await page.waitForSelector('#textarea-capture-note', { timeout: 90000, state: 'attached' })
    await page.waitForTimeout(1500)
  }
  await page.goto(origin)
  await boot()
  await page.evaluate(async ({ activities, tasks }) => {
    const trackers = {}
    for (let i = 0; i < 12; i++) trackers[`t${i}`] = { id: `id-t${i}`, tag: `t${i}`, label: `Tracker ${i}`, type: 'tick', color: '#2b8ac9', emoji: '✅' }
    await window.NStorage.put('trackers.json', trackers)
    const plan = { schema: 1, activities: {}, tasks: {} }
    for (let i = 0; i < activities; i++) {
      plan.activities[`a${i}`] = { id: `a${i}`, trackerId: `id-t${i % 12}`, trackerTag: `t${i % 12}`, start: (i * 23) % 1380, duration: 30 + (i % 4) * 15, days: 127, from: '2026-11-01', created: 1, updated: 1 }
    }
    const day = (n) => {
      const d = new Date(2026, 10, 26 + n)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    for (let i = 0; i < tasks; i++) {
      plan.tasks[`k${i}`] = { id: `k${i}`, text: `Task ${i} #t${i % 12} @anna`, on: day(i % 14), created: i, updated: i, ...(i % 3 === 0 ? { start: (i * 37) % 1380, duration: 30 } : {}) }
    }
    await window.NStorage.put('plan.json', plan)
  }, { activities: ACTIVITIES, tasks: TASKS })
  await page.reload()
  await boot()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  const t0 = Date.now()
  await page.locator('#app-tabs .tab-plan a').click()
  await page.waitForSelector('.plan-card', { timeout: 30000 })
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  opens.push(Date.now() - t0)
  for (const label of ['4', '5', '6', '2', '1', '3']) {
    const s = Date.now()
    await page.locator('.plan-strip-day', { hasText: label }).first().click()
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    switches.push(Date.now() - s)
  }
  await context.close()
}
await browser.close()
server.close()
console.log(JSON.stringify({ dist: path.basename(dist), activities: ACTIVITIES, tasks: TASKS, throttle: THROTTLE, openMs: opens, openMedian: median(opens), switchMedian: median(switches), switchMax: Math.max(...switches) }))
