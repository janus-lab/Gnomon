/**
 * Sync across an app update (round 21), end to end in desktop Chromium:
 *   node scripts/update-check.mjs <oldDist> <newDist> [--via <dist>]
 *
 * The owner's case after Preview 20: two devices sync on the old version; one is updated and
 * saves an entry in the new batch format; the other, still old, stops ("update Nomie"); then it
 * is updated too (same origin, its storage kept). Passes when, after its update, it applies
 * what it stopped at, says "Up to date", and what it sends reaches the first device.
 *
 * One local relay (relay/node/server.mjs) serves the app from a folder whose contents are
 * swapped from <oldDist> to <newDist> to "update" (a reload then loads the new version). Every
 * check reads what was stored (window.NStorage). Exit 1 on any failure.
 * --via: the tablet is first updated to that version (and restarted) before <newDist>, as the
 * owner's devices went 19 -> 20 (stuck) -> 21.
 * Example: node scripts/update-check.mjs /tmp/d19 dist --via /tmp/d20
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { startRelay } from '../relay/node/server.mjs'

const viaArg = process.argv.indexOf('--via')
const via = viaArg > -1 ? path.resolve(process.argv[viaArg + 1]) : null
const [oldDist, newDist] = process.argv.slice(2).filter((a, i, all) => a !== '--via' && all[i - 1] !== '--via').map((p) => path.resolve(p))
if (!oldDist || !newDist) throw new Error('usage: update-check.mjs <oldDist> <newDist>')
const web = fs.mkdtempSync(path.join(os.tmpdir(), 'nomie-update-web-'))
const serve = (dir) => {
  for (const f of fs.readdirSync(web)) fs.rmSync(path.join(web, f), { recursive: true, force: true })
  fs.cpSync(dir, web, { recursive: true })
}
serve(oldDist)
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomie-update-relay-'))
const relay = await startRelay({ data: dataDir, port: 0, host: '127.0.0.1', web, quiet: true })
const origin = relay.url
const prefs = { storageType: 'local', onboarded: true, alwaysLocate: false, theme: 'light', startPage: 'track', language: 'en-us', hideBackupMessage: true, backupDays: -1, backupNoticeDiscarded: true, weekStarts: 'monday', use24hour: true }
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` (${detail})` : ''}`)
}
const browser = await chromium.launch()

const device = async (label) => {
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, timezoneId: 'Europe/Athens', viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true })
  await context.addInitScript((p) => {
    if (!localStorage.getItem('data/localDB/preferences')) localStorage.setItem('data/localDB/preferences', JSON.stringify({ state: p }))
    const w = window
    w.__vis = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w.__vis })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => w.__vis === 'hidden' })
  }, prefs)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const d = {
    label,
    page,
    errors,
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
    async note(text) {
      await d.open()
      await page.locator('#textarea-capture-note').fill(text)
      await page.waitForTimeout(300)
      await page.locator('#note-capture button', { hasText: /^\s*Save\s*$/ }).first().tap()
      await page.waitForTimeout(800)
    },
    async notes() {
      return page.evaluate(async () => {
        const out = []
        for (const p of (await window.NStorage.list()).filter((p) => p.includes('/books/') && !p.endsWith('_last') && !p.startsWith('sync/'))) out.push(...((await window.NStorage.get(p)) || []))
        return out.map((l) => l.note)
      })
    },
    async openSync() {
      await page.goto(`${origin}/settings`)
      await page.waitForSelector('#settings-sync', { timeout: 30000 })
      await page.waitForTimeout(1200)
      for (let i = 0; i < 3; i++) {
        await page.locator('#settings-sync').tap()
        try {
          await page.waitForSelector('[data-sync-view]:not([data-sync-view="loading"])', { timeout: 6000 })
          return
        } catch (e) {
          if (i === 2) throw e
        }
      }
    },
    async syncText() {
      return page.locator('[data-sync-view]').innerText().catch(() => '')
    },
    /** Hidden then shown again: the app syncs when shown */
    async nudge() {
      for (const on of [false, true]) {
        await page.evaluate((on) => {
          window.__vis = on ? 'visible' : 'hidden'
          document.dispatchEvent(new Event('visibilitychange'))
        }, on)
        await page.waitForTimeout(400)
      }
    },
    async waitFor(fn, ms = 15000) {
      const until = Date.now() + ms
      while (Date.now() < until) {
        if (await fn()) return true
        await page.waitForTimeout(300)
      }
      return false
    },
  }
  return d
}
const text = (d, t) => d.page.locator('[data-sync-view]').getByText(t, { exact: true }).first()

try {
  const phone = await device('phone')
  const tablet = await device('tablet')

  // ---- Both on the old version, in one sync group
  await phone.note('on the phone, old version')
  await phone.openSync()
  await text(phone, 'Set up on this device').tap()
  await phone.page.locator('input[placeholder^="https://nomie-sync"]').fill(origin)
  await phone.page.locator('[data-sync-view] button', { hasText: 'Set up sync' }).tap()
  await phone.waitFor(async () => /Up to date/.test(await phone.syncText()), 30000)
  await text(phone, 'Add a device').tap()
  await phone.page.waitForSelector('[data-sync-code]', { timeout: 10000 })
  const code = (await phone.page.locator('[data-sync-code]').innerText()).trim()
  await tablet.open()
  await tablet.openSync()
  await text(tablet, 'Join with a code').tap()
  await tablet.page.locator('input[placeholder^="https://nomie-sync"]').fill(origin)
  await tablet.page.locator('input[placeholder^="ABCDE"]').fill(code.toLowerCase())
  await tablet.page.locator('[data-sync-view] button', { hasText: /^\s*Join\s*$/ }).tap()
  await tablet.waitFor(async () => ['replace', 'on'].includes(await tablet.page.locator('[data-sync-view]').getAttribute('data-sync-view')), 20000)
  if ((await tablet.page.locator('[data-sync-view]').getAttribute('data-sync-view')) === 'replace')
    await tablet.page.locator('[data-sync-view] button', { hasText: 'Back up and replace' }).tap()
  const joined = await tablet.waitFor(async () => (await tablet.notes()).includes('on the phone, old version'), 30000)
  check('old version: the tablet joins and has the phone\'s entry', joined, tablet.errors.join(' | '))

  // ---- The phone is updated and saves an entry (new batch format)
  serve(newDist)
  await phone.note('on the phone, new version')
  await phone.openSync()
  const phoneSent = await phone.waitFor(async () => /Up to date/.test(await phone.syncText()), 30000)
  check('the updated phone sends its entry ("Up to date")', phoneSent, await phone.syncText())

  // ---- The tablet, still on the old version (its page loaded before the update), stops
  await tablet.nudge()
  const stopped = await tablet.waitFor(async () => /newer (Nomie|Gnomon)/.test(await tablet.syncText()), 30000)
  check('the old tablet stops: "Another device uses a newer Nomie"', stopped, await tablet.syncText())
  check('the old tablet did not apply the new entry', !(await tablet.notes()).includes('on the phone, new version'))

  if (via) {
    serve(via)
    await tablet.open()
    await tablet.openSync()
    await tablet.nudge()
    await tablet.page.waitForTimeout(3000)
    console.log(`     (--via: after updating to it, the tablet says: ${(await tablet.syncText()).replace(/\s+/g, ' ').slice(0, 70)})`)
    serve(newDist)
  }

  // ---- The tablet is updated (reload: same storage, new app files)
  await tablet.open()
  await tablet.openSync()
  await tablet.nudge()
  const resumed = await tablet.waitFor(async () => /Up to date/.test(await tablet.syncText()) && !/newer (Nomie|Gnomon)/.test(await tablet.syncText()), 30000)
  check('after updating, the tablet says "Up to date" (no "update Nomie")', resumed, (await tablet.syncText()).replace(/\s+/g, ' ').slice(0, 160))
  const got = await tablet.waitFor(async () => (await tablet.notes()).includes('on the phone, new version'), 15000)
  check('after updating, the tablet has the entry it stopped at', got)
  await tablet.note('on the tablet, new version')
  await phone.open()
  await phone.openSync()
  await phone.nudge()
  const back = await phone.waitFor(async () => (await phone.notes()).includes('on the tablet, new version'), 30000)
  check("the tablet's new entry reaches the phone", back)
  const all = await phone.notes()
  check('the phone keeps every entry once', ['on the phone, old version', 'on the phone, new version', 'on the tablet, new version'].every((n) => all.filter((x) => x === n).length === 1), JSON.stringify(all))
  check('no page errors', !phone.errors.length && !tablet.errors.length, [...phone.errors, ...tablet.errors].join(' | '))
} catch (e) {
  check('ran to the end', false, e.message)
} finally {
  await browser.close()
  await relay.close()
  fs.rmSync(web, { recursive: true, force: true })
  fs.rmSync(dataDir, { recursive: true, force: true })
}
const failed = results.filter((r) => !r.ok).length
console.log(failed ? `${failed} of ${results.length} checks FAILED` : `${results.length}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
