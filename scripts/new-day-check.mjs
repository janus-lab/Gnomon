#!/usr/bin/env node
/**
 * The day changes while Nomie is open (desktop Chromium; the owner's report, Preview 12):
 *   node scripts/new-day-check.mjs <distDir> [--out dir]  (screenshots after the change)
 *
 * 1. Screen off before midnight, on after it (visibility hidden → visible, as Android's
 *    pause/resume): the "It's Monday!" message, then a working app, not a blank page with
 *    a spinner; the text typed in the note box is still there; a tap is saved on the new
 *    day; Plan shows the new day.
 * 2. Left on screen across midnight into a new month (the 2-minute check): the same, and
 *    the tap goes into the new month's book.
 * The note typed before midnight is saved 5+ minutes later, so Save asks which time to use
 * (ready build); the check answers "When you started".
 * Every check reads the stored data or the page; exit 1 on any failure.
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
const prefs = { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true, weekStarts: 'monday', use24hour: true }

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

const browser = await chromium.launch()

async function scenario(label, startAt, crossMidnight, newDay) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Athens' })
  await context.addInitScript((p) => {
    if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
    // Screen on/off as Android reports it to the WebView
    const w = window
    w.__vis = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w.__vis })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => w.__vis === 'hidden' })
  }, prefs)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.clock.install({ time: new Date(startAt) })
  const boot = async () => {
    await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
    await page.waitForSelector('#textarea-capture-note', { timeout: 90000 })
    await page.waitForTimeout(1200)
    for (let i = 0; i < 3 && (await page.locator('#accept-award-button').count()); i++) {
      await page.locator('#accept-award-button').first().click().catch(() => undefined)
      await page.waitForTimeout(600)
    }
  }
  await page.goto(origin)
  await boot()
  await page.evaluate(async () => {
    await window.NStorage.put('trackers.json', { coffee: { id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕' } })
  })
  await page.reload()
  await boot()
  const typed = 'a note typed before midnight'
  await page.locator('#textarea-capture-note').fill(typed)
  await page.waitForTimeout(600)

  await crossMidnight(page)
  // what the owner saw: the message, then (before the fix) a blank page and a spinner
  await page.waitForTimeout(800)
  const toasts = await page.locator('.toast').allTextContents()
  check(`${label}: the new-day message appears`, toasts.some((t) => t.includes(`It's ${newDay.weekday}`)), toasts.join(' | '))
  await page.waitForTimeout(4000)
  // Nomie's own day-streak award for this new profile (not part of the bug): close it
  for (let i = 0; i < 3 && (await page.locator('#accept-award-button').count()); i++) {
    await page.locator('#accept-award-button').first().click().catch(() => undefined)
    await page.waitForTimeout(800)
  }
  const state = await page.evaluate(() => ({
    capture: !!document.querySelector('#textarea-capture-note'),
    tabs: !!document.querySelector('#app-tabs'),
    blocker: [...document.querySelectorAll('.backdrop2, .blocker, [class*="blocker"]')].filter((e) => e.offsetParent !== null).length,
    spinners: [...document.querySelectorAll('.spinner, [class*="spinner"], [class*="Spinner"], svg[class*="spin"], .n-spinner')].filter((e) => e.getBoundingClientRect().width > 0).length,
    text: document.body.innerText.trim().slice(0, 80),
  }))
  check(`${label}: the app is usable after the day changed (no blank page, no endless spinner)`, state.capture && state.tabs && state.blocker === 0 && state.spinners === 0, JSON.stringify(state))
  if (OUT) await page.screenshot({ path: `${OUT}/${label.replace(/\W+/g, '-')}.png` })
  const stillTyped = state.capture ? await page.locator('#textarea-capture-note').inputValue() : ''
  check(`${label}: the text typed in the note box is still there`, stillTyped === typed, stillTyped)

  if (state.capture) {
    // Save the note typed before midnight (its Save row also covers the tabs)
    await page.locator('#note-capture button', { hasText: /^\s*Save\s*$/ }).first().click()
    await page.waitForTimeout(1200)
    // Typed before midnight, saved 5+ minutes later: Save asks which time (ready build); the
    // note keeps the time typing began, as Nomie always dated it
    const asked = page.locator('.pop-menu2', { hasText: 'You started this note at' })
    check(`${label}: Save asks which time to use (typed 5+ minutes earlier)`, (await asked.count()) === 1)
    await page.locator('.pop-menu2 button', { hasText: 'When you started' }).first().click().catch(() => undefined)
    await page.waitForTimeout(2000)
    // leave the note box (a focused box takes tracker taps into the note, on any day)
    await page.mouse.click(200, 420)
    await page.waitForTimeout(800)
    if (OUT) await page.screenshot({ path: `${OUT}/${label.replace(/\W+/g, '-')}-saved.png` })
    await page.locator('#tracker-coffee').first().tap()
    await page.waitForTimeout(2500)
    const books = await page.evaluate(async () => {
      const out = {}
      for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last'))) out[p] = (await window.NStorage.get(p)) || []
      return out
    })
    const logs = Object.values(books).flat()
    const day = (ms) => {
      const d = new Date(ms)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    const noteLogs = logs.filter((l) => l.note === typed)
    check(`${label}: the note typed before midnight, saved after it, is stored exactly once`, noteLogs.length === 1, `${noteLogs.length} found, end ${noteLogs.map((l) => new Date(l.end).toString().slice(0, 24)).join(",")}; books: ${Object.keys(books).join(",")}`)
    const coffee = logs.filter((l) => l.note && /^#coffee\b/.test(l.note.trim()))
    check(`${label}: a tap after midnight is saved once, on the new day `, coffee.length === 1 && day(coffee[0].end) === newDay.key, `${coffee.length} found`)
    if (OUT) await page.screenshot({ path: `${OUT}/${label.replace(/\W+/g, '-')}-tapped.png` })
    await page.locator('#app-tabs .tab-plan a').click({ timeout: 8000 }).catch((e) => errors.push(`Plan tab: ${e.message.split('\n')[0]}`))
    await page.waitForTimeout(1500)
    const subtitle = await page.locator('.plan-header p').first().textContent().catch(() => '')
    check(`${label}: Plan shows the new day`, subtitle.includes(newDay.planLabel), subtitle)
  }
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '))
  await context.close()
}

const hide = (page) => page.evaluate(() => {
  window.__vis = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
})
const show = (page) => page.evaluate(() => {
  window.__vis = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
})

await scenario(
  'screen off over midnight',
  '2026-11-29T23:57:00+02:00',
  async (page) => {
    await hide(page)
    await page.clock.fastForward('20:00') // 20 minutes with the screen off
    await show(page)
  },
  { weekday: 'Monday', key: '2026-11-30', book: '2026-11', planLabel: 'November 30' }
)

await scenario(
  'on screen into a new month',
  '2026-11-30T23:57:00+02:00',
  async (page) => {
    await page.clock.fastForward('05:00') // the 2-minute check runs after midnight
  },
  { weekday: 'Tuesday', key: '2026-12-01', book: '2026-12', planLabel: 'December 1' }
)

await browser.close()
server.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
