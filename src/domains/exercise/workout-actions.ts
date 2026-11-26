/**
 * Workout actions: start, pause, resume, finish, discard; routines.
 *
 * The workout's time runs on a normal Nomie Timer tracker (the routine's own Timer, or for a
 * quick workout the Time tracker chosen in the Workout screen), live, as if the user had
 * tapped Start on it: its button on the board counts while the workout runs. Only Nomie's
 * own timer functions are used (startTimer / stopTimer / resetTimer):
 * - Start: the timer starts (a timer that was already running is kept, and so is its time).
 * - Pause / Resume: the timer stops / starts again.
 * - Finish: one normal log `#tag(seconds)` (the tracker's own note format, start/end = the
 *   workout) saved with saveLog, then the timer is reset, as its own Save does.
 *   The log id is chosen and stored with the session before saving, so a retry (or a check
 *   after the app was killed) looks the log up first and never saves it twice.
 * - Stopping and saving the timer from its button instead also ends the workout, with that
 *   log as its time (ExerciseStore's ledger hook): never two time logs.
 * - Discard: the timer is reset; nothing is recorded.
 * No Timer tracker → the workout still has its own times; nothing is recorded.
 * The workout's own clock is its stored timestamps, never the timer: a failed timer write
 * cannot stop or lose a workout.
 */
import { get } from 'svelte/store'
import nid from '../../modules/nid/nid'
import NomieLog from '../nomie-log/nomie-log'
import { saveLog } from '../ledger/LedgerStore'
import { resetTimer, startTimer, stopTimer, TrackerStore } from '../tracker/TrackerStore'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { randomColor } from '../../modules/colors/colors'
import { strToTagSafe } from '../trackable/trackable-utils'
import { saveTrackable } from '../trackable/TrackableStore'
import { resolveTracker, trackerIndex } from '../plan/plan-trackers'
import { loadExercise, readLogAt, updateExercise } from './ExerciseStore'
import {
  activeSession,
  discardWorkout,
  finishWorkout,
  pauseWorkout,
  removeRoutine,
  resumeWorkout,
  setTimeState,
  setTimeTracker,
  startWorkout,
  upsertRoutine,
  type TrackerRef,
  type WorkoutRoutine,
  type WorkoutSession,
} from './workout-model'

type TimerFns = { start: (t: TrackerClass) => Promise<any>; stop: (t: TrackerClass) => Promise<any>; reset: (t: TrackerClass) => Promise<any> }
type Deps = {
  save: typeof saveLog
  now: () => number
  trackers: () => { [tag: string]: TrackerClass }
  timer: TimerFns
  /** Stores a new tracker the normal way (asks to add it to the board, like the editor) */
  saveTracker: (t: TrackerClass) => Promise<boolean>
}
const defaultDeps: Deps = {
  save: saveLog,
  now: () => Date.now(),
  trackers: () => get(TrackerStore) as any,
  timer: { start: startTimer, stop: stopTimer, reset: resetTimer },
  saveTracker: async (t) => !!(await saveTrackable({ trackable: t.toTrackable(), known: {} as any, prompt: true } as any)),
}
let deps: Deps = defaultDeps
/** Tests: replace time, saving, trackers or the timer functions */
export const setWorkoutDeps = (d: Partial<Deps>) => (deps = { ...defaultDeps, ...d })

/** Time trackers that can receive workout durations */
export const timeTrackers = (trackers = deps.trackers()): Array<TrackerClass> =>
  Object.values(trackers || {}).filter((t: any) => t && t.type === 'timer') as Array<TrackerClass>

export const findTimeTracker = (id: string | undefined, trackers = deps.trackers()): TrackerClass | undefined =>
  id ? timeTrackers(trackers).find((t) => t.id === id) : undefined

/** A tracker reference (id, then tag) to the current tracker, if it still exists */
export const resolveRef = (ref: TrackerRef | undefined, trackers = deps.trackers()): TrackerClass | undefined =>
  ref ? resolveTracker({ trackerId: ref.trackerId, trackerTag: ref.tag }, trackerIndex(trackers as any)) : undefined

const refOf = (t: TrackerClass): TrackerRef => ({ trackerId: t.id, tag: t.tag })

/** The current state of a Timer tracker (the store may hold an older copy than the caller) */
const liveTimer = (ref: TrackerRef | undefined): TrackerClass | undefined => {
  const t = resolveRef(ref)
  return t && t.type === 'timer' ? t : undefined
}

/** Timer writes are best effort: the workout's own times are the record */
const timerStep = async (fn: () => Promise<any>) => {
  try {
    await fn()
    return true
  } catch (e) {
    console.error('The Timer tracker could not be updated (the workout keeps its own time)', e)
    return false
  }
}

/** Start a workout: of a routine, or a quick one (with the Time tracker chosen in settings) */
export const startActiveWorkout = async (routineId?: string): Promise<WorkoutSession> => {
  const file = await loadExercise()
  const routine = routineId ? file.routines[routineId] : undefined
  if (routineId && !routine) throw new Error('This routine no longer exists')
  const timer = routine ? liveTimer(routine.timer) : findTimeTracker(file.settings.timeTrackerId)
  const now = deps.now()
  // A Timer that is already running (started from its button) becomes this workout's time
  const running = timer?.started ? (Number(timer.timeTracked) || 0) * 1000 + Math.max(0, now - timer.started) : 0
  const id = nid(12)
  const next = await updateExercise((f) => startWorkout(f, id, now, { routineId, timer: timer ? refOf(timer) : undefined, startedAt: now - running }))
  if (timer && !timer.started) {
    // A stopped timer may still hold an unsaved time; the workout starts from zero
    await timerStep(async () => {
      if (timer.timeTracked) await deps.timer.reset(timer)
      await deps.timer.start(timer)
    })
  }
  return next.sessions[id]
}

const onActive = async (change: (f: any, id: string, now: number) => any): Promise<WorkoutSession> => {
  const file = await loadExercise()
  const s = activeSession(file)
  if (!s) throw new Error('No workout is running')
  const next = await updateExercise((f) => change(f, s.id, deps.now()))
  return next.sessions[s.id]
}

export const pauseActiveWorkout = async () => {
  const s = await onActive(pauseWorkout)
  const t = liveTimer(s.timer)
  if (t?.started) await timerStep(() => deps.timer.stop(t))
  return s
}
export const resumeActiveWorkout = async () => {
  const s = await onActive(resumeWorkout)
  const t = liveTimer(s.timer)
  if (t && !t.started) await timerStep(() => deps.timer.start(t))
  return s
}
export const discardActiveWorkout = async () => {
  const s = await onActive(discardWorkout)
  const t = liveTimer(s.timer)
  if (t && (t.started || t.timeTracked)) await timerStep(() => deps.timer.reset(t))
  return s
}

export const linkTimeTracker = (trackerId: string | undefined) => updateExercise((f) => setTimeTracker(f, trackerId))

// --- Routines -------------------------------------------------------------------------

/** A tag for a new Timer tracker that is not used yet (`upper_body`, `upper_body_2`, …) */
export const freeTag = (name: string, trackers = deps.trackers()): string => {
  const base = strToTagSafe(name) || 'workout'
  let tag = base
  for (let i = 2; trackers?.[tag]; i++) tag = `${base}_${i}`
  return tag
}

export type RoutineInput = { id?: string; name?: string; emoji?: string; timerId?: string; exercises: Array<TrackerClass | TrackerRef> }

/**
 * Create or change a routine. Without `timerId` a new Timer tracker named `name` is created
 * (a normal tracker: rename it, change its icon or colour in the tracker editor).
 */
export const saveRoutine = async (input: RoutineInput): Promise<WorkoutRoutine> => {
  let timer = input.timerId ? timeTrackers().find((t) => t.id === input.timerId) : undefined
  if (input.timerId && !timer) throw new Error('That Timer tracker no longer exists')
  if (!timer) {
    const name = (input.name || '').trim()
    if (!name) throw new Error('Give the routine a name')
    timer = new TrackerClass({ tag: freeTag(name), label: name, type: 'timer', uom: 'timer', emoji: input.emoji || '🏋️', color: randomColor() } as any)
    if (!(await deps.saveTracker(timer))) throw new Error('The Timer tracker could not be saved')
  }
  const exercises = input.exercises.map((e: any) => (e instanceof TrackerClass || e.type ? refOf(e) : e)) as Array<TrackerRef>
  const id = input.id || nid(12)
  const next = await updateExercise((f) => upsertRoutine(f, { id, timer: refOf(timer), exercises }, deps.now()))
  return next.routines[id]
}

export const deleteRoutine = (id: string) => updateExercise((f) => removeRoutine(f, id))

// --- Finish ---------------------------------------------------------------------------

export type FinishResult = { session: WorkoutSession; time: 'not-linked' | 'saved' | 'failed' | 'missing-tracker' }

/** Finish the running workout and, when a Time tracker is linked, record its duration once */
export const finishActiveWorkout = async (): Promise<FinishResult> => {
  const file = await loadExercise()
  const s = activeSession(file)
  if (!s) throw new Error('No workout is running')
  // Sessions from before routines have no timer of their own: the Time tracker setting
  const tracker = s.timer ? liveTimer(s.timer) : findTimeTracker(file.settings.timeTrackerId)
  const wanted = !!s.timer || !!s.routineId || !!file.settings.timeTrackerId
  const time = tracker ? { trackerId: tracker.id, tag: tracker.tag, logId: nid(10) } : undefined
  const next = await updateExercise((f) => finishWorkout(f, s.id, deps.now(), time))
  const session = next.sessions[s.id]
  if (!time) return { session, time: wanted ? 'missing-tracker' : 'not-linked' }
  const state = await recordWorkoutTime(s.id)
  // As the timer's own Save does: back to zero, not running. Its time is in the log (or,
  // after a failed save, in the session for "Try again").
  const t = liveTimer(time)
  if (t && (t.started || t.timeTracked)) await timerStep(() => deps.timer.reset(t))
  return { session: (await loadExercise()).sessions[s.id], time: state }
}

/**
 * Save the workout's duration to its Time tracker, unless that log already exists.
 * Used when finishing, for "Try again", and after a restart for a pending record.
 */
export const recordWorkoutTime = async (sessionId: string): Promise<'saved' | 'failed'> => {
  const file = await loadExercise()
  const s = file.sessions[sessionId]
  if (!s?.time || !s.endedAt) return 'failed'
  if (s.time.state === 'saved') return 'saved'
  const existing = await readLogAt(s.time.logId, s.endedAt)
  if (existing) {
    await updateExercise((f) => setTimeState(f, sessionId, 'saved')).catch(() => undefined)
    return 'saved'
  }
  // The Timer as it is now (id first, then tag), like the live timer: after a tag change
  // Nomie keeps the old key for a while with the same id, and the first match was the old tag
  const found = resolveRef({ trackerId: s.time.trackerId, tag: s.time.tag })
  // The tracker's own note format (tag, value, its "also include" text), as its Save would write
  const note = found ? new TrackerClass(found).toNoteString(s.time.seconds) : `#${s.time.tag}(${s.time.seconds})`
  const log = new NomieLog({ _id: s.time.logId, note, start: s.startedAt, end: s.endedAt })
  let saved: any
  try {
    saved = await deps.save(log)
  } catch (e) {
    saved = undefined
  }
  const state = saved ? 'saved' : 'failed'
  await updateExercise((f) => setTimeState(f, sessionId, state)).catch((e) => console.error('Workout time state not stored', e))
  return state
}

/** After a restart: settle duration records that were pending when the app stopped (look-up only) */
export const settlePendingTimes = async (): Promise<void> => {
  const file = await loadExercise()
  for (const s of Object.values(file.sessions)) {
    if (s.time?.state === 'pending' && s.endedAt) {
      const existing = await readLogAt(s.time.logId, s.endedAt)
      await updateExercise((f) => setTimeState(f, s.id, existing ? 'saved' : 'failed')).catch(() => undefined)
    }
  }
}
