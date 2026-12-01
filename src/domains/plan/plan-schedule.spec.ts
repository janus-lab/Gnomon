/**
 * Planner model: dates, recurrence, one-day changes, removal, overlaps, midnight,
 * daylight saving, tracker references and the timeline layout. Pure functions.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays, formatDuration, formatTime, parseTime, toDateKey, weekOf, weekdayOf, fromDateKey, minutesOfDay } from './plan-dates'
import {
  DAYS,
  addSchedule,
  dayBit,
  deleteSchedule,
  describeDays,
  emptyPlan,
  listToDays,
  markDone,
  normalizePlanFile,
  occurrencesOn,
  resetOccurrence,
  skipOccurrence,
  unmarkDone,
  updateOccurrence,
  updateSchedule,
  validateSchedule,
  type PlanFile,
} from './plan-schedule'
import { CARD_MIN, FREE_MAX, layoutDay } from './plan-layout'
import { resolveTracker, trackerIndex } from './plan-trackers'

// 2026-11-30 is a Monday
const MON = '2026-11-30'
const TUE = '2026-12-01'
const WED = '2026-12-02'
const SAT = '2026-12-05'
const SUN = '2026-12-06'
const T = (tag: string, id = `id-${tag}`) => ({ id, tag })
const MWF = listToDays([1, 3, 5])

const build = (...items: Array<[string, number, number, number]>): { plan: PlanFile; ids: Array<string> } => {
  let plan = emptyPlan()
  const ids: Array<string> = []
  items.forEach(([tag, start, duration, days], i) => {
    const r = addSchedule(plan, { tracker: T(tag), start, duration, days }, '2026-01-01', 1000 + i, `a${i}`)
    plan = r.plan
    ids.push(r.id)
  })
  return { plan, ids }
}
const tagsOn = (plan: PlanFile, date: string) => occurrencesOn(plan, date).map((o) => o.trackerTag)

describe('dates', () => {
  it('date keys are local calendar dates, weekdays follow them', () => {
    expect(toDateKey(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05')
    expect(toDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(weekdayOf(MON)).toBe(1)
    expect(weekdayOf(SUN)).toBe(0)
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays(MON, -1)).toBe('2026-11-29')
  })

  it('weeks start on Sunday or Monday as set in Preferences', () => {
    expect(weekOf(WED, 'sunday')[0]).toBe('2026-11-29')
    expect(weekOf(WED, 'monday')[0]).toBe(MON)
    expect(weekOf(SUN, 'monday')[6]).toBe(SUN)
    expect(weekOf(WED, 'monday')).toHaveLength(7)
  })

  it('times and durations', () => {
    expect(formatTime(7 * 60 + 5)).toBe('07:05')
    expect(formatTime(13 * 60, false)).toBe('1:00 pm')
    expect(formatTime(0, false)).toBe('12:00 am')
    expect(formatTime(24 * 60 + 30)).toBe('00:30')
    expect(parseTime('18:45')).toBe(1125)
    expect(parseTime('25:00')).toBeUndefined()
    expect(formatDuration(45)).toBe('45 min')
    expect(formatDuration(60)).toBe('1 h')
    expect(formatDuration(90)).toBe('1 h 30 min')
  })
})

describe('daylight saving and time zones (Europe/Athens)', () => {
  const tz = process.env.TZ
  beforeAll(() => {
    process.env.TZ = 'Europe/Athens'
  })
  afterAll(() => {
    process.env.TZ = tz
  })

  it('stepping over the DST changes keeps dates and weekdays', () => {
    // Clocks go forward 29 Mar 2026 and back 25 Oct 2026 in Athens
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30')
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25')
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26')
    expect(weekdayOf('2026-03-29')).toBe(0)
    expect(weekdayOf('2026-10-25')).toBe(0)
    let d = '2026-01-01'
    for (let i = 0; i < 365; i++) d = addDays(d, 1)
    expect(d).toBe('2027-01-01')
  })

  it('an activity keeps its wall-clock time on DST days (times are not stored as instants)', () => {
    const { plan } = build(['run', 7 * 60, 45, DAYS.every])
    for (const day of ['2026-03-28', '2026-03-29', '2026-03-30', '2026-10-25', '2026-10-26']) {
      expect(occurrencesOn(plan, day)[0].start).toBe(420)
    }
  })

  it('the current-time position is read from the wall clock', () => {
    // 10:30 local on the day clocks went back (25 h day)
    expect(minutesOfDay(new Date(2026, 9, 25, 10, 30))).toBe(630)
    expect(minutesOfDay(new Date(2026, 2, 29, 10, 30))).toBe(630)
  })
})

describe('recurring schedules', () => {
  it('different activities on different weekdays (gym MWF, reading daily, shopping Sat, work Mon-Fri)', () => {
    const { plan } = build(['gym', 18 * 60, 60, MWF], ['reading', 21 * 60, 30, DAYS.every], ['shopping', 10 * 60, 90, dayBit(6)], ['work', 9 * 60, 480, DAYS.weekdays])
    expect(tagsOn(plan, MON)).toEqual(['work', 'gym', 'reading'])
    expect(tagsOn(plan, TUE)).toEqual(['work', 'reading'])
    expect(tagsOn(plan, WED)).toEqual(['work', 'gym', 'reading'])
    expect(tagsOn(plan, SAT)).toEqual(['shopping', 'reading'])
    expect(tagsOn(plan, SUN)).toEqual(['reading'])
    // One definition each, not one per day
    expect(Object.keys(plan.activities)).toHaveLength(4)
  })

  it('presets', () => {
    expect(DAYS.weekdays).toBe(listToDays([1, 2, 3, 4, 5]))
    expect(DAYS.weekends).toBe(listToDays([0, 6]))
    expect(describeDays(DAYS.every)).toBe('Every day')
    expect(describeDays(DAYS.weekdays)).toBe('Weekdays')
    expect(describeDays(DAYS.weekends)).toBe('Weekends')
    expect(describeDays(MWF)).toBe('Mon, Wed, Fri')
    expect(describeDays(listToDays([0, 1]), undefined, 'monday')).toBe('Mon, Sun')
  })

  it('validation', () => {
    expect(validateSchedule({ tracker: T('x'), start: 60, duration: 30, days: 0 })).toMatch(/day/)
    expect(validateSchedule({ tracker: T('x'), start: 60, duration: 2, days: 1 })).toMatch(/at least/)
    expect(validateSchedule({ tracker: { tag: '' }, start: 60, duration: 30, days: 1 })).toMatch(/tracker/)
    expect(validateSchedule({ tracker: T('x'), start: 1440, duration: 30, days: 1 })).toMatch(/start/)
    expect(() => addSchedule(emptyPlan(), { tracker: T('x'), start: 60, duration: 30, days: 0 }, MON)).toThrow()
  })

  it('the same tracker at the same time is merged into one schedule instead of copied', () => {
    let { plan, ids } = build(['gym', 18 * 60, 60, dayBit(1)])
    const r = addSchedule(plan, { tracker: T('gym'), start: 18 * 60, duration: 60, days: dayBit(3) }, MON)
    expect(r.merged).toBe(true)
    expect(r.id).toBe(ids[0])
    expect(Object.keys(r.plan.activities)).toHaveLength(1)
    expect(tagsOn(r.plan, WED)).toEqual(['gym'])
    // A different time is a different activity
    const r2 = addSchedule(r.plan, { tracker: T('gym'), start: 7 * 60, duration: 60, days: dayBit(3) }, MON)
    expect(r2.merged).toBe(false)
    expect(tagsOn(r2.plan, WED)).toEqual(['gym', 'gym'])
  })

  it('a new activity is not shown on days before it was planned', () => {
    const r = addSchedule(emptyPlan(), { tracker: T('gym'), start: 60, duration: 30, days: DAYS.every }, WED)
    expect(tagsOn(r.plan, TUE)).toEqual([])
    expect(tagsOn(r.plan, WED)).toEqual(['gym'])
    expect(tagsOn(r.plan, addDays(WED, 70))).toEqual(['gym'])
  })

  it('reducers never change their input', () => {
    const { plan, ids } = build(['gym', 60, 30, DAYS.every])
    const before = JSON.stringify(plan)
    updateSchedule(plan, ids[0], { tracker: T('gym'), start: 90, duration: 30, days: 1 })
    updateOccurrence(plan, ids[0], MON, { start: 120, duration: 30 })
    skipOccurrence(plan, ids[0], MON)
    deleteSchedule(plan, ids[0])
    markDone(plan, ids[0], MON, { at: 1 })
    expect(JSON.stringify(plan)).toBe(before)
  })
})

describe('one day or the whole schedule', () => {
  it('changing only this day moves that day and no other', () => {
    const { plan, ids } = build(['gym', 18 * 60, 60, MWF])
    const next = updateOccurrence(plan, ids[0], WED, { start: 19 * 60, duration: 45 })
    expect(occurrencesOn(next, WED)[0]).toMatchObject({ start: 1140, duration: 45, end: 1185, changed: true })
    expect(occurrencesOn(next, MON)[0]).toMatchObject({ start: 1080, duration: 60, changed: false })
    expect(occurrencesOn(next, addDays(WED, 7))[0].start).toBe(1080)
    expect(Object.keys(next.activities)).toHaveLength(1)
    // Setting it back to the scheduled time removes the exception
    const back = updateOccurrence(next, ids[0], WED, { start: 18 * 60, duration: 60 })
    expect(back.activities[ids[0]].exceptions?.[WED]).toBeUndefined()
    expect(resetOccurrence(next, ids[0], WED).activities[ids[0]].exceptions?.[WED]).toBeUndefined()
  })

  it('changing the schedule changes every day, days changed one by one keep their change', () => {
    const { plan, ids } = build(['gym', 18 * 60, 60, MWF])
    const oneDay = updateOccurrence(plan, ids[0], WED, { start: 20 * 60, duration: 60 })
    const next = updateSchedule(oneDay, ids[0], { tracker: T('gym'), start: 7 * 60, duration: 30, days: listToDays([1, 3]) })
    expect(occurrencesOn(next, MON)[0]).toMatchObject({ start: 420, duration: 30 })
    expect(occurrencesOn(next, WED)[0]).toMatchObject({ start: 1200, changed: true })
    expect(occurrencesOn(next, addDays(WED, 7))[0].start).toBe(420)
    expect(tagsOn(next, '2026-12-04')).toEqual([]) // Friday removed from the schedule
  })

  it('removing only this day leaves the other days', () => {
    const { plan, ids } = build(['reading', 21 * 60, 30, DAYS.every])
    const next = skipOccurrence(plan, ids[0], TUE)
    expect(tagsOn(next, TUE)).toEqual([])
    expect(tagsOn(next, MON)).toEqual(['reading'])
    expect(tagsOn(next, WED)).toEqual(['reading'])
    expect(tagsOn(next, addDays(TUE, 7))).toEqual(['reading'])
  })

  it('removing the schedule removes every day and leaves a tombstone', () => {
    const { plan, ids } = build(['reading', 21 * 60, 30, DAYS.every], ['gym', 18 * 60, 60, MWF])
    const next = deleteSchedule(plan, ids[0], 5000)
    expect(tagsOn(next, MON)).toEqual(['gym'])
    expect(tagsOn(next, SUN)).toEqual([])
    expect(next.activities[ids[0]].deleted).toBe(5000)
    expect(() => updateSchedule(next, ids[0], { tracker: T('reading'), start: 1, duration: 30, days: 1 })).toThrow()
  })

  it('done is per day and does not leak to other days', () => {
    const { plan, ids } = build(['reading', 21 * 60, 30, DAYS.every])
    const done = markDone(plan, ids[0], TUE, { at: 123, logId: 'log-1' })
    expect(occurrencesOn(done, TUE)[0].done).toEqual({ at: 123, logId: 'log-1' })
    expect(occurrencesOn(done, WED)[0].done).toBeUndefined()
    expect(occurrencesOn(unmarkDone(done, ids[0], TUE), TUE)[0].done).toBeUndefined()
  })
})

describe('overlaps and midnight', () => {
  it('overlapping activities keep their own times', () => {
    const { plan } = build(['work', 9 * 60, 480, DAYS.weekdays], ['lunch', 12 * 60, 60, DAYS.every], ['call', 12 * 60 + 30, 30, DAYS.every])
    const occ = occurrencesOn(plan, MON)
    expect(occ.map((o) => [o.trackerTag, o.start, o.end])).toEqual([
      ['work', 540, 1020],
      ['lunch', 720, 780],
      ['call', 750, 780],
    ])
    const layout = layoutDay(occ)
    const byTag = Object.fromEntries(layout.items.map((it) => [it.occ.trackerTag, it]))
    expect(new Set(layout.items.map((it) => it.lanes))).toEqual(new Set([3]))
    expect(new Set(layout.items.map((it) => it.lane)).size).toBe(3)
    expect(byTag.lunch.top).toBeGreaterThan(byTag.work.top)
    expect(byTag.call.top).toBeGreaterThan(byTag.lunch.top)
    expect(byTag.call.top + byTag.call.height).toBeLessThanOrEqual(byTag.work.top + byTag.work.height + 0.001)
  })

  it('back-to-back activities do not overlap and share no lane', () => {
    const { plan } = build(['a', 60, 60, DAYS.every], ['b', 120, 60, DAYS.every])
    const layout = layoutDay(occurrencesOn(plan, MON))
    expect(layout.items.map((it) => it.lanes)).toEqual([1, 1])
  })

  it('an activity passing midnight is shown on its start day up to its end', () => {
    const { plan } = build(['sleep', 23 * 60, 8 * 60, DAYS.every])
    const occ = occurrencesOn(plan, MON)
    expect(occ[0]).toMatchObject({ start: 1380, end: 1860 })
    const layout = layoutDay(occ)
    expect(layout.dayEnd).toBe(1860)
    expect(layout.yOf(1860)).toBe(layout.height)
  })
})

describe('timeline layout', () => {
  it('long free time stays compact and shows its length; short cards stay readable', () => {
    const { plan } = build(['coffee', 7 * 60, 5, DAYS.every], ['walk', 19 * 60, 30, DAYS.every])
    const layout = layoutDay(occurrencesOn(plan, MON))
    const free = layout.gaps.find((g) => g.start === 7 * 60 + 5)!
    expect(free.end).toBe(19 * 60)
    expect(free.height).toBeLessThanOrEqual(FREE_MAX)
    expect(layout.items.every((it) => it.height >= CARD_MIN)).toBe(true)
    // Leading free time (midnight to 07:00) and the evening are compact too
    expect(layout.height).toBeLessThan(500)
  })

  it('positions follow the clock: yOf only increases', () => {
    const { plan } = build(['a', 60, 30, DAYS.every], ['b', 75, 120, DAYS.every], ['c', 600, 15, DAYS.every], ['d', 1300, 200, DAYS.every])
    const layout = layoutDay(occurrencesOn(plan, MON))
    let last = -1
    for (let m = 0; m <= layout.dayEnd; m += 1) {
      const y = layout.yOf(m)
      expect(y).toBeGreaterThanOrEqual(last)
      last = y
    }
    const tops = layout.items.map((it) => it.top)
    expect([...tops].sort((x, y) => x - y)).toEqual(tops)
  })

  it('a large schedule is laid out quickly', () => {
    let plan = emptyPlan()
    for (let i = 0; i < 400; i++) {
      plan = addSchedule(plan, { tracker: T(`t${i % 40}`), start: (i * 37) % 1400, duration: 15 + (i % 6) * 15, days: DAYS.every }, '2026-01-01', i, `x${i}`).plan
    }
    const t0 = performance.now()
    let n = 0
    for (let day = 0; day < 7; day++) n += layoutDay(occurrencesOn(plan, addDays(MON, day))).items.length
    const ms = performance.now() - t0
    expect(n).toBe(2800)
    expect(ms).toBeLessThan(500)
  })
})

describe('tracker references', () => {
  const trackers: any = {
    gym: { id: 'id-gym', tag: 'gym', label: 'Gym' },
    workout: { id: 'id-renamed', tag: 'workout', label: 'Workout' },
    noid: { tag: 'noid', label: 'No id' },
  }
  const index = trackerIndex(trackers)

  it('by id first, so a new tag still finds the tracker; then by tag', () => {
    expect(resolveTracker({ trackerId: 'id-gym', trackerTag: 'gym' }, index)?.label).toBe('Gym')
    expect(resolveTracker({ trackerId: 'id-renamed', trackerTag: 'old_tag' }, index)?.label).toBe('Workout')
    expect(resolveTracker({ trackerId: 'unknown', trackerTag: 'noid' }, index)?.label).toBe('No id')
  })

  it('a deleted tracker resolves to nothing (shown as unavailable)', () => {
    expect(resolveTracker({ trackerId: 'gone', trackerTag: 'gone' }, index)).toBeUndefined()
    expect(resolveTracker({ trackerTag: 'gone' }, trackerIndex({} as any))).toBeUndefined()
  })
})

describe('stored file', () => {
  it('missing file = empty plan; something else is refused, never replaced', () => {
    expect(normalizePlanFile(null)).toEqual(emptyPlan())
    expect(() => normalizePlanFile([1, 2])).toThrow()
    expect(() => normalizePlanFile('text')).toThrow()
    expect(() => normalizePlanFile({ activities: [] })).toThrow()
  })

  it('unknown fields and unusable entries are kept as they are', () => {
    const raw = { schema: 1, future: { x: 1 }, activities: { odd: { id: 'odd', note: 'from a later version' } } }
    const plan = normalizePlanFile(raw)
    const r = addSchedule(plan, { tracker: T('gym'), start: 60, duration: 30, days: 1 }, MON)
    expect(r.plan.future).toEqual({ x: 1 })
    expect(r.plan.activities.odd).toEqual({ id: 'odd', note: 'from a later version' })
    expect(occurrencesOn(r.plan, '2026-12-06').map((o) => o.trackerTag)).toEqual(['gym'])
  })
})

describe('adding again on a day it was removed from (ready build review)', () => {
  it('the activity shows on that day again', () => {
    const TUE = '2026-12-01'
    let r = addSchedule(emptyPlan(), { tracker: T('yoga'), start: 7 * 60, duration: 30, days: DAYS.every }, '2026-11-30', 1)
    let plan = skipOccurrence(r.plan, r.id, TUE, 2)
    expect(occurrencesOn(plan, TUE).length).toBe(0)
    const again = addSchedule(plan, { tracker: T('yoga'), start: 7 * 60, duration: 30, days: dayBit(weekdayOf(TUE)) }, '2026-11-30', 3, undefined, TUE)
    expect(again.merged).toBe(true)
    // Before: merged into the schedule, but the day's skip stayed: nothing on Tuesday
    expect(occurrencesOn(again.plan, TUE).length).toBe(1)
  })
})
