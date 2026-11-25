// @vitest-environment jsdom
/**
 * Timeline refresh after edits (device tests D2/D3, Nov 2026).
 *
 * Bug: after an edit the timeline re-queried only its newest 30-day window and merged
 * it into the list. A log moved out of that window (a new entry re-dated to 2025), or
 * edited inside an older window the user had scrolled to, kept its stale copy at the
 * old place until the app restarted.
 *
 * Contract tested here: after every save, edit or delete, the list shown equals what a
 * fresh load of the same loaded range shows (an app restart), and storage holds exactly
 * one copy of the log with its new time. Real LedgerStore, NLog and query; in-memory
 * storage; the hook payloads are the ones LedgerStore really emits.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})
const mem = vi.hoisted(() => ({ files: new Map<string, string>() }))

vi.mock('../storage/storage', () => {
  const clone = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => clone(p),
    getStrict: async (p: string) => clone(p),
    put: async (p: string, c: any) => void mem.files.set(p, JSON.stringify(c)),
    delete: async (p: string) => mem.files.delete(p),
    convertPath: (p: string) => p,
    local: { get: () => null, put: () => null, remove: () => null },
  }
  return { default: S }
})
vi.mock('../../store/interact', () => ({ Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(), error: vi.fn(), confirm: vi.fn(async () => true), confetti: vi.fn() } }))
vi.mock('../../components/toast/ToastStore', () => ({ showToast: vi.fn() }))
vi.mock('../usage/UsageStore', () => ({ UsageStore: { updateSync: vi.fn() }, updateLastUsed: vi.fn(async () => ({})) }))
vi.mock('../usage/today/TodayStore', () => ({ loadToday: vi.fn() }))
vi.mock('../ledger/ledger-add-location', () => ({
  logAppendLocationIfNeeded: async (l: any) => l,
  needsLocationAfterSave: () => false,
  markAwaitingLocation: () => {},
  whenLocated: () => new Promise(() => {}),
}))

import dayjs from 'dayjs'
import { LedgerStore, saveLog } from '../ledger/LedgerStore'
import NLog from '../nomie-log/nomie-log'
import { applyLogChanges, sortNewestFirst, type LoadedRange } from './timeline-utils'

const DAY = 24 * 60 * 60 * 1000
const now = dayjs().hour(12).minute(0).second(0).millisecond(0)
const at = (daysAgo: number, hour = 12) => now.subtract(daysAgo, 'day').hour(hour).toDate()

/** Every stored copy of a log id, across all books */
const storedCopies = (id: string) =>
  Array.from(mem.files.entries())
    .filter(([k]) => k.startsWith('data/books/') && !k.endsWith('_last'))
    .flatMap(([, v]) => JSON.parse(v))
    .filter((l: any) => l._id === id)

/** A timeline that has loaded `days` days back from today, as the loader does */
const openTimeline = async (days: number) => {
  const range: LoadedRange = { start: now.subtract(days, 'day').startOf('day').toDate(), end: now.endOf('day').toDate() }
  const logs = sortNewestFirst(await LedgerStore.query({ start: range.start, end: range.end }))
  return { range, logs }
}
/** What a restart shows for the same range */
const restartView = async (range: LoadedRange) => sortNewestFirst(await LedgerStore.query({ start: range.start, end: range.end })).map((l) => `${l._id}@${new Date(l.end).toISOString()}`)
const view = (logs: Array<NLog>) => logs.map((l) => `${l._id}@${new Date(l.end).toISOString()}`)

/** Capture the hook payloads LedgerStore emits, and apply them like timeline-loader */
const watch = (tl: { range: LoadedRange; logs: Array<NLog> }) => {
  const offs = [
    LedgerStore.hook('onLogUpdate', (log: NLog) => (tl.logs = applyLogChanges(tl.logs, { upsert: [log] }, tl.range))),
    LedgerStore.hook('onLogSaved', (log: NLog) => (tl.logs = applyLogChanges(tl.logs, { upsert: [log] }, tl.range))),
    LedgerStore.hook('onLogIdsDeleted', (ids: Array<string>) => (tl.logs = applyLogChanges(tl.logs, { remove: ids }, tl.range))),
  ]
  return () => offs.forEach((off) => off())
}

let unwatch = () => {}
beforeEach(async () => {
  unwatch()
  mem.files.clear()
  LedgerStore.reset()
  LedgerStore.update((s) => ({ ...s, books: {} }))
  // 120 days of history, two logs a day, plus a few in 2025
  const seeds: Array<NLog> = []
  for (let d = 0; d < 120; d++) {
    seeds.push(new NLog({ _id: `d${d}a`, note: `day ${d} morning`, end: at(d, 9) }))
    seeds.push(new NLog({ _id: `d${d}b`, note: `day ${d} evening`, end: at(d, 20) }))
  }
  for (const m of [2, 5, 8]) seeds.push(new NLog({ _id: `y2025-${m}`, note: `2025 month ${m}`, end: new Date(2025, m, 14, 10) }))
  for (const log of seeds) await LedgerStore._saveLog(log, { silent: true })
})

const edit = async (id: string, newEnd: Date, note?: string) => {
  const original = storedCopies(id)[0]
  const working = new NLog({ ...original, end: newEnd, note: note ?? original.note })
  await LedgerStore.updateLog(working, new Date(original.end))
  return working
}

const expectOneStoredCopy = (id: string, end: Date) => {
  const copies = storedCopies(id)
  expect(copies).toHaveLength(1)
  expect(new Date(copies[0].end).getTime()).toBe(end.getTime())
}

describe('timeline after an edit shows what a restart shows', () => {
  const cases: Array<[string, string, () => Date, number]> = [
    ['the hour within the same day', 'd0a', () => at(0, 6), 30],
    ['the date within the same storage period (book)', 'd3a', () => at(4, 9), 30],
    ['to another day', 'd2b', () => at(15, 20), 30],
    ['to another month', 'd5a', () => at(50, 9), 90],
    ['to another year (2025, the D3 case)', 'd0b', () => new Date(2025, 3, 2, 8), 30],
    ['into a period that is not loaded yet', 'd1a', () => at(100, 9), 30],
    ['in an older window the user scrolled to', 'd80a', () => at(80, 15), 90],
    ['from an older window to today', 'd85b', () => at(0, 7), 90],
    ['into the future', 'd1b', () => now.add(3, 'day').toDate(), 30],
  ]
  for (const [name, id, target, days] of cases) {
    it(`moves a log ${name}`, async () => {
      const tl = await openTimeline(days)
      unwatch = watch(tl)
      const newEnd = target()
      await edit(id, newEnd)
      expectOneStoredCopy(id, newEnd)
      expect(view(tl.logs)).toEqual(await restartView(tl.range))
      // no stale copy anywhere, and the log is listed only if it is inside the loaded range
      const shown = tl.logs.filter((l) => l._id === id)
      const inside = newEnd.getTime() >= tl.range.start.getTime() && newEnd.getTime() <= tl.range.end.getTime()
      expect(shown).toHaveLength(inside ? 1 : 0)
      if (inside) expect(new Date(shown[0].end).getTime()).toBe(newEnd.getTime())
    })
  }

  it('creating a backdated entry, inside and outside the loaded range', async () => {
    const tl = await openTimeline(60)
    unwatch = watch(tl)
    const inside = await saveLog(new NLog({ note: 'backdated inside', end: at(40, 10) }))
    const outside = await saveLog(new NLog({ note: 'backdated 2025', end: new Date(2025, 1, 3, 10) }))
    expect(view(tl.logs)).toEqual(await restartView(tl.range))
    expect(tl.logs.some((l) => l._id === inside.log._id)).toBe(true)
    expect(tl.logs.some((l) => l._id === outside.log._id)).toBe(false)
    expectOneStoredCopy(outside.log._id, new Date(2025, 1, 3, 10))
  })

  it('a new entry re-dated to 2025 then shows at its place once that period is loaded', async () => {
    const tl = await openTimeline(30)
    unwatch = watch(tl)
    const saved = await saveLog(new NLog({ note: 'new entry' }))
    expect(tl.logs.some((l) => l._id === saved.log._id)).toBe(true)
    expect(view(tl.logs)).toEqual(await restartView(tl.range))
    const newEnd = new Date(2025, 0, 1, 9)
    await edit(saved.log._id, newEnd)
    expect(tl.logs.some((l) => l._id === saved.log._id)).toBe(false)
    expectOneStoredCopy(saved.log._id, newEnd)
    // Scrolling down to 2025 loads it at the right place (the oldest entry)
    const full = sortNewestFirst(await LedgerStore.query({ start: new Date(2024, 11, 1), end: now.endOf('day').toDate() }))
    expect(full[full.length - 1]._id).toBe(saved.log._id)
  })

  it('a note edit shows at once, and later changes to the editor copy do not leak in', async () => {
    const tl = await openTimeline(30)
    unwatch = watch(tl)
    const working = await edit('d2a', at(2, 9), 'changed note')
    working.note = 'typed after saving, not saved'
    expect(tl.logs.find((l) => l._id === 'd2a').note).toBe('changed note')
    expect(view(tl.logs)).toEqual(await restartView(tl.range))
  })

  it('deleting removes the log from the list and storage', async () => {
    const tl = await openTimeline(90)
    unwatch = watch(tl)
    await LedgerStore.deleteLogs([new NLog(storedCopies('d70a')[0]), new NLog(storedCopies('d0a')[0])])
    expect(storedCopies('d70a')).toHaveLength(0)
    expect(tl.logs.some((l) => l._id === 'd70a' || l._id === 'd0a')).toBe(false)
    expect(view(tl.logs)).toEqual(await restartView(tl.range))
  })

  it('several edits in a row stay consistent with storage', async () => {
    const tl = await openTimeline(90)
    unwatch = watch(tl)
    await edit('d10a', at(60, 8))
    await edit('d10a', at(20, 8))
    await edit('d10a', new Date(2025, 5, 1))
    await edit('d10a', at(1, 23))
    expectOneStoredCopy('d10a', at(1, 23))
    expect(view(tl.logs)).toEqual(await restartView(tl.range))
    expect(tl.logs.length).toBe((await restartView(tl.range)).length)
  })

  it('reproduces the old behaviour: re-query the newest window and merge', async () => {
    // Documents the bug: the old merge kept the stale copy of a log moved to 2025
    const tl = await openTimeline(30)
    const before = tl.logs
    await edit('d0b', new Date(2025, 3, 2, 8))
    const window = await LedgerStore.query({ start: now.subtract(30, 'day').toDate(), end: now.toDate() })
    const ids = new Set(window.map((l) => l._id))
    const oldMerge = [...window, ...before.filter((l) => !ids.has(l._id))]
    expect(oldMerge.some((l) => l._id === 'd0b')).toBe(true) // the stale copy the user saw
    expect(DAY).toBeGreaterThan(0)
  })
})
