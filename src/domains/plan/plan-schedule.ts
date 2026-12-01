/**
 * Plan schedule model (pure functions, no storage, no UI).
 *
 * plan.json holds scheduled activities. Each one points at an existing tracker
 * (by its stable id, with the tag as a fallback) and never copies the tracker's
 * name, emoji or colour: those are read from the tracker when shown.
 *
 * One activity = one recurring definition (start time, duration, weekdays).
 * Single days are changed through `exceptions[dateKey]` on the same activity
 * (moved/resized or skipped), never by copying the activity.
 * Completion is planner state only: `done[dateKey]` records that the tracker's
 * normal log was saved (and which log). Nothing here ever writes a Nomie log.
 *
 * Deleting a schedule leaves a tombstone (`deleted`), so restoring an older
 * backup (merged key by key) does not bring it back.
 * Unknown fields are kept as they are: every change clones the stored object.
 */
import nid from '../../modules/nid/nid'
import { MINUTES_IN_DAY, isDateKey, weekdayOf, type DateKey } from './plan-dates'

export const PLAN_SCHEMA = 1

/** Weekday bits: bit n = Date.getDay() n (0 Sunday ... 6 Saturday) */
export const DAYS = {
  every: 0b1111111,
  weekdays: 0b0111110,
  weekends: 0b1000001,
}
export const dayBit = (weekday: number) => 1 << weekday
export const hasDay = (days: number, weekday: number) => (days & dayBit(weekday)) !== 0
export const daysToList = (days: number): Array<number> => [0, 1, 2, 3, 4, 5, 6].filter((d) => hasDay(days, d))
export const listToDays = (list: Array<number>): number => list.reduce((mask, d) => mask | dayBit(d), 0)

export const MIN_DURATION = 5
export const MAX_DURATION = MINUTES_IN_DAY

export type PlanException = {
  skip?: boolean // removed from this day only
  start?: number // moved on this day only
  duration?: number // resized on this day only
}

export type PlanDone = {
  at: number // when the log was saved (ms)
  logId?: string // the Nomie log that completed it
}

export type PlanActivity = {
  id: string
  trackerId?: string
  trackerTag: string
  start: number // minutes after local midnight
  duration: number // minutes; start + duration may pass midnight (shown on the start day)
  days: number // weekday bits
  from?: DateKey // first day it appears (the day it was created)
  created: number
  updated: number
  deleted?: number // tombstone
  exceptions?: { [date: string]: PlanException }
  done?: { [date: string]: PlanDone }
  [key: string]: any
}

export type PlanFile = {
  schema: number
  activities: { [id: string]: PlanActivity }
  /** One-time tasks (plan-tasks.ts). Optional: files from before round 11 have none */
  tasks?: { [id: string]: any }
  [key: string]: any
}

export type PlanOccurrence = {
  key: string // activityId@date
  activityId: string
  date: DateKey
  start: number
  duration: number
  end: number // start + duration (can be > 1440)
  trackerId?: string
  trackerTag: string
  done?: PlanDone
  changed: boolean // this day differs from the schedule
  recurringDays: number
}

export type PlanTrackerRef = { id?: string; tag: string }

export const emptyPlan = (): PlanFile => ({ schema: PLAN_SCHEMA, activities: {} })

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

/** A stored activity that can be shown. Anything else is kept in the file but ignored. */
export const isUsableActivity = (a: any): a is PlanActivity =>
  !!a &&
  typeof a === 'object' &&
  typeof a.id === 'string' &&
  typeof a.trackerTag === 'string' &&
  Number.isFinite(a.start) &&
  Number.isFinite(a.duration) &&
  Number.isFinite(a.days) &&
  !a.deleted

/** Throws when the stored value is not a plan file, so it is never overwritten by mistake */
export const normalizePlanFile = (raw: any): PlanFile => {
  if (raw === null || raw === undefined) return emptyPlan()
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('plan.json is not a plan')
  if (raw.activities !== undefined && (typeof raw.activities !== 'object' || Array.isArray(raw.activities))) {
    throw new Error('plan.json has no activity list')
  }
  return { ...raw, schema: raw.schema || PLAN_SCHEMA, activities: raw.activities || {} }
}

export const clampStart = (minutes: number) => Math.min(MINUTES_IN_DAY - 1, Math.max(0, Math.round(minutes)))
export const clampDuration = (minutes: number) => Math.min(MAX_DURATION, Math.max(MIN_DURATION, Math.round(minutes)))

export type ScheduleInput = {
  tracker: PlanTrackerRef
  start: number
  duration: number
  days: number
}

export const validateSchedule = (input: ScheduleInput): string | undefined => {
  if (!input.tracker || !input.tracker.tag) return 'Choose a tracker'
  if (!Number.isFinite(input.start) || input.start < 0 || input.start >= MINUTES_IN_DAY) return 'Choose a start time'
  if (!Number.isFinite(input.duration) || input.duration < MIN_DURATION) return `The duration must be at least ${MIN_DURATION} minutes`
  if (input.duration > MAX_DURATION) return 'The duration can be at most 24 hours'
  if (!(input.days & DAYS.every)) return 'Choose at least one day'
  return undefined
}

const sameTracker = (a: PlanActivity, ref: PlanTrackerRef) =>
  (a.trackerId && ref.id ? a.trackerId === ref.id : false) || a.trackerTag === ref.tag

/**
 * Add a schedule. When the same tracker is already planned at the same time for the
 * same duration, its days are added to that schedule instead of creating a copy.
 */
export const addSchedule = (
  plan: PlanFile,
  input: ScheduleInput,
  today: DateKey,
  now: number = Date.now(),
  id: string = nid(),
  /** The day it was added on: a removal or change of that one day no longer applies */
  viewed?: DateKey
): { plan: PlanFile; id: string; merged: boolean } => {
  const error = validateSchedule(input)
  if (error) throw new Error(error)
  const next = clone(plan)
  const start = clampStart(input.start)
  const duration = clampDuration(input.duration)
  const twin = Object.values(next.activities).find(
    (a) => isUsableActivity(a) && sameTracker(a, input.tracker) && a.start === start && a.duration === duration
  )
  if (twin) {
    twin.days = (twin.days | input.days) & DAYS.every
    twin.updated = now
    if (twin.from && twin.from > today) twin.from = today
    // Added again on a day it was removed from (or moved on): it shows there again, as asked.
    // The skip used to stay, so 'Added to the existing schedule' showed nothing that day
    if (viewed && twin.exceptions?.[viewed]) {
      delete twin.exceptions[viewed]
      if (!Object.keys(twin.exceptions).length) delete twin.exceptions
    }
    return { plan: next, id: twin.id, merged: true }
  }
  next.activities[id] = {
    id,
    trackerId: input.tracker.id,
    trackerTag: input.tracker.tag,
    start,
    duration,
    days: input.days & DAYS.every,
    from: today,
    created: now,
    updated: now,
  }
  return { plan: next, id, merged: false }
}

const activityOrThrow = (plan: PlanFile, id: string): PlanActivity => {
  const a = plan.activities[id]
  if (!isUsableActivity(a)) throw new Error('This planned activity no longer exists')
  return a
}

/** Change the recurring schedule (every day it appears on). Days changed one by one keep their change. */
export const updateSchedule = (plan: PlanFile, id: string, input: ScheduleInput, now: number = Date.now()): PlanFile => {
  const error = validateSchedule(input)
  if (error) throw new Error(error)
  const next = clone(plan)
  const a = activityOrThrow(next, id)
  a.trackerId = input.tracker.id
  a.trackerTag = input.tracker.tag
  a.start = clampStart(input.start)
  a.duration = clampDuration(input.duration)
  a.days = input.days & DAYS.every
  a.updated = now
  return next
}

/** Change one day only */
export const updateOccurrence = (
  plan: PlanFile,
  id: string,
  date: DateKey,
  change: { start: number; duration: number },
  now: number = Date.now()
): PlanFile => {
  if (!isDateKey(date)) throw new Error('Not a date')
  const next = clone(plan)
  const a = activityOrThrow(next, id)
  const start = clampStart(change.start)
  const duration = clampDuration(change.duration)
  a.exceptions = a.exceptions || {}
  const previous = a.exceptions[date] || {}
  if (start === a.start && duration === a.duration) {
    // Back to the schedule: no exception needed
    const { start: _s, duration: _d, ...rest } = previous
    if (Object.keys(rest).length) a.exceptions[date] = rest
    else delete a.exceptions[date]
  } else {
    a.exceptions[date] = { ...previous, start, duration }
  }
  a.updated = now
  return next
}

/** Undo a one-day change */
export const resetOccurrence = (plan: PlanFile, id: string, date: DateKey, now: number = Date.now()): PlanFile => {
  const next = clone(plan)
  const a = activityOrThrow(next, id)
  if (a.exceptions && a.exceptions[date]) {
    delete a.exceptions[date]
    a.updated = now
  }
  return next
}

/** Remove from one day only. A completed day keeps its completion record. */
export const skipOccurrence = (plan: PlanFile, id: string, date: DateKey, now: number = Date.now()): PlanFile => {
  if (!isDateKey(date)) throw new Error('Not a date')
  const next = clone(plan)
  const a = activityOrThrow(next, id)
  a.exceptions = a.exceptions || {}
  a.exceptions[date] = { skip: true }
  a.updated = now
  return next
}

/** Remove the whole schedule (tombstone; its logs in Nomie are not touched) */
export const deleteSchedule = (plan: PlanFile, id: string, now: number = Date.now()): PlanFile => {
  const next = clone(plan)
  const a = next.activities[id]
  if (!a) return next
  a.deleted = now
  a.updated = now
  return next
}

/** Record that the tracker's log for this day was saved. Called only after a successful save. */
export const markDone = (plan: PlanFile, id: string, date: DateKey, done: PlanDone): PlanFile => {
  const next = clone(plan)
  const a = activityOrThrow(next, id)
  a.done = a.done || {}
  a.done[date] = { at: done.at, ...(done.logId ? { logId: done.logId } : {}) }
  return next
}

/** Planner state only: the saved log stays in Nomie */
export const unmarkDone = (plan: PlanFile, id: string, date: DateKey): PlanFile => {
  const next = clone(plan)
  const a = activityOrThrow(next, id)
  if (a.done) delete a.done[date]
  return next
}

/** The activities planned on a date, in time order (start, then end, then id) */
export const occurrencesOn = (plan: PlanFile, date: DateKey): Array<PlanOccurrence> => {
  const weekday = weekdayOf(date)
  const list: Array<PlanOccurrence> = []
  Object.values(plan.activities || {}).forEach((a: any) => {
    if (!isUsableActivity(a)) return
    if (!hasDay(a.days, weekday)) return
    if (a.from && date < a.from) return
    const ex = (a.exceptions || {})[date] || {}
    if (ex.skip) return
    const start = Number.isFinite(ex.start) ? (ex.start as number) : a.start
    const duration = Number.isFinite(ex.duration) ? (ex.duration as number) : a.duration
    list.push({
      key: `${a.id}@${date}`,
      activityId: a.id,
      date,
      start,
      duration,
      end: start + duration,
      trackerId: a.trackerId,
      trackerTag: a.trackerTag,
      done: (a.done || {})[date],
      changed: Number.isFinite(ex.start) || Number.isFinite(ex.duration),
      recurringDays: a.days,
    })
  })
  return list.sort((x, y) => x.start - y.start || x.end - y.end || (x.activityId < y.activityId ? -1 : 1))
}

/** Weekdays (0-6) that have at least one activity, for the day strip dots */
export const plannedWeekdays = (plan: PlanFile): number =>
  Object.values(plan.activities || {}).reduce((mask: number, a: any) => (isUsableActivity(a) ? mask | a.days : mask), 0)

/** "Every day", "Weekdays", "Weekends", "Mon, Wed, Fri" */
export const describeDays = (days: number, names: Array<string> = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], weekStarts: 'sunday' | 'monday' = 'sunday'): string => {
  const d = days & DAYS.every
  if (d === DAYS.every) return 'Every day'
  if (d === DAYS.weekdays) return 'Weekdays'
  if (d === DAYS.weekends) return 'Weekends'
  const order = weekStarts === 'monday' ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6]
  return order.filter((w) => hasDay(d, w)).map((w) => names[w]).join(', ')
}
