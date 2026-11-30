#!/usr/bin/env node
/**
 * UI sweep in headless Chromium (phone viewport 412x905, touch):
 *   node scripts/ui-sweep.mjs [distDir] --theme light|dark [--out dir] [--only name,name]
 *
 * Seeds a realistic data set (every tracker type, history, a dashboard, goals, a plan,
 * a routine), then opens every main section and the popups reachable from them, one at
 * a time from a fresh page. In every state it records:
 * - text whose contrast with what is behind it is below WCAG (4.5:1 small, 3:1 large),
 *   ancestors' opacity and translucent backgrounds included (gradients/images skipped)
 * - anything wider than the screen (page scrolls sideways, or an element sticks out
 *   that is not inside a horizontal scroller)
 * - browser-native dialogs (alert/confirm/prompt: "https://localhost says")
 * - page errors
 * - with --insets top,bottom (e.g. 40,24: status bar and gesture bar, emulated like
 *   layout-check): any popup sheet that reaches into the bottom inset, and whether the
 *   running-workout pill is really on top (not covered by the note bar)
 * and saves a screenshot <out>/<theme>-<state>.png.
 * Exit 1 on a native dialog, a page error, anything wider than the screen, a sheet in
 * the bottom inset or a covered workout pill (contrast is reported, not failed: Nomie's
 * own primary-on-white is below 4.5:1 by design).
 * Desktop Chromium, not the Android WebView: confirm the look on the phone.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const dist = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'dist')
const arg = (n, d) => (args.indexOf(`--${n}`) > -1 ? args[args.indexOf(`--${n}`) + 1] : d)
const THEME = arg('theme', 'light')
const out = arg('out', '/tmp/ui-sweep')
const only = arg('only', '') ? arg('only', '').split(',') : null
const INSETS = arg('insets', '') ? arg('insets', '').split(',').map(Number) : null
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
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const prefs = { state: { storageType: 'local', onboarded: true, alwaysLocate: false, theme: THEME, startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true } }

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 412, height: 905 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
await context.addInitScript(({ p, v }) => {
  if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify(p))
  localStorage.setItem('usage-rebuilt-version', v)
}, { p: prefs, v: VERSION })
if (INSETS)
  await context.addInitScript((m) => {
    const inject = () => {
      const st = document.documentElement?.style
      if (!st) return setTimeout(inject, 5)
      st.setProperty('--safe-area-inset-top', `${m[0]}px`)
      st.setProperty('--safe-area-inset-bottom', `${m[1]}px`)
      st.setProperty('--safe-area-inset-left', '0px')
      st.setProperty('--safe-area-inset-right', '0px')
    }
    inject()
  }, INSETS)
const page = await context.newPage()
if (INSETS) {
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: INSETS[0], bottom: INSETS[1], left: 0, right: 0 } })
}
const results = { theme: THEME, states: {}, dialogs: [], errors: [], failed: [] }
let current = 'boot'
page.on('pageerror', (e) => results.errors.push(`${current}: ${e.message}`))
page.on('dialog', async (d) => {
  results.dialogs.push(`${current}: native ${d.type()} "${d.message().slice(0, 80)}"`)
  await d.dismiss().catch(() => undefined)
})

const boot = async () => {
  await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 120000 })
  await page.waitForSelector('#textarea-capture-note', { state: 'attached', timeout: 120000 })
  await page.waitForTimeout(800)
}
await page.goto(origin)
await boot()

// ---- Seed ----
await page.evaluate(async () => {
  const now = Date.now()
  const day = 86400000
  const T = (o) => o
  const trackers = {
    coffee: T({ id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕' }),
    water: T({ id: 't-water', tag: 'water', label: 'Water', type: 'value', uom: 'cup', default: 1, math: 'sum', color: '#2b8ac9', emoji: '💧' }),
    mood: T({ id: 't-mood', tag: 'mood', label: 'Mood', type: 'range', min: 1, max: 10, math: 'mean', color: '#6a5acd', emoji: '🙂' }),
    focus: T({ id: 't-focus', tag: 'focus', label: 'Deep work', type: 'timer', uom: 'timer', color: '#0f766e', emoji: '🎯' }),
    lunch: T({ id: 't-lunch', tag: 'lunch', label: 'Lunch', type: 'picker', picks: ['salad', 'pasta', 'soup'], color: '#ca8a04', emoji: '🥗' }),
    weight: T({ id: 't-weight', tag: 'weight', label: 'Weight', type: 'value', uom: 'kg', math: 'mean', color: '#475569', emoji: '⚖️' }),
    sleep: T({ id: 't-sleep', tag: 'sleep', label: 'Sleep', type: 'timer', uom: 'timer', color: '#1e3a8a', emoji: '😴' }),
    curls: T({ id: 't-curls', tag: 'curls', label: 'Curls', type: 'exercise', uom: 'reps', math: 'sum', color: '#dc2626', emoji: '💪', exercise: { measures: ['reps', 'weight'], sets: true, weightUnit: 'kg', distanceUnit: 'km', defaults: { sets: 3, reps: 12, weight: 8 } } }),
    plank: T({ id: 't-plank', tag: 'plank', label: 'Plank', type: 'exercise', uom: 'timer', math: 'sum', color: '#16a34a', emoji: '🧘', exercise: { measures: ['duration'], sets: true, weightUnit: 'kg', distanceUnit: 'km', defaults: { sets: 2, duration: 60 } } }),
    upper: T({ id: 't-upper', tag: 'upper_body', label: 'Upper body', type: 'timer', uom: 'timer', color: '#7c3aed', emoji: '🏋️' }),
  }
  await window.NStorage.put('trackers.json', trackers)
  await window.NStorage.put('boards.json', [
    { id: 'daily', label: 'Daily', elements: ['#coffee', '#water', '#mood', '#focus', '#lunch', '#weight', '#sleep'] },
    { id: 'gym', label: 'Gym', elements: ['#curls', '#plank', '#upper_body'] },
  ])
  const bookId = (t) => {
    const d = new Date(t)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate()).slice(0, 1)}`
  }
  const books = {}
  const add = (log) => (books[bookId(log.end)] = books[bookId(log.end)] || []).push(log)
  for (let d = 0; d < 45; d++) {
    const base = now - d * day
    add({ _id: `c${d}`, note: '#coffee', end: base - 3600000 * 3, start: base - 3600000 * 3 })
    add({ _id: `w${d}`, note: `#water(${(d % 4) + 2}) after the walk`, end: base - 3600000 * 2, start: base - 3600000 * 2 })
    add({ _id: `m${d}`, note: `#mood(${(d % 7) + 3}) a longer note to see how text wraps in the timeline card +work @anna`, end: base - 3600000, start: base - 3600000, score: (d % 3) - 1 })
    add({ _id: `wt${d}`, note: `#weight(${(80 - (d % 9) / 3).toFixed(1)})`, end: base - 3600000 * 5, start: base - 3600000 * 5 })
    if (d % 2 === 0)
      add({ _id: `cu${d}`, note: '#curls(36) 3 sets, 12/12/12 reps, 8/8/8 kg', end: base - 3600000 * 6, start: base - 3600000 * 6, exercise: { v: 1, sets: [{ reps: 12, weight: 8 }, { reps: 12, weight: 8 }, { reps: 12, weight: 8 }], unit: { weight: 'kg' } } })
  }
  for (const id of Object.keys(books)) await window.NStorage.put(`data/books/${id}`, books[id])
  const tok = (id) => ({ type: 'tracker', prefix: '#', id, raw: `#${id}` })
  const w = (id, type, tag, timeRange, size = 'sm', data) => ({ id, type, token: tok(tag), timeRange, size, ...(data ? { data } : {}) })
  await window.NStorage.put('dashboards.json', [
    {
      id: 'dash1',
      label: 'My Stats',
      widgets: [
        w('w1', 'value', 'water', 'today'),
        w('w2', 'value', 'mood', 'last-7'),
        w('w3', 'barchart', 'water', 'last-30', 'md'),
        w('w4', 'linechart', 'weight', 'last-30', 'md'),
        w('w5', 'habit', 'coffee', 'this-month', 'md'),
        w('w6', 'last-used', 'sleep', 'today'),
        w('w7', 'min-max', 'mood', 'last-30'),
        w('w8', 'value', 'curls', 'last-30', 'sm', { exerciseMetric: 'topWeight' }),
        { id: 'w9', type: 'workouts', timeRange: 'last-30', size: 'sm' },
        { id: 'w10', type: 'positivity', timeRange: 'last-30', size: 'sm' },
      ],
    },
  ])
  await window.NStorage.put('goals.json', [
    { id: 'g1', tag: '#water', duration: 'day', target: 8, comparison: 'gte' },
    { id: 'g2', tag: '#coffee', duration: 'day', target: 3, comparison: 'lte' },
    { id: 'g3', tag: '#mood', duration: 'week', target: 5, comparison: 'gte', usedailyaverage: true },
  ])
  const A = (id, tag, start, duration) => ({ id, trackerId: trackers[tag].id, trackerTag: tag, start, duration, days: 127, from: '2026-01-01', created: 1, updated: 1 })
  // One-time tasks (round 11): overdue from yesterday, Anytime today, timed today, done today
  const key = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const TK = (id, text, on, extra = {}) => ({ id, text, on, created: 1, updated: 1, ...extra })
  const tasks = {
    k1: TK('k1', 'Call @mom about Sunday +family', key(now - day), { delays: 2 }),
    k2: TK('k2', 'Buy batteries', key(now)),
    k3: TK('k3', 'Dentist checkup ^health', key(now), { start: 15 * 60, duration: 60 }),
    k4: TK('k4', 'Water the plants #water', key(now), { result: { kind: 'done', at: now - 3600000, logId: 'x' } }),
  }
  await window.NStorage.put('plan.json', { schema: 1, activities: { a1: A('a1', 'coffee', 7 * 60, 10), a2: A('a2', 'focus', 9 * 60, 120), a3: A('a3', 'lunch', 13 * 60, 45), a4: A('a4', 'curls', 18 * 60, 30) }, tasks })
  await window.NStorage.put('exercise.json', {
    schema: 1,
    sessions: {},
    recent: {},
    settings: {},
    routines: { r1: { id: 'r1', timer: { trackerId: 't-upper', tag: 'upper_body' }, exercises: [{ trackerId: 't-curls', tag: 'curls' }, { trackerId: 't-plank', tag: 'plank' }], created: now - day, updated: now - day } },
  })
  localStorage.setItem('last-known-board', 'daily')
})
await page.reload()
await boot()
// The first visit may show an award popup or "what's new": reload once more
await page.reload()
await boot()

// ---- Measurements in the page ----
const measure = () =>
  page.evaluate(() => {
    const W = window.innerWidth
    const H = window.innerHeight
    const parse = (c) => {
      const m = c && c.match(/rgba?\(([^)]+)\)/)
      if (!m) return null
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
    }
    const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 })
    const lum = (c) => {
      const f = (v) => {
        v /= 255
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
      }
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
    }
    const ratio = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
      return (x + 0.05) / (y + 0.05)
    }
    // Background behind an element: stack of translucent backgrounds up to an opaque one
    const backgroundOf = (el) => {
      const layers = []
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e)
        if (cs.backgroundImage && cs.backgroundImage !== 'none') return null
        const c = parse(cs.backgroundColor)
        if (c && c.a > 0) {
          layers.push({ ...c, a: c.a * Number(cs.opacity || 1) })
          if (c.a >= 1 && Number(cs.opacity || 1) >= 1) break
        }
      }
      let bg = { r: 255, g: 255, b: 255, a: 1 }
      const html = parse(getComputedStyle(document.documentElement).backgroundColor)
      if (html && html.a > 0) bg = { ...html, a: 1 }
      for (let i = layers.length - 1; i >= 0; i--) bg = blend(layers[i], bg)
      return bg
    }
    const opacityOf = (el) => {
      let o = 1
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity || 1)
      return o
    }
    const describe = (el) => {
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''
      return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}`
    }
    const low = []
    const seen = new Set()
    for (const el of document.querySelectorAll('body *')) {
      if (['SCRIPT', 'STYLE', 'svg', 'path', 'OPTION'].includes(el.tagName)) continue
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim()
      if (!text || text.length < 2) continue
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') continue
      if (el.closest('[aria-hidden="true"]')) continue
      // only what is really on top (not behind a modal)
      const hit = document.elementFromPoint(Math.min(W - 1, Math.max(0, r.left + Math.min(r.width / 2, 20))), Math.min(H - 1, Math.max(0, r.top + r.height / 2)))
      if (!hit || !(el === hit || el.contains(hit) || hit.contains(el))) continue
      const op = opacityOf(el)
      if (op < 0.05) continue
      const fg0 = parse(cs.color)
      if (!fg0) continue
      const bg = backgroundOf(el)
      if (!bg) continue
      const fg = blend({ ...fg0, a: fg0.a * op }, bg)
      const cr = ratio(fg, bg)
      const size = parseFloat(cs.fontSize)
      const bold = Number(cs.fontWeight) >= 700
      const large = size >= 24 || (bold && size >= 18.66)
      const need = large ? 3 : 4.5
      if (cr < need) {
        const key = `${describe(el)}|${text.slice(0, 30)}`
        if (seen.has(key)) continue
        seen.add(key)
        low.push({ el: describe(el), text: text.slice(0, 40), ratio: Math.round(cr * 100) / 100, need, size, disabled: !!el.closest('[disabled], .disabled') })
      }
    }
    // Horizontal overflow
    const wide = []
    const docW = document.documentElement.scrollWidth
    if (docW > W + 1) wide.push({ el: 'page', right: docW })
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect()
      if (!r.width || r.right <= W + 1 || r.top >= H || r.bottom <= 0) continue
      let clipped = false
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
        const ox = getComputedStyle(e).overflowX
        if (ox !== 'visible') {
          clipped = true
          break
        }
      }
      if (!clipped && getComputedStyle(el).position !== 'fixed') wide.push({ el: describe(el), right: Math.round(r.right), text: (el.innerText || '').trim().slice(0, 30) })
      if (wide.length > 8) break
    }
    const spinners = [...document.querySelectorAll('.ball-container')].filter((e) => e.getBoundingClientRect().width > 0).length
    // Popup sheets: the lowest edge of the top-most sheet (bd-modal or pop menu)
    const sheets = [...document.querySelectorAll('.backdrop2 .bd-modal, .backdrop2 .pop-menu2')].filter((e) => e.getBoundingClientRect().height > 0)
    const sheet = sheets.length ? sheets[sheets.length - 1] : null
    const sheetBottom = sheet ? Math.round(sheet.getBoundingClientRect().bottom) : null
    // Running-workout pill: present, and on top at its centre
    const pill = document.querySelector('.workout-pill')
    let pillOnTop = null
    // Only without a popup: popups are meant to cover it
    if (pill && !document.querySelector('.backdrop2')) {
      const r = pill.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      pillOnTop = !!hit && (hit === pill || pill.contains(hit))
    }
    return { low, wide, spinners, sheetBottom, viewport: H, pillOnTop }
  })

const TAB_OF = { '/timeline': 'Timeline', '/dashboard': 'Dash', '/goals': 'Goals', '/plan': 'Plan', '/workout': 'Workout' }
const go = async (route) => {
  await page.goto(origin)
  await boot()
  // Sections in the bottom bar are opened with a tap, like a user (the router focuses the
  // page title; after a tap that shows no focus outline, after a scripted jump it would)
  if (TAB_OF[route]) await page.locator('#app-tabs .tab-wrap', { hasText: TAB_OF[route] }).first().tap()
  else if (route && route !== '/track')
    await page.evaluate((r) => {
      window.history.pushState({}, '', r)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }, route)
  await page.waitForTimeout(1500)
}
const tap = async (locator, wait = 900) => {
  await locator.first().tap({ timeout: 8000 })
  await page.waitForTimeout(wait)
}

const states = [
  ['track', async () => go('/track')],
  ['track-add-menu', async () => { await go('/track'); await tap(page.locator('#add-menu-button-button')) }],
  ['track-gym-tab', async () => { await go('/track'); await tap(page.locator('.n-board-tabs button.board-gym')) }],
  ['input-value', async () => { await go('/track'); await tap(page.locator('#tracker-water')) }],
  ['input-range', async () => { await go('/track'); await tap(page.locator('#tracker-mood')) }],
  ['input-timer', async () => { await go('/track'); await tap(page.locator('#tracker-focus')) }],
  ['input-picker', async () => { await go('/track'); await tap(page.locator('#tracker-lunch')) }],
  ['exercise-logger', async () => { await go('/track'); await tap(page.locator('.n-board-tabs button.board-gym')); await tap(page.locator('#tracker-curls'), 1200) }],
  ['tracker-more-menu', async () => { await go('/track'); await tap(page.locator('.button-wrapper .more')) }],
  ['confirm-remove', async () => { await go('/track'); await tap(page.locator('.button-wrapper .more')); await tap(page.getByText('Remove', { exact: true }).last()) }],
  ['tracker-editor', async () => { await go('/track'); await tap(page.locator('.button-wrapper .more')); await tap(page.getByText('Configure', { exact: true }).last(), 1300) }],
  ['toast-after-save', async () => { await go('/track'); await page.locator('#tracker-coffee').first().tap(); await page.waitForTimeout(500) }],
  ['search', async () => { await go('/timeline'); await tap(page.locator('.n-toolbar button.mr-6').first(), 1200) }],
  ['timeline', async () => go('/timeline')],
  ['timeline-log-menu', async () => { await go('/timeline'); await tap(page.locator('button[style*="margin-right:-10px"]').first()) }],
  ['dash', async () => { await go('/dashboard'); await page.waitForTimeout(1500) }],
  ['dash-widget-menu', async () => { await go('/dashboard'); await page.waitForTimeout(1200); await tap(page.locator('.widget .widget-header button, .dashboard-widget button').first()) }],
  ['goals', async () => go('/goals')],
  ['plan', async () => go('/plan')],
  ['plan-add-what', async () => { await go('/plan'); await tap(page.locator('.plan-new-btn')) }],
  ['task-editor', async () => { await go('/plan'); await tap(page.locator('.plan-new-btn')); await tap(page.locator('.pop-menu2 .pm2-button', { hasText: 'Task' }), 1200) }],
  ['task-menu', async () => { await go('/plan'); await tap(page.locator('.task-card[data-task-id="k2"] .task-card-body')) }],
  ['task-menu-overdue', async () => { await go('/plan'); await tap(page.locator('.task-card[data-task-id="k1"] .task-card-body')) }],
  ['track-add-task', async () => { await go('/track'); await tap(page.locator('#add-menu-button-button')); await tap(page.getByText('Add New Task', { exact: true }), 1200) }],
  ['workout', async () => go('/workout')],
  ['routine-editor', async () => { await go('/workout'); await tap(page.locator('[data-routine-new]'), 1200) }],
  // before workout-running, which leaves a workout running (the routine list is then hidden)
  ['template-from-routine', async () => { await go('/workout'); await tap(page.locator('[data-routine="r1"] button'), 1000); await tap(page.locator('[data-routine-template]'), 1300) }],
  ['more', async () => { await go('/track'); await tap(page.locator('#app-tabs .tab-wrap').last(), 1200) }],
  ['workout-running', async () => {
    await go('/track')
    await page.evaluate(async () => {
      const ex = await window.NStorage.get('exercise.json')
      ex.sessions = { s1: { id: 's1', startedAt: Date.now() - 600000, pausedMs: 0, entries: [], routineId: 'r1', timer: { trackerId: 't-upper', tag: 'upper_body' } } }
      await window.NStorage.put('exercise.json', ex)
    })
    await go('/track')
  }],
  ['pop-menu-sheet', async () => { await go('/track'); await tap(page.locator('.button-wrapper .more')) }],
  ['settings', async () => go('/settings')],
  // Round 14: templates (Available, a built-in's preview with routines, Save as template)
  ['templates', async () => { await go('/settings'); await tap(page.locator('.n-item:has(.title:text-is("Templates"))'), 1200) }],
  ['template-preview', async () => { await go('/settings'); await tap(page.locator('.n-item:has(.title:text-is("Templates"))'), 1200); await tap(page.locator('.n-item', { hasText: 'Push · Pull · Legs' }), 1800) }],
  ['history', async () => go('/history')],
]

for (const [name, open] of states) {
  if (only && !only.includes(name)) continue
  current = name
  try {
    await open()
    const m = await measure()
    results.states[name] = m
    await page.screenshot({ path: path.join(out, `${THEME}-${name}.png`) })
    const extra = INSETS && m.sheetBottom !== null ? `  sheet bottom ${m.sheetBottom} (safe limit ${m.viewport - INSETS[1]})${m.sheetBottom > m.viewport - INSETS[1] ? ' IN THE INSET' : ''}` : ''
    const pillInfo = m.pillOnTop === null ? '' : `  workout pill ${m.pillOnTop ? 'on top' : 'COVERED'}`
    console.log(`${name.padEnd(20)} low-contrast ${String(m.low.length).padStart(2)}  too-wide ${m.wide.length}  loaders ${m.spinners}${extra}${pillInfo}`)
  } catch (e) {
    results.failed.push(`${name}: ${e.message.split('\n')[0]}`)
    await page.screenshot({ path: path.join(out, `${THEME}-${name}-FAILED.png`) }).catch(() => undefined)
    console.log(`${name.padEnd(20)} could not open: ${e.message.split('\n')[0]}`)
  }
}

await browser.close()
server.close()
fs.writeFileSync(path.join(out, `${THEME}-results.json`), JSON.stringify(results, null, 1))
console.log(`dialogs: ${results.dialogs.length}  page errors: ${results.errors.length}  failed to open: ${results.failed.length}`)
for (const d of results.dialogs) console.log(`DIALOG ${d}`)
for (const e of results.errors) console.log(`ERROR ${e}`)
for (const f of results.failed) console.log(`FAILED ${f}`)
const problems = []
for (const [name, m] of Object.entries(results.states)) {
  if (m.wide.length) problems.push(`${name}: wider than the screen ${JSON.stringify(m.wide.slice(0, 2))}`)
  if (INSETS && m.sheetBottom !== null && m.sheetBottom > m.viewport - INSETS[1]) problems.push(`${name}: sheet ends in the bottom inset (${m.sheetBottom} > ${m.viewport - INSETS[1]})`)
  if (m.pillOnTop === false) problems.push(`${name}: the workout pill is covered`)
}
for (const p of problems) console.log(`PROBLEM ${p}`)
process.exit(results.dialogs.length || results.errors.length || problems.length ? 1 : 0)
