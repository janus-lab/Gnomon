#!/usr/bin/env node
/**
 * Screenshots for the brand kit and the README: the built app with a made-up, believable month
 * of tracking (no one's real data), on a 412 x 915 phone screen at 2x, in Light and Dark.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=... node scripts/brand-screens.mjs dist [--out brand/kit/screenshots]
 *
 * Writes <screen>-<theme>.png for track, timeline, plan, history and stats (Mood's stats).
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const out = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : 'brand/kit/screenshots')
fs.mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const TRACKERS = {
  mood: { id: 't-mood', tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5, math: 'mean', color: '#6a5acd', emoji: '🙂' },
  coffee: { id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', color: '#a0522d', emoji: '☕' },
  water: { id: 't-water', tag: 'water', label: 'Water', type: 'value', uom: 'cup', default: 1, color: '#2b8ac9', emoji: '💧' },
  sleep: { id: 't-sleep', tag: 'sleep', label: 'Sleep', type: 'value', uom: 'hour', color: '#334155', emoji: '😴' },
  focus: { id: 't-focus', tag: 'focus', label: 'Deep work', type: 'timer', uom: 'timer', color: '#0f766e', emoji: '🎯' },
  walk: { id: 't-walk', tag: 'walk', label: 'Walk', type: 'value', uom: 'min', color: '#16a34a', emoji: '🚶' },
  gym: { id: 't-gym', tag: 'gym', label: 'Gym', type: 'tick', color: '#dc2626', emoji: '🏋️' },
  read: { id: 't-read', tag: 'read', label: 'Reading', type: 'tick', color: '#cd853f', emoji: '📚' },
  journal: { id: 't-journal', tag: 'journal', label: 'Journal', type: 'tick', color: '#db2777', emoji: '✍️' },
}
const A = (id, tag, start, duration, days) => ({ id, trackerId: TRACKERS[tag].id, trackerTag: tag, start, duration, days, from: '2026-01-01', created: 1, updated: 1 })
const PLAN = {
  schema: 1,
  activities: {
    a1: A('a1', 'coffee', 7 * 60, 10, 0b1111111),
    a2: A('a2', 'walk', 7 * 60 + 30, 30, 0b1111111),
    a3: A('a3', 'focus', 9 * 60, 120, 0b0111110),
    a4: A('a4', 'water', 11 * 60, 5, 0b1111111),
    a5: A('a5', 'gym', 18 * 60, 60, 0b0101010),
    a6: A('a6', 'read', 21 * 60 + 30, 30, 0b1111111),
    a7: A('a7', 'journal', 22 * 60, 10, 0b1111111),
  },
}
const NOTES = [
  (r) => `#mood(${3 + (r % 3)}) Slow start, sunny walk to the bakery @maria +home`,
  () => `#coffee #water(2)`,
  (r) => `#walk(${25 + (r % 4) * 10}) along the river +outside`,
  (r) => `#focus(${5400 + (r % 3) * 1800}) wrote the chapter outline +work`,
  () => `#water #read Finished two chapters of the novel`,
  (r) => `#sleep(${6.5 + (r % 4) * 0.5}) #mood(${2 + (r % 4)})`,
  (r) => (r % 2 ? `#gym leg day, felt strong #mood(5)` : `#journal grateful for a quiet evening with @sam`),
]

const browser = await chromium.launch()
for (const theme of ['light', 'dark']) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, colorScheme: theme, timezoneId: 'Europe/Athens', locale: 'en-US' })
  await context.addInitScript((theme) => {
    if (!localStorage.getItem('data/localDB/preferences'))
      localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: { storageType: 'local', onboarded: true, alwaysLocate: false, theme, startPage: 'track', language: 'en-us', weekStarts: 'monday', hideBackupMessage: true, backupNoticeDiscarded: true, backupDays: -1 } }))
  }, theme)
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error('[page error]', e.message))
  const boot = async () => {
    await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 60000 })
    await page.waitForSelector('#textarea-capture-note', { timeout: 60000 })
  }
  await page.goto(origin)
  await boot()
  await page.evaluate(
    async ({ trackers, plan, notes }) => {
      const p = (n) => String(n).padStart(2, '0')
      const bookId = (t) => {
        const d = new Date(t)
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
      }
      const books = {}
      const now = new Date()
      const fns = notes.map((n) => new Function('r', `return (${n})(r)`))
      for (let d = 0; d < 35; d++) {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - d)
        const hours = [7.2, 8.1, 9.4, 12.6, 15.3, 19.1, 21.8]
        fns.forEach((fn, i) => {
          const end = day.getTime() + hours[i] * 3600000
          if (end > now.getTime() - 60000) return
          if ((d + i) % 9 === 4) return // a few gaps, like real life
          const id = bookId(end)
          ;(books[id] = books[id] || []).push({ _id: `demo-${d}-${i}`, note: fn(d + i), end, start: end - 1000, source: 'n6' })
        })
      }
      for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
      await window.NStorage.put('trackers.json', trackers)
      await window.NStorage.put('plan.json', plan)
    },
    { trackers: TRACKERS, plan: PLAN, notes: NOTES.map(String) }
  )
  await page.reload()
  await boot()
  const go = async (route) => {
    await page.evaluate((r) => {
      window.history.pushState({}, '', r)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }, route)
    await page.waitForTimeout(1800)
  }
  for (const [name, route] of [['track', '/'], ['timeline', '/timeline'], ['plan', '/plan'], ['history', '/history']]) {
    await go(route)
    await page.mouse.move(0, 0)
    await page.evaluate(() => document.activeElement?.blur?.()) // no keyboard focus ring (a finger leaves none)
    await page.screenshot({ path: path.join(out, `${name}-${theme}.png`) })
  }
  // Mood's stats: the tile's menu, then Stats
  await go('/')
  try {
    await page.locator('.button-wrapper').filter({ hasText: 'Mood' }).first().locator('button.more').click({ timeout: 5000 })
    await page.waitForTimeout(700)
    await page.getByText('Stats', { exact: true }).last().click({ timeout: 5000 })
    await page.waitForTimeout(5000) // the charts animate in
    await page.mouse.move(0, 0)
    await page.screenshot({ path: path.join(out, `stats-${theme}.png`) })
  } catch (e) {
    console.error('stats screen skipped:', e.message.split('\n')[0])
    await page.screenshot({ path: path.join(out, `stats-${theme}-failed.png`) })
  }
  await context.close()
}
await browser.close()
server.close()
console.log(`screenshots in ${path.relative(process.cwd(), out)}`)
