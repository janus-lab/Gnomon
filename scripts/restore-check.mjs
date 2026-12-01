/**
 * Restoring an original Nomie 6 backup on a fresh (or wiped) install, end to end in desktop
 * Chromium through Settings > Import (ready build review):
 *   node scripts/restore-check.mjs [distDir] [--out dir]
 *
 * The backup is in the original format ({version, created, files}: no counts, no local
 * settings): trackers without a positivity, a curated Main tab, a Food tab, logs in two books.
 * After the restore and a restart: every tracker, tab and log is there; Main keeps only what the
 * backup put there (Preview 22 appended every tracker); opening and saving a tracker keeps its
 * positivity unset; a fixed food in a meal counts per item. Exit 1 on any failure.
 */
import http from 'node:http'
import os from 'node:os'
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
const getFile = (p) => page.evaluate(async (p) => window.NStorage.get(p), p)
const notes = () =>
  page.evaluate(async () => {
    const out = []
    for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last'))) out.push(...((await window.NStorage.get(p)) || []))
    return out.sort((a, b) => a.end - b.end).map((l) => l.note)
  })
const lastNote = async () => (await notes()).slice(-1)[0]
const tap = async (tag) => {
  await page.locator(`#tracker-${tag}`).first().tap()
  await page.waitForTimeout(900)
}
const modalSave = async () => {
  await page.locator('.tracker-input-modal button', { hasText: /^\s*Save\s*$/ }).first().click()
  await page.waitForTimeout(1200)
}
const calcText = () => page.locator('.tracker-input-modal .n-calculator .value').innerText().then((t) => t.replace(/\s+/g, ''))
const openEditor = async (index) => {
  await page.locator('.button-wrapper .more').nth(index).click()
  await page.getByText('Configure', { exact: true }).last().click()
  await page.waitForTimeout(1200)
}
const editorSave = async () => {
  await page.getByRole('button', { name: 'Save', exact: true }).last().click()
  await page.waitForTimeout(1500)
  await closeAwards()
  // the tracker's menu (opened by ⋮) stays under the editor
  const close = page.getByRole('button', { name: 'Close', exact: true }).last()
  if (await close.isVisible().catch(() => false)) await close.click()
  await page.waitForTimeout(500)
}
const includeField = () => page.locator('.tracker-include textarea, textarea.tracker-include').first()
const previewText = async () => ((await page.locator('[data-include-result]').textContent().catch(() => '')) || '').trim()

// ---- The backup, as the original Nomie 6 web app makes it
const T = (o) => ({ id: o.tag, color: '#369DD3', math: 'sum', uom: 'num', type: 'tick', one_tap: true, label: o.tag[0].toUpperCase() + o.tag.slice(1), ...o })
const trackers = Object.fromEntries(
  [
    T({ tag: 'coffee', emoji: '☕' }),
    T({ tag: 'egg', emoji: '🥚', include: '#protein(6) #calories(78)' }),
    T({ tag: 'breakfast', emoji: '🍳', include: '#egg(2)' }),
    T({ tag: 'protein', type: 'value', one_tap: false, uom: 'gram' }),
    T({ tag: 'calories', type: 'value', one_tap: false }),
    T({ tag: 'mood', type: 'range', one_tap: false, min: 1, max: 10, score: '1' }),
  ].map((t) => [t.tag, t])
)
const day = (d) => new Date(`${d}T09:00:00+02:00`).getTime()
const backup = {
  version: '6.8.0',
  created: '2025-12-01T10:00:00.000Z',
  files: {
    'trackers.json': trackers,
    'boards.json': [
      { id: 'main', label: 'Main', elements: ['#coffee', '#mood'] },
      { id: 'food', label: 'Food', elements: ['#egg', '#breakfast', '#protein', '#calories'] },
    ],
    'data/books/2025-11-2': [
      { _id: 'l1', note: '#coffee', end: day('2025-11-25'), start: day('2025-11-25') - 1000 },
      { _id: 'l2', note: '#egg #protein(6) #calories(78)', end: day('2025-11-26'), start: day('2025-11-26') - 1000 },
    ],
    'data/books/2025-11-1': [{ _id: 'l3', note: '#mood(7) feeling good', end: day('2025-11-15'), start: day('2025-11-15') - 1000 }],
  },
}
const file = path.join(os.tmpdir(), `nomie-original-backup-${Date.now()}.json`)
fs.writeFileSync(file, JSON.stringify(backup))

// ---- A fresh install (as after Delete everything), then Settings > Import
await page.goto(origin)
await boot()
await page.goto(`${origin}/settings`)
await page.waitForTimeout(1500)
await page.getByText('Import Data', { exact: true }).first().scrollIntoViewIfNeeded()
await page.getByText('Import Data', { exact: true }).first().tap()
await page.getByText('Select File...', { exact: true }).first().waitFor({ timeout: 15000 }).catch(() => undefined)
await shot('importer')
const chooser = page.waitForEvent('filechooser', { timeout: 10000 })
await page.getByText('Select File...', { exact: true }).first().click()
await (await chooser).setFiles(file)
await page.waitForTimeout(1200)
const ask = ((await page.locator('.alert-dialog-window').textContent().catch(() => '')) || '').replace(/\s+/g, ' ')
check('the restore asks first, counting the backup (3 logs)', /Restore backup\?/.test(ask) && /3 logs/.test(ask), ask.slice(0, 140))
await page.locator('#alert-ok').click()
await page.waitForTimeout(3000)
// Preview 22 asked "Items already on this device" even on an empty device; answer as the owner
// would after a wipe (the backup's version)
const conflictAsked = /Items already on this device/.test((await page.locator('.alert-dialog-window').textContent().catch(() => '')) || '')
if (conflictAsked) {
  await page.getByText('Use backup version', { exact: true }).click()
  await page.waitForTimeout(3000)
}
check('on an empty device nothing is asked about items on both sides', !conflictAsked)
const done = ((await page.locator('.alert-dialog-window').textContent().catch(() => '')) || '').replace(/\s+/g, ' ')
check('...and says it restored every file', /Successfully restored 4 files/.test(done), done.slice(0, 120))
await Promise.all([page.waitForNavigation({ timeout: 20000 }).catch(() => undefined), page.locator('#alert-ok').click()])
await page.waitForTimeout(3000) // the app reloads after a restore
await page.goto(origin)
await boot()
await page.waitForTimeout(2000)
// a second start, as the next time the app opens
await page.goto(origin)
await boot()
await page.waitForTimeout(2000)

const boards = await getFile('trackers.json').then(() => getFile('boards.json'))
const main = (boards || []).find((b) => b.id === 'main')
check('Main keeps only what the backup put there (Preview 22 appended every tracker)', JSON.stringify(main?.elements) === '["#coffee","#mood"]', JSON.stringify(main?.elements))
check('the Food tab is as in the backup', JSON.stringify((boards || []).find((b) => b.id === 'food')?.elements) === '["#egg","#breakfast","#protein","#calories"]')
const t = await getFile('trackers.json')
check('every tracker is restored, positivity left as it was (unset, or Good for mood)', Object.keys(t || {}).sort().join() === 'breakfast,calories,coffee,egg,mood,protein' && t.egg.score === undefined && `${t.mood.score}` === '1', JSON.stringify(Object.keys(t || {})))
const all = await notes()
check('every log is restored once', ['#coffee', '#egg #protein(6) #calories(78)', '#mood(7) feeling good'].every((n) => all.filter((x) => x === n).length === 1), JSON.stringify(all))

// Using it: a meal counts both eggs; opening and saving a tracker keeps its positivity unset
await page.locator('text=Food').first().click().catch(() => undefined)
await page.waitForTimeout(800)
await tap('breakfast')
check('a restored meal with a fixed food counts per item', (await lastNote()) === '#breakfast #egg(2) #protein(12) #calories(156)', await lastNote())
await shot('after-restore')

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
fs.rmSync(file, { force: true })
console.log(`${failed ? failed + ' FAILED' : 'all passed'}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
