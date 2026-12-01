// @vitest-environment jsdom
/**
 * Tracker tap regression tests (device test D5, Nov 2026).
 *
 * Bug: a one-tap ("Save on tap") tracker added its tag to the capture box, saved the
 * whole box, and cleared the box only after the write plus a 500 ms debounce. Every
 * tap in between saved all earlier taps again: N fast taps stored N logs holding
 * N(N+1)/2 tracker instances.
 *
 * Intended behaviour (from TrackerClass.getIncluded and onTrackerTap):
 * - one tap of a one-tap tracker = exactly one log;
 * - that log holds the tracker's tag once, plus its "Also include" text once;
 * - without the app's trackers (no include context), includes are plain text; with them
 *   (Also Include 2, last describe) a child's own include is added once and a cycle
 *   never repeats a tracker;
 * - text already in the capture box is saved with the first tap only;
 * - a tracker without one-tap only adds its tag to the capture box.
 *
 * Everything below is real (onTrackerTap, ActiveLogStore, saveLog, LedgerStore, NLog)
 * except the storage engine (in memory, can delay or fail) and the value modal.
 * The assertions read the stored books, not function calls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  })
})

const mem = vi.hoisted(() => ({
  files: new Map<string, string>(),
  putDelay: 0,
  failPut: new Set<string>(),
  modalResponse: null as any,
}))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

vi.mock('../../storage/storage', () => {
  const clone = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => clone(p),
    getStrict: async (p: string) => clone(p),
    put: async (p: string, c: any) => {
      const serialized = JSON.stringify(c)
      if (mem.putDelay) await sleep(mem.putDelay)
      if (mem.failPut.has(p)) throw new Error(`write failed: ${p}`)
      mem.files.set(p, serialized)
    },
    delete: async (p: string) => mem.files.delete(p),
    convertPath: (p: string) => p,
    local: { get: () => null, put: () => null, remove: () => null },
  }
  return { default: S }
})
vi.mock('../../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(), error: vi.fn(), confirm: vi.fn(async () => true), confetti: vi.fn() },
}))
vi.mock('../../../components/toast/ToastStore', () => ({ showToast: vi.fn() }))
vi.mock('../../usage/UsageStore', () => ({ UsageStore: { updateSync: vi.fn() }, updateLastUsed: vi.fn(async () => ({})) }))
vi.mock('../../usage/today/TodayStore', () => ({ loadToday: vi.fn() }))
vi.mock('../../ledger/ledger-add-location', () => ({
  logAppendLocationIfNeeded: async (l: any) => l,
  needsLocationAfterSave: () => false,
  markAwaitingLocation: () => {},
  whenLocated: () => new Promise(() => {}),
}))
// The value modal: answer as if the user pressed Save / Add with a value
vi.mock('../../../components/backdrop/BackdropStore2', () => ({
  openModal: (opts: any) => {
    const payload = opts.componentProps.payload
    setTimeout(() => payload.onComplete({ tracker: payload.tracker, ...mem.modalResponse }), 0)
  },
  closeModal: vi.fn(),
}))
vi.mock('./input-modal.svelte', () => ({ default: {} }))

import { get } from 'svelte/store'
import { onTrackerTap } from './TrackerInputStore'
import { ActiveLogStore } from '../../capture-log/CaptureLogStore'
import { LedgerStore } from '../../ledger/LedgerStore'
import { showToast } from '../../../components/toast/ToastStore'
import TrackerClass from '../../../modules/tracker/TrackerClass'
import { getBookIdFromDate } from '../../ledger/ledger-books-to-get'
import { PendingSaves } from './pending-saves'
import { setIncludeContextProvider } from '../../../modules/tracker/include-expand'

const bookPath = () => `data/books/${getBookIdFromDate(new Date())}`
const storedLogs = (): Array<any> => Object.entries(Object.fromEntries(mem.files)).filter(([k]) => k.startsWith('data/books/') && !k.endsWith('_last')).flatMap(([, v]) => JSON.parse(v as string))
/** Count a tag in a note: #coffee, #coffee(2) */
const count = (note: string, tag: string) => note.split(/\s+/).filter((t) => t.replace(/\(.*\)$/, '') === `#${tag}`).length
const total = (tag: string) => storedLogs().reduce((n, l) => n + count(l.note, tag), 0)
const tracker = (props: any) => new TrackerClass({ type: 'tick', one_tap: true, ...props })
const savedToasts = () => (showToast as any).mock.calls.filter(([t]: any) => `${t?.message}`.startsWith('Saved')).length

beforeEach(() => {
  mem.files.clear()
  mem.failPut.clear()
  mem.putDelay = 0
  mem.modalResponse = null
  LedgerStore.reset()
  LedgerStore.update((s) => ({ ...s, books: {} }))
  ActiveLogStore.set({ start: null, end: null })
  PendingSaves.set({})
  ;(showToast as any).mockClear()
})

describe('D5 one-tap trackers', () => {
  it('A. N taps, one after another, store exactly N logs with one instance each', async () => {
    const coffee = tracker({ tag: 'coffee' })
    for (let i = 0; i < 10; i++) await onTrackerTap(coffee, {})
    const logs = storedLogs()
    expect(logs).toHaveLength(10)
    expect(logs.every((l) => l.note === '#coffee')).toBe(true)
    expect(total('coffee')).toBe(10)
    expect(new Set(logs.map((l) => l._id)).size).toBe(10)
    expect(savedToasts()).toBe(10)
  })

  it('B. rapid taps while earlier writes are still running: none duplicated, none lost', async () => {
    mem.putDelay = 20
    const coffee = tracker({ tag: 'coffee' })
    await Promise.all(Array.from({ length: 25 }, () => onTrackerTap(coffee, {})))
    const logs = storedLogs()
    expect(logs).toHaveLength(25)
    expect(total('coffee')).toBe(25)
    expect(logs.every((l) => count(l.note, 'coffee') === 1)).toBe(true)
    expect(get(ActiveLogStore).note || '').toBe('')
  })

  it('B. text already in the capture box is saved once, with the first tap', async () => {
    mem.putDelay = 20
    ActiveLogStore.updateNote('feeling tired')
    const coffee = tracker({ tag: 'coffee' })
    await Promise.all(Array.from({ length: 5 }, () => onTrackerTap(coffee, {})))
    const logs = storedLogs()
    expect(logs).toHaveLength(5)
    expect(logs.filter((l) => l.note.includes('feeling tired'))).toHaveLength(1)
    expect(total('coffee')).toBe(5)
  })

  it('C. a tracker that includes others: one log per tap with the parent and each child once', async () => {
    mem.putDelay = 10
    const morning = tracker({ tag: 'morning', include: '#water #mood(3) @partner' })
    await Promise.all(Array.from({ length: 6 }, () => onTrackerTap(morning, {})))
    const logs = storedLogs()
    expect(logs).toHaveLength(6)
    for (const l of logs) {
      expect(count(l.note, 'morning')).toBe(1)
      expect(count(l.note, 'water')).toBe(1)
      expect(count(l.note, 'mood')).toBe(1)
      expect(l.note).toContain('#mood(3)')
    }
    expect(total('water')).toBe(6)
  })

  it('C. an included value placeholder is filled once per tap', async () => {
    const meds = new TrackerClass({ type: 'value', one_tap: true, tag: 'meds', include: '#dose({value})' })
    mem.modalResponse = { value: 2, action: 'add' }
    await onTrackerTap(meds, {})
    await onTrackerTap(meds, {})
    const logs = storedLogs()
    expect(logs.map((l) => l.note)).toEqual(['#meds(2) #dose(2)', '#meds(2) #dose(2)'])
  })

  it('D. nested and circular includes are not expanded again', async () => {
    mem.putDelay = 10
    const child = tracker({ tag: 'child', include: '#grandchild' })
    const parent = tracker({ tag: 'parent', include: '#child' })
    const a = tracker({ tag: 'a', include: '#b' })
    const b = tracker({ tag: 'b', include: '#a' })
    const known = { '#child': child.toTrackable(), '#parent': parent.toTrackable(), '#a': a.toTrackable(), '#b': b.toTrackable() } as any
    await Promise.all([...Array.from({ length: 10 }, () => onTrackerTap(parent, known)), ...Array.from({ length: 5 }, () => onTrackerTap(a, known))])
    const logs = storedLogs()
    expect(logs).toHaveLength(15)
    expect(total('parent')).toBe(10)
    expect(total('child')).toBe(10)
    expect(total('grandchild')).toBe(0)
    expect(total('a')).toBe(5)
    expect(total('b')).toBe(5)
    expect(logs.filter((l) => l.note.startsWith('#a')).every((l) => l.note === '#a #b')).toBe(true)
  })

  it('E. a tracker without one-tap only adds to the capture box (unchanged)', async () => {
    const coffee = new TrackerClass({ type: 'tick', tag: 'coffee' })
    await onTrackerTap(coffee, {})
    await onTrackerTap(coffee, {})
    expect(storedLogs()).toHaveLength(0)
    expect(get(ActiveLogStore).note.trim()).toBe('#coffee #coffee')
  })

  it('E. the value modal: Add puts it in the capture box, Save stores exactly one log', async () => {
    const water = new TrackerClass({ type: 'value', tag: 'water' })
    mem.modalResponse = { value: 3, action: 'add' }
    await onTrackerTap(water, {})
    expect(storedLogs()).toHaveLength(0)
    expect(get(ActiveLogStore).note.trim()).toBe('#water(3)')
    mem.modalResponse = { value: 4, action: 'save' }
    await onTrackerTap(water, {})
    expect(storedLogs().map((l) => l.note)).toEqual(['#water(3) #water(4)'])
    expect(get(ActiveLogStore).note || '').toBe('')
  })

  it('F. a failed write is not acknowledged and the tap is kept in the capture box', async () => {
    mem.failPut.add(bookPath())
    const coffee = tracker({ tag: 'coffee' })
    await onTrackerTap(coffee, {})
    expect(storedLogs()).toHaveLength(0)
    expect(savedToasts()).toBe(0)
    expect(get(ActiveLogStore).note.trim()).toBe('#coffee')
    // Storage works again: the next save stores the kept tap and the new one, nothing lost
    mem.failPut.clear()
    await onTrackerTap(coffee, {})
    expect(storedLogs().map((l) => l.note)).toEqual(['#coffee #coffee'])
    expect(savedToasts()).toBe(1)
  })

  it('F. a failure in the middle of rapid taps loses no tap and duplicates none', async () => {
    mem.putDelay = 10
    const coffee = tracker({ tag: 'coffee' })
    const first = Array.from({ length: 3 }, () => onTrackerTap(coffee, {}))
    await sleep(5)
    mem.failPut.add(bookPath())
    await Promise.all(first)
    mem.failPut.clear()
    // Every tap is either stored or back in the capture box, exactly once
    const inBox = count(get(ActiveLogStore).note || '', 'coffee')
    expect(total('coffee') + inBox).toBe(3)
  })
})

describe('immediate feedback on the tracker button (pending, then the real result)', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0))

  it('shows +1 before the write has finished, and a check mark only after the log is stored', async () => {
    mem.putDelay = 50
    const coffee = tracker({ tag: 'coffee' })
    const tap = onTrackerTap(coffee, {})
    await flush()
    // The write is still running: pending, and nothing claims it is saved
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 1, status: 'pending' })
    expect(storedLogs()).toHaveLength(0)
    expect(savedToasts()).toBe(0)
    await tap
    expect(storedLogs()).toHaveLength(1)
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 0, status: 'saved' })
  })

  it('counts every rapid tap while writes queue up, and settles once all are stored', async () => {
    mem.putDelay = 20
    const coffee = tracker({ tag: 'coffee' })
    const taps = Array.from({ length: 6 }, () => onTrackerTap(coffee, {}))
    await flush()
    expect(get(PendingSaves).coffee.pending).toBeGreaterThanOrEqual(5)
    expect(get(PendingSaves).coffee.status).toBe('pending')
    await Promise.all(taps)
    expect(storedLogs()).toHaveLength(6)
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 0, status: 'saved' })
  })

  it('a failed write shows ! (never a check mark), keeps the text and stores nothing', async () => {
    mem.failPut.add(bookPath())
    const coffee = tracker({ tag: 'coffee' })
    await onTrackerTap(coffee, {})
    expect(storedLogs()).toHaveLength(0)
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 0, status: 'failed' })
    expect(get(ActiveLogStore).note).toContain('#coffee')
    expect(savedToasts()).toBe(0)
  })

  it('one failure among rapid taps stays visible: the badge does not end on a check mark', async () => {
    mem.putDelay = 10
    const coffee = tracker({ tag: 'coffee' })
    const first = onTrackerTap(coffee, {})
    await flush()
    mem.failPut.add(bookPath())
    const second = onTrackerTap(coffee, {})
    await new Promise((r) => setTimeout(r, 5))
    await Promise.all([first, second])
    mem.failPut.clear()
    expect(get(PendingSaves).coffee.status).toBe('failed')
    // What was stored plus what is back in the capture box covers both taps exactly once
    expect(total('coffee') + count(get(ActiveLogStore).note || '', 'coffee')).toBe(2)
  })
})

describe('Also Include 2: what a tap stores (spec ALSO_INCLUDE §4)', () => {
  const contextOf = (trackers: Array<TrackerClass>, last: Record<string, number> = {}) => {
    const map = new Map(trackers.map((x) => [x.tag, x]))
    setIncludeContextProvider(() => ({ tracker: (k) => map.get(k), last: (k) => last[k], today: () => 0 }))
  }
  const protein = new TrackerClass({ type: 'value', tag: 'protein' })
  const calories = new TrackerClass({ type: 'value', tag: 'calories' })
  const egg = tracker({ tag: 'egg', include: '#protein({value}*6) #calories({value}*78)' })
  const toast = tracker({ tag: 'toast', include: '#protein({value}*3) #calories({value}*80)' })
  afterEach(() => setIncludeContextProvider(() => ({})))

  it('a by-weight food stores plain numbers, not the formula', async () => {
    const rice = new TrackerClass({ type: 'value', tag: 'rice', include: '#protein({value}*0.027) #calories({value}/100*130)' })
    contextOf([rice, protein, calories])
    mem.modalResponse = { value: 180, action: 'save' }
    await onTrackerTap(rice, { '#rice': rice.toTrackable() } as any)
    // Preview 19 stored "#rice(180) #protein(180*0.027) #calories(180/100*130)"
    expect(storedLogs().map((l) => l.note)).toEqual(['#rice(180) #protein(4.9) #calories(234)'])
  })

  it('rapid taps of a meal: each log holds the foods and each nutrient once, totals right', async () => {
    mem.putDelay = 10
    const breakfast = tracker({ tag: 'breakfast', include: '#egg(2) #toast(1)' })
    contextOf([breakfast, egg, toast, protein, calories])
    await Promise.all(Array.from({ length: 5 }, () => onTrackerTap(breakfast, { '#breakfast': breakfast.toTrackable() } as any)))
    const logs = storedLogs()
    expect(logs).toHaveLength(5)
    // Preview 19 stored "#breakfast #egg(2) #toast(1)"
    expect(logs.every((l) => l.note === '#breakfast #egg(2) #toast(1) #protein(15) #calories(236)')).toBe(true)
    expect(new Set(logs.map((l) => l._id)).size).toBe(5)
  })

  it("round 22: a meal of the owner's fixed foods stores every egg's nutrients", async () => {
    const fixedEgg = tracker({ tag: 'egg', include: '#protein(6) #calories(78)' })
    const breakfast = tracker({ tag: 'breakfast', include: '#egg(2) #toast(1)' })
    contextOf([breakfast, fixedEgg, toast, protein, calories])
    await onTrackerTap(breakfast, { '#breakfast': breakfast.toTrackable() } as any)
    await onTrackerTap(fixedEgg, { '#egg': fixedEgg.toTrackable() } as any)
    // Preview 20/21 stored "#breakfast #egg(2) #toast(1) #protein(9) #calories(158)"
    expect(storedLogs().map((l) => l.note)).toEqual(['#breakfast #egg(2) #toast(1) #protein(15) #calories(236)', '#egg #protein(6) #calories(78)'])
  })

  it("another tracker's last value; a missing one leaves only that tag out", async () => {
    const weight = new TrackerClass({ type: 'value', tag: 'weight' })
    const shake = tracker({ tag: 'shake', include: '#protein(30) #ppk({#protein.today}/{#weight.last})' })
    contextOf([shake, protein, weight, new TrackerClass({ type: 'value', tag: 'ppk' })], { weight: 80 })
    await onTrackerTap(shake, {} as any)
    contextOf([shake, protein, weight, new TrackerClass({ type: 'value', tag: 'ppk' })], {})
    await onTrackerTap(shake, {} as any)
    expect(storedLogs().map((l) => l.note)).toEqual(['#shake #protein(30) #ppk(0)', '#shake #protein(30)'])
  })

  it('with the trackers known, a cycle still stores each tracker once', async () => {
    const a = tracker({ tag: 'a', include: '#b' })
    const b = tracker({ tag: 'b', include: '#a' })
    contextOf([a, b])
    await onTrackerTap(a, {} as any)
    expect(storedLogs().map((l) => l.note)).toEqual(['#a #b'])
  })
})
