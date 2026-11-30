// @vitest-environment jsdom
/**
 * Round 18 (docs/specs/SYNC.md §24): the tabs with the real tab store (UniboardStore) and tracker
 * store, through the appliers sync uses; and joining, which replaces this device's data. Every
 * check reads what was stored.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})

const mem = vi.hoisted(() => ({ files: new Map<string, string>(), writes: [] as Array<string>, readDelay: 0 }))

vi.mock('../storage/storage', async () => {
  const hooks = await import('./sync-hooks')
  const read = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  // Real storage (IndexedDB, files) answers after a few ms; 0 keeps the older tests as they were
  // (the value is what was stored when the read was asked for, as in IndexedDB)
  const slow = async (p: string) => {
    const v = read(p)
    if (mem.readDelay) await new Promise((r) => setTimeout(r, mem.readDelay))
    return v
  }
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: slow,
    getStrict: slow,
    put: async (p: string, c: any) => {
      hooks.syncWillWrite(p)
      try {
        mem.writes.push(p)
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
// The trackables as the app builds them from the stored trackers (tag and type are what tabs use)
vi.mock('../trackable/TrackableStore', () => {
  const t: any = { MasterTrackables: {} }
  t.InitTrackableStore = vi.fn(async () => {
    const trackers = mem.files.has('trackers.json') ? JSON.parse(mem.files.get('trackers.json') as string) : {}
    const all: any = {}
    for (const k of Object.keys(trackers || {})) all[`#${k}`] = { type: 'tracker', tag: `#${k}` }
    t.MasterTrackables = all
    return all
  })
  return t
})
vi.mock('../ledger/ledger-add-location', () => ({
  logAppendLocationIfNeeded: async (l: any) => l,
  needsLocationAfterSave: () => false,
  markAwaitingLocation: () => {},
  whenLocated: () => new Promise(() => {}),
}))

import { LedgerStore } from '../ledger/LedgerStore'
import { TrackerStore } from '../tracker/TrackerStore'
import { GoalStore } from '../goals/GoalStore'
import { PlanStore, resetPlanStore } from '../plan/PlanStore'
import { resetExerciseStore } from '../exercise/ExerciseStore'
import { InitTrackableStore } from '../trackable/TrackableStore'
import { initUniboardStore } from '../board/UniboardStore'
import { ChartOptionsStore } from '../usage/ChartOptionsStore'
import { get } from 'svelte/store'
import { applyThroughStore, clearSyncedData, localDataSummary, hasLocalData, refreshAfterApply, stopSync } from './sync-app'

const stored = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
const put = (p: string, v: any) => mem.files.set(p, JSON.stringify(v))
const SEEN = 'main-board-seen-trackers'
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 5))
}
/** As sync applies a file from another device, then refreshes */
const arrive = async (path: string, change: (cur: any) => any) => {
  await applyThroughStore(path, change)
  await refreshAfterApply({ paths: [{ path, puts: [], deletes: [] }] })
  await settle()
}

describe('round 18: tabs with the real stores', () => {
  beforeEach(async () => {
    stopSync()
    mem.files.clear()
    mem.writes.length = 0
    localStorage.clear()
    resetPlanStore()
    resetExerciseStore()
    ;(LedgerStore as any).update((s: any) => ({ ...s, books: {}, today: {} }))
    // This device: water and teeth, both on its tabs, seen before
    put('trackers.json', { water: { tag: 'water' }, teeth: { tag: 'teeth' } })
    put('boards.json', [
      { id: 'daily', label: 'Daily', elements: ['#water', '#teeth'] },
      { id: 'main', label: 'Main', elements: ['#water', '#teeth'] },
    ])
    localStorage.setItem(SEEN, JSON.stringify(['#water', '#teeth']))
    await TrackerStore.init()
    await GoalStore.init()
    await initUniboardStore(await InitTrackableStore())
    await settle()
    mem.writes.length = 0
  })

  it('a tracker from another device is not added to Main: it goes where that device put it', async () => {
    await arrive('trackers.json', (cur) => ({ ...cur, tea: { tag: 'tea' } }))
    expect(Object.keys(stored('trackers.json')).sort()).toEqual(['tea', 'teeth', 'water'])
    expect(stored('boards.json').find((b: any) => b.id === 'main').elements).toEqual(['#water', '#teeth'])
    expect(mem.writes).not.toContain('boards.json')
    // ...and its tab arrives: placed as there
    await arrive('boards.json', (cur) => [...cur, { id: 'drinks', label: 'Drinks', elements: ['#tea', '#water'] }])
    expect(stored('boards.json').map((b: any) => b.id)).toEqual(['daily', 'main', 'drinks'])
    expect(stored('boards.json')[2].elements).toEqual(['#tea', '#water'])
  })

  it('(guard) a tracker created on this device still goes to Main', async () => {
    await TrackerStore.applyRemote((cur: any) => ({ ...cur, coffee: { tag: 'coffee' } })) // a plain store write, not sync
    await initUniboardStore(await InitTrackableStore())
    await settle()
    expect(stored('boards.json').find((b: any) => b.id === 'main').elements).toEqual(['#water', '#teeth', '#coffee'])
  })

  it("a tab that arrives before its trackers keeps them (it isn't stripped and sent back)", async () => {
    await arrive('boards.json', (cur) => [...cur, { id: 'food', label: 'Food', elements: ['#apple', '#water', '#bread'] }])
    expect(stored('boards.json').find((b: any) => b.id === 'food').elements).toEqual(['#apple', '#water', '#bread'])
    await arrive('trackers.json', (cur) => ({ ...cur, apple: { tag: 'apple' }, bread: { tag: 'bread' } }))
    expect(stored('boards.json').find((b: any) => b.id === 'food').elements).toEqual(['#apple', '#water', '#bread'])
    expect(stored('boards.json').find((b: any) => b.id === 'main').elements).toEqual(['#water', '#teeth'])
  })

  it('(guard) a tracker that was here and is deleted leaves the tabs', async () => {
    await arrive('trackers.json', (cur) => ({ water: cur.water }))
    expect(stored('boards.json')).toEqual([
      { id: 'daily', label: 'Daily', elements: ['#water'] },
      { id: 'main', label: 'Main', elements: ['#water'] },
    ])
  })

  it('chart settings and plugin settings are applied through their stores', async () => {
    await arrive('chart-options.json', () => ({ '#water': { type: 'line', stats: 'sma-7' } }))
    expect(stored('chart-options.json')).toEqual({ '#water': { type: 'line', stats: 'sma-7' } })
    expect(get(ChartOptionsStore)).toEqual({ '#water': { type: 'line', stats: 'sma-7' } })
    await arrive('plugins/weather/prefs.json', () => ({ units: 'metric' }))
    expect(stored('plugins/weather/prefs.json')).toEqual({ units: 'metric' })
  })
})

describe('round 18: joining replaces this device data', () => {
  beforeEach(async () => {
    stopSync()
    mem.files.clear()
    localStorage.clear()
    resetPlanStore()
    resetExerciseStore()
    ;(LedgerStore as any).update((s: any) => ({ ...s, books: {}, today: {} }))
  })

  it("counts what is here; a fresh install (an empty Main, the app's defaults) counts as nothing", async () => {
    put('boards.json', [{ id: 'main', label: 'Main', elements: [] }])
    put('plugins.json', [{ id: 'default-plugin' }])
    expect(hasLocalData(await localDataSummary())).toBe(false)
    put('trackers.json', { mood: { tag: 'mood' }, water: { tag: 'water' } })
    put('data/books/2026-11-3', [{ _id: 'a' }, { _id: 'b' }, { _id: 'c' }])
    put('boards.json', [{ id: 'main', label: 'Main', elements: ['#mood'] }, { id: 'old', label: 'Old', elements: ['#water'] }])
    const s = await localDataSummary()
    expect(s).toMatchObject({ trackers: 2, entries: 3, tabs: 2 })
    expect(hasLocalData(s)).toBe(true)
  })

  it('empties every synced file through its store, keeps everything else, and forgets the seen trackers', async () => {
    put('trackers.json', { mood: { tag: 'mood' } })
    put('goals.json', [{ id: 'g1', name: 'Drink' }])
    put('boards.json', [{ id: 'main', label: 'Main', elements: ['#mood'] }, { id: 'old', label: 'Template tab', elements: ['#mood'] }])
    put('data/books/2026-11-3', [{ _id: 'a', note: '#mood(3)', end: 1764500000000 }])
    put('plan.json', { activities: { x: { id: 'x', title: 'Walk' } }, tasks: {}, version: 1 })
    put('awards.json', { kept: true })
    put('sync/kept', [{ path: 'x', key: 'y' }])
    localStorage.setItem(SEEN, JSON.stringify(['#mood']))
    localStorage.setItem('state', JSON.stringify({ theme: 'dark' }))
    await TrackerStore.init()
    await GoalStore.init()
    await clearSyncedData()
    expect(stored('trackers.json')).toEqual({})
    expect(stored('goals.json')).toEqual([])
    expect(stored('boards.json')).toEqual([])
    expect(stored('data/books/2026-11-3') || []).toEqual([])
    expect(stored('plan.json').activities).toEqual({})
    // In memory too: a later save can't write the old data back
    expect(TrackerStore.rawState()).toEqual({})
    expect(GoalStore.rawState()).toEqual([])
    expect(get(PlanStore).activities || {}).toEqual({})
    // Not sync's files: untouched
    expect(stored('awards.json')).toEqual({ kept: true })
    expect(stored('sync/kept')).toEqual([{ path: 'x', key: 'y' }])
    expect(localStorage.getItem('state')).toBe(JSON.stringify({ theme: 'dark' }))
    expect(JSON.parse(localStorage.getItem(SEEN) as string)).toEqual([])
    expect(hasLocalData(await localDataSummary())).toBe(false)
  })
})

describe('round 19: tab and dashboard writes never overwrite each other', () => {
  beforeEach(async () => {
    stopSync()
    mem.files.clear()
    localStorage.clear()
    put('trackers.json', { water: { tag: 'water' }, tea: { tag: 'tea' } })
    put('boards.json', [
      { id: 'daily', label: 'Daily', elements: ['#water'] },
      { id: 'main', label: 'Main', elements: ['#water', '#tea'] },
    ])
    localStorage.setItem(SEEN, JSON.stringify(['#water', '#tea']))
    await TrackerStore.init()
    await initUniboardStore(await InitTrackableStore())
    await settle()
    mem.readDelay = 3
  })
  afterEach(() => {
    mem.readDelay = 0
  })

  it('adding a tracker to a tab while a tab arrives from another device: both stay', async () => {
    const { addTrackablesToBoard } = await import('../board/UniboardStore')
    await Promise.all([
      addTrackablesToBoard([{ tag: '#tea' } as any], { id: 'daily' } as any),
      applyThroughStore('boards.json', (cur) => [...cur, { id: 'food', label: 'Food', elements: [] }]),
    ])
    expect(stored('boards.json')).toEqual([
      { id: 'daily', label: 'Daily', elements: ['#water', '#tea'] },
      { id: 'main', label: 'Main', elements: ['#water', '#tea'] },
      { id: 'food', label: 'Food', elements: [] },
    ])
  })

  it('a new tab and deleting another tab at the same time: both happen', async () => {
    const { addNewBoard, deleteUniboard, UniboardStore } = await import('../board/UniboardStore')
    await Promise.all([addNewBoard('Gym'), deleteUniboard({ id: 'daily' } as any)])
    expect(stored('boards.json').map((b: any) => b.label)).toEqual(['Main', 'Gym'])
    expect(get(UniboardStore).boards.map((b: any) => b.label)).toEqual(['Main', 'Gym'])
  })

  it('reordering tabs from a screen opened before a tab arrived keeps the arrived tab', async () => {
    const { saveSortedBoards } = await import('../board/UniboardStore')
    const onScreen = stored('boards.json') // the tab bar's list, then a tab arrives
    await applyThroughStore('boards.json', (cur) => [...cur, { id: 'food', label: 'Food', elements: ['#tea'] }])
    await saveSortedBoards([onScreen[1], onScreen[0]])
    expect(stored('boards.json').map((b: any) => b.id)).toEqual(['main', 'daily', 'food'])
    expect(stored('boards.json')[2].elements).toEqual(['#tea'])
  })

  it('editing a widget while a dashboard arrives: both stay, and the save is stored before it resolves', async () => {
    const { saveDashboard, applyRemoteDashboards } = await import('../dashboard2/DashStore')
    put('dashboards.json', [{ id: 'd1', label: 'Stats', widgets: [] }])
    await Promise.all([
      saveDashboard({ id: 'd1', label: 'Stats (edited)', widgets: [] } as any),
      applyRemoteDashboards((cur) => [...cur, { id: 'd2', label: 'From the tablet', widgets: [] }]),
    ])
    expect(stored('dashboards.json').map((d: any) => [d.id, d.label])).toEqual([
      ['d1', 'Stats (edited)'],
      ['d2', 'From the tablet'],
    ])
  })
})
