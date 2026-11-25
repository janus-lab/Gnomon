#!/usr/bin/env node
/**
 * Smoke test of a built bundle in headless Chromium: node scripts/smoke-web.mjs [distDir]
 * Fails (exit 1) on any uncaught page error. Checks:
 * 1. a fresh install shows onboarding;
 * 2. an onboarded app boots, then with 60 days of entries Analytics (lazy chunk), Settings,
 *    Timeline (entries shown) and History open.
 * Needs PLAYWRIGHT_BROWSERS_PATH with chromium-headless-shell installed.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const dist = path.resolve(process.argv[2] || 'dist')
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown' }
const server = http.createServer((req, res) => {
  let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`
const errors = []
const results = []
let step = 'start'
const browser = await chromium.launch()

const check = async (name, fn) => {
  step = name
  try {
    await fn()
    results.push(`ok   ${name}`)
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split('\n')[0]}`)
  }
}

// 1. Fresh install
{
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 915 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`fresh: ${e.message}`))
  await check('fresh install shows onboarding', async () => {
    await page.goto(origin)
    await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 60000 })
    await page.waitForSelector('text=/Next|Get Started|Welcome|Begin/i', { timeout: 30000 })
  })
  await context.close()
}

// 2. Onboarded app and main screens
{
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 915 } })
  await context.addInitScript(() => {
    if (!localStorage.getItem('data/localDB/preferences'))
      localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: { storageType: 'local', onboarded: true, alwaysLocate: false, startPage: 'track' } }))
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`${step}: ${e.message}\n${(e.stack || '').split('\n').slice(1, 4).join('\n')}`))
  await check('boots to the capture box', async () => {
    await page.goto(origin)
    await page.waitForSelector('#textarea-capture-note', { timeout: 60000, state: 'attached' })
  })
  // With data: several screens only misbehave with entries (an effect loop in the
  // Timeline with entries was missed by an empty-database smoke test)
  await check('boots with 60 days of entries', async () => {
    await page.evaluate(async () => {
      const bookId = (t) => {
        const d = new Date(t)
        const p = (n) => String(n).padStart(2, '0')
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
      }
      const books = {}
      for (let d = 0; d < 60; d++)
        for (let i = 0; i < 6; i++) {
          const end = Date.now() - d * 86400000 - i * 3600000
          ;(books[bookId(end)] = books[bookId(end)] || []).push({ _id: `smoke${d}-${i}`, note: `#mood(${(i % 5) + 1}) #coffee @bob +home note ${i}`, end })
        }
      for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
      await window.NStorage.put('trackers.json', { coffee: { tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true }, mood: { tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 5 } })
    })
    await page.reload()
    await page.waitForSelector('#textarea-capture-note', { timeout: 60000, state: 'attached' })
    await page.waitForSelector('#tracker-coffee', { timeout: 30000 })
  })
  for (const [route, text] of [
    ['/analytics', /analytics|pivot|Loading analytics/i],
    ['/settings', /settings|My Data|Backup/i],
    ['/timeline', /note \d/i],
    ['/history', /history|today|day/i],
  ]) {
    await check(`opens ${route}`, async () => {
      await page.evaluate((r) => {
        window.history.pushState({}, '', r)
        window.dispatchEvent(new PopStateEvent('popstate'))
      }, route)
      await page.waitForTimeout(2500)
      const body = await page.evaluate(() => document.body.innerText)
      if (!text.test(body)) throw new Error(`expected ${text} on ${route}`)
    })
  }
  await context.close()
}

await browser.close()
server.close()
results.forEach((r) => console.log(r))
errors.forEach((e) => console.log(`page error: ${e}`))
process.exit(errors.length || results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
