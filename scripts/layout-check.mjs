#!/usr/bin/env node
/**
 * Safe-area layout check in headless Chromium: node scripts/layout-check.mjs [distDir] [--shots dir]
 *
 * Emulates an edge-to-edge Android phone (412x905 CSS px) with real
 * env(safe-area-inset-*) values (DevTools Emulation.setSafeAreaInsetsOverride) and,
 * like Capacitor's SystemBars with insetsHandling 'css', the --safe-area-inset-*
 * variables. Two cases:
 * - normal: status bar 40px, gesture bar 24px
 * - fullscreen: status bar hidden, display cutout 32px, gesture bar 24px
 * On each screen it lists visible buttons, links and inputs that start inside the top
 * inset (under the status bar or cutout), and checks the top inset is not applied twice
 * to the main header. Wide layout (1000 px): the side navigation lists Workout and leaves
 * out sections hidden in Settings. Exit 1 on any finding.
 * This is desktop Chromium, not the Android WebView: confirm on the phone.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const shotsAt = args.indexOf('--shots')
const shots = shotsAt > -1 ? args[shotsAt + 1] : null
if (shots) fs.mkdirSync(shots, { recursive: true })

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' }
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`
const prefs = { state: { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true } }

const findings = []
const browser = await chromium.launch()

for (const mode of [
  { name: 'normal', top: 40, bottom: 24 },
  { name: 'fullscreen', top: 32, bottom: 24 },
]) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 905 }, isMobile: true, hasTouch: true })
  await context.addInitScript(({ p, m }) => {
    if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
    const inject = () => {
      const s = document.documentElement?.style
      if (!s) return setTimeout(inject, 5)
      s.setProperty('--safe-area-inset-top', `${m.top}px`)
      s.setProperty('--safe-area-inset-bottom', `${m.bottom}px`)
      s.setProperty('--safe-area-inset-left', '0px')
      s.setProperty('--safe-area-inset-right', '0px')
    }
    inject()
  }, { p: prefs, m: mode })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: mode.top, bottom: mode.bottom, left: 0, right: 0 } })
  page.on('pageerror', (e) => findings.push(`${mode.name}: page error ${e.message}`))

  const boot = async () => {
    await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
    await page.waitForSelector('#textarea-capture-note', { timeout: 90000, state: 'attached' })
    await page.waitForTimeout(1200)
  }
  await page.goto(origin)
  await boot()
  await page.evaluate(async () => {
    await window.NStorage.put('trackers.json', {
      coffee: { tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕' },
      mood: { tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5, color: '#369', emoji: '🙂' },
    })
  })
  await page.reload()
  await boot()

  const check = async (screen) => {
    await page.waitForTimeout(900)
    const res = await page.evaluate((top) => {
      const bad = []
      for (const el of document.querySelectorAll('button, a[href], input, textarea, select, [role="button"]')) {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue
        if (r.bottom <= 0 || r.top >= window.innerHeight) continue
        // is it really on top at its centre (not behind a modal)?
        const hit = document.elementFromPoint(Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.max(0, r.top + Math.min(r.height / 2, 10)))
        if (!hit || !(el === hit || el.contains(hit) || hit.contains(el))) continue
        if (r.top < top - 0.5) bad.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''} "${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" top=${Math.round(r.top)}`)
      }
      const header = document.querySelector('.header-slot')
      const headerPad = header ? parseFloat(getComputedStyle(header).paddingTop) : null
      return { bad, headerPad }
    }, mode.top)
    for (const b of res.bad) findings.push(`${mode.name} / ${screen}: under the top inset: ${b}`)
    if (res.headerPad !== null && Math.abs(res.headerPad - mode.top) > 0.5) findings.push(`${mode.name} / ${screen}: header top padding ${res.headerPad}px, expected ${mode.top}px`)
    if (shots) await page.screenshot({ path: path.join(shots, `${mode.name}-${screen}.png`) })
    console.log(`${mode.name.padEnd(10)} ${screen.padEnd(16)} ${res.bad.length ? `${res.bad.length} control(s) under the top inset` : 'ok'}`)
  }

  await check('track')
  // Tracker editor (the D11 report): ⋮ on a tracker button, then Configure
  try {
    await page.locator('.button-wrapper .more').first().click({ timeout: 10000 })
    await page.getByText('Configure', { exact: true }).last().click({ timeout: 10000 })
    await page.waitForTimeout(1200)
    await check('tracker-editor')
  } catch (e) {
    if (shots) await page.screenshot({ path: path.join(shots, `${mode.name}-editor-failed.png`) })
    findings.push(`${mode.name}: could not open the tracker editor: ${e.message.split('\n').slice(0, 3).join(' ')}`)
  }
  await page.goto(origin)
  await boot()
  // A centred dialog: Remove asks for confirmation (cancelled, nothing is removed)
  try {
    await page.locator('.button-wrapper .more').first().click({ timeout: 10000 })
    await page.getByText('Remove', { exact: true }).last().click({ timeout: 10000 })
    await check('confirm-dialog')
    await page.getByText('Cancel', { exact: true }).last().click({ timeout: 5000 }).catch(() => undefined)
  } catch (e) {
    findings.push(`${mode.name}: could not open the confirm dialog: ${e.message.split('\n')[0]}`)
  }
  await page.goto(origin)
  await boot()
  for (const route of ['/timeline', '/settings']) {
    await page.evaluate((r) => {
      window.history.pushState({}, '', r)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }, route)
    await check(route.slice(1))
  }
  await context.close()
}

// Wide layout (a phone in landscape, a tablet: the side navigation instead of the bottom
// bar). Round 10: it had no Workout entry and ignored the sections hidden in Settings.
{
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1000, height: 600 } })
  await context.addInitScript((p) => {
    if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
  }, { state: { ...prefs.state, hiddenTabs: ['goals'] } })
  const page = await context.newPage()
  page.on('pageerror', (e) => findings.push(`wide: page error ${e.message}`))
  await page.goto(origin)
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
  await page.waitForSelector('.desktop-sidebar', { timeout: 90000 })
  await page.waitForTimeout(1200)
  const items = await page.evaluate(() => [...document.querySelectorAll('.desktop-sidebar button, .desktop-sidebar a')].map((b) => b.textContent.trim()).filter(Boolean))
  if (!items.some((t) => /(^|\s)Workout$/.test(t))) findings.push(`wide: the side navigation has no Workout entry (${items.join(', ')})`)
  if (items.some((t) => /(^|\s)Goals$/.test(t))) findings.push('wide: the side navigation shows Goals, hidden in Settings')
  await context.close()
}

await browser.close()
server.close()
findings.forEach((f) => console.log(`FINDING ${f}`))
process.exit(findings.length ? 1 : 0)
