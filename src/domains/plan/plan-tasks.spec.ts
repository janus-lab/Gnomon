/**
 * One-time tasks: the model (plan-tasks.ts). Pure functions; every result is checked
 * as the object that would be stored.
 */
import { describe, expect, it } from 'vitest'
import { tokenizeLite } from '../../modules/tokenizer/lite'
import { addSchedule, deleteSchedule, emptyPlan, markDone, normalizePlanFile, skipOccurrence, updateSchedule } from './plan-schedule'
import {
  addTask,
  delayTarget,
  delayTask,
  deleteTask,
  finishTask,
  hasOverdue,
  missedNote,
  overdueTasks,
  reopenByLogIds,
  stripCounting,
  taskOccurrence,
  tasksOnDay,
  todayTarget,
  updateTask,
  validateTask,
} from './plan-tasks'

const NOW = new Date(2026, 11, 3, 14, 7, 30).getTime() // Thu 3 Dec 2026 14:07:30
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min)

const withTask = (input: any) => addTask(emptyPlan(), { on: '2026-12-03', ...input }, NOW)

describe('one-time tasks: adding and editing', () => {
  it('a text task keeps its text, day and no time (Anytime)', () => {
    const { plan, id } = withTask({ text: '  Dentist +health  ' })
    expect(plan.tasks![id]).toEqual({ id, text: 'Dentist +health', on: '2026-12-03', created: NOW, updated: NOW })
    expect(plan.activities).toEqual({})
  })
  it('a tracker task stores only the tracker id and tag', () => {
    const { plan, id } = withTask({ tracker: { id: 't1', tag: 'running' }, start: 540, duration: 90 })
    expect(plan.tasks![id]).toMatchObject({ trackerId: 't1', trackerTag: 'running', start: 540, duration: 90 })
    expect(plan.tasks![id].text).toBeUndefined()
  })
  it('refuses a task with no text and no tracker, a bad day or time', () => {
    expect(validateTask({ text: ' ', on: '2026-12-03' })).toMatch(/Write the task/)
    expect(validateTask({ text: 'x', on: '3 Dec' })).toMatch(/day/)
    expect(validateTask({ text: 'x', on: '2026-12-03', start: 1440 })).toMatch(/time/)
    expect(validateTask({ text: 'x', on: '2026-12-03', start: 600, duration: 2 })).toMatch(/at least/)
    expect(() => addTask(emptyPlan(), { text: '', on: '2026-12-03' })).toThrow()
  })
  it('editing changes what and when, keeps delays and outcome, and is not a delay', () => {
    let { plan, id } = withTask({ text: 'Call @mom' })
    plan = delayTask(plan, id, { on: '2026-12-04' }, NOW)
    plan = updateTask(plan, id, { text: 'Call @mom about Sunday', on: '2026-12-05', start: 600, duration: 15 }, NOW + 1)
    expect(plan.tasks![id]).toMatchObject({ text: 'Call @mom about Sunday', on: '2026-12-05', start: 600, duration: 15, delays: 1, updated: NOW + 1 })
    plan = updateTask(plan, id, { text: 'Call @mom about Sunday', on: '2026-12-05' }, NOW + 2)
    expect(plan.tasks![id].start).toBeUndefined()
    expect(plan.tasks![id].duration).toBeUndefined()
  })
  it('switching a task between text and tracker drops the other kind', () => {
    let { plan, id } = withTask({ text: 'Run' })
    plan = updateTask(plan, id, { tracker: { id: 't1', tag: 'running' }, on: '2026-12-03' })
    expect(plan.tasks![id].text).toBeUndefined()
    plan = updateTask(plan, id, { text: 'Walk', on: '2026-12-03' })
    expect(plan.tasks![id].trackerTag).toBeUndefined()
    expect(plan.tasks![id].trackerId).toBeUndefined()
  })
  it('delete leaves a tombstone, keeps no visible task, and never touches activities', () => {
    let plan = addSchedule(emptyPlan(), { tracker: { tag: 'read' }, start: 600, duration: 30, days: 127 }, '2026-12-01', NOW).plan
    const r = addTask(plan, { text: 'Buy batteries', on: '2026-12-03' }, NOW)
    plan = deleteTask(r.plan, r.id, NOW + 5)
    expect(plan.tasks![r.id]).toMatchObject({ deleted: NOW + 5, updated: NOW + 5, text: 'Buy batteries' })
    expect(tasksOnDay(plan, '2026-12-03', '2026-12-03').anytime).toEqual([])
    expect(Object.values(plan.activities)).toHaveLength(1)
  })
  it('never changes its input (the stored copy stays as it was until written)', () => {
    const { plan, id } = withTask({ text: 'A' })
    const before = JSON.stringify(plan)
    delayTask(plan, id, { on: '2026-12-09' })
    finishTask(plan, id, { kind: 'done', at: 1, logId: 'l' })
    deleteTask(plan, id)
    expect(JSON.stringify(plan)).toBe(before)
  })
})

describe('one-time tasks: delay', () => {
  const base = withTask({ text: 'Call @mom' })
  it('1 hour: from now, rounded up to 5 minutes; an Anytime task gets that time', () => {
    expect(delayTarget(base.plan.tasks![base.id], 'hour', at(2026, 12, 3, 14, 7))).toEqual({ on: '2026-12-03', start: 15 * 60 + 10, duration: 30 })
    expect(delayTarget(base.plan.tasks![base.id], 'hour', at(2026, 12, 3, 14, 10))).toEqual({ on: '2026-12-03', start: 15 * 60 + 10, duration: 30 })
  })
  it('1 hour past midnight moves it to tomorrow, keeping a timed task its duration', () => {
    const timed = withTask({ text: 'x', start: 600, duration: 45 })
    expect(delayTarget(timed.plan.tasks![timed.id], 'hour', at(2026, 12, 3, 23, 30))).toEqual({ on: '2026-12-04', start: 30, duration: 45 })
  })
  it('1 day: tomorrow counted from today, never from an old overdue day; time kept', () => {
    const old = addTask(emptyPlan(), { text: 'x', on: '2026-11-20', start: 540, duration: 60 }, NOW)
    expect(delayTarget(old.plan.tasks![old.id], 'day', at(2026, 12, 3, 9))).toEqual({ on: '2026-12-04', start: 540, duration: 60 })
    expect(delayTarget(base.plan.tasks![base.id], 'day', at(2026, 12, 31, 9))).toEqual({ on: '2027-01-01' })
  })
  it('each delay is counted; Today on an overdue task is a delay to today, Anytime', () => {
    let { plan, id } = addTask(emptyPlan(), { text: 'x', on: '2026-12-01', start: 600 }, NOW)
    plan = delayTask(plan, id, todayTarget(at(2026, 12, 3, 9)), NOW + 1)
    expect(plan.tasks![id]).toMatchObject({ on: '2026-12-03', delays: 1 })
    expect(plan.tasks![id].start).toBeUndefined()
    plan = delayTask(plan, id, delayTarget(plan.tasks![id], 'day', at(2026, 12, 3, 9)), NOW + 2)
    plan = delayTask(plan, id, { on: '2026-12-10', start: 480, duration: 20 }, NOW + 3)
    expect(plan.tasks![id]).toMatchObject({ on: '2026-12-10', start: 480, duration: 20, delays: 3 })
  })
  it('a finished task cannot be delayed', () => {
    let { plan, id } = base
    plan = finishTask(plan, id, { kind: 'done', at: NOW, logId: 'l1' })
    expect(() => delayTask(plan, id, { on: '2026-12-04' })).toThrow(/finished/)
  })
})

describe('one-time tasks: outcome and its note', () => {
  it('finishing stores the outcome with the note id', () => {
    let { plan, id } = withTask({ text: 'Dentist' })
    plan = finishTask(plan, id, { kind: 'missed', at: NOW, logId: 'log-9' }, NOW + 1)
    expect(plan.tasks![id].result).toEqual({ kind: 'missed', at: NOW, logId: 'log-9' })
  })
  it('deleting its note reopens a task; other deletes change nothing (same object)', () => {
    let { plan, id } = withTask({ text: 'Dentist' })
    const other = addTask(plan, { text: 'Other', on: '2026-12-03' }, NOW)
    plan = finishTask(other.plan, id, { kind: 'done', at: NOW, logId: 'log-1' })
    plan = finishTask(plan, other.id, { kind: 'done', at: NOW, logId: 'log-2' })
    expect(reopenByLogIds(plan, ['log-x'])).toBe(plan)
    const next = reopenByLogIds(plan, ['log-1'], NOW + 9)
    expect(next.tasks![id].result).toBeUndefined()
    expect(next.tasks![id].updated).toBe(NOW + 9)
    expect(next.tasks![other.id].result).toEqual({ kind: 'done', at: NOW, logId: 'log-2' })
  })
  it('a deleted task stays deleted when its note is deleted', () => {
    let { plan, id } = withTask({ text: 'Dentist' })
    plan = deleteTask(finishTask(plan, id, { kind: 'done', at: NOW, logId: 'log-1' }), id)
    expect(reopenByLogIds(plan, ['log-1'])).toBe(plan)
  })
})

describe('one-time tasks: what a day shows', () => {
  const build = () => {
    let plan: any = emptyPlan()
    const add = (input: any) => {
      const r = addTask(plan, input, NOW)
      plan = r.plan
      return r.id
    }
    const ids = {
      old: add({ text: 'Old open', on: '2026-11-28', start: 900 }),
      yesterday: add({ text: 'Yesterday open', on: '2026-12-02' }),
      oldDone: add({ text: 'Old done', on: '2026-12-01' }),
      today: add({ text: 'Today', on: '2026-12-03' }),
      todayTimed: add({ text: 'At three', on: '2026-12-03', start: 900, duration: 60 }),
      tomorrow: add({ text: 'Tomorrow', on: '2026-12-04' }),
    }
    plan = finishTask(plan, ids.oldDone, { kind: 'done', at: NOW, logId: 'l' })
    return { plan, ids }
  }
  it('today: Anytime, timed, and the open tasks of earlier days (time ignored, oldest first)', () => {
    const { plan, ids } = build()
    const day = tasksOnDay(plan, '2026-12-03', '2026-12-03')
    expect(day.overdue.map((t) => t.id)).toEqual([ids.old, ids.yesterday])
    expect(day.anytime.map((t) => t.id)).toEqual([ids.today])
    expect(day.timed.map((t) => t.id)).toEqual([ids.todayTimed])
  })
  it('another day shows only its own tasks, finished ones included', () => {
    const { plan, ids } = build()
    expect(tasksOnDay(plan, '2026-12-01', '2026-12-03')).toMatchObject({ overdue: [], timed: [] })
    expect(tasksOnDay(plan, '2026-12-01', '2026-12-03').anytime.map((t) => t.id)).toEqual([ids.oldDone])
    expect(tasksOnDay(plan, '2026-11-28', '2026-12-03').timed.map((t) => t.id)).toEqual([ids.old])
  })
  it('overdue follows the date: at midnight today\'s open tasks become overdue', () => {
    const { plan, ids } = build()
    expect(hasOverdue(plan, '2026-12-03')).toBe(true)
    expect(overdueTasks(plan, '2026-12-04').map((t) => t.id)).toEqual([ids.old, ids.yesterday, ids.today, ids.todayTimed])
    expect(hasOverdue(emptyPlan(), '2026-12-03')).toBe(false)
    const old = addTask(emptyPlan(), { text: 'x', on: '2026-12-01' }, NOW)
    expect(hasOverdue(old.plan, '2026-12-03')).toBe(true)
    expect(hasOverdue(finishTask(old.plan, old.id, { kind: 'missed', at: 1, logId: 'l' }), '2026-12-03')).toBe(false)
  })
  it('a timed task becomes a timeline item keyed task:<id>', () => {
    const { plan, ids } = build()
    expect(taskOccurrence(plan.tasks[ids.todayTimed])).toMatchObject({ key: `task:${ids.todayTimed}`, start: 900, end: 960, duration: 60, date: '2026-12-03' })
  })
})

describe('one-time tasks: plan.json compatibility', () => {
  it('files without tasks read as none, and the repeating activities code keeps tasks untouched', () => {
    expect(normalizePlanFile({ schema: 1, activities: {} }).tasks).toBeUndefined()
    let plan: any = withTask({ text: 'Keep me', on: '2026-12-03' }).plan
    const tasks = JSON.stringify(plan.tasks)
    const r = addSchedule(plan, { tracker: { tag: 'read' }, start: 600, duration: 30, days: 127 }, '2026-12-01', NOW)
    plan = r.plan
    const aid = Object.keys(plan.activities)[0]
    plan = updateSchedule(plan, aid, { tracker: { tag: 'read' }, start: 660, duration: 30, days: 127 })
    plan = skipOccurrence(plan, aid, '2026-12-03')
    plan = markDone(plan, aid, '2026-12-02', { at: 1 })
    plan = deleteSchedule(plan, aid)
    plan = normalizePlanFile(JSON.parse(JSON.stringify(plan)))
    expect(JSON.stringify(plan.tasks)).toBe(tasks)
  })
  it('ignores stored tasks it cannot show, without removing them', () => {
    const raw = { schema: 1, activities: {}, tasks: { a: { id: 'a', on: 'bad' }, b: { id: 'b', on: '2026-12-03' }, c: { id: 'c', on: '2026-12-03', text: 'ok', created: 1, updated: 1 } } }
    const plan = normalizePlanFile(raw)
    expect(tasksOnDay(plan, '2026-12-03', '2026-12-03').anytime.map((t) => t.id)).toEqual(['c'])
    expect(Object.keys(plan.tasks!)).toEqual(['a', 'b', 'c'])
  })
})

describe("one-time tasks: the didn't-do note counts nothing", () => {
  const counted = (note: string) => tokenizeLite(note).filter((t) => ['tracker', 'person', 'context'].includes(t.type))
  it.each([
    ['Run 5k #run', 'Run 5k run'],
    ['Weigh in #weight(80)', 'Weigh in weight'],
    ['#mood(7), then #sleep(08:00:00).', 'mood, then sleep.'],
    ['Call @mom about +family dinner', 'Call mom about family dinner'],
    ["@mom's birthday ^gifts", "mom's birthday ^gifts"],
    ['Slides ^presentation https://x.example/a#b', 'Slides ^presentation https://x.example/a#b'],
    ['Plan C# + C++ talk', 'Plan C# + C++ talk'],
    ['##double @@two', 'double two'],
  ])('%s -> %s', (input, out) => {
    expect(stripCounting(input)).toBe(out)
    expect(counted(stripCounting(input))).toEqual([])
  })
  it('keeps line breaks', () => {
    expect(stripCounting('Buy:\n#milk\n@anna')).toBe('Buy:\nmilk\nanna')
  })
  it("text and tracker tasks; the planned day only for an earlier day", () => {
    const labels = { didntDo: "Didn't do", planned: 'planned', formatDay: () => 'Thu 3 Dec' }
    const t = withTask({ text: 'Call @mom #call' }).plan
    const task = Object.values(t.tasks!)[0] as any
    expect(missedNote(task, undefined, '2026-12-03', labels)).toBe("✗ Didn't do: Call mom call")
    expect(missedNote(task, undefined, '2026-12-05', labels)).toBe("✗ Didn't do: Call mom call (planned Thu 3 Dec)")
    const tr = Object.values(withTask({ tracker: { id: 't', tag: 'running' } }).plan.tasks!)[0] as any
    expect(missedNote(tr, 'Long #run', '2026-12-03', labels)).toBe("✗ Didn't do: Long run")
    expect(counted(missedNote(tr, 'Long #run', '2026-12-03', labels))).toEqual([])
  })
})
