/**
 * Tracker input end to end (ready build review), desktop Chromium, through the screens; every
 * check reads what was stored (window.NStorage):
 *   node scripts/input-check.mjs [distDir] [--out dir]
 *
 * The keypad adds decimals (3 + 1.5 = 4.5, was 31.5); the first key after a quick amount
 * replaces it; a range with default 0 saves 0 (was its minimum); #water({value}ml) saves
 * 250ml (was "(250)ml", read as 1); a combo saves a typed 0; a long press adds Also Include
 * without a default; opening a habit's More Options and saving leaves its default unset (was
 * Done); saving a value doesn't rewrite trackers.json. Exit 1 on any failure.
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

// ---- Seed
await page.goto(origin)
await boot()
const T = (o) => ({ id: o.tag, color: '#369DD3', math: 'sum', uom: 'num', type: 'tick', label: o.tag[0].toUpperCase() + o.tag.slice(1), ...o })
const seeded = Object.fromEntries(
  [
    T({ tag: 'num', type: 'value' }),
    T({ tag: 'protein', type: 'value', uom: 'gram' }),
    T({ tag: 'carbs', type: 'value', uom: 'gram' }),
    T({ tag: 'water', type: 'value', uom: 'milliliter' }),
    T({ tag: 'rice', type: 'value', uom: 'gram', include: '#protein({value}*0.027)', portions: [{ label: 'My bowl', value: 180 }] }),
    T({ tag: 'mood', type: 'range', min: -5, max: 5, default: 0, step: 1 }),
    T({ tag: 'glass', type: 'value', uom: 'milliliter', include: '#water({value}ml)' }),
    T({ tag: 'eat', type: 'note', note: '#protein #carbs' }),
    T({ tag: 'egg', one_tap: true, include: '#protein(6) #calories(78)' }),
    T({ tag: 'calories', type: 'value' }),
    T({ tag: 'floss', type: 'habit' }),
  ].map((t) => [t.tag, t])
)
await page.evaluate(async (trackers) => {
  await window.NStorage.put('trackers.json', trackers)
  await window.NStorage.put('boards.json', [{ id: 'main', label: 'Main', elements: ['#num', '#rice', '#mood', '#glass', '#eat', '#egg', '#floss'] }])
}, seeded)
await page.goto(origin)
await boot()
// count writes of trackers.json from here on
await page.evaluate(() => {
  const put = window.NStorage.put.bind(window.NStorage)
  window.__trackerWrites = 0
  window.NStorage.put = (p, ...rest) => {
    if (p === 'trackers.json') window.__trackerWrites++
    return put(p, ...rest)
  }
})
const keys = async (seq) => {
  for (const k of seq.split(' ')) {
    await page.locator(`.tracker-input-modal [id="calc-button-${k}"]`).first().click()
    await page.waitForTimeout(80)
  }
}

// A. keypad decimals
await tap('num')
await keys('3 + 1 . 5')
await modalSave()
check('the keypad adds a decimal: 3 + 1.5 saves 4.5 (was 31.5)', (await lastNote()) === '#num(4.5)', await lastNote())
check('saving a value does not rewrite trackers.json', (await page.evaluate(() => window.__trackerWrites)) === 0, `${await page.evaluate(() => window.__trackerWrites)} writes`)

// B. quick amount, then a key replaces it
await tap('rice')
await page.locator('.tracker-input-modal [data-portion="180"]').click()
await page.waitForTimeout(300)
await keys('9 0')
await modalSave()
check('after a quick amount the first key replaces it (90, not 18090)', (await lastNote()) === '#rice(90) #protein(2.4)', await lastNote())

// C. range with default 0
await tap('mood')
await page.waitForTimeout(400)
await modalSave()
check('a range from -5 to 5 with default 0 saves 0 (was -5)', (await lastNote()) === '#mood(0)', await lastNote())

// D. a unit after {value}
await tap('glass')
await keys('2 5 0')
await modalSave()
check('#water({value}ml) saves #water(250ml) (was "(250)ml", read as 1)', (await lastNote()) === '#glass(250) #water(250ml)', await lastNote())

// E. combo: a typed 0 is saved
await tap('eat')
await page.waitForTimeout(500)
const carbs = page.locator('.tracker-input-combo input[aria-label="Carbs"]')
await carbs.click()
await carbs.fill('0')
await carbs.dispatchEvent('change')
await page.waitForTimeout(300)
await modalSave()
check('a combo saves a typed 0, and only what was touched', (await lastNote()) === '#eat #carbs(0)', await lastNote())

// F. long press on a food without a default
const before = (await notes()).length
const egg = page.locator('#tracker-egg').first()
const box = await egg.boundingBox()
const ev = { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }
await egg.dispatchEvent('pointerdown', ev)
await page.waitForTimeout(1200)
await egg.dispatchEvent('pointerup', ev)
await page.waitForTimeout(600)
const dialogText = ((await page.locator('.alert-dialog-window').textContent().catch(() => '')) || '').replace(/\s+/g, ' ')
check('a long press offers the note with Also Include (no default needed)', /#egg #protein\(6\) #calories\(78\)/.test(dialogText), dialogText.slice(0, 120))
await page.locator('#alert-ok').click().catch(() => undefined)
await page.waitForTimeout(1200)
check('...and saves it', (await notes()).length === before + 1 && (await lastNote()) === '#egg #protein(6) #calories(78)', await lastNote())

// G. habit: More Options + Save leaves the default unset
await openEditor(6) // floss
await page.getByText('More Options', { exact: false }).first().click()
await page.waitForTimeout(600)
check('a habit without a default shows "No default"', /No default/.test(await page.locator('select').filter({ has: page.locator('option', { hasText: 'Failed' }) }).first().evaluate((el) => el.options[el.selectedIndex]?.textContent || '').catch(() => '')))
await shot('habit-light')
await page.getByRole('button', { name: 'Save', exact: true }).last().click()
await page.waitForTimeout(1500)
const floss = (await getFile('trackers.json')).floss
check('...and saving leaves it unset (was Done)', floss && (floss.default === undefined || floss.default === null), JSON.stringify(floss?.default))

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
console.log(`${failed ? failed + ' FAILED' : 'all passed'}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
