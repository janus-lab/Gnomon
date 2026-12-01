#!/usr/bin/env node
/**
 * Gnomon branding in the built app (desktop Chromium):  node scripts/brand-check.mjs <distDir>
 * Page titles, favicons and web icons served, the loading screen (Gnomon mark and wordmark), the
 * Track header wordmark, the Settings credit (based on Nomie), the wide-layout lockup in Light
 * and Dark, the welcome slide. Screenshots in /tmp/bs. Exit 1 on any failure.
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright'
const dist = path.resolve(process.argv[2] || 'dist'); const OUT = '/tmp/bs'; fs.mkdirSync(OUT, { recursive: true })
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' }
const server = http.createServer((req, res) => { let f = path.join(dist, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html')
  const go = () => { res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res) }
  go() })
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`
let failed = 0
const check = (n, ok, d = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}${d ? ` (${d})` : ''}`) }
const b = await chromium.launch()
const prefs = (theme) => ({ storageType: 'local', onboarded: true, theme, startPage: 'track', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true, language: 'en-us' })
const ctx = async (theme, w = 412, h = 860, onboarded = true) => { const c = await b.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, isMobile: w < 900, hasTouch: w < 900, colorScheme: theme });
  if (onboarded) await c.addInitScript((p) => { if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p })) }, prefs(theme)); return c }
const boot = async (p) => { await p.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 }); await p.waitForTimeout(1500); for (let i = 0; i < 3 && (await p.locator('#accept-award-button').count()); i++) { await p.locator('#accept-award-button').first().click().catch(() => {}); await p.waitForTimeout(400) } }
// loading screen (slow scripts so it stays up)
{ const c = await ctx('light'); const p = await c.newPage(); await p.route(/\/assets\/.*\.js$/, (r) => r.abort()); await p.goto(origin); await p.waitForTimeout(1500); await p.screenshot({ path: `${OUT}/loading.png` })
  check('loading screen: the Gnomon mark and wordmark', (await p.locator('.loading-screen img[src*="gnomon-splash-mark"]').count()) === 1 && (await p.locator('.loading-screen img[alt=Gnomon]').count()) === 1)
  check('browser tab title', (await p.title()) === 'Gnomon', await p.title()); await c.close() }
// icons served
{ const c = await ctx('light'); const p = await c.newPage(); for (const u of ['/favicon.ico', '/favicon.svg', '/favicon.png', '/app-icons/gnomon-192.png', '/app-icons/gnomon-apple-touch-180.png', '/images/gnomon-splash-mark.svg', '/images/gnomon-wordmark-white.svg', '/images/gnomon-lockup-light.svg']) { const r = await p.request.get(origin + u); check(`${u} is served`, r.status() === 200 && /image/.test(r.headers()['content-type'] || '') && (await r.body()).length > 200, `${r.status()} ${r.headers()['content-type']}`) } await c.close() }
for (const theme of ['light', 'dark']) {
  const c = await ctx(theme); const p = await c.newPage(); await p.goto(origin); await boot(p)
  // one board only: the header shows the wordmark
  await p.evaluate(async () => { await window.NStorage.put('boards.json', []) }); await p.reload(); await boot(p)
  await p.screenshot({ path: `${OUT}/track-${theme}.png`, clip: { x: 0, y: 0, width: 412, height: 140 } })
  check(`${theme}: Track header shows the Gnomon wordmark`, (await p.locator('svg.nomie-logo[aria-label=Gnomon]').count()) >= 1)
  check(`${theme}: page title names Gnomon`, / → Gnomon$/.test(await p.title()), await p.title())
  await p.goto(`${origin}/settings`); await p.waitForTimeout(1800); await p.locator('text=Based on Nomie').first().scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(500)
  const bb = await p.locator('text=Based on Nomie').first().boundingBox().catch(() => null)
  if (bb) await p.screenshot({ path: `${OUT}/settings-${theme}.png`, clip: { x: 0, y: Math.max(0, bb.y - 60), width: 412, height: 110 } })
  check(`${theme}: Settings shows Gnomon and the Nomie credit`, !!bb && (await p.locator('text=Gnomon').count()) > 0)
  const about = (await p.locator('text=Based on Nomie').first().locator('xpath=..').innerText().catch(() => '')).replace(/\s+/g, ' ')
  check(`${theme}: Settings names the version tidily (Version 1.2.3 (45), no preview/dn label)`, /Gnomon · Version \d+\.\d+\.\d+ \(\d+\)/.test(about) && !/preview|Version v?dn/i.test(about.split('Based on')[0]), about.slice(0, 90)); await c.close()
  const d = await ctx(theme, 1280, 800); const q = await d.newPage(); await q.goto(origin); await boot(q); await q.screenshot({ path: `${OUT}/desktop-${theme}.png`, clip: { x: 0, y: 0, width: 420, height: 200 } })
  check(`${theme}: wide layout shows the ${theme} lockup`, (await q.locator(`img[src*="gnomon-lockup-${theme}"]`).count()) === 1); await d.close()
}
// onboarding welcome
{ const c = await ctx('light', 412, 860, false); const p = await c.newPage(); await p.goto(origin); await p.waitForTimeout(6000); await p.screenshot({ path: `${OUT}/welcome.png` })
  check('welcome slide shows the wordmark', (await p.locator('svg.nomie-logo[aria-label=Gnomon]').count()) === 1); await c.close() }
await b.close(); server.close()
console.log(failed ? `${failed} checks FAILED` : 'all passed'); process.exit(failed ? 1 : 0)
