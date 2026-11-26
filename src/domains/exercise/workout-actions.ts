/**
 * Workout actions: start, pause, resume, finish (with the optional Time tracker), discard.
 *
 * Time tracker link (Settings in the Workout screen): when a workout finishes, its duration is
 * recorded the way a finished Nomie timer is recorded: one normal log `#tag(seconds)` (plus the
 * tracker's own "also include" text), start/end = the workout's start/end, saved with saveLog.
 * Nothing about the Time tracker itself changes (its running state, settings, other logs).
 * No link → nothing is recorded. The log id is chosen and stored with the session before
 * saving, so a retry (or a check after the app was killed) looks the log up first and never
 * saves it twice.
 */
import { get } from 'svelte/store'
import nid from '../../modules/nid/nid'
import NomieLog from '../nomie-log/nomie-log'
import { saveLog } from '../ledger/LedgerStore'
import { TrackerStore } from '../tracker/TrackerStore'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { loadExercise, readLogAt, updateExercise } from './ExerciseStore'
import {
  activeSession,
  discardWorkout,
  finishWorkout,
  pauseWorkout,
  resumeWorkout,
  setTimeState,
  setTimeTracker,
  startWorkout,
  type WorkoutSession,
} from './workout-model'

type Deps = { save: typeof saveLog; now: () => number; trackers: () => { [tag: string]: TrackerClass } }
const defaultDeps: Deps = { save: saveLog, now: () => Date.now(), trackers: () => get(TrackerStore) as any }
let deps: Deps = defaultDeps
/** Tests: replace time, saving or trackers */
export const setWorkoutDeps = (d: Partial<Deps>) => (deps = { ...defaultDeps, ...d })

/** Time trackers that can receive workout durations */
export const timeTrackers = (trackers = deps.trackers()): Array<TrackerClass> =>
  Object.values(trackers || {}).filter((t: any) => t && t.type === 'timer') as Array<TrackerClass>

export const findTimeTracker = (id: string | undefined, trackers = deps.trackers()): TrackerClass | undefined =>
  id ? timeTrackers(trackers).find((t) => t.id === id) : undefined

export const startActiveWorkout = async (): Promise<WorkoutSession> => {
  const id = nid(12)
  const file = await updateExercise((f) => startWorkout(f, id, deps.now()))
  return file.sessions[id]
}

const onActive = async (change: (f: any, id: string, now: number) => any) => {
  const file = await loadExercise()
  const s = activeSession(file)
  if (!s) throw new Error('No workout is running')
  return updateExercise((f) => change(f, s.id, deps.now()))
}

export const pauseActiveWorkout = () => onActive(pauseWorkout)
export const resumeActiveWorkout = () => onActive(resumeWorkout)
export const discardActiveWorkout = () => onActive(discardWorkout)

export const linkTimeTracker = (trackerId: string | undefined) => updateExercise((f) => setTimeTracker(f, trackerId))

export type FinishResult = { session: WorkoutSession; time: 'not-linked' | 'saved' | 'failed' | 'missing-tracker' }

/** Finish the running workout and, when a Time tracker is linked, record its duration once */
export const finishActiveWorkout = async (): Promise<FinishResult> => {
  const file = await loadExercise()
  const s = activeSession(file)
  if (!s) throw new Error('No workout is running')
  const linkedId = file.settings.timeTrackerId
  const tracker = findTimeTracker(linkedId)
  const time = tracker ? { trackerId: tracker.id, tag: tracker.tag, logId: nid(10) } : undefined
  const next = await updateExercise((f) => finishWorkout(f, s.id, deps.now(), time))
  const session = next.sessions[s.id]
  if (!time) return { session, time: linkedId ? 'missing-tracker' : 'not-linked' }
  const state = await recordWorkoutTime(s.id)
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
  const found = Object.values(deps.trackers() || {}).find((t: any) => t?.id === s.time.trackerId)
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
