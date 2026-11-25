// @vitest-environment jsdom
/**
 * Planner storage: plan.json persistence, restarts, concurrent edits, failed and
 * refused writes, backups and restores (with and without planner data).
 * Real PlanStore and real backup code; the storage engine is in memory.
 * Assertions read the stored file, not function calls.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mem = vi.hoisted(() => ({
  files: new Map<string, any>(),
  failGet: new Set<string>(),
  failPut: new Set<string>(),
  putDelay: 0,
  puts: 0,
}))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

vi.mock('../storage/storage', () => ({
  default: {
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => (mem.files.has(p) ? structuredClone(mem.files.get(p)) : null),
    getStrict: async (p: string) => {
      if (mem.failGet.has(p)) throw new Error(`read failed: ${p}`)
      return mem.files.has(p) ? structuredClone(mem.files.get(p)) : null
    },
    put: async (p: string, c: any) => {
      const copy = structuredClone(c)
      if (mem.putDelay) await sleep(Math.random() * mem.putDelay)
      if (mem.failPut.has(p)) throw new Error(`write failed: ${p}`)
      mem.files.set(p, copy)
      mem.puts++
    },
    convertPath: (p: string) => p,
  },
}))
vi.mock('../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(), error: vi.fn(), confirm: vi.fn(async () => true) },
}))
vi.mock('../../modules/download/download', () => ({ default: { json: vi.fn() }, selectFile: vi.fn() }))
vi.mock('../import-export/ImporterStore', () => ({ hideImportModal: vi.fn(), showCSVImportModal: vi.fn(), showImportModal: vi.fn() }))
vi.mock('../trackable/TrackableStore', () => ({ MasterTrackables: {}, saveTrackable: vi.fn() }))

import { get } from 'svelte/store'
import { PlanStore, loadPlan, resetPlanStore, updatePlan } from './PlanStore'
import { DAYS, addSchedule, deleteSchedule, markDone, occurrencesOn, skipOccurrence, type PlanFile } from './plan-schedule'
import { buildStorageArchive, writeStorageArchive } from '../storage/import-export'

const PATH = 'plan.json'
const MON = '2026-11-30'
const add = (tag: string, start: number, days = DAYS.every, id?: string) => (p: PlanFile) =>
  addSchedule(p, { tracker: { id: `id-${tag}`, tag }, start, duration: 30, days }, '2026-01-01', 1, id).plan
const stored = (): PlanFile => mem.files.get(PATH)
const storedTags = (date = MON) => occurrencesOn(stored(), date).map((o) => o.trackerTag)

beforeEach(() => {
  mem.files.clear()
  mem.failGet.clear()
  mem.failPut.clear()
  mem.putDelay = 0
  mem.puts = 0
  resetPlanStore()
})

describe('persistence', () => {
  it('a first open with no plan.json is an empty plan and writes nothing', async () => {
    const plan = await loadPlan()
    expect(plan.activities).toEqual({})
    expect(mem.files.has(PATH)).toBe(false)
    expect(get(PlanStore).status).toBe('ready')
  })

  it('survives a restart (module reloaded, file read again)', async () => {
    await updatePlan(add('gym', 18 * 60, DAYS.weekdays))
    await updatePlan(add('reading', 21 * 60))
    vi.resetModules()
    const fresh = await import('./PlanStore')
    const plan = await fresh.loadPlan()
    expect(occurrencesOn(plan, MON).map((o) => o.trackerTag)).toEqual(['gym', 'reading'])
    expect(occurrencesOn(plan, '2026-12-06').map((o) => o.trackerTag)).toEqual(['reading'])
  })

  it('loads once: switching days does not read storage again', async () => {
    await updatePlan(add('gym', 600))
    const spy = vi.spyOn((await import('../storage/storage')).default, 'getStrict')
    for (let i = 0; i < 20; i++) await loadPlan()
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('integrity', () => {
  it('concurrent edits are all kept (none overwrites another)', async () => {
    mem.putDelay = 15
    await Promise.all(Array.from({ length: 30 }, (_, i) => updatePlan(add(`t${i}`, i * 30, DAYS.every, `x${i}`))))
    expect(Object.keys(stored().activities)).toHaveLength(30)
    expect(get(PlanStore).plan).toEqual(stored())
  })

  it('a failed write changes neither the file nor the screen, and is reported', async () => {
    await updatePlan(add('gym', 600, DAYS.every, 'gym1'))
    const before = structuredClone(stored())
    mem.failPut.add(PATH)
    await expect(updatePlan((p) => skipOccurrence(p, 'gym1', MON))).rejects.toThrow(/write failed/)
    expect(stored()).toEqual(before)
    expect(get(PlanStore).plan).toEqual(before)
    // The queue keeps working after a failure
    mem.failPut.clear()
    await updatePlan((p) => skipOccurrence(p, 'gym1', MON))
    expect(storedTags()).toEqual([])
  })

  it('an unreadable plan.json is never replaced', async () => {
    mem.files.set(PATH, { schema: 1, activities: { a: { id: 'a' } } })
    mem.failGet.add(PATH)
    await expect(loadPlan()).rejects.toThrow(/could not be loaded/)
    expect(get(PlanStore).status).toBe('error')
    await expect(updatePlan(add('gym', 600))).rejects.toThrow()
    expect(mem.puts).toBe(0)
    expect(stored()).toEqual({ schema: 1, activities: { a: { id: 'a' } } })
    // Once it can be read again, it loads
    mem.failGet.clear()
    await loadPlan(true)
    expect(get(PlanStore).status).toBe('ready')
  })

  it('a plan.json that is not a plan is refused, not overwritten', async () => {
    mem.files.set(PATH, ['not', 'a', 'plan'])
    await expect(updatePlan(add('gym', 600))).rejects.toThrow()
    expect(stored()).toEqual(['not', 'a', 'plan'])
  })

  it('planning and the passing of time never create a log', async () => {
    vi.useFakeTimers()
    try {
      await updatePlan(add('gym', 0))
      await vi.advanceTimersByTimeAsync(3 * 24 * 60 * 60 * 1000)
    } finally {
      vi.useRealTimers()
    }
    expect(Array.from(mem.files.keys())).toEqual([PATH])
  })
})

describe('backups and restore', () => {
  it('backups (and the snapshots built the same way) contain plan.json', async () => {
    await updatePlan(add('gym', 600, DAYS.every, 'gym1'))
    await updatePlan((p) => markDone(p, 'gym1', MON, { at: 5, logId: 'log-1' }))
    mem.files.set('trackers.json', { gym: { id: 'id-gym', tag: 'gym' } })
    const { archive, failures } = await buildStorageArchive()
    expect(failures).toEqual([])
    expect(archive.files[PATH]).toEqual(stored())
  })

  it('restoring a backup with planner data on a device without it brings the plan back', async () => {
    await updatePlan(add('gym', 600, DAYS.every, 'gym1'))
    await updatePlan((p) => markDone(p, 'gym1', MON, { at: 5, logId: 'log-1' }))
    const { archive } = await buildStorageArchive()
    mem.files.clear()
    resetPlanStore()
    await writeStorageArchive(JSON.parse(JSON.stringify(archive)), undefined, 'merge')
    resetPlanStore() // the app reloads after a restore
    const plan = await loadPlan()
    expect(occurrencesOn(plan, MON)[0]).toMatchObject({ trackerTag: 'gym', done: { at: 5, logId: 'log-1' } })
  })

  it('an older backup without planner data leaves the plan as it is', async () => {
    await updatePlan(add('gym', 600))
    const before = structuredClone(stored())
    const oldBackup = { version: '6.7.4-dn', created: '2026-01-01', files: { 'trackers.json': { gym: { tag: 'gym' } } } }
    const result = await writeStorageArchive(oldBackup as any, undefined, 'merge')
    expect(result.errors).toEqual([])
    expect(stored()).toEqual(before)
  })

  it('merging an older backup does not bring back a removed schedule or a removed day', async () => {
    await updatePlan(add('gym', 600, DAYS.every, 'gym1'))
    await updatePlan(add('read', 900, DAYS.every, 'read1'))
    const { archive } = await buildStorageArchive()
    await updatePlan((p) => deleteSchedule(p, 'gym1', 99))
    await updatePlan((p) => skipOccurrence(p, 'read1', MON))
    for (const mode of ['merge', 'add-missing'] as const) {
      await writeStorageArchive(JSON.parse(JSON.stringify(archive)), undefined, mode)
      expect(storedTags()).toEqual([])
      expect(storedTags('2026-12-01')).toEqual(['read'])
    }
  })

  it('merging keeps activities that exist on only one side', async () => {
    await updatePlan(add('gym', 600, DAYS.every, 'gym1'))
    const { archive } = await buildStorageArchive()
    await updatePlan(add('read', 900, DAYS.every, 'read1'))
    await writeStorageArchive(JSON.parse(JSON.stringify(archive)), undefined, 'merge')
    expect(storedTags()).toEqual(['gym', 'read'])
  })
})
