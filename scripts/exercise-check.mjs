#!/usr/bin/env node
/**
 * Exercise trackers and workouts in headless Chromium:
 *   node scripts/exercise-check.mjs [distDir] [--out dir]
 *
 * Flows checked in storage (not on screen): create an Exercise tracker in the tracker
 * editor; log curls from Track (defaults, per-set changes, add a set); log again (starts
 * from the previous session); a running entry; a normal tracker still saves as before;
 * a workout: start, add an exercise, pause/resume, reload (restart) with the timer still
 * right, linked Time tracker, finish → one duration log; Timeline shows the sets; Stats
 * shows the exercise section. Screenshots in Light and Dark.
 * Desktop Chromium, not a phone. Exits 1 on any failure or page error.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const sopt = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const out = path.resolve(sopt('out', 'exercise-shots'))
fs.mkdirSync(out, { recursive: true })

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
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, timezoneId: 'Europe/Athens' })
await context.addInitScript((p) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
}, prefs)
const page = await context.newPage()
const T0 = new Date('2026-11-26T18:00:00+02:00').getTime()
await page.clock.install({ time: T0 })
const errors = []
page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(1, 4).join(' | ')) })
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
  await page.waitForSelector('#textarea-capture-note', { timeout: 90000, state: 'attached' })
  await page.waitForTimeout(1200)
}
const go = async (route) => {
  await page.evaluate((r) => {
    window.history.pushState({}, '', r)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, route)
  await page.waitForTimeout(900)
}
const getFile = (p) => page.evaluate((p) => window.NStorage.get(p), p)
const allLogs = () =>
  page.evaluate(async () => {
    const paths = (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last'))
    const out = []
    for (const p of paths) out.push(...((await window.NStorage.get(p)) || []))
    return out.sort((a, b) => new Date(a.end) - new Date(b.end))
  })
const setTheme = async (theme) => {
  await page.evaluate((theme) => {
    const k = 'data/localDB/preferences'
    const v = JSON.parse(localStorage.getItem(k))
    v.state = { ...v.state, theme }
    localStorage.setItem(k, JSON.stringify(v))
  }, theme)
}
const logger = () => page.locator('.exercise-logger').last()
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` })

const TRACKERS = {
  curls: { id: 't-curls', tag: 'curls', label: 'Curls', type: 'exercise', uom: 'reps', color: '#dc2626', emoji: '💪', exercise: { measures: ['reps', 'weight'], sets: true, weightUnit: 'kg', distanceUnit: 'km', defaults: { sets: 3, reps: 12, weight: 8 }, since: T0 - 86400000 } },
  pushups: { id: 't-push', tag: 'pushups', label: 'Push-ups', type: 'exercise', uom: 'reps', color: '#2563eb', emoji: '🤸', exercise: { measures: ['reps'], sets: true, weightUnit: 'kg', distanceUnit: 'km', defaults: { sets: 3, reps: 15 } } },
  running: { id: 't-run', tag: 'running', label: 'Running', type: 'exercise', uom: 'km', color: '#16a34a', emoji: '🏃', exercise: { measures: ['distance', 'duration'], sets: false, weightUnit: 'kg', distanceUnit: 'km', defaults: { distance: 5, duration: 1800 } } },
  workout_time: { id: 't-wt', tag: 'workout_time', label: 'Workout time', type: 'timer', uom: 'timer', color: '#475569', emoji: '⏱️' },
  coffee: { id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕' },
}

await page.goto(origin)
await boot()
await page.evaluate(async (trackers) => {
  await window.NStorage.put('trackers.json', trackers)
  await window.NStorage.put('boards.json', [{ id: 'gym', label: 'Gym', elements: ['#curls', '#pushups', '#running', '#workout_time', '#coffee'] }])
}, TRACKERS)
await page.reload()
await boot()

const tapTracker = async (tag) => {
  await page.locator(`#tracker-${tag}`).first().click()
  await page.waitForTimeout(700)
}
const values = () => logger().locator('.ex-set-row').evaluateAll((rows) => rows.map((r) => [...r.querySelectorAll('input')].map((i) => i.value)))
const typeInto = async (locator, text) => {
  await locator.click()
  await locator.fill(text)
  await locator.press('Tab')
  await page.waitForTimeout(150)
}

// --- 1. Curls from Track: defaults, change per set, add a set ---
await tapTracker('curls')
check('tapping an Exercise tracker opens the exercise logger', (await logger().count()) === 1)
const first = await values()
check('first time: starts from the defaults (3 × 12 reps, 8 kg)', JSON.stringify(first) === JSON.stringify([['12', '8'], ['12', '8'], ['12', '8']]), JSON.stringify(first))
await shot('logger-curls-light')
const rows = logger().locator('.ex-set-row')
await typeInto(rows.nth(1).locator('input').nth(1), '10')
await rows.nth(2).getByRole('button', { name: 'Set 3 reps more' }).click()
await logger().locator('.ex-add').click()
await page.waitForTimeout(200)
const edited = await values()
check('per-set weight and reps edits; Add set copies the last set', JSON.stringify(edited) === JSON.stringify([['12', '8'], ['12', '10'], ['13', '8'], ['13', '8']]), JSON.stringify(edited))
await logger().locator('.ex-save').click()
await page.waitForTimeout(1500)
let logs = await allLogs()
check(
  'Save stores one log: note + structured sets',
  logs.length === 1 && logs[0].note === '#curls(50) 4 sets, 12/12/13/13 reps, 8/10/8/8 kg' && logs[0].exercise?.items?.length === 4 && logs[0].exercise.trackerId === 't-curls',
  logs[0]?.note
)

// --- 2. Again: starts from the previous session ---
await page.clock.fastForward(60 * 60 * 1000)
await tapTracker('curls')
const prefilled = await values()
check('the next time starts from the previous session', JSON.stringify(prefilled) === JSON.stringify(edited), JSON.stringify(prefilled))
const hint = await logger().locator('header p').textContent()
check('the logger says what "last time" was', /Last time/.test(hint), hint.trim())
await logger().getByRole('button', { name: 'Remove set 4' }).click()
await logger().locator('.ex-save').click()
await page.waitForTimeout(1500)
logs = await allLogs()
check('second session stored with its own sets (3)', logs.length === 2 && logs[1].exercise.items.length === 3, logs.map((l) => l.note).join(' | '))

// --- 3. Running: one activity ---
await tapTracker('running')
check('a distance exercise shows one activity (no set rows)', (await logger().locator('.ex-set-row').count()) === 0)
const distField = logger().getByRole('group', { name: 'distance' }).locator('input')
await typeInto(distField, '5.2')
await typeInto(logger().getByRole('textbox', { name: 'Time minutes' }), '28')
await typeInto(logger().getByRole('textbox', { name: 'Time seconds' }), '30')
await shot('logger-running-light')
await logger().locator('.ex-save').click()
await page.waitForTimeout(1500)
logs = await allLogs()
const run = logs.find((l) => l.note.startsWith('#running'))
check('running stored as distance + time with pace in the note', run?.note === '#running(5.2) 5.2 km in 28:30, 5:29 per km' && run.exercise.sets === false, run?.note)

// --- 4. Normal trackers unchanged ---
await tapTracker('coffee')
await page.waitForTimeout(1200)
logs = await allLogs()
check('a normal one-tap tracker still saves at once, without the logger', logs.some((l) => l.note === '#coffee' && !l.exercise) && (await page.locator('.exercise-logger').count()) === 0)

// --- 5. Workout ---
await go('/workout')
await page.getByRole('combobox', { name: 'Time tracker for workout durations' }).selectOption('t-wt')
await page.waitForTimeout(500)
check('a Time tracker can be linked', (await getFile('exercise.json'))?.settings?.timeTrackerId === 't-wt')
const startedAt = await page.evaluate(() => Date.now())
await page.getByRole('button', { name: 'Start a workout' }).click()
await page.waitForTimeout(800)
const clock0 = (await page.locator('[data-workout-clock]').textContent()).trim()
check('start: the workout timer shows', /^0:0\d$/.test(clock0), clock0) // real seconds pass next to the fake clock
await page.clock.fastForward(5 * 60 * 1000)
await page.waitForTimeout(1200)
const clock5 = (await page.locator('[data-workout-clock]').textContent()).trim()
check('elapsed time runs (5 min)', clock5.startsWith('5:0'), clock5)
await page.locator('.wk-exercise', { hasText: 'Push-ups' }).click()
await page.waitForTimeout(800)
check('the logger offers the running workout', (await logger().locator('.ex-workout').count()) === 1)
await logger().locator('.ex-save').click()
await page.waitForTimeout(1500)
check('the exercise is listed in the workout', (await page.locator('[data-workout-entry]').count()) === 1)
await shot('workout-light')
await page.getByRole('button', { name: 'Pause' }).click()
await page.waitForTimeout(400)
await page.clock.fastForward(3 * 60 * 1000)
await page.getByRole('button', { name: 'Resume' }).click()
await page.waitForTimeout(400)
await go('/track')
await page.waitForTimeout(1200)
check('while it runs, the workout timer pill shows on other screens', await page.locator('.workout-pill').isVisible())
// restart the app
await page.clock.fastForward(2 * 60 * 1000)
await page.goto(origin)
await boot()
await go('/workout')
await page.waitForTimeout(1200)
const afterRestart = (await page.locator('[data-workout-clock]').textContent()).trim()
check('after a restart the workout is still running with the right time (7 min without the 3 min pause)', afterRestart.startsWith('7:'), afterRestart)
await page.clock.fastForward(30 * 60 * 1000)
await page.waitForTimeout(1200)
await page.getByRole('button', { name: 'Finish' }).click()
await page.waitForTimeout(600)
await page.locator('.alert-dialog-window .footer button.primary').click()
await page.waitForTimeout(2000)
const ex = await getFile('exercise.json')
const session = Object.values(ex.sessions)[0]
logs = await allLogs()
const timeLogs = logs.filter((l) => l.note.startsWith('#workout_time'))
const expectSec = 37 * 60
check('finish: session keeps start, end, pause and its exercise', Math.abs(session.startedAt - startedAt) < 3000 && session.endedAt > session.startedAt && Math.abs(session.pausedMs - 3 * 60 * 1000) < 5000 && session.entries.length === 1, JSON.stringify({ e: session.entries.length, p: session.pausedMs }))
check(
  'finish: exactly one normal Time tracker log with the workout duration',
  timeLogs.length === 1 &&
    timeLogs[0].note === `#workout_time(${session.time.seconds})` &&
    Math.abs(session.time.seconds - expectSec) <= 30 && // the test's real waits add a few seconds
    Math.round((session.endedAt - session.startedAt - session.pausedMs) / 1000) === session.time.seconds &&
    session.time.state === 'saved' &&
    timeLogs[0]._id === session.time.logId,
  timeLogs.map((l) => l.note).join(',')
)
const wt = (await getFile('trackers.json')).workout_time
check('the Time tracker itself was not changed (not started, nothing stored on it)', !wt.started && !wt.timeTracked)
await shot('workout-history-light')

// --- 6. Timeline ---
await go('/timeline')
await page.waitForTimeout(1500)
const chips = await page.locator('.ex-detail').count()
check('Timeline shows the sets under exercise entries', chips >= 3, `${chips}`)
await shot('timeline-light')

// --- 7. Stats: the exercise section in the tracker's Stats ---
await go('/track')
await page.waitForTimeout(800)
await page.locator('.button-wrapper .more').first().click()
await page.getByText('Stats', { exact: true }).last().click()
await page.waitForTimeout(2500)
const statsText = (await page.locator('[data-exercise-stats]').textContent().catch(() => '')) || ''
check('Stats of an Exercise tracker show sessions, volume and records', /Sessions/.test(statsText) && /Volume/.test(statsText) && /Heaviest set/.test(statsText) && /10 kg/.test(statsText), statsText.replace(/\s+/g, ' ').slice(0, 160))
await page.locator('[data-exercise-stats]').scrollIntoViewIfNeeded()
await shot('stats-light')
await page.goto(origin)
await boot()

// --- 8. Tracker editor: change what an exercise measures ---
await page.locator('.button-wrapper .more').nth(1).click() // Push-ups
await page.getByText('Configure', { exact: true }).last().click()
await page.waitForTimeout(1200)
check('the tracker editor shows the exercise settings', (await page.locator('.ex-config').count()) === 1)
await page.locator('.ex-config .ex-preset', { hasText: 'Weights' }).click()
await page.locator('.ex-config .ex-seg button', { hasText: 'lb' }).click()
await page.waitForTimeout(300)
await page.locator('.ex-config').scrollIntoViewIfNeeded()
await shot('editor-light')
await page.getByRole('button', { name: 'Save', exact: true }).last().click()
await page.waitForTimeout(1500)
const pu = (await getFile('trackers.json')).pushups
check('editor saves the exercise config with the tracker (Weights, lb)', JSON.stringify(pu.exercise?.measures) === '["reps","weight"]' && pu.exercise.weightUnit === 'lb' && pu.exercise.sets === true && pu.type === 'exercise', JSON.stringify(pu.exercise))
const others = await getFile('trackers.json')
check('saving one tracker keeps all the others', ['curls', 'running', 'workout_time', 'coffee'].every((t) => others[t]?.tag === t))

// --- 9. Dark ---
await setTheme('dark')
await page.goto(origin)
await boot()
await tapTracker('curls')
await shot('logger-curls-dark')
await logger().getByRole('button', { name: 'Cancel' }).click()
await page.waitForTimeout(600)
await go('/workout')
await shot('workout-dark')
await go('/timeline')
await page.waitForTimeout(1200)
await shot('timeline-dark')

const logsAfter = await allLogs()
check('closing the logger saved nothing', logsAfter.length === logs.length)

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
server.close()
const failed = results.filter((r) => !r.ok)
console.log(`${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
