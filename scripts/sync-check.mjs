#!/usr/bin/env node
/**
 * Sync between two devices, end to end (docs/specs/SYNC.md §18), in desktop Chromium:
 *   node scripts/sync-check.mjs <distDir> [--out dir]   (screenshots of the Sync screen, light + dark)
 *
 * A local home-server relay (relay/node/server.mjs) serves the app and the relay on one
 * http://127.0.0.1 address (a secure context, so WebCrypto works). Two browser contexts are two
 * devices with their own storage: "phone" and "desktop". Through the real Sync screen:
 *   sync off = no request to a relay; set up; pairing code; join with existing data on both;
 *   an entry on one appears on the other (live); the other hidden: nothing sent or fetched,
 *   catches up when shown; both offline, both log, both online: merged; a delete never comes
 *   back; turn off = no more requests.
 * Every check reads what was stored (window.NStorage, the Storage facade). Exit 1 on any failure.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { startRelay } from '../relay/node/server.mjs'

const outArg = process.argv.indexOf('--out')
const OUT = outArg > -1 ? process.argv[outArg + 1] : undefined
if (OUT) fs.mkdirSync(OUT, { recursive: true })
const dist = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist')
// --relay <https://…>: run against a deployed relay that serves the web version itself (its own
// app files are used; <distDir> is ignored). The test group is deleted afterwards.
const remoteArg = process.argv.indexOf('--relay')
const REMOTE = remoteArg > -1 ? process.argv[remoteArg + 1].replace(/\/+$/, '') : null
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomie-sync-check-'))
const relay = REMOTE ? { url: REMOTE, close: async () => undefined } : await startRelay({ data: dataDir, port: 0, host: '127.0.0.1', web: dist, quiet: true })
const origin = relay.url

/** The group's id and token from a stored sync/config (the app's own derivation, HKDF-SHA256) */
const groupOf = async (secretB64) => {
  const secret = Buffer.from(secretB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  const bits = async (info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('nomie-sync-v1'), info: new TextEncoder().encode(info) }, base, n))
  const g = await bits('group', 128)
  let out = '', acc = 0, nb = 0
  for (const b of g) { acc = (acc << 8) | b; nb += 8; while (nb >= 5) { out += 'abcdefghijklmnopqrstuvwxyz234567'[(acc >> (nb - 5)) & 31]; nb -= 5 } acc &= (1 << nb) - 1 }
  if (nb) out += 'abcdefghijklmnopqrstuvwxyz234567'[(acc << (5 - nb)) & 31]
  return { groupId: out, token: Buffer.from(await bits('token', 256)).toString('base64url') }
}
let cleanup = null

const prefs = { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true, weekStarts: 'monday', use24hour: true }
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}

const browser = await chromium.launch()

const device = async (label, theme = 'light', mobile = true) => {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    acceptDownloads: true,
    timezoneId: 'Europe/Athens',
    ...(mobile ? { viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 820 } }),
  })
  await context.addInitScript((p) => {
    if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
    const w = window
    w.__vis = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w.__vis })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => w.__vis === 'hidden' })
  }, { ...prefs, theme })
  const page = await context.newPage()
  const errors = []
  const relayCalls = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname.startsWith('/v1/')) relayCalls.push({ t: Date.now(), method: r.method(), path: u.pathname })
  })
  page.on('websocket', (ws) => relayCalls.push({ t: Date.now(), method: 'WS', path: new URL(ws.url()).pathname }))
  const d = {
    label,
    mobile,
    page,
    /** A tap on the phone, a click on the desktop */
    async press(locator) {
      if (mobile) await locator.tap()
      else await locator.click()
    },
    context,
    errors,
    relayCalls,
    async boot() {
      await page.waitForFunction(() => document.querySelectorAll('.delete-on-app').length === 0, null, { timeout: 90000 })
      await page.waitForSelector('#textarea-capture-note', { timeout: 90000 })
      await page.waitForTimeout(1200)
      for (let i = 0; i < 3 && (await page.locator('#accept-award-button').count()); i++) {
        await page.locator('#accept-award-button').first().click().catch(() => undefined)
        await page.waitForTimeout(600)
      }
    },
    async open() {
      await page.goto(origin)
      await d.boot()
    },
    async note(text, reload = true) {
      if (reload) {
        await page.goto(origin)
        await d.boot()
      }
      await page.locator('#textarea-capture-note').fill(text)
      await page.waitForTimeout(300)
      await d.press(page.locator('#note-capture button', { hasText: /^\s*Save\s*$/ }).first())
      await page.waitForTimeout(800)
    },
    /** Every stored log (books), from storage */
    async logs() {
      return page.evaluate(async () => {
        const out = []
        for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last') && !p.startsWith('sync/'))) {
          const v = await window.NStorage.get(p)
          if (v && !Array.isArray(v)) throw new Error(`${p} is not a list: ${JSON.stringify(v).slice(0, 300)}`)
          out.push(...(v || []))
        }
        return out
      })
    },
    async notes() {
      return (await d.logs()).map((l) => l.note)
    },
    async get(p) {
      return page.evaluate((p) => window.NStorage.get(p), p)
    },
    async visible(on) {
      await page.evaluate((on) => {
        window.__vis = on ? 'visible' : 'hidden'
        document.dispatchEvent(new Event('visibilitychange'))
      }, on)
    },
    async openSync() {
      await page.goto(`${origin}/settings`)
      await page.waitForSelector('#settings-sync', { timeout: 30000 })
      await page.waitForTimeout(1200)
      for (let i = 0; i < 3; i++) {
        await d.press(page.locator('#settings-sync'))
        try {
          await page.waitForSelector('[data-sync-view]:not([data-sync-view="loading"])', { timeout: 6000 })
          return
        } catch (e) {
          if (i === 2) throw e
        }
      }
    },
    async view() {
      return page.locator('[data-sync-view]').getAttribute('data-sync-view')
    },
    async shot(name) {
      if (OUT) await page.screenshot({ path: path.join(OUT, `${label}-${name}.png`) })
    },
    async waitFor(fn, ms = 8000) {
      const until = Date.now() + ms
      while (Date.now() < until) {
        if (await fn()) return true
        await page.waitForTimeout(250)
      }
      return false
    },
  }
  return d
}

const clickText = async (dev, text) => dev.press(dev.page.locator('[data-sync-view]').getByText(text, { exact: true }).first())

try {
  const phone = await device('phone')
  const desktop = await device('desktop', 'dark', false)

  // ---- Sync off: nothing at all
  await phone.open()
  await phone.page.evaluate(async () => {
    await window.NStorage.put('trackers.json', {
      coffee: { id: 't-coffee', tag: 'coffee', label: 'Coffee', type: 'tick', one_tap: true, color: '#a0522d', emoji: '☕' },
      water: { id: 't-water', tag: 'water', label: 'Water', type: 'tick', one_tap: true, color: '#1e90ff', emoji: '💧' },
    })
    // The phone's own layout (round 18: tabs sync)
    await window.NStorage.put('boards.json', [
      { id: 'daily', label: 'Daily', elements: ['#water', '#coffee'] },
      { id: 'main', label: 'Main', elements: ['#coffee'] },
    ])
  })
  await phone.note('first on the phone, before sync')
  await desktop.open()
  // The desktop has its own (template) data: joining must replace it, never send it
  await desktop.page.evaluate(async () => {
    await window.NStorage.put('trackers.json', { mood: { id: 't-mood', tag: 'mood', label: 'Mood', type: 'range', color: '#999', emoji: '🙂' } })
    await window.NStorage.put('boards.json', [{ id: 'main', label: 'Main', elements: ['#mood'] }, { id: 'tpl', label: 'Template tab', elements: ['#mood'] }])
  })
  await desktop.note('on the desktop before joining')
  await phone.page.waitForTimeout(3000)
  check('sync off: no request to a relay from either device', phone.relayCalls.length === 0 && desktop.relayCalls.length === 0, `${phone.relayCalls.length + desktop.relayCalls.length} calls`)
  check('sync off: the engine is not loaded', !(await phone.page.evaluate(() => [...document.scripts].some((s) => /sync-runner|sync-device/.test(s.src)) || performance.getEntriesByType('resource').some((r) => /sync-(runner|device|screen)/.test(r.name)))))

  // ---- Set up on the phone
  await phone.openSync()
  check('Sync screen opens in the off state', (await phone.view()) === 'off')
  await phone.shot('off')
  await clickText(phone, 'Set up on this device')
  await phone.page.locator('input[placeholder^="https://nomie-sync"]').fill(origin)
  await phone.shot('setup')
  await phone.press(phone.page.locator('[data-sync-view] button', { hasText: 'Set up sync' }))
  const setUp = await phone.waitFor(async () => (await phone.view()) === 'on', 20000)
  check('set up: the Sync screen shows sync on', setUp, phone.errors.join(' | ') || (await phone.page.locator('[data-sync-error]').textContent().catch(() => '')))
  const upToDate = await phone.waitFor(async () => /Up to date/.test(await phone.page.locator('[data-sync-view]').innerText()), 15000)
  check('set up: everything uploaded ("Up to date")', upToDate)
  const config = await phone.get('sync/config')
  check('set up: the secret is stored under sync/ (never in backups)', !!config?.secret && config.relayUrl === origin)
  if (REMOTE && config?.secret) cleanup = await groupOf(config.secret)
  await phone.shot('on')
  await clickText(phone, 'Add a device')
  await phone.page.waitForSelector('[data-sync-code]', { timeout: 10000 })
  const code = (await phone.page.locator('[data-sync-code]').innerText()).trim()
  check('add a device: a pairing code and a QR code', /^[0-9A-Z]{5}(-[0-9A-Z]{5}){3}-[0-9A-Z]{6}$/.test(code) && (await phone.page.locator('[data-sync-qr] svg').count()) === 1, code)
  await phone.shot('pair')
  // The relay holds only ciphertext
  const stored = REMOTE ? 'remote relay: not readable from here' : fs.readdirSync(dataDir).flatMap((g) => fs.readdirSync(path.join(dataDir, g)).map((f) => fs.readFileSync(path.join(dataDir, g, f), 'utf8'))).join('\n')
  if (!REMOTE) check('the relay stores nothing readable', stored.length > 0 && !/first on the phone|coffee|Coffee/.test(stored))

  // ---- Join on the desktop, which has data of its own
  await desktop.openSync()
  await clickText(desktop, 'Join with a code')
  await desktop.page.locator('input[placeholder^="https://nomie-sync"]').fill(origin)
  await desktop.page.locator('input[placeholder^="ABCDE"]').fill(code.toLowerCase())
  await desktop.shot('join')
  await desktop.page.locator('[data-sync-view] button', { hasText: /^\s*Join\s*$/ }).click()
  const asked = await desktop.waitFor(async () => (await desktop.view()) === 'replace', 15000)
  const askText = asked ? await desktop.page.locator('[data-sync-replace]').innerText() : ''
  check('join with data here: asked first, with what is here', asked && /1 tracker/.test(askText) && /1 entry/.test(askText) && /2 tabs/.test(askText), askText || desktop.errors.join(' | '))
  check('join with data here: nothing changed before the answer', (await desktop.notes()).includes('on the desktop before joining') && !(await desktop.get('sync/config')))
  await desktop.shot('replace')
  const download = desktop.page.waitForEvent('download', { timeout: 20000 }).catch(() => null)
  await desktop.page.locator('[data-sync-view] button', { hasText: 'Back up and replace' }).click()
  const file = await download
  let backupOk = false
  if (file) {
    const saved = await file.path()
    const archive = saved ? JSON.parse(fs.readFileSync(saved, 'utf8')) : null
    backupOk = !!archive && JSON.stringify(archive.files || {}).includes('on the desktop before joining') && !!archive.files?.['trackers.json']?.mood
  }
  check("join with data here: a backup of the desktop's data is downloaded first", backupOk, file ? file.suggestedFilename() : 'no download')
  const joined = await desktop.waitFor(async () => (await desktop.view()) === 'on', 30000)
  check('join: the Sync screen shows sync on', joined, desktop.errors.join(' | ') || (await desktop.page.locator('[data-sync-error]').textContent().catch(() => '')))
  await desktop.page.waitForTimeout(1500)
  await desktop.shot('on')
  const dNotes = await desktop.notes()
  check("join: the phone's entry and trackers arrived", dNotes.includes('first on the phone, before sync') && !!(await desktop.get('trackers.json'))?.coffee, dNotes.join(' | '))
  check("join: the desktop's own data is replaced (entry, tracker, tabs)", !dNotes.includes('on the desktop before joining') && !(await desktop.get('trackers.json'))?.mood, Object.keys((await desktop.get('trackers.json')) || {}).join(','))
  const sameTabs = (b) => JSON.stringify((b || []).map((t) => [t.id, t.label, t.elements]))
  const phoneTabs = sameTabs(await phone.get('boards.json'))
  check("join: the desktop has the phone's tabs exactly", sameTabs(await desktop.get('boards.json')) === phoneTabs, sameTabs(await desktop.get('boards.json')))
  await desktop.page.goto(origin)
  await desktop.boot()
  const tabBar = await desktop.page.locator('body').innerText()
  check("join: the desktop's Track screen shows the phone's tabs", /Daily/.test(tabBar) && !/Template tab/.test(tabBar))
  // Nothing of the desktop's old data reaches the phone
  await phone.page.goto(origin)
  await phone.boot()
  await phone.page.waitForTimeout(3000)
  check("join: nothing of the desktop's old data reaches the phone", !(await phone.notes()).includes('on the desktop before joining') && !(await phone.get('trackers.json'))?.mood && sameTabs(await phone.get('boards.json')) === phoneTabs)

  // ---- A fresh device joins without a question
  const tablet = await device('tablet')
  await tablet.open()
  await tablet.openSync()
  await clickText(tablet, 'Join with a code')
  await tablet.page.locator('input[placeholder^="https://nomie-sync"]').fill(origin)
  await tablet.page.locator('input[placeholder^="ABCDE"]').fill(code)
  await tablet.press(tablet.page.locator('[data-sync-view] button', { hasText: /^\s*Join\s*$/ }))
  const tJoined = await tablet.waitFor(async () => ['on', 'replace'].includes(await tablet.view()), 30000)
  check('a fresh device joins without being asked', tJoined && (await tablet.view()) === 'on', (await tablet.view()) || '')
  await tablet.page.waitForTimeout(1500)
  check("the fresh device has the phone's tabs", sameTabs(await tablet.get('boards.json')) === phoneTabs, sameTabs(await tablet.get('boards.json')))
  check("...and its Main holds only what the phone's Main holds (synced trackers aren't added)", JSON.stringify((await tablet.get('boards.json'))?.find((b) => b.id === 'main')?.elements) === JSON.stringify((await phone.get('boards.json'))?.find((b) => b.id === 'main')?.elements))
  check('no device waits for tabs (a new group has them from the start)', !(await tablet.page.locator('[data-sync-waiting]').count()))

  // ---- A tab made on the phone appears on the others' Track screens
  await desktop.page.goto(origin)
  await desktop.boot()
  await tablet.page.goto(origin)
  await tablet.boot()
  const tTab = Date.now()
  await phone.page.evaluate(async () => {
    const b = await window.NStorage.get('boards.json')
    await window.NStorage.put('boards.json', [...b.slice(0, 1), { id: 'food', label: 'Food', elements: ['#water'] }, ...b.slice(1)])
  })
  const tabLive = await desktop.waitFor(async () => /Food/.test(await desktop.page.locator('body').innerText()), 10000)
  check("a new tab on the phone appears on the desktop's Track screen (on screen)", tabLive, `${Date.now() - tTab} ms`)
  const tabTablet = await tablet.waitFor(async () => /Food/.test(await tablet.page.locator('body').innerText()), 10000)
  check('...and on the tablet', tabTablet)
  check('...in the same place', JSON.stringify((await desktop.get('boards.json')).map((b) => b.id)) === JSON.stringify(['daily', 'food', 'main']))
  // ---- A device updated from Preview 17 whose first device hasn't updated: it waits (§24.6)
  await tablet.page.evaluate(async () => {
    const st = await window.NStorage.get('sync/state')
    await window.NStorage.put('sync/state', { ...st, level: 1, groupLevel: 1, firstDev: 'not-updated' })
  })
  await tablet.openSync()
  const waits = await tablet.waitFor(async () => (await tablet.page.locator('[data-sync-waiting]').count()) > 0, 10000)
  check('a device waiting for its first device says so, with a way out', waits && (await tablet.page.getByText("Use this device's instead").count()) === 1)
  await tablet.shot('waiting')
  await tablet.press(tablet.page.getByText("Use this device's instead"))
  await tablet.press(tablet.page.getByText('Use this device', { exact: true }).last())
  const seeded = await tablet.waitFor(async () => (await tablet.page.locator('[data-sync-waiting]').count()) === 0, 10000)
  check("'Use this device's instead': it stops waiting, and the tabs stay the same everywhere", seeded && (await tablet.get('sync/state'))?.level === 2 && sameTabs(await phone.get('boards.json')) === sameTabs(await tablet.get('boards.json')))
  await tablet.context.close()

  // ---- A replacing join interrupted while clearing (Nomie killed): the next start finishes it (§25)
  const laptop = await device('laptop', 'dark', false)
  await laptop.open()
  await laptop.page.evaluate(async (job) => {
    await window.NStorage.put('trackers.json', { oldlaptop: { id: 't-old', tag: 'oldlaptop', label: 'Old laptop tracker', type: 'tick' } })
    await window.NStorage.put('boards.json', [{ id: 'main', label: 'Main', elements: ['#oldlaptop'] }, { id: 'lap', label: 'Laptop tab', elements: [] }])
    // As joinGroup leaves it right after the backup, before the clearing finished
    await window.NStorage.put('sync/replacing', job)
  }, { v: 1, relayUrl: origin, secret: config.secret, deviceName: 'Laptop', at: Date.now() })
  await laptop.note('on the laptop before the interrupted join', false)
  await laptop.page.goto(origin)
  await laptop.boot()
  const finished = await laptop.waitFor(async () => !!(await laptop.get('sync/config')) && !(await laptop.get('sync/replacing')) && !!(await laptop.get('trackers.json'))?.coffee, 30000)
  check('an interrupted replacing join is finished at the next start', finished, JSON.stringify(Object.keys((await laptop.get('trackers.json')) || {})))
  await laptop.page.waitForTimeout(2000)
  check("...the laptop's old data is gone and it has the phone's tabs", !(await laptop.get('trackers.json'))?.oldlaptop && !(await laptop.notes()).includes('on the laptop before the interrupted join') && sameTabs(await laptop.get('boards.json')) === sameTabs(await phone.get('boards.json')))
  await phone.page.goto(origin)
  await phone.boot()
  await phone.page.waitForTimeout(3000)
  check("...and none of it reached the phone", !(await phone.get('trackers.json'))?.oldlaptop && !(await phone.notes()).includes('on the laptop before the interrupted join') && !(await phone.get('boards.json')).some((b) => b.id === 'lap'))
  await laptop.context.close()
  const devices = await (async () => {
    await phone.openSync()
    await phone.page.waitForTimeout(800)
    return phone.page.locator('[data-sync-view]').innerText()
  })()
  check('the phone lists the desktop by name, with when it was last seen', /Chrome on Linux\s*\n\s*Last seen/.test(devices) && /\(this device\)/.test(devices), devices.split('\n').filter((l) => /this device|Last seen|on Linux/.test(l)).join(' / '))

  // ---- Live: an entry on the phone appears on the desktop while both are on screen
  await desktop.page.goto(origin)
  await desktop.boot()
  await phone.note('live from the phone')
  const t0 = Date.now()
  const live = await desktop.waitFor(async () => (await desktop.notes()).includes('live from the phone'), 8000)
  check('an entry on the phone appears on the desktop (on screen)', live, `${Date.now() - t0} ms after the save`)

  // ---- The desktop hidden: nothing sent or fetched; catches up when shown
  await desktop.visible(false)
  await desktop.page.waitForTimeout(1500)
  const before = desktop.relayCalls.length
  await phone.note('while the desktop was hidden')
  await desktop.page.waitForTimeout(4000)
  const hiddenCalls = desktop.relayCalls.length - before
  check('hidden: no request to the relay at all', hiddenCalls === 0, `${hiddenCalls} calls`)
  check('hidden: the entry has not arrived yet', !(await desktop.notes()).includes('while the desktop was hidden'))
  await desktop.visible(true)
  const caught = await desktop.waitFor(async () => (await desktop.notes()).includes('while the desktop was hidden'), 8000)
  check('shown again: it catches up', caught)

  // ---- Both offline, both log, both online: merged
  await phone.page.goto(origin)
  await phone.boot()
  await desktop.page.goto(origin)
  await desktop.boot()
  await phone.context.setOffline(true)
  await desktop.context.setOffline(true)
  await phone.note('offline on the phone', false)
  await desktop.note('offline on the desktop', false)
  await phone.page.waitForTimeout(1000)
  await phone.context.setOffline(false)
  await desktop.context.setOffline(false)
  await phone.page.evaluate(() => window.dispatchEvent(new Event('online')))
  await desktop.page.evaluate(() => window.dispatchEvent(new Event('online')))
  const merged =
    (await phone.waitFor(async () => (await phone.notes()).includes('offline on the desktop'), 15000)) &&
    (await desktop.waitFor(async () => (await desktop.notes()).includes('offline on the phone'), 15000))
  check('both offline, both log, both back online: both have both', merged)

  // ---- A delete never comes back
  const victim = (await phone.logs()).find((l) => l.note === 'live from the phone')
  await phone.page.evaluate(async (id) => {
    for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last') && !p.startsWith('sync/'))) {
      const book = (await window.NStorage.get(p)) || []
      if (book.some((l) => l._id === id)) await window.NStorage.put(p, book.filter((l) => l._id !== id))
    }
  }, victim?._id)
  const gone = await desktop.waitFor(async () => !(await desktop.notes()).includes('live from the phone'), 10000)
  check('a delete on the phone removes it on the desktop', gone)
  await desktop.page.reload()
  await desktop.boot()
  await phone.page.reload()
  await phone.boot()
  await phone.page.waitForTimeout(3000)
  check('...and it never comes back', !(await phone.notes()).includes('live from the phone') && !(await desktop.notes()).includes('live from the phone'))

  // ---- Everyone has the same entries
  const a = (await phone.logs()).map((l) => l._id).sort()
  const b = (await desktop.logs()).map((l) => l._id).sort()
  check('both devices hold exactly the same entries', JSON.stringify(a) === JSON.stringify(b), `${a.length} vs ${b.length}`)

  // ---- Turn off on the desktop: no more requests
  await desktop.openSync()
  desktop.page.once('dialog', (d) => d.accept())
  await clickText(desktop, 'Turn off on this device')
  const confirm = desktop.page.getByText('Turn off', { exact: true }).last()
  await confirm.waitFor({ timeout: 5000 })
  await desktop.shot('turn-off-confirm')
  await desktop.press(confirm)
  const off = await desktop.waitFor(async () => (await desktop.view()) === 'off', 8000)
  check('turn off: the Sync screen is off; data stays', off && (await desktop.notes()).includes('offline on the phone'))
  const afterOff = desktop.relayCalls.length
  await phone.note('after the desktop turned off')
  await desktop.page.waitForTimeout(4000)
  check('turn off: no more requests from that device', desktop.relayCalls.length === afterOff, `${desktop.relayCalls.length - afterOff} calls`)
  check('turned off: sync bookkeeping removed, kept copies kept', !(await desktop.get('sync/config')) && !(await desktop.get('sync/state')))

  check('no page errors', phone.errors.length === 0 && desktop.errors.length === 0, [...phone.errors, ...desktop.errors].slice(0, 3).join(' | '))
} catch (e) {
  check('the check ran to the end', false, e.message.split('\n')[0])
} finally {
  if (cleanup) {
    const r = await fetch(`${origin}/v1/g/${cleanup.groupId}`, { method: 'DELETE', headers: { authorization: `Bearer ${cleanup.token}` } }).catch((e) => ({ status: e.message }))
    console.log(`test group deleted from the relay: ${r.status}`)
  }
  await browser.close()
  await relay.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
