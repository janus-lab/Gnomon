/**
 * Round 18 (docs/specs/SYNC.md §24): the tabs and the other files that start syncing in this
 * round, and how a group that already exists takes them up: from the group's first device,
 * never from whichever device updates first. `level: 1` opens a device as Preview 17 knew
 * sync (the round-15 files only); reopening it without the option is the update.
 */
import { describe, expect, it } from 'vitest'
import { MemoryRelay } from './memory-relay'
import { MemoryDevice } from './testing/memory-device'

const tabs = (...boards: Array<[string, string, Array<string>]>) => boards.map(([id, label, elements]) => ({ id, label, elements }))
const PHONE_TABS = tabs(['daily', 'Daily', ['#water', '#teeth']], ['food', 'Food', ['#apple']], ['main', 'Main', ['#water']])
const TABLET_TABS = tabs(['main', 'Main', ['#water', '#teeth', '#apple', '#mood']], ['old', 'Template tab', ['#mood']])

/** Reopen a device on the same storage with this round's engine (the update) */
const update = async (d: MemoryDevice) => {
  await d.sync.idle()
  delete (d.opts as any).level
  // Preview 17 stored none of the new fields
  const st = JSON.parse(d.metaStore.get('sync/state') as string)
  delete st.level
  delete st.groupLevel
  delete st.firstDev
  d.metaStore.set('sync/state', JSON.stringify(st))
  await d.restart()
}

/** A group made before this round: phone created it, tablet joined, both on level 1 */
const oldGroup = async () => {
  const relay = new MemoryRelay()
  const phone = await MemoryDevice.start('phone', relay, { level: 1 } as any)
  const tablet = await MemoryDevice.start('tablet', relay, { level: 1 } as any)
  phone.write('trackers.json', { water: { tag: 'water' } })
  await phone.sync.create()
  await phone.syncNow()
  await tablet.sync.join()
  await tablet.syncNow()
  // Each device had its own tabs all along (they never synced)
  phone.write('boards.json', PHONE_TABS)
  tablet.write('boards.json', TABLET_TABS)
  await phone.syncNow()
  await tablet.syncNow()
  return { relay, phone, tablet }
}

describe('round 18: new files', () => {
  it('tabs sync: names, their trackers in order, and the order of the tabs', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    const b = await MemoryDevice.start('tablet', relay)
    await a.sync.create()
    await b.sync.join()
    a.write('boards.json', PHONE_TABS)
    await a.syncNow()
    await b.syncNow()
    expect(b.read('boards.json')).toEqual(PHONE_TABS)
    // Reordered tabs and a tracker moved between tabs, on the tablet
    const next = [
      { id: 'food', label: 'Food', elements: ['#apple', '#teeth'] },
      { id: 'daily', label: 'Daily', elements: ['#water'] },
      { id: 'main', label: 'Main', elements: ['#water'] },
    ]
    b.write('boards.json', next)
    await b.syncNow()
    await a.syncNow()
    expect(a.read('boards.json')).toEqual(next)
  })

  it('chart settings, writing prompts and plugin settings sync', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    const b = await MemoryDevice.start('tablet', relay)
    await a.sync.create()
    await b.sync.join()
    a.write('chart-options.json', { '#water': { type: 'line', stats: 'sma-7' } })
    a.write('writing-prompts.json', [{ id: 'p1', text: 'What went well?', time: 'evening' }])
    a.write('plugins/weather/prefs.json', { units: 'metric' })
    await a.syncNow()
    await b.syncNow()
    expect(b.read('chart-options.json')).toEqual({ '#water': { type: 'line', stats: 'sma-7' } })
    expect(b.read('writing-prompts.json')).toEqual([{ id: 'p1', text: 'What went well?', time: 'evening' }])
    expect(b.read('plugins/weather/prefs.json')).toEqual({ units: 'metric' })
  })

  it("plugins' own data files and preferences-like files still stay on the device", async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    const b = await MemoryDevice.start('tablet', relay)
    await a.sync.create()
    await b.sync.join()
    a.write('plugins/weather/cache.json', { t: 1 })
    a.write('awards.json', { x: 1 })
    a.write('trackable-usage.json', { '#water': 3 })
    await a.syncNow()
    await b.syncNow()
    expect(b.read('plugins/weather/cache.json')).toBeNull()
    expect(b.read('awards.json')).toBeNull()
    expect(b.read('trackable-usage.json')).toBeNull()
  })
})

describe('round 18: an existing group takes up the new files from its first device', () => {
  it('the tablet updating first never sends its tabs; the phone updating seeds them; the tablet takes them, its own kept', async () => {
    const { phone, tablet } = await oldGroup()
    await update(tablet)
    await tablet.syncNow()
    tablet.write('boards.json', [...TABLET_TABS, { id: 'late', label: 'Made while waiting', elements: [] }])
    await tablet.syncNow()
    expect(tablet.sync.waitingFor()).toMatchObject({ name: expect.any(String) })
    await update(phone)
    await phone.syncNow()
    await tablet.syncNow()
    await phone.syncNow()
    // Exactly the phone's tabs, on both
    expect(phone.read('boards.json')).toEqual(PHONE_TABS)
    expect(tablet.read('boards.json')).toEqual(PHONE_TABS)
    expect(tablet.sync.waitingFor()).toBeNull()
    expect(phone.sync.waitingFor()).toBeNull()
    // The tablet's own tabs are in its Kept copies, and never reached the phone
    const keptHere = (await tablet.sync.readKept()).filter((k) => k.path === 'boards.json').map((k) => k.key).sort()
    expect(keptHere).toEqual(['late', 'main', 'old'])
    expect((await phone.sync.readKept()).filter((k) => k.path === 'boards.json')).toEqual([])
    // After that, tabs sync both ways as usual
    tablet.write('boards.json', [{ id: 'daily', label: 'Daily (tablet)', elements: ['#water'] }, ...PHONE_TABS.slice(1)])
    await tablet.syncNow()
    await phone.syncNow()
    expect(phone.read('boards.json')[0]).toEqual({ id: 'daily', label: 'Daily (tablet)', elements: ['#water'] })
  })

  it('the phone updating first seeds right away; the tablet takes the tabs when it updates', async () => {
    const { phone, tablet } = await oldGroup()
    await update(phone)
    await phone.syncNow()
    expect(phone.sync.waitingFor()).toBeNull()
    await update(tablet)
    await tablet.syncNow()
    await phone.syncNow()
    expect(tablet.read('boards.json')).toEqual(PHONE_TABS)
    expect(phone.read('boards.json')).toEqual(PHONE_TABS)
  })

  it('a device whose first device is gone can seed from itself (the owner confirms on screen)', async () => {
    const { phone, tablet } = await oldGroup()
    await update(tablet)
    await tablet.syncNow()
    expect(tablet.sync.waitingFor()).not.toBeNull()
    await tablet.sync.seedFromHere()
    await tablet.syncNow()
    expect(tablet.sync.waitingFor()).toBeNull()
    // The phone, updated later, takes the tablet's tabs (its own are kept)
    await update(phone)
    await phone.syncNow()
    expect(phone.read('boards.json')).toEqual(TABLET_TABS)
    expect((await phone.sync.readKept()).filter((k) => k.path === 'boards.json').length).toBe(3)
  })

  it('a new group starts with every file; a device joining later sends its tab changes at once', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    a.write('boards.json', PHONE_TABS)
    await a.sync.create()
    await a.syncNow()
    const b = await MemoryDevice.start('tablet', relay)
    await b.sync.join()
    await b.syncNow()
    expect(b.sync.waitingFor()).toBeNull()
    expect(b.read('boards.json')).toEqual(PHONE_TABS)
    b.write('boards.json', [...PHONE_TABS, { id: 'new', label: 'New', elements: [] }])
    await b.syncNow()
    await a.syncNow()
    expect(a.read('boards.json').map((t: any) => t.id)).toEqual(['daily', 'food', 'main', 'new'])
  })

  it('while waiting, a tracker change still syncs both ways (only the new files wait)', async () => {
    const { phone, tablet } = await oldGroup()
    await update(tablet)
    tablet.write('trackers.json', { water: { tag: 'water' }, tea: { tag: 'tea' } })
    await tablet.syncNow()
    await phone.syncNow()
    expect(Object.keys(phone.read('trackers.json')).sort()).toEqual(['tea', 'water'])
  })

  it('the first device is found once and remembered (no extra relay request on every sync)', async () => {
    const { phone, tablet } = await oldGroup()
    await update(tablet)
    let pulls = 0
    const pull = tablet.relay.pull.bind(tablet.relay)
    tablet.relay.pull = (a: number, l: number) => {
      pulls++
      return pull(a, l)
    }
    await tablet.syncNow()
    const first = pulls
    await tablet.syncNow()
    await tablet.syncNow()
    expect(pulls - first).toBe(2) // one pull per sync, nothing more
    expect(phone).toBeTruthy()
  })
})
