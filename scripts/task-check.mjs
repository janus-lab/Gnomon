#!/usr/bin/env node
/**
 * One-time tasks (round 11) in headless Chromium, checked in storage (not only on screen):
 *   node scripts/task-check.mjs [distDir] [--out dir]
 *
 * Add from Track's menu (stays on Track) and from Plan (+ asks Task/Activity); Done saves
 * the exact text as a note and marks the task; Nomie's own Undo reopens it; Reopen;
 * Delay 1 hour / 1 day / Custom (counted, nothing recorded); Didn't do saves a note in
 * which nothing counts; a tracker task records with the tracker's input; a double tap
 * saves one note; the next day: overdue in the Anytime row (red, "from …"), the dot on
 * Plan's tab, Today and ✗; Edit → Delete leaves no note; restart keeps everything.
 * Desktop Chromium, not a phone. Exits 1 on any failure or page error.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const sopt = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const out = path.resolve(sopt('out', 'task-shots'))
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
await page.clock.install({ time: new Date('2026-12-03T10:07:00+02:00') }) // Thursday
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('dialog', (d) => {
  errors.push(`native dialog: ${d.message()}`)
  d.dismiss().catch(() => undefined)
})
const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
  await page.waitForSelector('#textarea-capture-note', { timeout: 90000, state: 'attached' })
  await page.waitForTimeout(1200)
  // a first-time award popup can cover the screen after a restart
  for (let i = 0; i < 3 && (await page.locator('#accept-award-button').count()); i++) {
    await page.locator('#accept-award-button').first().click().catch(() => undefined)
    await page.waitForTimeout(600)
  }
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
    return out
  })
const tasks = async () => Object.values((await getFile('plan.json'))?.tasks || {})
const taskBy = async (text) => (await tasks()).find((t) => (t.text || '').startsWith(text))
const card = (id) => page.locator(`.task-card[data-task-id="${id}"]`)
const menuButton = (text) => page.locator('.pop-menu2 .pm2-button', { hasText: text })
const confirmYes = async (label) => {
  await page.waitForSelector('.alert-dialog-window', { timeout: 5000 })
  await page.locator('.alert-dialog-window .footer button', { hasText: label }).click()
  await page.waitForTimeout(900)
}

const TRACKERS = {
  coffee: { id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', color: '#a0522d', emoji: '☕' },
  water: { id: 't-water', tag: 'water', label: 'Water', type: 'value', uom: 'cup', default: 1, color: '#2b8ac9', emoji: '💧' },
}
await page.goto(origin)
await boot()
await page.evaluate(async ({ trackers }) => {
  await window.NStorage.put('trackers.json', trackers)
  await window.NStorage.put('pointers.json', [
    { tag: 'healthcheck', label: 'healthcheck', reminder: true, reminderdate: '2026-12-10', description: 'yearly' },
    { tag: 'gifts', label: 'gifts', reminder: false, description: '', emoji: '🎁', color: '#e74c3c' },
  ])
  await window.NStorage.put('plan.json', {
    schema: 1,
    activities: { a1: { id: 'a1', trackerId: 't-coffee', trackerTag: 'coffee', start: 7 * 60, duration: 10, days: 127, from: '2026-11-01', created: 1, updated: 1 } },
    tasks: { old: { id: 'old', text: 'Renew #water filter with @anna', on: '2026-12-01', created: 1, updated: 1 } },
  })
}, { trackers: TRACKERS })
await page.reload()
await boot()

// --- Dot on Plan's tab: an open task from an earlier day exists ---
await page.waitForTimeout(1500) // plan.json is read when the app is idle
check("Plan's tab shows a still dot while an earlier task is open", (await page.locator('#app-tabs .plan-overdue-dot').count()) === 1)
const dotAnim = await page.evaluate(() => getComputedStyle(document.querySelector('#app-tabs .plan-overdue-dot')).animationName)
check('the dot does not animate', dotAnim === 'none', dotAnim)

// --- Add New Task from Track ---
await go('/track')
await page.locator('#add-menu-button-button').first().tap()
await page.waitForTimeout(800)
const menuItems = await page.$$eval('.n-menu .menu-item', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()))
const at = (label) => menuItems.findIndex((t) => t.startsWith(label)) // row text also holds its icon's name
check('Track\'s add menu has "Add New Task" after +Context', at('Add New Task') > -1 && at('Add New Task') === at('Add New +Context') + 1, menuItems.slice(0, 5).join(','))
await page.screenshot({ path: `${out}/track-add-menu.png` })
await page.locator('.n-menu .menu-item', { hasText: 'Add New Task' }).click()
await page.waitForSelector('.task-editor', { timeout: 5000 })
await page.waitForTimeout(500)
const focused = await page.evaluate(() => (document.activeElement?.id || '').startsWith('task-text-'))
check('the task editor opens ready to type in', focused)
await page.screenshot({ path: `${out}/editor-from-track.png` })
await page.locator('.task-editor textarea').fill('Call @mom about +family dinner')
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
const call = await taskBy('Call @mom')
check('from Track: the task is stored for today, Anytime', !!call && call.on === '2026-12-03' && call.start === undefined, JSON.stringify(call || {}))
check('from Track: you stay on Track', new URL(page.url()).pathname === '/track' || new URL(page.url()).pathname === '/', page.url())
const toast1 = await page.locator('.toast').allTextContents()
check('from Track: a toast confirms it', toast1.some((t) => /Task added: Call @mom/.test(t)), toast1.join(' | '))
check('tasks never show on Track', (await page.locator('.task-card').count()) === 0)
const RANDOM_EMOJIS = ['😂', '❤️', '🥳', '🍦', '🌞', '🍹', '🎱', '😎', '🥫', '🍲', '🍩', '🐕', '🌵', '📗', '🏈', '🌸']
check('a new task starts with a random emoji and colour, like a new tracker', RANDOM_EMOJIS.includes(call?.emoji) && /^#|^rgb/.test(call?.color || ''), `${call?.emoji} ${call?.color}`)

// --- Plan: + asks; add a timed task ---
await page.locator('#app-tabs .tab-plan a').click()
await page.waitForTimeout(1200)
await page.locator('.plan-new-btn').click()
await page.waitForSelector('.pop-menu2')
await menuButton('Task').click()
await page.waitForSelector('.task-editor')
await page.locator('.task-editor textarea').fill('Dentist checkup ^health')
await page.locator('.task-editor .plan-segment', { hasText: 'At a time' }).click()
await page.locator('.task-editor input[type="time"]').fill('15:00')
await page.locator('.task-editor input[type="time"]').dispatchEvent('change')
await page.locator('.task-editor .plan-chip', { hasText: /^\s*1 h\s*$/ }).click()
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
const dentist = await taskBy('Dentist')
check('from Plan: a timed task is stored with its time and duration', !!dentist && dentist.start === 900 && dentist.duration === 60, JSON.stringify(dentist || {}))
check('the timed task is on the timeline', (await page.locator(`.plan-timeline ${'.task-card'}[data-task-id="${dentist?.id}"]`).count()) === 1)
const anytimeIds = await page.$$eval('.plan-anytime .task-card', (els) => els.map((e) => e.dataset.taskId))
check('today\'s Anytime row: the earlier open task first, then today\'s', JSON.stringify(anytimeIds) === JSON.stringify(['old', call?.id]), anytimeIds.join(','))
await page.screenshot({ path: `${out}/plan-today.png`, fullPage: true })

// --- Round 12: a task's look; nothing on the left looks like a checkbox ---
const lefts = await page.$$eval('.plan-anytime .task-card .task-card-body', (els) => els.map((e) => ({ first: e.firstElementChild?.className || '', text: e.firstElementChild?.textContent?.trim() || '' })))
check('every task card starts with an avatar (no empty ring)', lefts.length > 0 && lefts.every((l) => /n-avatar/.test(l.first)) && (await page.locator('.task-dot').count()) === 0, JSON.stringify(lefts))
const callLeft = await card(call.id).locator('.task-card-body > .n-avatar').textContent()
check("the card shows the task's emoji", callLeft.trim() === call.emoji, callLeft)
const openEditor = async (id) => {
  await card(id).locator('.task-card-body').click()
  await page.waitForSelector('.pop-menu2')
  await menuButton('Edit…').click()
  await page.waitForSelector('.task-editor .task-look')
  await page.waitForTimeout(300)
}
const closeVisuals = () => page.evaluate(() => document.getElementById('visualizer-btn-group').closest('header').querySelector('button').click())
await openEditor(call.id)
await page.screenshot({ path: `${out}/editor-look.png` })
await page.locator('.task-editor .task-look').click()
await page.waitForSelector('#visualizer-btn-group')
await page.waitForTimeout(500)
const tabs = await page.$$eval('#visualizer-btn-group button', (els) => els.map((e) => e.textContent.trim()))
check('the picker is the tracker one, with Emoji and Color (no Image for tasks)', JSON.stringify(tabs) === JSON.stringify(['Emoji', 'Color']), tabs.join(','))
const pick = page.locator('.grid.grid-cols-8 > button').nth(5)
const picked = (await pick.textContent()).trim()
await pick.click()
await page.waitForTimeout(300)
await page.screenshot({ path: `${out}/emoji-picker.png` })
await closeVisuals()
await page.waitForTimeout(400)
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
let callLook = await taskBy('Call @mom')
check('a picked emoji is stored with the task (and shown)', callLook.emoji === picked && (await card(call.id).locator('.task-card-body > .n-avatar').textContent()).trim() === picked, `${picked} → ${callLook.emoji}`)
await openEditor(call.id)
await page.locator('.task-editor .task-look').click()
await page.waitForSelector('#visualizer-btn-group')
await page.waitForTimeout(400)
await page.locator('section[aria-label="Preview"] .n-avatar').click()
await page.waitForSelector('input[title="input value"]')
await page.locator('input[title="input value"]').fill('🏃‍♀️💪')
await page.locator('input[title="input value"]').press('Enter')
await page.waitForTimeout(500)
await closeVisuals()
await page.waitForTimeout(400)
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
callLook = await taskBy('Call @mom')
check('typed emojis (tap the preview) are kept, as for trackers', callLook.emoji === '🏃‍♀️💪', callLook.emoji)
check('changing the look changed nothing else of the task', callLook.text === call.text && callLook.on === call.on && !callLook.result, JSON.stringify(callLook))

// --- Round 12: the strip's arrows go to the next / previous day across the week ---
const selectedLabel = () => page.locator('.plan-strip-day.selected').getAttribute('aria-label')
await page.locator('.plan-strip-day[aria-label^="Sunday"]').click()
await page.waitForTimeout(300)
await page.locator('.plan-strip-arrow[aria-label="Next week"]').click()
await page.waitForTimeout(300)
const afterNext = await selectedLabel()
await page.locator('.plan-strip-arrow[aria-label="Previous week"]').click()
await page.waitForTimeout(300)
const afterPrev = await selectedLabel()
check('Sunday → is Monday (the next day), ← from Monday is Sunday again', /^Monday, December 7/.test(afterNext) && /^Sunday, December 6/.test(afterPrev), `${afterNext} / ${afterPrev}`)
await page.locator('.plan-strip-day[aria-label^="Wednesday"]').click()
await page.waitForTimeout(300)
await page.locator('.plan-strip-arrow[aria-label="Previous week"]').click()
await page.waitForTimeout(300)
const fromWed = await selectedLabel()
check('from the middle of a week ← opens the previous week on its last day', /^Sunday, November 29/.test(fromWed), fromWed)
await page.locator('.plan-today-btn', { hasText: 'Today' }).click()
await page.waitForTimeout(500)

// --- Done → note; Undo → open again ---
const before = (await allLogs()).length
await card(call.id).locator('.task-done').click()
await page.waitForTimeout(700)
let logs = await allLogs()
let doneNote = logs.find((l) => l.note === 'Call @mom about +family dinner')
let callNow = await taskBy('Call @mom')
check('Done: one note with exactly the task text', logs.length === before + 1 && !!doneNote, logs.map((l) => l.note).join(' | '))
check('Done: the task stores its outcome and the note id', callNow.result?.kind === 'done' && callNow.result?.logId === doneNote?._id, JSON.stringify(callNow.result || {}))
const toastUndo = page.locator('.toast-wrapper', { hasText: 'Saved: Call @mom' }).locator('button', { hasText: 'Undo' })
check("Nomie's own Saved toast with Undo appears", (await toastUndo.count()) === 1)
await page.screenshot({ path: `${out}/done-toast.png` })
await toastUndo.click()
await page.waitForTimeout(1500)
logs = await allLogs()
callNow = await taskBy('Call @mom')
check('Undo: the note is gone and the task is open again', logs.length === before && !callNow.result, `${logs.length} logs, ${JSON.stringify(callNow.result || {})}`)
check('Undo: the card is open again', (await card(call.id).getAttribute('data-task-state')) === 'open')

// --- Double tap: one note ---
await card(call.id).locator('.task-done').dblclick()
await page.waitForTimeout(1200)
logs = await allLogs()
check('a double tap on Done saves one note', logs.filter((l) => l.note === 'Call @mom about +family dinner').length === 1, `${logs.length - before} new`)

// --- Reopen from the menu deletes the note ---
await card(call.id).locator('.task-card-body').click()
await page.waitForTimeout(600)
await menuButton('Reopen').click()
await confirmYes('Reopen')
await page.waitForTimeout(600)
logs = await allLogs()
callNow = await taskBy('Call @mom')
check('Reopen: deletes its note and opens the task', !logs.some((l) => l.note === 'Call @mom about +family dinner') && !callNow.result)

// --- Delay ---
await card(call.id).locator('.task-card-body').click()
await page.waitForTimeout(600)
await page.screenshot({ path: `${out}/task-menu.png` })
const menuTitles = await page.$$eval('.pop-menu2 .pm2-button .title, .pop-menu2 .task-delay-label', (els) => els.map((e) => e.textContent.trim()))
check('the menu: Done, Done with a note, Delay, Didn\'t do, Edit', JSON.stringify(menuTitles) === JSON.stringify(['✓ Done', '✎ Done, with a note…', 'Delay', "✗ Didn't do", 'Edit…']), menuTitles.join(' | '))
const logsBeforeDelay = (await allLogs()).length
await page.locator('.task-delay-btn', { hasText: '1 hour' }).click()
await page.waitForTimeout(1000)
callNow = await taskBy('Call @mom')
check('Delay 1 hour: one hour from now, rounded to 5 min; counted', callNow.on === '2026-12-03' && callNow.start === 11 * 60 + 10 && callNow.delays === 1, JSON.stringify(callNow))
await card(call.id).locator('.task-card-body').click()
await page.waitForTimeout(600)
await page.locator('.task-delay-btn', { hasText: '1 day' }).click()
await page.waitForTimeout(1000)
callNow = await taskBy('Call @mom')
check('Delay 1 day: tomorrow, time kept; counted', callNow.on === '2026-12-04' && callNow.start === 11 * 60 + 10 && callNow.delays === 2, JSON.stringify(callNow))
check('delaying records nothing in the timeline', (await allLogs()).length === logsBeforeDelay)
await page.locator('.plan-strip-day', { hasText: '4' }).first().click()
await page.waitForTimeout(500)
const metaTomorrow = await card(call.id).locator('.task-card-meta').textContent()
check('the card shows "delayed 2×"', /delayed 2×/.test(metaTomorrow), metaTomorrow)
await card(call.id).locator('.task-card-body').click()
await page.waitForTimeout(600)
await page.locator('.task-delay-btn', { hasText: 'Custom' }).click()
await page.waitForSelector('.task-editor')
await page.waitForTimeout(300)
check('Delay → Custom shows only day and time', (await page.locator('.task-editor textarea').count()) === 0)
await page.locator('.task-editor .plan-chip', { hasText: 'Today' }).click()
await page.locator('.task-editor .plan-segment', { hasText: 'Anytime' }).click()
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
callNow = await taskBy('Call @mom')
check('Custom: moved to today, Anytime; counted', callNow.on === '2026-12-03' && callNow.start === undefined && callNow.delays === 3, JSON.stringify(callNow))
await page.locator('.plan-today-btn', { hasText: 'Today' }).click().catch(() => undefined)
await page.waitForTimeout(500)

// --- Didn't do on a timed task ---
await card(dentist.id).locator('.task-card-body').click()
await page.waitForTimeout(600)
await menuButton("Didn't do").click()
await page.waitForTimeout(1200)
logs = await allLogs()
const missedNote = logs.find((l) => /^✗ Didn't do: Dentist/.test(l.note))
const dentistNow = await taskBy('Dentist')
check("Didn't do: a note, pointer kept", missedNote?.note === "✗ Didn't do: Dentist checkup ^health", missedNote?.note)
check("Didn't do: the task is marked missed with that note", dentistNow.result?.kind === 'missed' && dentistNow.result?.logId === missedNote?._id)
check("Didn't do: the card shows it", (await card(dentist.id).getAttribute('data-task-state')) === 'missed')

// --- Overdue task: ✗ strips everything that counts, with the planned day ---
await card('old').locator('.task-miss').click()
await page.waitForTimeout(1200)
logs = await allLogs()
const oldNote = logs.find((l) => /Renew/.test(l.note))
check("overdue ✗: nothing counts, the planned day is added", /^✗ Didn't do: Renew water filter with anna \(planned .+\)$/.test(oldNote?.note || ''), oldNote?.note)
check('overdue ✗: no tracker or person in the saved note', !/[#@]/.test(oldNote?.note || 'x#'))
await page.waitForTimeout(300)
check("the dot goes when no earlier task is open", (await page.locator('#app-tabs .plan-overdue-dot').count()) === 0)

// --- Tracker task ---
await page.locator('.plan-new-btn').click()
await menuButton('Task').click()
await page.waitForSelector('.task-editor')
await page.locator('.task-editor button', { hasText: 'Record with a tracker' }).click()
await page.waitForTimeout(900)
await page.locator('#trackable-selector button.n-item', { hasText: 'Coffee' }).tap()
await page.waitForSelector('#trackable-selector', { state: 'detached', timeout: 5000 })
await page.waitForTimeout(300)
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
const coffeeTask = (await tasks()).find((t) => t.trackerTag === 'coffee')
check('tracker task: stored with the tracker id and tag only', !!coffeeTask && coffeeTask.trackerId === 't-coffee' && !coffeeTask.text, JSON.stringify(coffeeTask || {}))
const beforeCoffee = (await allLogs()).length
await card(coffeeTask.id).locator('.task-done').click()
await page.waitForTimeout(1500)
logs = await allLogs()
const coffeeTaskNow = (await tasks()).find((t) => t.id === coffeeTask.id)
const coffeeLog = logs.find((l) => l._id === coffeeTaskNow.result?.logId)
check("tracker task: the tracker's log is saved and is the outcome", logs.length === beforeCoffee + 1 && coffeeLog?.note === '#coffee' && coffeeTaskNow.result?.kind === 'done', coffeeLog?.note)

// --- Done, with a note… ---
await card(call.id).locator('.task-card-body').click()
await page.waitForTimeout(600)
await menuButton('Done, with a note').click()
await page.waitForSelector('.task-editor textarea')
await page.waitForTimeout(400)
await page.screenshot({ path: `${out}/done-note.png` })
await page.locator('.task-editor textarea').fill('Call @mom about +family dinner: Sunday at 2')
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(1500)
logs = await allLogs()
callNow = await taskBy('Call @mom')
const withNote = logs.find((l) => l.note === 'Call @mom about +family dinner: Sunday at 2')
check('Done, with a note: saves the edited text and marks the task', !!withNote && callNow.result?.logId === withNote._id)

// --- Edit → Delete leaves no note ---
await page.locator('.plan-new-btn').click()
await menuButton('Task').click()
await page.waitForSelector('.task-editor')
await page.locator('.task-editor textarea').fill('Meeting with Kostas')
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
const meeting = await taskBy('Meeting')
const beforeDelete = (await allLogs()).length
await card(meeting.id).locator('.task-card-body').click()
await page.waitForTimeout(600)
await menuButton('Edit').click()
await page.waitForSelector('.task-editor .task-delete')
await page.screenshot({ path: `${out}/editor-edit.png` })
await page.locator('.task-editor .task-delete').click()
await confirmYes('Delete')
const meetingNow = (await tasks()).find((t) => t.id === meeting.id)
check('Delete: a tombstone, no note, not shown', !!meetingNow?.deleted && (await allLogs()).length === beforeDelete && (await card(meeting.id).count()) === 0)

// --- Pointers: an existing reminder moves to Plan; a pointer plans a task ---
await go('/settings')
await page.getByText('Pointers', { exact: true }).first().scrollIntoViewIfNeeded()
await page.getByText('Pointers', { exact: true }).first().tap()
await page.waitForTimeout(1200)
await page.screenshot({ path: `${out}/pointers-modal.png` })
await page.locator('span', { hasText: /healthcheck/ }).last().click()
await page.waitForTimeout(1200)
await page.screenshot({ path: `${out}/pointer-reminder.png` })
const moveBtn = page.locator('.pointer-plan-btn', { hasText: 'Move to Plan' })
check('a pointer with a reminder shows it, with "Move to Plan"', (await moveBtn.count()) === 1)
await moveBtn.click()
await page.waitForTimeout(1200)
const hcTask = (await tasks()).find((t) => t.text === '^healthcheck')
const pointersFile = (await getFile('pointers.json')) || []
const hcPointer = pointersFile.find((p) => p && p.tag === 'healthcheck')
check('Move to Plan: pointers.json keeps every pointer whole (no null, label and description kept)', pointersFile.length === 2 && pointersFile.every((p) => p && p.tag) && hcPointer?.label === 'healthcheck' && hcPointer?.description === 'yearly' && hcPointer?.reminderdate === '2026-12-10', JSON.stringify(pointersFile))
check('Move to Plan: a task on the reminder\'s day, and the reminder off', !!hcTask && hcTask.on === '2026-12-10' && hcTask.start === undefined && hcPointer?.reminder === false, `${JSON.stringify(hcTask || {})} reminder=${hcPointer?.reminder}`)
await page.locator('.backdrop2 button', { hasText: /^\s*Cancel\s*$/ }).first().click().catch(() => undefined)
await page.waitForTimeout(700)
await page.locator('span', { hasText: /gifts/ }).last().click()
await page.waitForTimeout(1200)
await page.screenshot({ path: `${out}/pointer-plan.png` })
const planBtn = page.locator('.pointer-plan-btn', { hasText: 'Plan a task with ^gifts' })
check('a pointer without a reminder offers "Plan a task with ^gifts…" (no reminder switch)', (await planBtn.count()) === 1 && (await page.getByText('Do you want to activate a reminder').count()) === 0)
await planBtn.click()
await page.waitForSelector('.task-editor textarea')
await page.waitForTimeout(400)
const prefilled = await page.locator('.task-editor textarea').inputValue()
check('the task editor opens with the pointer in the text', prefilled.startsWith('^gifts'), prefilled)
await page.locator('.task-editor textarea').fill('^gifts for Anna')
await page.locator('.task-editor .plan-chip', { hasText: 'Tomorrow' }).click()
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
const giftsTask = (await tasks()).find((t) => t.text === '^gifts for Anna')
check('the pointer task is stored (for tomorrow), with the pointer\'s emoji and colour', giftsTask?.on === '2026-12-04' && giftsTask?.emoji === '🎁' && giftsTask?.color === '#e74c3c', JSON.stringify(giftsTask || {}))
await page.goto(`${origin}/track`)
await boot()
await page.locator('#app-tabs .tab-plan a').click()
await page.waitForTimeout(1200)

// --- Next day: overdue in Anytime, dot, Today ---
await page.locator('.plan-new-btn').click()
await menuButton('Task').click()
await page.waitForSelector('.task-editor')
await page.locator('.task-editor textarea').fill('Buy batteries')
await page.locator('.task-editor .plan-segment', { hasText: 'At a time' }).click()
await page.locator('.task-editor button', { hasText: /^\s*Save\s*$/ }).click()
await page.waitForTimeout(900)
const batteries = await taskBy('Buy batteries')
await page.clock.setSystemTime(new Date('2026-12-04T09:00:00+02:00'))
await page.reload()
await boot()
await page.waitForTimeout(1500)
check('next day: the dot shows on Plan\'s tab', (await page.locator('#app-tabs .plan-overdue-dot').count()) === 1)
await page.locator('#app-tabs .tab-plan a').click()
await page.waitForTimeout(1200)
const overdueCard = card(batteries.id)
const inAnytime = await page.locator(`.plan-anytime .task-card[data-task-id="${batteries.id}"]`).count()
check('next day: the timed task is overdue in today\'s Anytime row', inAnytime === 1 && (await overdueCard.getAttribute('data-task-state')) === 'overdue')
const look = await overdueCard.evaluate((el) => ({ border: getComputedStyle(el).borderTopColor, meta: el.querySelector('.task-card-meta').textContent }))
check('overdue: red outline and "from Thu"', /rgb\((2[0-9]{2}|1[5-9][0-9]), (3|4|6|7)[0-9]?, /.test(look.border) && /from Thu/.test(look.meta), `${look.border} ${look.meta}`)
await page.screenshot({ path: `${out}/overdue.png`, fullPage: true })
await overdueCard.locator('.task-today').click()
await page.waitForTimeout(900)
const batteriesNow = await taskBy('Buy batteries')
check('Today: back on today, Anytime, counted as a delay', batteriesNow.on === '2026-12-04' && batteriesNow.start === undefined && batteriesNow.delays === 1, JSON.stringify(batteriesNow))
check('Today: no longer overdue; dot gone', (await card(batteries.id).getAttribute('data-task-state')) === 'open' && (await page.locator('#app-tabs .plan-overdue-dot').count()) === 0)

// --- Restart keeps everything, no duplicates ---
const logsEnd = await allLogs()
const tasksEnd = JSON.stringify(await tasks())
await page.reload()
await boot()
check('after a restart: tasks and notes unchanged', JSON.stringify(await tasks()) === tasksEnd && (await allLogs()).length === logsEnd.length)
check('repeating activities untouched', JSON.stringify((await getFile('plan.json')).activities.a1) === JSON.stringify({ id: 'a1', trackerId: 't-coffee', trackerTag: 'coffee', start: 7 * 60, duration: 10, days: 127, from: '2026-11-01', created: 1, updated: 1 }))

check('no page errors or native dialogs', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
server.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
