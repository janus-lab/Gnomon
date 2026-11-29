/**
 * Round 12 polish: the day strip's arrows, a task's own emoji and colour, the task index
 * (looked up by day instead of scanning every task), copying only the changed task,
 * a note edited in the timeline, the tracker found in a task's text.
 */
import { describe, expect, it } from 'vitest'
import { emptyPlan } from './plan-schedule'
import { addDays, stepWeek, weekOf } from './plan-dates'
import { trackerIndex, trackerForTask } from './plan-trackers'
import {
  addTask,
  allTasks,
  delayTask,
  deleteTask,
  finishTask,
  hasOverdue,
  hasTasksOn,
  overdueTasks,
  reopenByLogIds,
  retimeByLog,
  tasksOnDay,
  updateTask,
  validateTask,
} from './plan-tasks'

const NOW = new Date(2026, 11, 3, 14, 7).getTime()
const TODAY = '2026-12-03'

describe('day strip arrows: the next day across a week boundary', () => {
  it('weeks from Monday: Sunday → Monday (tomorrow), Monday ← Sunday (yesterday)', () => {
    expect(stepWeek('2026-11-29', 1, 'monday')).toBe('2026-11-30') // Sun → Mon
    expect(stepWeek('2026-11-30', -1, 'monday')).toBe('2026-11-29') // Mon → Sun
  })
  it('from the middle of a week: the next week starts on its first day, the previous ends on its last', () => {
    expect(stepWeek('2026-12-02', 1, 'monday')).toBe('2026-12-07') // Wed → next Mon
    expect(stepWeek('2026-12-02', -1, 'monday')).toBe('2026-11-29') // Wed → previous Sun
  })
  it('weeks from Sunday: Saturday → Sunday, Sunday ← Saturday', () => {
    expect(stepWeek('2026-12-05', 1, 'sunday')).toBe('2026-12-06')
    expect(stepWeek('2026-12-06', -1, 'sunday')).toBe('2026-12-05')
  })
  it('always shows the next / previous week, across months, years and DST', () => {
    for (const ws of ['monday', 'sunday'] as const) {
      let d = '2026-01-01'
      for (let i = 0; i < 60; i++) {
        const next = stepWeek(d, 1, ws)
        expect(weekOf(next, ws)[0]).toBe(next)
        expect(weekOf(next, ws)[0]).toBe(addDays(weekOf(d, ws)[0], 7))
        const prev = stepWeek(d, -1, ws)
        expect(weekOf(prev, ws)[6]).toBe(prev)
        expect(weekOf(prev, ws)[0]).toBe(addDays(weekOf(d, ws)[0], -7))
        d = addDays(d, 6)
      }
    }
  })
})

describe("a task's own emoji and colour", () => {
  it('stored with the task, changed, and removed with an empty value', () => {
    const { plan, id } = addTask(emptyPlan(), { text: 'Call mom', on: TODAY, emoji: '📞', color: '#ff0000' }, NOW)
    expect((plan as any).tasks[id]).toMatchObject({ text: 'Call mom', emoji: '📞', color: '#ff0000' })
    const changed: any = updateTask(plan, id, { text: 'Call mom', on: TODAY, emoji: '☎️' }, NOW)
    expect(changed.tasks[id]).toMatchObject({ emoji: '☎️', color: '#ff0000' })
    const removed: any = updateTask(changed, id, { text: 'Call mom', on: TODAY, emoji: '', color: '' }, NOW)
    expect(removed.tasks[id].emoji).toBeUndefined()
    expect(removed.tasks[id].color).toBeUndefined()
  })
  it('a delay, finishing or reopening keeps it', () => {
    const { plan, id } = addTask(emptyPlan(), { text: 'A', on: TODAY, emoji: '🧾' }, NOW)
    let p: any = delayTask(plan, id, { on: '2026-12-04' }, NOW)
    p = finishTask(p, id, { kind: 'done', at: 1, logId: 'l1' }, NOW)
    p = reopenByLogIds(p, ['l1'], NOW)
    expect(p.tasks[id].emoji).toBe('🧾')
  })
  it('refuses something that is not a short emoji or colour', () => {
    expect(validateTask({ text: 'A', on: TODAY, emoji: 'x'.repeat(40) })).toBeTruthy()
    expect(validateTask({ text: 'A', on: TODAY, color: 5 as any })).toBeTruthy()
    expect(validateTask({ text: 'A', on: TODAY, emoji: '🏃‍♀️💪' })).toBeUndefined()
  })
})

describe('changes copy only the task they change', () => {
  const big = () => {
    let plan: any = { ...emptyPlan(), activities: { a1: { id: 'a1', trackerTag: 'x', start: 60, duration: 30, days: 127, created: 1, updated: 1 } } }
    const ids: string[] = []
    for (let i = 0; i < 50; i++) {
      const r = addTask(plan, { text: `T${i}`, on: addDays(TODAY, (i % 10) - 5) }, NOW)
      plan = r.plan
      ids.push(r.id)
    }
    return { plan, ids }
  }
  it('other tasks and the activities are the same objects; the input is never modified', () => {
    const { plan, ids } = big()
    const frozen = JSON.stringify(plan)
    const deepFreeze = (o: any) => {
      Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v))
      return Object.freeze(o)
    }
    deepFreeze(plan)
    const steps: Array<(p: any) => any> = [
      (p) => updateTask(p, ids[3], { text: 'changed', on: TODAY }, NOW),
      (p) => delayTask(p, ids[3], { on: '2026-12-09' }, NOW),
      (p) => finishTask(p, ids[3], { kind: 'done', at: 9, logId: 'L' }, NOW),
      (p) => reopenByLogIds(finishTask(p, ids[3], { kind: 'done', at: 9, logId: 'L' }, NOW), ['L'], NOW),
      (p) => retimeByLog(finishTask(p, ids[3], { kind: 'done', at: 9, logId: 'L' }, NOW), 'L', 99, NOW),
      (p) => deleteTask(p, ids[3], NOW),
    ]
    for (const step of steps) {
      const next = step(plan)
      expect(next).not.toBe(plan)
      expect(next.tasks[ids[4]]).toBe(plan.tasks[ids[4]])
      expect(next.activities).toBe(plan.activities)
      expect(next.tasks[ids[3]]).not.toBe(plan.tasks[ids[3]])
    }
    expect(JSON.stringify(plan)).toBe(frozen)
  })
})

describe('the task index (by day, open, by note)', () => {
  it('gives the same answers as scanning every task, and follows every change', () => {
    let { plan, id } = addTask(emptyPlan(), { text: 'old open', on: '2026-11-30' }, NOW)
    const scan = (p: any, day: string) => Object.values(p.tasks).filter((t: any) => !t.deleted && t.on === day).map((t: any) => t.id).sort()
    expect(overdueTasks(plan, TODAY).map((t) => t.id)).toEqual([id])
    expect(hasOverdue(plan, TODAY)).toBe(true)
    const r2 = addTask(plan, { text: 'today', on: TODAY }, NOW + 1)
    plan = r2.plan
    expect(tasksOnDay(plan, TODAY, TODAY).anytime.map((t) => t.id)).toEqual([r2.id])
    expect(hasTasksOn(plan, '2026-11-30')).toBe(true)
    // finish the old one: no longer overdue, still on its day
    plan = finishTask(plan, id, { kind: 'done', at: 5, logId: 'L1' }, NOW)
    expect(overdueTasks(plan, TODAY)).toEqual([])
    expect(hasOverdue(plan, TODAY)).toBe(false)
    expect(tasksOnDay(plan, '2026-11-30', TODAY).anytime.map((t) => t.id)).toEqual(scan(plan, '2026-11-30'))
    // its note deleted: overdue again
    plan = reopenByLogIds(plan, ['L1'], NOW)
    expect(overdueTasks(plan, TODAY).map((t) => t.id)).toEqual([id])
    // delete: gone from its day
    plan = deleteTask(plan, id, NOW)
    expect(hasTasksOn(plan, '2026-11-30')).toBe(false)
    expect(allTasks(plan).map((t) => t.id)).toEqual([r2.id])
  })
  it('overdue: oldest day first, then the order they were added', () => {
    let plan: any = emptyPlan()
    const add = (on: string, at: number) => {
      const r = addTask(plan, { text: on, on }, at)
      plan = r.plan
      return r.id
    }
    const b = add('2026-12-01', 2)
    const a = add('2026-11-20', 3)
    const c = add('2026-12-01', 1)
    add(TODAY, 4)
    expect(overdueTasks(plan, TODAY).map((t) => t.id)).toEqual([a, c, b])
  })
})

describe('a finished task follows its edited note', () => {
  it("takes the note's new time; unrelated or unchanged notes change nothing (same object)", () => {
    const { plan, id } = addTask(emptyPlan(), { text: 'A', on: TODAY }, NOW)
    const done: any = finishTask(plan, id, { kind: 'done', at: 1000, logId: 'L' }, NOW)
    const moved: any = retimeByLog(done, 'L', 86400000, NOW)
    expect(moved.tasks[id].result).toEqual({ kind: 'done', at: 86400000, logId: 'L' })
    expect(retimeByLog(moved, 'L', 86400000, NOW)).toBe(moved)
    expect(retimeByLog(moved, 'other', 5, NOW)).toBe(moved)
    expect(retimeByLog(plan, 'L', 5, NOW)).toBe(plan)
  })
})

describe('the tracker shown for a text task', () => {
  const index = trackerIndex({ coffee: { id: 'c1', tag: 'coffee', emoji: '☕' } as any, run: { id: 'r1', tag: 'run', emoji: '🏃' } as any })
  it("finds it as Nomie's tokenizer does: lower case, trailing 's and punctuation, values", () => {
    expect(trackerForTask({ text: 'More #Coffee' }, index)?.tag).toBe('coffee')
    expect(trackerForTask({ text: "#coffee's beans" }, index)?.tag).toBe('coffee')
    expect(trackerForTask({ text: 'Go, #run(5), then rest' }, index)?.tag).toBe('run')
    expect(trackerForTask({ text: 'no tracker @anna' }, index)).toBeUndefined()
  })
})
