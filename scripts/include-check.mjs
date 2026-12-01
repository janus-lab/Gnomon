#!/usr/bin/env node
/**
 * Also Include 2 (round 20, docs/specs/ALSO_INCLUDE.md), desktop Chromium, through the screens;
 * every check reads storage:
 *   node scripts/include-check.mjs <distDir> [--out dir]
 *
 * 1. Taps: an old fixed food saves as before; a meal adds its foods' nutrients once each; a
 *    food in grams saves plain numbers; another tracker's last value / today's total.
 * 2. Value input: quick amounts as chips, the last amount filled in (first key replaces it).
 * 3. Editor: preview of what a tap records (fixed tick foods count per item, round 22), a typo reported, + Tracker
 *    with the amount sheet, a loop refused on Save, quick amounts saved. Light and dark.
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

// ---- Seed: the owner's food setup (fixed foods), a per-item food, a meal, a food in grams
await page.goto(origin)
await boot()
const T = (o) => ({ id: o.tag, color: '#369DD3', math: 'sum', uom: 'num', type: 'tick', one_tap: true, label: o.tag[0].toUpperCase() + o.tag.slice(1), ...o })
await page.evaluate(
  async (trackers) => {
    await window.NStorage.put('trackers.json', trackers)
    await window.NStorage.put('boards.json', [{ id: 'food', label: 'Food', elements: ['#egg', '#toast', '#breakfast', '#rice', '#shake', '#weight', '#oats', '#porridge'] }])
  },
  Object.fromEntries(
    [
      T({ tag: 'protein', type: 'value', one_tap: false, uom: 'gram' }),
      T({ tag: 'calories', type: 'value', one_tap: false }),
      T({ tag: 'egg', emoji: '🥚', include: '#protein(6) #calories(78)' }),
      T({ tag: 'toast', emoji: '🍞', include: '#protein({value}*3) #calories({value}*80)' }),
      T({ tag: 'breakfast', emoji: '🍳', include: '#egg(2) #toast(1)' }),
      T({ tag: 'rice', emoji: '🍚', type: 'value', one_tap: false, uom: 'gram', include: '#protein({value}*0.027) #calories({value}/100*130)', portions: [{ label: 'My bowl', value: 180 }] }),
      T({ tag: 'weight', type: 'value', one_tap: false, uom: 'kg' }),
      T({ tag: 'ppk', type: 'value', one_tap: false, math: 'mean' }),
      T({ tag: 'shake', emoji: '🥤', include: '#protein(30) #ppk({#protein.today}/{#weight.last})' }),
      // A value tracker with a fixed amount, which a meal includes by weight (stays once)
      T({ tag: 'oats', emoji: '🌾', type: 'value', one_tap: false, uom: 'gram', include: '#protein(5)' }),
      T({ tag: 'porridge', emoji: '🥣', include: '#oats(50)' }),
    ].map((t) => [t.tag, t])
  )
)
await page.goto(origin)
await boot()
await shot('board')

// ---- 1. Taps
await tap('egg')
check('an old fixed food saves exactly as before', (await lastNote()) === '#egg #protein(6) #calories(78)', await lastNote())
await tap('breakfast')
check(
  "a meal saves its foods and each nutrient once, totalled; the fixed egg counts twice (round 22)",
  (await lastNote()) === '#breakfast #egg(2) #toast(1) #protein(15) #calories(236)',
  await lastNote()
)

await tap('rice')
const chip = page.locator('.tracker-input-modal [data-portion="180"]')
check('a value tracker shows its quick amounts as buttons', await chip.isVisible(), (await page.locator('[data-portions]').textContent().catch(() => ''))?.trim())
await shot('input-chips-light')
await chip.click()
await page.waitForTimeout(300)
check('a quick amount fills the value', (await calcText()).includes('180'), await calcText())
await modalSave()
check('a food in grams saves plain numbers (180 g of rice)', (await lastNote()) === '#rice(180) #protein(4.9) #calories(234)', await lastNote())

await tap('rice')
check('the value input starts at the last amount used', (await calcText()).includes('180'), await calcText())
await page.locator('#calc-button-9').click()
await page.waitForTimeout(200)
check('...and the first key replaces it', (await calcText()) === '9' || (await calcText()).startsWith('9'), await calcText())
await page.locator('.tracker-input-modal button', { hasText: /^\s*Cancel\s*$/ }).first().click().catch(() => page.keyboard.press('Escape'))
await page.waitForTimeout(700)

await tap('shake')
check("a missing last value leaves only that tag out", (await lastNote()) === '#shake #protein(30)', await lastNote())
await tap('weight')
for (const k of ['8', '0']) await page.locator(`#calc-button-${k}`).click()
await modalSave()
await page.waitForTimeout(1200)
const proteinToday = (await notes()).reduce((n, s) => n + [...s.matchAll(/#protein\(([\d.]+)\)/g)].reduce((a, m) => a + Number(m[1]), 0), 0)
await tap('shake')
const ppk = Math.round((proteinToday / 80) * 10) / 10
check("today's total and another tracker's last value", (await lastNote()) === `#shake #protein(30) #ppk(${ppk})`, `${await lastNote()} expected ppk ${ppk}`)

// ---- 3. Editor
await openEditor(0) // egg, fixed amounts, counted twice by Breakfast
check('a fixed food tick a meal counts twice needs no fixing (no hint, no button)', (await page.locator('[data-include-preview]').count()) === 1 && (await page.locator('[data-include-own-fixed], [data-include-problem]').count()) === 0 && !/Make /.test((await page.locator('[data-include-preview]').textContent()) || ''))
await page.getByRole('button', { name: 'Cancel', exact: true }).first().click()
await page.waitForTimeout(600)
await page.getByRole('button', { name: 'Close', exact: true }).last().click().catch(() => undefined)
await page.waitForTimeout(500)
await openEditor(2) // breakfast
check('the editor shows what a tap records, both eggs counted', (await previewText()) === '#breakfast #egg(2) #toast(1) #protein(15) #calories(236)', await previewText())
check('...with no problem to fix, and Egg is left as you wrote it', (await page.locator('[data-include-problem]').count()) === 0 && (await getFile('trackers.json')).egg.include === '#protein(6) #calories(78)')
await page.locator('[data-include-preview]').scrollIntoViewIfNeeded()
await shot('editor-breakfast-light')

await includeField().click()
await includeField().press('End')
await includeField().type(' #protien(3)')
await page.waitForTimeout(400)
check('a typo is reported', (await page.locator('[data-include-problem="unknown"]').textContent().catch(() => ''))?.includes('#protien'))
await includeField().fill('#egg(2) #toast(1)')
await page.waitForTimeout(300)

await page.locator('[data-include-button="tracker"]').click()
await page.waitForTimeout(600)
const menuText = ((await page.locator('.pop-menu2, .pop-menu').last().textContent().catch(() => '')) || '').replace(/\s+/g, ' ')
check('+ Tracker offers the trackers used in includes first', /Protein/.test(menuText) && /Calories/.test(menuText) && /Another tracker/.test(menuText), menuText.slice(0, 120))
await page.locator('.pop-menu2 button, .pop-menu button', { hasText: 'Calories' }).first().click()
await page.waitForTimeout(700)
const modes = await page.locator('[data-amount-mode]').evaluateAll((els) => els.map((e) => `${e.dataset.amountMode}:${e.textContent.trim()}`))
check('for a tick the amount sheet offers "Per 1 breakfast" and no value only', JSON.stringify(modes) === '["always:Per 1 breakfast","none:No value"]', JSON.stringify(modes))
await page.locator('.include-amount-sheet input').fill('20')
await page.waitForTimeout(500)
check('Insert is enabled once an amount is typed', await page.getByRole('button', { name: 'Insert' }).isEnabled())
await shot('amount-sheet-light')
await page.getByRole('button', { name: 'Insert' }).click()
await page.waitForTimeout(500)
check('...and inserts the amount as written', (await includeField().inputValue()) === '#egg(2) #toast(1) #calories(20)', await includeField().inputValue())
check('a tracker without a positivity shows Neutral in its editor', /Neutral/.test(await page.locator('select').filter({ has: page.locator('option[value="custom"]') }).evaluate((el) => el.options[el.selectedIndex]?.textContent || '').catch(() => '')))
await editorSave()
check('the include is saved', (await getFile('trackers.json')).breakfast.include === '#egg(2) #toast(1) #calories(20)', (await getFile('trackers.json')).breakfast.include)
check('saving the editor leaves an unset positivity unset (not "Awful")', !('score' in (await getFile('trackers.json')).breakfast) || [undefined, null, '', '0', 0].includes((await getFile('trackers.json')).breakfast.score), JSON.stringify((await getFile('trackers.json')).breakfast.score))
await tap('breakfast')
check('...and a tap uses it', (await lastNote()) === '#breakfast #egg(2) #toast(1) #calories(256) #protein(15)', await lastNote())

await openEditor(0) // egg
await includeField().click()
await includeField().press('End')
await includeField().type(' #breakfast')
await page.waitForTimeout(300)
check('a loop is shown in the preview', (await page.locator('[data-include-problem="loop"]').count()) >= 1)
await page.getByRole('button', { name: 'Save', exact: true }).last().click()
await page.waitForTimeout(800)
const alertShown = (await page.locator('.alert-dialog-window').count()) > 0
check('...and Save refuses it, Egg unchanged', alertShown && (await getFile('trackers.json')).egg.include === '#protein(6) #calories(78)', (await getFile('trackers.json')).egg.include)
await page.locator('.alert-dialog-window button').first().click().catch(() => undefined)
await page.waitForTimeout(400)
await page.keyboard.press('Escape')
await page.goto(origin)
await boot()

await openEditor(3) // rice
check('the editor lists the quick amounts', (await page.locator('[data-portions-editor] input[aria-label="Name"]').first().inputValue()) === 'My bowl')
await page.locator('[data-portion-add]').click()
await page.locator('[data-portions-editor] input[aria-label="Name"]').last().fill('Small')
await page.locator('[data-portions-editor] input[aria-label="Amount"]').last().fill('90')
await page.locator('[data-portions-editor]').scrollIntoViewIfNeeded()
await shot('editor-rice-light')
await editorSave()
check('a new quick amount is saved', JSON.stringify((await getFile('trackers.json')).rice.portions) === '[{"label":"My bowl","value":180},{"label":"Small","value":90}]', JSON.stringify((await getFile('trackers.json')).rice.portions))
check('trackers without quick amounts store no new field', !('portions' in (await getFile('trackers.json')).egg))

// ---- Positivity: a choice made in the editor is still saved
await openEditor(1) // toast
await page.locator('select').filter({ has: page.locator('option[value="custom"]') }).selectOption('1')
await page.waitForTimeout(300)
await editorSave()
check('...and a positivity chosen in the editor is saved (Good = 1)', `${(await getFile('trackers.json')).toast.score}` === '1', JSON.stringify((await getFile('trackers.json')).toast.score))

// ---- A value tracker with a fixed amount, included by weight: added once, and said so
await page.goto(origin)
await boot()
await tap('porridge')
check('a value tracker\'s fixed amount is added once (50 g of oats: #protein(5))', (await lastNote()) === '#porridge #oats(50) #protein(5)', await lastNote())
await openEditor(7) // porridge
check('...the meal says so, with how to make it grow (no fix-up button)', /per 1 or per 100/.test((await page.locator('[data-include-problem="fixed"]').textContent().catch(() => '')) || '') && (await page.locator('[data-include-preview] button').count()) === 0)
await page.getByRole('button', { name: 'Cancel', exact: true }).first().click()
await page.waitForTimeout(600)
await page.getByRole('button', { name: 'Close', exact: true }).last().click().catch(() => undefined)
await page.waitForTimeout(500)
await openEditor(6) // oats
check('...and so does the food', (await page.locator('[data-include-own-fixed]').count()) === 1)
await page.locator('[data-include-preview]').scrollIntoViewIfNeeded()
await shot('editor-oats-light')
await page.getByRole('button', { name: 'Cancel', exact: true }).first().click()
await page.waitForTimeout(600)

// ---- Dark
await page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('data/localDB/preferences'))
  p.state.theme = 'dark'
  localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
})
await page.goto(origin)
await boot()
await openEditor(2)
await page.locator('[data-include-preview]').scrollIntoViewIfNeeded()
await shot('editor-breakfast-dark')
await page.locator('[data-include-button="tracker"]').click()
await page.waitForTimeout(500)
await page.locator('.pop-menu2 button, .pop-menu button', { hasText: 'Protein' }).first().click()
await page.waitForTimeout(600)
await page.locator('.include-amount-sheet input').fill('6')
await shot('amount-sheet-dark')
await page.getByRole('button', { name: 'Cancel' }).last().click()
await page.waitForTimeout(400)
await page.keyboard.press('Escape')
await page.goto(origin)
await boot()
await tap('rice')
await shot('input-chips-dark')

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
console.log(`${failed ? failed + ' FAILED' : 'all passed'}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
