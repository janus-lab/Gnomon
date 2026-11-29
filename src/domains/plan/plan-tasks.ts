/**
 * One-time tasks (pure functions, no storage, no UI). Spec: docs/specs/ONE_TIME_TASKS.md
 *
 * A task is a one-time intention kept in plan.json `tasks` (next to the repeating
 * `activities`, which are not touched). Every task has a day (`on`); a time is
 * optional (no `start` = Anytime). Two kinds:
 * - text task: `text` in Nomie note syntax (#tracker @person +context ^pointer);
 * - tracker task: an existing tracker by its stable id (tag as fallback), nothing copied.
 *
 * Finishing a task writes an ordinary Nomie note through the normal save (elsewhere,
 * plan-task-record.ts); here a task only remembers the outcome and the note's id.
 * A task counts as finished only while that note exists (`reopenByLogIds`).
 * Nothing here ever writes a log, and a forgotten task never becomes "missed" by itself.
 *
 * Deleting leaves a tombstone (`deleted`), so a restore does not bring the task back.
 * Unknown fields are kept: every change clones the stored object.
 */
import nid from '../../modules/nid/nid'
import { MINUTES_IN_DAY, addDays, isDateKey, todayKey, type DateKey } from './plan-dates'
import type { PlanFile, PlanOccurrence, PlanTrackerRef } from './plan-schedule'
import { MAX_DURATION, MIN_DURATION } from './plan-schedule'

export type TaskResult = {
  kind: 'done' | 'missed'
  at: number // when it was decided (ms)
  logId?: string // the note that recorded it
}

export type PlanTask = {
  id: string
  text?: string
  trackerId?: string
  trackerTag?: string
  on: DateKey
  start?: number // minutes after midnight; absent = Anytime
  duration?: number // minutes, when timed
  delays?: number
  result?: TaskResult
  created: number
  updated: number
  deleted?: number
  [key: string]: any
}

export type TaskInput = {
  text?: string
  tracker?: PlanTrackerRef
  on: DateKey
  start?: number
  duration?: number
}

export type TaskWhen = { on: DateKey; start?: number; duration?: number }

export const DEFAULT_TASK_DURATION = 30

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

const hasText = (t: any) => typeof t?.text === 'string' && t.text.trim().length > 0
const hasTracker = (t: any) => typeof t?.trackerTag === 'string' && t.trackerTag.length > 0

/** A stored task that can be shown. Anything else stays in the file, ignored. */
export const isUsableTask = (t: any): t is PlanTask =>
  !!t &&
  typeof t === 'object' &&
  typeof t.id === 'string' &&
  isDateKey(t.on) &&
  (hasText(t) || hasTracker(t)) &&
  (t.start === undefined || Number.isFinite(t.start)) &&
  !t.deleted

export const isTrackerTask = (t: PlanTask) => !hasText(t) && hasTracker(t)
export const isOpen = (t: PlanTask) => !t.result
export const isOverdue = (t: PlanTask, today: DateKey) => isOpen(t) && t.on < today
export const isTimed = (t: PlanTask) => Number.isFinite(t.start)
export const taskEnd = (t: PlanTask) => (t.start as number) + (t.duration || DEFAULT_TASK_DURATION)

export const validateTask = (input: TaskInput): string | undefined => {
  const text = (input.text || '').trim()
  if (!text && !(input.tracker && input.tracker.tag)) return 'Write the task, or choose a tracker'
  if (!isDateKey(input.on)) return 'Choose a day'
  if (input.start !== undefined) {
    if (!Number.isFinite(input.start) || input.start < 0 || input.start >= MINUTES_IN_DAY) return 'Choose a time'
    const d = input.duration ?? DEFAULT_TASK_DURATION
    if (!Number.isFinite(d) || d < MIN_DURATION) return `The duration must be at least ${MIN_DURATION} minutes`
    if (d > MAX_DURATION) return 'The duration can be at most 24 hours'
  }
  return undefined
}

/** Write the what/when fields of an input onto a task (text and tracker exclude each other) */
const applyInput = (t: PlanTask, input: TaskInput) => {
  const text = (input.text || '').trim()
  if (text) {
    t.text = text
    delete t.trackerId
    delete t.trackerTag
  } else if (input.tracker) {
    delete t.text
    t.trackerTag = input.tracker.tag
    if (input.tracker.id) t.trackerId = input.tracker.id
    else delete t.trackerId
  }
  applyWhen(t, { on: input.on, start: input.start, duration: input.duration })
}

const applyWhen = (t: PlanTask, when: TaskWhen) => {
  t.on = when.on
  if (when.start === undefined || !Number.isFinite(when.start)) {
    delete t.start
    delete t.duration
  } else {
    t.start = Math.round(when.start)
    t.duration = Math.round(when.duration ?? t.duration ?? DEFAULT_TASK_DURATION)
  }
}

const withTasks = (plan: PlanFile): PlanFile & { tasks: { [id: string]: PlanTask } } => {
  const next: any = clone(plan)
  if (!next.tasks || typeof next.tasks !== 'object' || Array.isArray(next.tasks)) next.tasks = {}
  return next
}

const taskOrThrow = (plan: any, id: string): PlanTask => {
  const t = plan.tasks?.[id]
  if (!t || t.deleted) throw new Error('This task no longer exists')
  return t
}

export const addTask = (plan: PlanFile, input: TaskInput, now: number = Date.now()): { plan: PlanFile; id: string } => {
  const error = validateTask(input)
  if (error) throw new Error(error)
  const next = withTasks(plan)
  const id = nid()
  const task: PlanTask = { id, on: input.on, created: now, updated: now }
  applyInput(task, input)
  next.tasks[id] = task
  return { plan: next, id }
}

/** Change what/when. Delays and the outcome are kept. Not counted as a delay. */
export const updateTask = (plan: PlanFile, id: string, input: TaskInput, now: number = Date.now()): PlanFile => {
  const error = validateTask(input)
  if (error) throw new Error(error)
  const next = withTasks(plan)
  const t = taskOrThrow(next, id)
  applyInput(t, input)
  t.updated = now
  return next
}

/** Delete without any record (tombstone, so a restore does not bring it back) */
export const deleteTask = (plan: PlanFile, id: string, now: number = Date.now()): PlanFile => {
  const next = withTasks(plan)
  const t = next.tasks[id]
  if (!t) return next
  t.deleted = now
  t.updated = now
  return next
}

/**
 * Where "Delay" puts a task, counted from now (never from an old overdue day):
 * - hour: one hour from now, rounded up to 5 minutes; past midnight = tomorrow.
 *   An Anytime task gets that time (with the default duration).
 * - day: tomorrow, keeping its time or Anytime.
 */
export const delayTarget = (task: PlanTask, kind: 'hour' | 'day', now: Date = new Date()): TaskWhen => {
  const today = todayKey(now)
  if (kind === 'day') {
    return isTimed(task) ? { on: addDays(today, 1), start: task.start, duration: task.duration } : { on: addDays(today, 1) }
  }
  let minutes = Math.ceil((now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60 + 60) / 5) * 5
  let on = today
  if (minutes >= MINUTES_IN_DAY) {
    minutes -= MINUTES_IN_DAY
    on = addDays(today, 1)
  }
  return { on, start: minutes, duration: task.duration || DEFAULT_TASK_DURATION }
}

/** "Today" on an overdue task: today, Anytime */
export const todayTarget = (now: Date = new Date()): TaskWhen => ({ on: todayKey(now) })

/** Move a task by a Delay (counted in `delays`; nothing is recorded) */
export const delayTask = (plan: PlanFile, id: string, when: TaskWhen, now: number = Date.now()): PlanFile => {
  if (!isDateKey(when.on)) throw new Error('Choose a day')
  const next = withTasks(plan)
  const t = taskOrThrow(next, id)
  if (t.result) throw new Error('This task is already finished')
  applyWhen(t, when)
  t.delays = (Number(t.delays) || 0) + 1
  t.updated = now
  return next
}

/** Record the outcome. Called only after its note was saved. */
export const finishTask = (plan: PlanFile, id: string, result: TaskResult, now: number = Date.now()): PlanFile => {
  const next = withTasks(plan)
  const t = taskOrThrow(next, id)
  t.result = { kind: result.kind, at: result.at, ...(result.logId ? { logId: result.logId } : {}) }
  t.updated = now
  return next
}

export const reopenTask = (plan: PlanFile, id: string, now: number = Date.now()): PlanFile => {
  const next = withTasks(plan)
  const t = taskOrThrow(next, id)
  delete t.result
  t.updated = now
  return next
}

/**
 * A task counts as finished only while its note exists: notes deleted (Undo, Timeline,
 * Reopen) reopen their tasks. Returns the same object when no task is affected.
 */
export const reopenByLogIds = (plan: PlanFile, logIds: Array<string>, now: number = Date.now()): PlanFile => {
  const ids = new Set((logIds || []).filter(Boolean))
  const tasks: any = (plan as any).tasks
  if (!ids.size || !tasks || typeof tasks !== 'object') return plan
  const hit = Object.keys(tasks).filter((id) => {
    const t = tasks[id]
    return t && !t.deleted && t.result && t.result.logId && ids.has(t.result.logId)
  })
  if (!hit.length) return plan
  const next = withTasks(plan)
  hit.forEach((id) => {
    delete next.tasks[id].result
    next.tasks[id].updated = now
  })
  return next
}

export const allTasks = (plan: PlanFile): Array<PlanTask> => Object.values(((plan as any).tasks || {}) as Record<string, any>).filter(isUsableTask)

const byTime = (a: PlanTask, b: PlanTask) => (a.start ?? -1) - (b.start ?? -1) || a.created - b.created

/** Open tasks from days before today, oldest day first */
export const overdueTasks = (plan: PlanFile, today: DateKey): Array<PlanTask> =>
  allTasks(plan)
    .filter((t) => isOverdue(t, today))
    .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.created - b.created))

export const hasOverdue = (plan: PlanFile, today: DateKey): boolean => allTasks(plan).some((t) => isOverdue(t, today))

/**
 * What a day shows: its Anytime tasks, its timed tasks, and (on today only) the open
 * tasks of earlier days, which go to the Anytime row whatever their time was.
 */
export const tasksOnDay = (plan: PlanFile, date: DateKey, today: DateKey) => {
  const on = allTasks(plan).filter((t) => t.on === date)
  return {
    overdue: date === today ? overdueTasks(plan, today) : [],
    anytime: on.filter((t) => !isTimed(t)).sort(byTime),
    timed: on.filter(isTimed).sort(byTime),
  }
}

export const hasTasksOn = (plan: PlanFile, date: DateKey): boolean => allTasks(plan).some((t) => t.on === date)

/** A timed task in the shape the timeline layout uses (key `task:<id>`) */
export const taskOccurrence = (t: PlanTask): PlanOccurrence & { task: PlanTask } => ({
  key: `task:${t.id}`,
  activityId: t.id,
  date: t.on,
  start: t.start as number,
  duration: t.duration || DEFAULT_TASK_DURATION,
  end: taskEnd(t),
  trackerId: t.trackerId,
  trackerTag: t.trackerTag || '',
  done: t.result ? { at: t.result.at, ...(t.result.logId ? { logId: t.result.logId } : {}) } : undefined,
  changed: false,
  recurringDays: 0,
  task: t,
})

/**
 * Text for a "didn't do" note: nothing in it may count. #tracker / #tracker(80),
 * @person and +context become plain words (values dropped); ^pointers stay (they
 * count nothing and are how related notes are found later). Same first-character
 * rule as Nomie's tokenizer (modules/tokenizer/lite.ts).
 */
export const stripCounting = (text: string = ''): string =>
  text
    .split(/(\s+)/)
    .map((part) => {
      if (!part || /^\s+$/.test(part)) return part
      if (!/^[#@+]/.test(part) || part.length < 2) return part
      let word = part.replace(/^[#@+]+/, '')
      // a tracker's value: #weight(80) / #mood(7), -> weight / mood,
      word = word.replace(/\([^)]*\)?/g, '')
      return word
    })
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()

export type MissedNoteLabels = { didntDo: string; planned: string; formatDay: (date: DateKey) => string }

export const DEFAULT_MISSED_LABELS: MissedNoteLabels = {
  didntDo: "Didn't do",
  planned: 'planned',
  formatDay: (date: DateKey) => {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  },
}

/** "✗ Didn't do: Call mom (planned Thu 3 Dec)"; the date only for an earlier day */
export const missedNote = (task: PlanTask, trackerLabel: string | undefined, today: DateKey, labels: MissedNoteLabels = DEFAULT_MISSED_LABELS): string => {
  const what = isTrackerTask(task) ? stripCounting(trackerLabel || task.trackerTag || '') : stripCounting(task.text || '')
  const when = task.on < today ? ` (${labels.planned} ${labels.formatDay(task.on)})` : ''
  return `✗ ${labels.didntDo}: ${what}${when}`
}
