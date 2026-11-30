// @vitest-environment jsdom
/**
 * Round 15: sync with the real stores. The phone is the app (LedgerStore, TrackerStore, GoalStore,
 * PlanStore, ExerciseStore on in-memory storage that calls the sync hooks like the Storage
 * facade); the tablet is a simulated device. Every check reads what was stored.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})

const mem = vi.hoisted(() => ({ files: new Map<string, string>(), failPut: new Set<string>() }))

vi.mock('../storage/storage', async () => {
  const hooks = await import('./sync-hooks')
  const read = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => read(p),
    getStrict: async (p: string) => read(p),
    // as the real facade: sync is told before and after
    put: async (p: string, c: any) => {
      hooks.syncWillWrite(p)
      try {
        if (mem.failPut.has(p)) throw new Error(`write failed: ${p}`)
        mem.files.set(p, JSON.stringify(c))
      } finally {
        hooks.syncDidWrite(p)
      }
    },
    delete: async (p: string) => {
      hooks.syncWillWrite(p)
      mem.files.delete(p)
      hooks.syncDidWrite(p)
    },
    convertPath: (p: string) => p,
    local: { get: () => null, put: () => null, remove: () => null },
  }
  return { default: S }
})
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
vi.mock('../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(), error: vi.fn(), confirm: vi.fn(async () => true), confetti: vi.fn() },
}))
vi.mock('../../components/toast/ToastStore', () => ({ showToast: vi.fn() }))
vi.mock('../usage/UsageStore', () => ({ UsageStore: { updateSync: vi.fn() }, updateLastUsed: vi.fn(async () => ({})), updateAllLastUsed: vi.fn(async () => ({})) }))
vi.mock('../usage/today/TodayStore', () => ({ loadToday: vi.fn(async () => undefined) }))
vi.mock('../trackable/TrackableStore', () => ({ MasterTrackables: {}, InitTrackableStore: vi.fn(async () => ({})) }))
vi.mock('../board/UniboardStore', () => ({ initUniboardStore: vi.fn(async () => undefined), applyRemoteBoards: vi.fn(), markTrackablesSeen: vi.fn(), forgetSeenTrackables: vi.fn() }))
vi.mock('../ledger/ledger-add-location', () => ({
  logAppendLocationIfNeeded: async (l: any) => l,
  needsLocationAfterSave: () => false,
  markAwaitingLocation: () => {},
  whenLocated: () => new Promise(() => {}),
}))

import { get } from 'svelte/store'
import NLog from '../nomie-log/nomie-log'
import { LedgerStore, saveLog } from '../ledger/LedgerStore'
import { getBookIdFromDate } from '../ledger/ledger-books-to-get'
import { TrackerStore } from '../tracker/TrackerStore'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { GoalStore } from '../goals/GoalStore'
import { PlanStore, resetPlanStore } from '../plan/PlanStore'
import { ExerciseStore, resetExerciseStore } from '../exercise/ExerciseStore'
import { updateLastUsed, updateAllLastUsed } from '../usage/UsageStore'
import { loadToday } from '../usage/today/TodayStore'
import { InitTrackableStore } from '../trackable/TrackableStore'
import { MemoryRelay } from './memory-relay'
import { startPlanTasks } from '../plan/plan-task-store'
import { MemoryDevice } from './testing/memory-device'
import { createAppSyncIO, startSync, stopSync } from './sync-app'
import { syncHooksActive } from './sync-hooks'

const todayBook = () => getBookIdFromDate(new Date())
const bookPath = (id: string) => `data/books/${id}`
const stored = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)

const setup = async () => {
  const relay = new MemoryRelay()
  const phone = await startSync(relay, {}, createAppSyncIO())
  await phone.create()
  await phone.syncNow()
  const tablet = await MemoryDevice.start('tablet', relay)
  await tablet.sync.join()
  await tablet.syncNow()
  return { relay, phone, tablet }
}

describe('sync with the real stores', () => {
  beforeEach(async () => {
    stopSync()
    mem.files.clear()
    mem.failPut.clear()
    localStorage.clear()
    resetPlanStore()
    resetExerciseStore()
    // reset() keeps the books map it changed in place, so empty it explicitly
    ;(LedgerStore as any).update((s: any) => ({ ...s, books: {}, today: {} }))
    await TrackerStore.init()
    await GoalStore.init()
    vi.mocked(updateLastUsed).mockClear()
    vi.mocked(updateAllLastUsed).mockClear()
    vi.mocked(loadToday).mockClear()
    vi.mocked(InitTrackableStore).mockClear()
  })

  it('R6 (guard): starting sync again while the old engine is busy: no batch id used twice, nothing lost, also after a restart', async () => {
    const { relay, phone, tablet } = await setup()
    const end = Date.now()
    // The running engine is busy (a long fetch, say) when a save comes in: its check waits in the
    // queue. Then sync starts again (Start over, a restart of the runner)
    let release: () => void = () => undefined
    ;(phone as any).run(() => new Promise<void>((r) => (release = r)))
    await saveLog(new NLog({ _id: 'r6a00001', note: 'first, checked by the old engine', end, start: end - 1000 }))
    setTimeout(() => release(), 30)
    const again = await startSync(relay, {}, createAppSyncIO())
    await saveLog(new NLog({ _id: 'r6b00002', note: 'second, by the new engine', end: end + 1, start: end }))
    await again.idle()
    await new Promise((r) => setTimeout(r, 60)) // the old engine's queue has run by now
    await again.syncNow()
    // Nomie starts again later: a new change must get a batch number never used before
    const later = await startSync(relay, {}, createAppSyncIO())
    await later.idle()
    await saveLog(new NLog({ _id: 'r6c00003', note: 'third, after a restart', end: end + 2, start: end + 1 }))
    await later.idle()
    await later.syncNow()
    const batchIds = relay.batches.map((x) => x.id)
    expect(new Set(batchIds).size).toBe(batchIds.length)
    await tablet.syncNow()
    const notes = tablet.book(todayBook()).map((l: any) => l.note)
    expect(notes).toContain('first, checked by the old engine')
    expect(notes).toContain('second, by the new engine')
    expect(notes).toContain('third, after a restart')
  })

  it('A1: a note moved to another day on the tablet does not reopen the task it finished on the phone', async () => {
    const stopTasks = startPlanTasks()
    const relay = new MemoryRelay()
    const phone = await startSync(relay, {}, createAppSyncIO())
    await phone.create()
    const tablet = await MemoryDevice.start('tablet', relay)
    await tablet.sync.join()
    const end = 1764300000000
    tablet.addLog('2026-11-2', { _id: 'note0001', note: 'Called mum', end, start: end })
    tablet.write('plan.json', { schema: 1, activities: {}, tasks: { t1: { id: 't1', text: 'Call mum', on: '2026-11-25', created: 1, updated: 1, result: { kind: 'done', at: end, logId: 'note0001' } } } })
    await tablet.syncNow()
    await phone.syncNow()
    expect(stored('plan.json').tasks.t1.result.logId).toBe('note0001')
    tablet.moveLog('2026-11-2', '2026-12-0', 'note0001', (l: any) => ({ ...l, end: 1764600000000, start: 1764600000000 }))
    await tablet.syncNow()
    await phone.syncNow()
    await new Promise((r) => setTimeout(r, 20))
    await phone.idle()
    expect(stored(bookPath('2026-12-0')).map((l: any) => l._id)).toEqual(['note0001'])
    await phone.syncNow()
    await tablet.syncNow()
    expect(stored('plan.json').tasks.t1.result?.logId).toBe('note0001')
    expect(tablet.read('plan.json').tasks.t1.result?.logId).toBe('note0001')
    if (typeof stopTasks === 'function') stopTasks()
  })

  it('A1b: a note really deleted on the tablet still reopens its task on the phone', async () => {
    const stopTasks = startPlanTasks()
    const relay = new MemoryRelay()
    const phone = await startSync(relay, {}, createAppSyncIO())
    await phone.create()
    const tablet = await MemoryDevice.start('tablet', relay)
    await tablet.sync.join()
    const end = 1764300000000
    tablet.addLog('2026-11-2', { _id: 'note0002', note: 'Called dad', end, start: end })
    tablet.write('plan.json', { schema: 1, activities: {}, tasks: { t2: { id: 't2', text: 'Call dad', on: '2026-11-25', created: 1, updated: 1, result: { kind: 'done', at: end, logId: 'note0002' } } } })
    await tablet.syncNow()
    await phone.syncNow()
    tablet.deleteLog('2026-11-2', 'note0002')
    await tablet.syncNow()
    await phone.syncNow()
    await new Promise((r) => setTimeout(r, 20))
    await phone.idle()
    expect(stored('plan.json').tasks.t2.result).toBeFalsy()
    if (typeof stopTasks === 'function') stopTasks()
  })

  it('is off until started: writes are not watched', async () => {
    expect(syncHooksActive()).toBe(false)
    await TrackerStore.upsert(new TrackerClass({ tag: 'water', label: 'Water' }))
    expect([...mem.files.keys()].filter((k) => k.startsWith('sync/'))).toEqual([])
    expect(localStorage.getItem('nomie-sync-dirty')).toBeNull()
  })

  it("the tablet's entry, tracker, goal, task and routine reach the phone's stores and storage", async () => {
    const { phone, tablet } = await setup()
    const end = Date.now()
    tablet.addLog(todayBook(), { _id: 'tab00001', note: '#coffee from the tablet', end, start: end - 1000 })
    tablet.write('trackers.json', { ...(tablet.read('trackers.json') || {}), coffee: { tag: 'coffee', label: 'Coffee', type: 'tick' } })
    tablet.write('goals.json', [{ id: 'g1', tag: 'coffee', target: 3 }])
    tablet.write('plan.json', { schema: 1, activities: {}, tasks: { t1: { id: 't1', text: 'Call mum', on: '2026-11-30', created: 1, updated: 1 } } })
    tablet.write('exercise.json', { schema: 1, sessions: {}, recent: {}, settings: {}, routines: { r1: { timer: { trackerId: 'x', tag: 'push' }, exercises: [], created: 1, updated: 1 } } })
    await tablet.syncNow()

    const onUpdate = vi.fn()
    const off = LedgerStore.hook('onLogUpdate', onUpdate)
    expect(await phone.syncNow()).toBe('done')
    off?.()

    // storage
    expect(stored(bookPath(todayBook())).map((l: any) => l.note)).toEqual(['#coffee from the tablet'])
    expect(stored('trackers.json').coffee.label).toBe('Coffee')
    expect(stored('goals.json').map((g: any) => g.id)).toEqual(['g1'])
    expect(Object.keys(stored('plan.json').tasks)).toEqual(['t1'])
    expect(Object.keys(stored('exercise.json').routines)).toEqual(['r1'])
    // the stores in memory
    expect(get(LedgerStore).books[todayBook()].map((l: any) => l._id)).toEqual(['tab00001'])
    expect(TrackerStore.rawState().coffee).toBeInstanceOf(TrackerClass)
    expect(GoalStore.rawState().map((g: any) => g.id)).toEqual(['g1'])
    expect(get(PlanStore).plan.tasks.t1.text).toBe('Call mum')
    expect(Object.keys(get(ExerciseStore).file.routines)).toEqual(['r1'])
    // views and usage told
    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(updateLastUsed).toHaveBeenCalledTimes(1)
    expect(loadToday).toHaveBeenCalled()
    expect(InitTrackableStore).toHaveBeenCalled()
    // nothing sent back
    expect(await phone.outboxSize()).toBe(0)
  })

  it('an entry saved on the phone goes to the tablet', async () => {
    const { phone, tablet } = await setup()
    await saveLog(new NLog({ note: '#water saved on the phone' }))
    await phone.syncNow()
    await tablet.syncNow()
    expect(tablet.book(todayBook()).map((l) => l.note)).toEqual(['#water saved on the phone'])
  })

  it('a tracker changed on the phone after one came from the tablet keeps both', async () => {
    const { phone, tablet } = await setup()
    tablet.write('trackers.json', { coffee: { tag: 'coffee', label: 'Coffee' } })
    await tablet.syncNow()
    await phone.syncNow()
    await TrackerStore.upsert(new TrackerClass({ tag: 'tea', label: 'Tea' }))
    expect(Object.keys(stored('trackers.json')).sort()).toEqual(['coffee', 'tea'])
    await phone.syncNow()
    await tablet.syncNow()
    expect(Object.keys(tablet.read('trackers.json')).sort()).toEqual(['coffee', 'tea'])
  })

  it('a store that was never loaded is loaded before applying, so its file is not replaced', async () => {
    const { phone, tablet } = await setup()
    // trackers.json changed behind the store's back (as another tab or an import could): the store's memory is stale
    mem.files.set('trackers.json', JSON.stringify({ water: { tag: 'water', label: 'Water' } }))
    stopSync()
    const fresh = await startSync((phone as any).relay, {}, createAppSyncIO())
    await TrackerStore.init()
    tablet.write('trackers.json', { coffee: { tag: 'coffee', label: 'Coffee' } })
    await tablet.syncNow()
    await fresh.syncNow()
    expect(Object.keys(stored('trackers.json')).sort()).toEqual(['coffee', 'water'])
  })

  it('a stored book that is not a list is never overwritten, and the batch is applied once it is fixed', async () => {
    const { phone, tablet } = await setup()
    const bad = { broken: true }
    mem.files.set(bookPath('2026-11-2'), JSON.stringify(bad))
    tablet.addLog('2026-11-2', { _id: 'tab00002', note: 'into a broken book', end: 1764300000000 })
    await tablet.syncNow()
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(phone.syncNow()).rejects.toThrow()
    err.mockRestore()
    expect(stored(bookPath('2026-11-2'))).toEqual(bad)
    expect(phone.state.lastSeq).toBeLessThan((tablet.relay as MemoryRelay).batches.length)
    mem.files.set(bookPath('2026-11-2'), JSON.stringify([]))
    await phone.syncNow()
    expect(stored(bookPath('2026-11-2')).map((l: any) => l._id)).toEqual(['tab00002'])
  })

  it('a failed write is not taken as applied: it is applied again later', async () => {
    const { phone, tablet } = await setup()
    tablet.write('goals.json', [{ id: 'g2', tag: 'water' }])
    await tablet.syncNow()
    mem.failPut.add('goals.json')
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(phone.syncNow()).rejects.toThrow('write failed')
    err.mockRestore()
    expect(GoalStore.rawState()).toEqual([]) // memory went back too
    mem.failPut.clear()
    await phone.syncNow()
    expect(stored('goals.json').map((g: any) => g.id)).toEqual(['g2'])
  })

  it('many entries at once (joining with history) rebuild usage once instead of per entry', async () => {
    const { phone, tablet } = await setup()
    const rows = Array.from({ length: 80 }, (_, i) => ({ _id: `bulk${i}`, note: `#water ${i}`, end: 1764000000000 + i }))
    tablet.write(bookPath('2026-11-2'), rows)
    await tablet.syncNow()
    await phone.syncNow()
    expect(stored(bookPath('2026-11-2')).length).toBe(80)
    expect(updateAllLastUsed).toHaveBeenCalledTimes(1)
    expect(updateLastUsed).not.toHaveBeenCalled()
  })
})
