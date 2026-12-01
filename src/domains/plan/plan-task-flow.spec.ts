// @vitest-environment jsdom
/**
 * One-time tasks end to end below the UI: finishing writes a note first and marks the
 * task only after it is stored; a deleted note reopens its task; the overdue count.
 * Real PlanStore over an in-memory storage engine; assertions read the stored plan.json.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'

vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))

const mem = vi.hoisted(() => ({ files: new Map<string, any>(), failPut: new Set<string>(), puts: 0, hooks: {} as Record<string, Function[]>, gate: undefined as undefined | { entered: () => void; open: Promise<void> } }))
vi.mock('../storage/storage', () => ({
  default: {
    get: async (p: string) => (mem.files.has(p) ? structuredClone(mem.files.get(p)) : null),
    getStrict: async (p: string) => (mem.files.has(p) ? structuredClone(mem.files.get(p)) : null),
    put: async (p: string, c: any) => {
      if (mem.failPut.has(p)) throw new Error(`write failed: ${p}`)
      if (mem.gate) {
        const g = mem.gate
        mem.gate = undefined
        g.entered()
        await g.open
      }
      mem.files.set(p, structuredClone(c))
      mem.puts++
    },
  },
}))
vi.mock('../ledger/LedgerStore', () => ({
  saveLog: vi.fn(),
  LedgerStore: { hook: (type: string, fn: Function) => (mem.hooks[type] = [...(mem.hooks[type] || []), fn]) },
}))
vi.mock('../tracker/input/TrackerInputStore', () => ({ getTrackerInputAsString: vi.fn() }))
vi.mock('../capture-log/CaptureLogStore', () => ({ ActiveLogStore: { addElement: vi.fn() } }))
vi.mock('../../store/lang', () => ({ Lang: { t: (_k: string, d: string) => d } }))

import { PlanStore, loadPlan, planPath, resetPlanStore, updatePlan } from './PlanStore'
import { addTask } from './plan-tasks'
import { emptyPlan } from './plan-schedule'
import { doneText, missTask, recordTaskNote, recordTrackerTask } from './plan-task-record'
import { OverdueTaskCount, PlanToday, reopenTasksForDeletedLogs, retimeTasksForLog, startPlanTasks, resetPlanTasksStarted } from './plan-task-store'

const TODAY = '2026-12-03'
const stored = () => mem.files.get(planPath())
const seed = (inputs: Array<any>) => {
  let plan: any = emptyPlan()
  const ids: string[] = []
  for (const input of inputs) {
    const r = addTask(plan, { on: TODAY, ...input }, 1000)
    plan = r.plan
    ids.push(r.id)
  }
  mem.files.set(planPath(), plan)
  return ids
}
const task = (id: string) => stored().tasks[id]
let logN = 0
const okSave = vi.fn(async (log: any) => ({ log: { ...log, _id: `log-${++logN}`, end: 5000 + logN }, date: 'x' }))

beforeEach(() => {
  mem.files.clear()
  mem.failPut.clear()
  mem.puts = 0
  mem.hooks = {}
  mem.gate = undefined
  logN = 0
  okSave.mockClear()
  resetPlanStore()
  resetPlanTasksStarted()
  PlanToday.set(TODAY)
})

describe('finishing a task', () => {
  it('Done saves the task text exactly, then stores the outcome with the note id and time', async () => {
    const [id] = seed([{ text: 'Dentist +health @drk' }])
    await loadPlan()
    const r = await doneText(get(PlanStore).plan.tasks![id], undefined, { save: okSave })
    expect(r).toEqual({ status: 'recorded', logId: 'log-1' })
    expect(okSave).toHaveBeenCalledTimes(1)
    expect(okSave.mock.calls[0][0].note).toBe('Dentist +health @drk')
    expect(task(id).result).toEqual({ kind: 'done', at: 5001, logId: 'log-1' })
  })
  it('"Done, with a note…" saves the edited text', async () => {
    const [id] = seed([{ text: 'Dentist' }])
    await loadPlan()
    await doneText(get(PlanStore).plan.tasks![id], 'Dentist: 2 fillings ', { save: okSave })
    expect(okSave.mock.calls[0][0].note).toBe('Dentist: 2 fillings')
  })
  it('a failed save marks nothing: the task stays open', async () => {
    const [id] = seed([{ text: 'Dentist' }])
    await loadPlan()
    const t = get(PlanStore).plan.tasks![id]
    expect((await doneText(t, undefined, { save: async () => undefined })).status).toBe('not-saved')
    expect((await doneText(t, undefined, { save: async () => { throw new Error('disk') } })).status).toBe('not-saved')
    expect(task(id).result).toBeUndefined()
  })
  it('a double tap saves one note', async () => {
    const [id] = seed([{ text: 'Dentist' }])
    await loadPlan()
    const t = get(PlanStore).plan.tasks![id]
    const results = await Promise.all([doneText(t, undefined, { save: okSave }), doneText(t, undefined, { save: okSave })])
    expect(results.map((r) => r.status).sort()).toEqual(['busy', 'recorded'])
    expect(okSave).toHaveBeenCalledTimes(1)
  })
  it('note saved but plan.json not written: says so, the note stays, the task stays open', async () => {
    const [id] = seed([{ text: 'Dentist' }])
    await loadPlan()
    mem.failPut.add(planPath())
    const r = await doneText(get(PlanStore).plan.tasks![id], undefined, { save: okSave })
    expect(r).toEqual({ status: 'plan-not-updated', logId: 'log-1' })
    expect(okSave).toHaveBeenCalledTimes(1)
    expect(task(id).result).toBeUndefined()
  })
  it("Didn't do saves a note in which nothing counts, and marks the task missed", async () => {
    const [id] = seed([{ text: 'Run 5k #run(5) with @anna +sport ^race' }])
    await loadPlan()
    await missTask(get(PlanStore).plan.tasks![id], undefined, { save: okSave, today: () => TODAY })
    expect(okSave.mock.calls[0][0].note).toBe("✗ Didn't do: Run 5k run with anna sport ^race")
    expect(okSave.mock.calls[0][0].elements.filter((e: any) => ['tracker', 'person', 'context'].includes(e.type))).toEqual([])
    expect(task(id).result).toMatchObject({ kind: 'missed', logId: 'log-1' })
  })
  it('an empty note is never saved', async () => {
    const [id] = seed([{ text: 'Dentist' }])
    await loadPlan()
    expect((await recordTaskNote(get(PlanStore).plan.tasks![id], 'done', '  ', { save: okSave })).status).toBe('cancelled')
    expect(okSave).not.toHaveBeenCalled()
  })
  it("a tracker task records through the tracker's own input; its log is the outcome", async () => {
    const [id] = seed([{ tracker: { id: 't1', tag: 'running' } }])
    await loadPlan()
    const tracker: any = { tag: 'running', type: 'value', default: 0 }
    const getInput = vi.fn(async () => ({ raw: '#running(5)', action: 'save' }))
    const r = await recordTrackerTask(get(PlanStore).plan.tasks![id], tracker, {}, { getInput, save: okSave, now: () => 7000 })
    expect(r.status).toBe('recorded')
    expect(okSave.mock.calls[0][0].note).toBe('#running(5)')
    expect(task(id).result).toEqual({ kind: 'done', at: 5001, logId: 'log-1' })
    expect(stored().activities).toEqual({})
  })
})

describe('two ways of finishing one task at once (ready build review)', () => {
  it("Didn't do while the tracker task's note is still saving: one note, the first outcome", async () => {
    const [id] = seed([{ text: 'Run', trackerTag: 'running' }])
    await loadPlan()
    const t = get(PlanStore).plan.tasks![id]
    const tracker: any = { tag: 'running', type: 'value', default: 0 }
    let release: () => void = () => {}
    const slowSave = vi.fn(async (log: any) => {
      await new Promise<void>((r) => (release = r))
      return okSave(log)
    })
    const first = recordTrackerTask(t, tracker, {}, { getInput: async () => ({ raw: '#running(5)', action: 'save' }), save: slowSave })
    await new Promise((r) => setTimeout(r, 0))
    const second = await missTask(t, 'Running', { save: okSave })
    release()
    expect((await first).status).toBe('recorded')
    expect(second.status).toBe('busy')
    expect(okSave).toHaveBeenCalledTimes(1)
    expect(task(id).result.kind).toBe('done')
  })
  it("a menu opened before the task was finished saves nothing more (Done, then the old card's Didn't do)", async () => {
    const [id] = seed([{ text: 'Call mum' }])
    await loadPlan()
    const stale = get(PlanStore).plan.tasks![id]
    expect((await doneText(stale, undefined, { save: okSave })).status).toBe('recorded')
    expect((await missTask(stale, undefined, { save: okSave })).status).toBe('busy')
    expect(okSave).toHaveBeenCalledTimes(1)
    expect(task(id).result).toMatchObject({ kind: 'done', logId: 'log-1' })
  })
})

describe('a task follows its note', () => {
  it('deleting the note (Undo, Timeline, Reopen) reopens the task in storage', async () => {
    const [a, b] = seed([{ text: 'A' }, { text: 'B' }])
    await loadPlan()
    await doneText(get(PlanStore).plan.tasks![a], undefined, { save: okSave })
    await doneText(get(PlanStore).plan.tasks![b], undefined, { save: okSave })
    startPlanTasks()
    await Promise.all(mem.hooks.onLogIdsDeleted.map((fn) => fn(['log-1'])))
    await updatePlan((p) => p) // wait for the queue
    expect(task(a).result).toBeUndefined()
    expect(task(b).result).toMatchObject({ logId: 'log-2' })
  })
  it('deleting other notes writes nothing', async () => {
    const [a] = seed([{ text: 'A' }])
    await loadPlan()
    await doneText(get(PlanStore).plan.tasks![a], undefined, { save: okSave })
    const puts = mem.puts
    await reopenTasksForDeletedLogs(['log-x', 'log-y'])
    await reopenTasksForDeletedLogs([])
    expect(mem.puts).toBe(puts)
    expect(task(a).result).toMatchObject({ logId: 'log-1' })
  })
  it('works before Plan was ever opened (loads plan.json first)', async () => {
    const [a] = seed([{ text: 'A' }])
    await loadPlan()
    await doneText(get(PlanStore).plan.tasks![a], undefined, { save: okSave })
    resetPlanStore()
    await reopenTasksForDeletedLogs(['log-1'])
    expect(task(a).result).toBeUndefined()
  })
})

describe('a task follows its note: timing (round 12)', () => {
  it('Undo tapped while the "done" write is still running: the task ends open', async () => {
    const [a] = seed([{ text: 'A' }])
    await loadPlan()
    let release!: () => void
    const entered = new Promise<void>((resolve) => {
      mem.gate = { entered: resolve, open: new Promise<void>((r) => (release = r)) }
    })
    const done = doneText(get(PlanStore).plan.tasks![a], undefined, { save: okSave })
    await entered // the note is saved; plan.json is being written
    const undo = reopenTasksForDeletedLogs(['log-1'])
    release()
    await Promise.all([done, undo])
    await updatePlan((p) => p)
    expect(task(a).result).toBeUndefined()
  })
  it('a note moved to another time in Timeline: the task stays finished, at the note’s time', async () => {
    const [a] = seed([{ text: 'A' }])
    await loadPlan()
    await doneText(get(PlanStore).plan.tasks![a], undefined, { save: okSave })
    startPlanTasks()
    const puts = mem.puts
    await Promise.all(mem.hooks.onLogUpdate.map((fn) => fn({ _id: 'log-other', end: 9 })))
    await retimeTasksForLog({ _id: 'log-1', end: 5001 }) // unchanged time
    expect(mem.puts).toBe(puts)
    await retimeTasksForLog({ _id: 'log-1', end: new Date(2026, 11, 1, 9, 0) })
    expect(task(a).result).toEqual({ kind: 'done', at: new Date(2026, 11, 1, 9, 0).getTime(), logId: 'log-1' })
  })
})

describe('the overdue count (dot on Plan’s tab)', () => {
  it('counts open tasks from earlier days, follows the date, and is 0 until plan.json is read', async () => {
    seed([{ text: 'old', on: '2026-12-01' }, { text: 'today' }, { text: 'future', on: '2026-12-09' }])
    expect(get(OverdueTaskCount)).toBe(0)
    await loadPlan()
    expect(get(OverdueTaskCount)).toBe(1)
    PlanToday.set('2026-12-04')
    expect(get(OverdueTaskCount)).toBe(2)
  })
  it('startPlanTasks reads plan.json when the app is idle, not at once', async () => {
    seed([{ text: 'old', on: '2026-12-01' }])
    const callbacks: Function[] = []
    ;(window as any).requestIdleCallback = (fn: Function) => callbacks.push(fn)
    startPlanTasks()
    expect(get(PlanStore).status).toBe('idle')
    callbacks.forEach((fn) => fn())
    await loadPlan()
    expect(get(OverdueTaskCount)).toBe(1)
    delete (window as any).requestIdleCallback
  })
})

describe('PlanStore', () => {
  it('a change that changes nothing is not written', async () => {
    seed([{ text: 'A' }])
    await loadPlan()
    const puts = mem.puts
    await updatePlan((p) => p)
    expect(mem.puts).toBe(puts)
  })
})
