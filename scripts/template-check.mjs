#!/usr/bin/env node
/**
 * Templates (round 14), desktop Chromium, through the screens; every check reads storage:
 *   node scripts/template-check.mjs <distDir> [--out dir]
 *
 * 1. Available lists the built-ins in Body / Mind / Life with their descriptions.
 * 2. Every new built-in installs from its preview: its trackers, contexts, tab, dashboard,
 *    goals and workout routines are stored; Push · Pull · Legs shows its routines first.
 * 3. Installing again adds nothing ("Already on this phone"), routines are not doubled.
 * 4. Buttons add their amounts: espresso → #caffeine(63), eggs → #protein(12), a pint →
 *    #drinks(2), Takeaway €12 → #spent(12), a picker records its contexts.
 * 5. A routine from a template starts with its exercises; finishing records its Timer.
 * 6. "Save as template" on a routine, the Build editor's routines section and its lock,
 *    Copy to Build. Goals show Timer targets as times. No page errors.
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

const NEW = [
  ['push-pull-legs', 'Push · Pull · Legs'],
  ['desk-reset', 'Desk reset'],
  ['run-log', 'Run log'],
  ['protein-water', 'Protein & water'],
  ['sleep-caffeine', 'Sleep & caffeine lab'],
  ['headache-detective', 'Headache detective'],
  ['deep-work', 'Deep work'],
  ['mindful-drinking', 'Mindful drinking'],
  ['spending-leaks', 'Spending leaks'],
  ['when-did-i-last', 'When did I last'],
]
const tpl = Object.fromEntries(NEW.map(([f]) => [f, JSON.parse(fs.readFileSync(path.join(dist, 'templates', `${f}-template.json`), 'utf8'))]))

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
let step = 'start'
page.on('pageerror', (e) => {
  errors.push(`[${step}] ${e.message}`)
})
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
const go = async (route) => {
  await page.evaluate((r) => {
    window.history.pushState({}, '', r)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, route)
  await page.waitForTimeout(900)
}
const getFile = (p) => page.evaluate(async (p) => window.NStorage.get(p), p)
const allLogs = () =>
  page.evaluate(async () => {
    const out = []
    for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last'))) out.push(...((await window.NStorage.get(p)) || []))
    return out
  })
const sumOf = (logs, tag) => logs.reduce((n, l) => n + [...(l.note || '').matchAll(new RegExp(`#${tag}\\(([\\d.]+)\\)`, 'g'))].reduce((a, m) => a + Number(m[1]), 0), 0)
const confirmPrimary = async () => {
  await page.waitForSelector('.alert-dialog-window', { timeout: 5000 })
  await page.locator('.alert-dialog-window .footer button.primary').click()
  await page.waitForTimeout(400)
}
const asArray = (v) => (Array.isArray(v) ? v : Object.values(v || {}))

await page.goto(origin)
await boot()

// --- 1. Available ---------------------------------------------------------------------
const openTemplates = async () => {
  await go('/settings')
  await page.locator('.n-item:has(.title:text-is("Templates"))').first().scrollIntoViewIfNeeded()
  await page.locator('.n-item:has(.title:text-is("Templates"))').first().tap()
  await page.waitForTimeout(1200)
  await shot('templates-open')
}
await openTemplates()
const groups = await page.locator('.outside-title h2').allTextContents()
check('Available groups the templates into Body, Mind and Life', ['Body', 'Mind', 'Life'].every((g) => groups.includes(g)), groups.join(','))
const listText = (await page.locator('.backdrop2 main, .modal main').last().innerText().catch(() => page.locator('body').innerText())).replace(/\s+/g, ' ')
check('Available lists all 14 templates with descriptions', NEW.every(([, n]) => listText.includes(n)) && /Self Care/.test(listText) && /Standard drinks, not/.test(listText), listText.slice(0, 120))
await shot('available')

step = 'install'
// --- 2. Install every new template from its preview --------------------------------------
for (const [file, name] of NEW) {
  const t = tpl[file]
  await page.locator('.n-item', { hasText: name }).first().tap()
  await page.waitForSelector('.template-view', { timeout: 8000 })
  await page.waitForTimeout(700)
  if (file === 'push-pull-legs') {
    const routines = await page.locator('[data-preview-routine]').allTextContents()
    check('the preview lists the routines with their exercises', routines.length === 3 && /Push day/.test(routines[0]) && /Bench press/.test(routines[0]) && /Plank/.test(routines[0]), routines.map((r) => r.replace(/\s+/g, ' ')).join(' | ').slice(0, 160))
    await shot('preview-ppl')
  }
  await page.getByRole('button', { name: 'Use this Template' }).click()
  await confirmPrimary()
  await page.waitForTimeout(2500)
  // A problem report would be an alert; none is expected on a fresh phone
  const alertOpen = await page.locator('.alert-dialog-window').count()
  if (alertOpen) {
    check(`${name}: installed without problems`, false, (await page.locator('.alert-dialog-window').innerText()).replace(/\s+/g, ' ').slice(0, 160))
    await page.locator('.alert-dialog-window .footer button').first().click()
  }
  const trackers = (await getFile('trackers.json')) || {}
  const tags = t.trackables.filter((x) => x.type === 'tracker').map((x) => x.tracker.tag)
  const missing = tags.filter((tag) => !trackers[tag])
  const boards = asArray(await getFile('boards.json'))
  const dashes = asArray(await getFile('dashboards.json'))
  const goals = asArray(await getFile('goals.json'))
  const ctx = (await getFile('context.json')) || {}
  const ctxTags = t.trackables.filter((x) => x.type === 'context').map((x) => x.ctx.tag)
  const ctxMissing = ctxTags.filter((c) => !asArray(ctx).some((x) => x?.tag === c))
  const ex = (await getFile('exercise.json')) || { routines: {} }
  const routinesOk = t.routines.every((r) => {
    const s = ex.routines?.[r.id]
    return s && s.timer.tag === r.timer.tag && s.exercises.map((e) => e.tag).join() === r.exercises.map((e) => e.tag).join()
  })
  check(
    `${name}: trackers, contexts, tab, dashboard, goals and routines stored`,
    !missing.length && !ctxMissing.length && boards.some((b) => b.id === t.boards[0].id && b.elements.length === t.boards[0].elements.length) && dashes.some((d) => d.id === t.dashboards[0].id) && t.goals.every((g) => goals.some((x) => x.id === g.id)) && routinesOk,
    `${tags.length} trackers${missing.length ? `, missing ${missing}` : ''}${ctxMissing.length ? `, contexts missing ${ctxMissing}` : ''}, ${t.routines.length} routines`
  )
  if (file === 'push-pull-legs') {
    const bench = trackers.bench_press
    check('an installed Exercise tracker keeps its sets, units and defaults', bench.type === 'exercise' && bench.exercise.weightUnit === 'kg' && bench.exercise.defaults.weight === 40 && !bench.exercise.since && !trackers.push_day.started, JSON.stringify(bench.exercise))
  }
  await page.waitForTimeout(300)
}

step = 'again'
// --- 3. Installing again adds nothing -----------------------------------------------
const before = { trackers: Object.keys((await getFile('trackers.json')) || {}).length, boards: asArray(await getFile('boards.json')).length, goals: asArray(await getFile('goals.json')).length, dashes: asArray(await getFile('dashboards.json')).length, routines: Object.keys((await getFile('exercise.json')).routines).length }
await page.locator('.n-item', { hasText: 'Push · Pull · Legs' }).first().tap()
await page.waitForSelector('.template-view', { timeout: 8000 })
await page.waitForTimeout(800)
const already = (await page.locator('[data-already-here]').textContent().catch(() => '')) || ''
check('the preview says what is already on the phone', /Already on this phone/.test(already) && /#bench_press/.test(already) && /Push day/.test(already), already.slice(0, 120))
await page.getByRole('button', { name: 'Use this Template' }).click()
await confirmPrimary()
await page.waitForTimeout(2500)
const after = { trackers: Object.keys((await getFile('trackers.json')) || {}).length, boards: asArray(await getFile('boards.json')).length, goals: asArray(await getFile('goals.json')).length, dashes: asArray(await getFile('dashboards.json')).length, routines: Object.keys((await getFile('exercise.json')).routines).length }
check('installing again adds nothing (no second tab, goal, dashboard or routine)', JSON.stringify(before) === JSON.stringify(after) && after.routines === 4, `${JSON.stringify(before)} → ${JSON.stringify(after)}`)

// Copy to Build
await page.locator('.n-item', { hasText: 'Spending leaks' }).first().tap()
await page.waitForSelector('.template-view', { timeout: 8000 })
await page.getByRole('button', { name: 'Copy to Build' }).click()
await page.waitForTimeout(1500)
const built = asArray(await getFile('templates.json'))
check('Copy to Build stores an editable copy with a new id', built.some((x) => x.name === 'Spending leaks' && x.id !== 'nomie-builtin-spending-leaks' && x.trackables.length === tpl['spending-leaks'].trackables.length), built.map((x) => x.name).join(','))
await shot('copied-editor')

step = 'buttons'
// --- 4. Buttons add their amounts ----------------------------------------------------
await page.goto(origin)
await boot()
const tab = async (id) => {
  await page.locator(`.n-board-tabs button.board-${id}`).click()
  await page.waitForTimeout(700)
}
const tap = async (tag) => {
  await page.locator(`#tracker-${tag}`).first().tap()
  await page.waitForTimeout(1300)
}
await tab('tpl-sleep-caffeine-tab')
await shot('board-sleep-caffeine')
await tap('espresso')
await tap('espresso')
await tap('double_espresso')
await tab('tpl-protein-water-tab')
await tap('eggs')
await tap('greek_yogurt')
await tap('water_glass')
await tap('water_bottle')
await tab('tpl-mindful-drinking-tab')
await tap('pint')
await tap('ouzo')
await tab('tpl-spending-leaks-tab')
await page.locator('#tracker-takeaway').first().tap()
await page.waitForSelector('.tracker-input-modal', { timeout: 5000 })
await page.locator('.tracker-input-modal button', { hasText: /^\s*Save\s*$/ }).first().click()
await page.waitForTimeout(1500)
await tab('tpl-headache-detective-tab')
await page.locator('#tracker-possible_trigger').first().tap()
await page.waitForSelector('.tracker-input-modal', { timeout: 5000 })
await page.waitForTimeout(900) // the sheet slides in
// rows act 200 ms after a tap
await page.locator('.tracker-input-modal .n-item', { hasText: 'Short sleep' }).first().tap()
await page.waitForTimeout(600)
await page.locator('.tracker-input-modal .n-item', { hasText: 'Stress' }).first().tap()
await page.waitForTimeout(600)
await shot('picker')
await page.locator('.tracker-input-modal button', { hasText: /^\s*Save\s*$/ }).first().click()
await page.waitForTimeout(1500)
const logs = await allLogs()
check('two espressos and a double: 252 mg caffeine, each a normal log of its button', sumOf(logs, 'caffeine') === 252 && logs.filter((l) => /^#espresso\b/.test(l.note)).length === 2, logs.map((l) => l.note).join(' | ').slice(0, 200))
check('eggs and yogurt: 32 g protein; a glass and a bottle: 750 ml water', sumOf(logs, 'protein') === 32 && sumOf(logs, 'water') === 750, `${sumOf(logs, 'protein')} g, ${sumOf(logs, 'water')} ml`)
check('a pint and an ouzo: 3.6 standard drinks', Math.abs(sumOf(logs, 'drinks') - 3.6) < 1e-9, `${sumOf(logs, 'drinks')}`)
check('Takeaway €12 also adds €12 to Spent', logs.some((l) => /#takeaway\(12\)/.test(l.note) && /#spent\(12\)/.test(l.note)), logs.filter((l) => /takeaway/.test(l.note)).map((l) => l.note).join(' | '))
check('the trigger picker records its contexts', logs.some((l) => /#possible_trigger/.test(l.note) && /\+short_sleep/.test(l.note) && /\+stress/.test(l.note)), logs.filter((l) => /trigger/.test(l.note)).map((l) => l.note).join(' | '))

step = 'routine'
// --- 5. A template routine runs --------------------------------------------------------
await go('/workout')
await page.waitForTimeout(1200)
await page.locator('[data-routine-start="tpl-ppl-push"]').click()
await page.waitForTimeout(1500)
const steps = await page.locator('[data-routine-step]').count()
check('Push day starts with its 5 exercises', steps === 5, `${steps}`)
await page.clock.fastForward(40 * 60 * 1000)
await page.waitForTimeout(1200)
await page.getByRole('button', { name: 'Finish' }).click()
await page.waitForTimeout(600)
await page.locator('.alert-dialog-window .footer button.primary').click()
await page.waitForTimeout(2000)
const pushLogs = (await allLogs()).filter((l) => /^#push_day\(/.test(l.note))
check('finishing records the workout on the Push day Timer (40 min)', pushLogs.length === 1 && Math.abs(sumOf(pushLogs, 'push_day') - 2400) < 5, pushLogs.map((l) => l.note).join(' | '))

step = 'saveas'
// --- 6. Save as template, the Build editor, goals ---------------------------------------
await page.locator('[data-routine="tpl-ppl-legs"] button').first().click()
await page.waitForTimeout(900)
step = 'saveas-click'
await page.locator('[data-routine-template]').click()
await page.waitForTimeout(1200)
const editorRoutine = await page.locator('[data-template-routine]').allTextContents()
check('"Save as template" opens a template with the routine and its exercises', editorRoutine.length === 1 && /Leg day/.test(editorRoutine[0]) && /#squat/.test(editorRoutine[0]) && /#calf_raise/.test(editorRoutine[0]), editorRoutine.join(' | ').replace(/\s+/g, ' '))
const squatLocked = await page.locator('.pill-wrapper:has(.label:text-is("Squat")) .lock-badge').count()
check('a routine\'s exercise cannot be removed from the template while the routine is in it', squatLocked === 1)
await shot('save-as-template')
step = 'saveas-save'
await page.getByRole('button', { name: 'Save' }).last().click()
await page.waitForTimeout(1200)
const saved = asArray(await getFile('templates.json')).find((x) => x.name === 'Leg day')
check('the saved template stores the routine', saved?.routines?.[0]?.id === 'tpl-ppl-legs' && saved.routines[0].exercises.length === 4 && !saved.trackables.some((x) => x.tracker?.started), JSON.stringify(saved?.routines))

step = 'goals'
await go('/goals')
await page.waitForTimeout(2000)
const goalsText = (await page.locator('main').first().innerText()).replace(/\s+/g, ' ')
check('goals show a Timer target as a time, not seconds', !/\b7200\b/.test(goalsText) && !/\b1800\b/.test(goalsText), goalsText.slice(0, 160))
await shot('goals')
step = 'dash'
await go('/dashboard')
await page.waitForTimeout(2000)
step = 'dash-tab'
await page.getByText('Sleep & caffeine lab', { exact: true }).first().click().catch(() => undefined)
await page.waitForTimeout(2500)
const dashText = (await page.locator('.dashboard-widget').allTextContents()).join(' | ').replace(/\s+/g, ' ')
check('the Sleep & caffeine dashboard shows today\'s 252 mg', /252/.test(dashText), dashText.slice(0, 160))
await shot('dash-sleep-caffeine')

check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 300))
await browser.close()
server.close()
console.log(failed ? `${failed} checks failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
