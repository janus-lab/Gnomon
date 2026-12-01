/**
 * Workout sessions and the exercise file, exercise.json (pure reducers; ExerciseStore stores them).
 *
 * {
 *   schema: 1,
 *   sessions: { [id]: WorkoutSession },
 *   recent:   { [trackerId]: { logId, at, first } }   // the previous session per exercise
 *   settings: { timeTrackerId?: string }              // Time tracker of a quick workout (no routine)
 *   routines: { [id]: WorkoutRoutine }                // "Upper body": a Timer tracker + its exercises
 *   deletedRoutines?: { [id]: number }                // when a routine was deleted (round 10)
 * }
 *
 * - deletedRoutines: a deleted routine is removed from `routines`, and its id is kept here
 *   with the time, so restoring an older backup ("Use backup version" or "Keep this
 *   device") cannot bring it back: a routine listed here is dropped when the file is read,
 *   unless it was saved again after that time.
 *
 * - A routine is built on normal trackers: its Timer tracker (name, icon, colour, and the
 *   duration log) and its Exercise trackers, referenced by id + tag (resolved like Plan).
 * - A session remembers the Timer tracker it runs (`timer`) from the start, so the live
 *   timer, Pause and Finish all use the same tracker even if settings change meanwhile.
 *
 * - Elapsed time is always computed from stored timestamps (startedAt, pausedAt, pausedMs,
 *   endedAt), never counted by a running timer, so it survives backgrounding, the app being
 *   killed and restarts.
 * - The active workout is derived (the started one without endedAt/discardedAt); it is not a
 *   stored pointer, so merging a backup cannot make an old workout active again
 *   (restores merge: scalars from the backup win, and endedAt only ever gets added).
 * - Lists are keyed by `id` so restores merge them without duplicates.
 * - Reducers never modify their input and keep unknown fields.
 */

export const EXERCISE_SCHEMA = 1

export type WorkoutEntryRef = { id: string; trackerId: string; at: number }

export type WorkoutTimeRecord = {
  trackerId: string
  tag: string
  /** Chosen before saving, so a retry can check whether the log already exists */
  logId: string
  seconds: number
  state: 'pending' | 'saved' | 'failed'
}

export type TrackerRef = { trackerId: string; tag: string }

export type WorkoutRoutine = {
  id: string
  /** The Timer tracker: the routine's name, icon and colour, and where its time is recorded */
  timer: TrackerRef
  exercises: Array<TrackerRef>
  created: number
  updated: number
  [key: string]: any
}

export type WorkoutSession = {
  id: string
  routineId?: string
  /** The Timer tracker this workout runs live and records into */
  timer?: TrackerRef
  startedAt: number
  pausedAt?: number
  pausedMs: number
  endedAt?: number
  discardedAt?: number
  entries: Array<WorkoutEntryRef>
  time?: WorkoutTimeRecord
  updated: number
  [key: string]: any
}

export type RecentExercise = { logId: string; at: number; first?: number }

export type ExerciseFile = {
  schema: number
  sessions: { [id: string]: WorkoutSession }
  recent: { [trackerId: string]: RecentExercise }
  settings: { timeTrackerId?: string; [key: string]: any }
  routines: { [id: string]: WorkoutRoutine }
  deletedRoutines?: { [id: string]: number }
  [key: string]: any
}

export const emptyExerciseFile = (): ExerciseFile => ({ schema: EXERCISE_SCHEMA, sessions: {}, recent: {}, settings: {}, routines: {} })

const isObj = (v: any) => v && typeof v === 'object' && !Array.isArray(v)

/** A stored file in a usable shape. Throws for something that is not an exercise file. */
export const normalizeExerciseFile = (raw: any): ExerciseFile => {
  if (raw === undefined || raw === null) return emptyExerciseFile()
  if (!isObj(raw)) throw new Error('exercise.json does not hold exercise data')
  if (raw.schema !== undefined && typeof raw.schema !== 'number') throw new Error('exercise.json does not hold exercise data')
  const sessions: ExerciseFile['sessions'] = {}
  Object.keys(isObj(raw.sessions) ? raw.sessions : {}).forEach((id) => {
    const s = raw.sessions[id]
    if (!isObj(s) || typeof s.startedAt !== 'number') return
    sessions[id] = { ...s, id, pausedMs: Number(s.pausedMs) || 0, entries: Array.isArray(s.entries) ? s.entries.filter((e: any) => e && e.id) : [] }
  })
  const deletedRoutines: { [id: string]: number } = {}
  Object.keys(isObj(raw.deletedRoutines) ? raw.deletedRoutines : {}).forEach((id) => {
    const at = Number(raw.deletedRoutines[id])
    if (at > 0) deletedRoutines[id] = at
  })
  const routines: ExerciseFile['routines'] = {}
  Object.keys(isObj(raw.routines) ? raw.routines : {}).forEach((id) => {
    const r = raw.routines[id]
    if (!isObj(r) || !isRef(r.timer)) return
    const updated = Number(r.updated) || 0
    if (deletedRoutines[id] && deletedRoutines[id] >= updated) return // deleted after its last save
    routines[id] = { ...r, id, exercises: Array.isArray(r.exercises) ? r.exercises.filter(isRef) : [], created: Number(r.created) || 0, updated }
  })
  const file: ExerciseFile = {
    ...raw,
    schema: raw.schema ?? EXERCISE_SCHEMA,
    sessions,
    recent: isObj(raw.recent) ? raw.recent : {},
    settings: isObj(raw.settings) ? raw.settings : {},
    routines,
  }
  if (Object.keys(deletedRoutines).length) file.deletedRoutines = deletedRoutines
  else delete file.deletedRoutines
  return file
}

const isRef = (r: any): r is TrackerRef => isObj(r) && typeof r.tag === 'string' && !!r.tag

export const isFinished = (s: WorkoutSession) => !!s.endedAt || !!s.discardedAt
export const isPaused = (s: WorkoutSession) => !isFinished(s) && !!s.pausedAt

/** The running (or paused) workout; the latest one if an old merge left more than one */
export const activeSession = (file: ExerciseFile): WorkoutSession | undefined =>
  Object.values(file.sessions)
    .filter((s) => !isFinished(s))
    .sort((a, b) => b.startedAt - a.startedAt)[0]

/** Workout time in ms: start to now (or end), without paused time */
export const elapsedMs = (s: WorkoutSession, now: number): number => {
  // While paused the clock stands at pausedAt; finishing folds a pause into endedAt
  const end = s.endedAt ?? s.pausedAt ?? s.discardedAt ?? now
  return Math.max(0, end - s.startedAt - (s.pausedMs || 0))
}

const withSession = (file: ExerciseFile, id: string, change: (s: WorkoutSession) => WorkoutSession): ExerciseFile => {
  const s = file.sessions[id]
  if (!s) throw new Error('This workout no longer exists')
  return { ...file, sessions: { ...file.sessions, [id]: change({ ...s }) } }
}

export type StartOptions = {
  routineId?: string
  timer?: TrackerRef
  /** Earlier than now when the Timer tracker was already running (its time is kept) */
  startedAt?: number
}

export const startWorkout = (file: ExerciseFile, id: string, now: number, options: StartOptions = {}): ExerciseFile => {
  if (activeSession(file)) throw new Error('A workout is already running')
  if (options.routineId && !file.routines[options.routineId]) throw new Error('This routine no longer exists')
  const startedAt = Math.min(now, options.startedAt ?? now)
  const session: WorkoutSession = { id, startedAt, pausedMs: 0, entries: [], updated: now }
  if (options.routineId) session.routineId = options.routineId
  if (options.timer) session.timer = { trackerId: options.timer.trackerId, tag: options.timer.tag }
  return { ...file, sessions: { ...file.sessions, [id]: session } }
}

export const pauseWorkout = (file: ExerciseFile, id: string, now: number): ExerciseFile =>
  withSession(file, id, (s) => (isFinished(s) || s.pausedAt ? s : { ...s, pausedAt: now, updated: now }))

export const resumeWorkout = (file: ExerciseFile, id: string, now: number): ExerciseFile =>
  withSession(file, id, (s) => {
    if (isFinished(s) || !s.pausedAt) return s
    const { pausedAt, ...rest } = s
    return { ...rest, pausedMs: s.pausedMs + Math.max(0, now - pausedAt), updated: now }
  })

/** Ends the workout. A paused workout ends at the moment it was paused. */
export const finishWorkout = (file: ExerciseFile, id: string, now: number, time?: Omit<WorkoutTimeRecord, 'seconds' | 'state'>): ExerciseFile =>
  withSession(file, id, (s) => {
    if (isFinished(s)) return s
    const endedAt = s.pausedAt ?? now
    const { pausedAt, ...rest } = s
    const done: WorkoutSession = { ...rest, endedAt, updated: now }
    if (time) done.time = { ...time, seconds: Math.round(elapsedMs(done, now) / 1000), state: 'pending' }
    return done
  })

/**
 * The workout's Timer was stopped and saved outside the Workout screen (its button on the
 * board): that log is the workout's time, so the workout ends with it and nothing else is
 * recorded.
 */
export const finishWithTimerLog = (file: ExerciseFile, id: string, now: number, log: { logId: string; seconds: number; end: number }): ExerciseFile =>
  withSession(file, id, (s) => {
    if (isFinished(s) || !s.timer) return s
    const { pausedAt, ...rest } = s
    const endedAt = Math.max(s.startedAt, log.end || now) // the timer log's end is the workout's end
    // Paused (pausing stops the Timer) and saved later: the time since the pause is a pause,
    // not workout time (it was dropped, so the workout counted the whole pause)
    const pausedMs = s.pausedMs + (pausedAt ? Math.max(0, endedAt - pausedAt) : 0)
    return { ...rest, endedAt, pausedMs, updated: now, time: { trackerId: s.timer.trackerId, tag: s.timer.tag, logId: log.logId, seconds: Math.round(log.seconds), state: 'saved' } }
  })

export const discardWorkout = (file: ExerciseFile, id: string, now: number): ExerciseFile =>
  withSession(file, id, (s) => (isFinished(s) ? s : { ...s, discardedAt: now, updated: now }))

export const setTimeState = (file: ExerciseFile, id: string, state: WorkoutTimeRecord['state']): ExerciseFile =>
  withSession(file, id, (s) => (s.time ? { ...s, time: { ...s.time, state } } : s))

// A finished workout takes no more entries (a logger opened during it and saved after it ended)
export const addWorkoutEntry = (file: ExerciseFile, id: string, entry: WorkoutEntryRef): ExerciseFile =>
  withSession(file, id, (s) => (isFinished(s) || s.entries.some((e) => e.id === entry.id) ? s : { ...s, entries: [...s.entries, entry], updated: Date.now() }))

/** Remember the latest entry of an exercise (prefills the next session) */
export const rememberRecent = (file: ExerciseFile, trackerId: string, logId: string, at: number): ExerciseFile => {
  const prev = file.recent[trackerId]
  const first = Math.min(prev?.first ?? at, prev?.at ?? at, at)
  const next: RecentExercise = !prev || at >= prev.at ? { logId, at, first } : { ...prev, first }
  return { ...file, recent: { ...file.recent, [trackerId]: next } }
}

export const setTimeTracker = (file: ExerciseFile, trackerId: string | undefined): ExerciseFile => {
  const settings = { ...file.settings }
  if (trackerId) settings.timeTrackerId = trackerId
  else delete settings.timeTrackerId
  return { ...file, settings }
}

/** Finished workouts, newest first (discarded ones left out) */
export const pastSessions = (file: ExerciseFile): Array<WorkoutSession> =>
  Object.values(file.sessions)
    .filter((s) => !!s.endedAt && !s.discardedAt)
    .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))

export const upsertRoutine = (file: ExerciseFile, routine: Omit<WorkoutRoutine, 'created' | 'updated'> & { created?: number }, now: number): ExerciseFile => {
  if (!isRef(routine.timer)) throw new Error('A routine needs its Timer tracker')
  const prev = file.routines[routine.id]
  const next: WorkoutRoutine = {
    ...(prev || {}),
    ...routine,
    exercises: (routine.exercises || []).filter(isRef).filter((e, i, all) => all.findIndex((x) => x.tag === e.tag) === i),
    created: prev?.created ?? routine.created ?? now,
    updated: now,
  }
  return { ...file, routines: { ...file.routines, [routine.id]: next } }
}

/**
 * Removes the routine only: its Timer and Exercise trackers, their logs and past workouts
 * stay. Its id and the time go to deletedRoutines, so a restore cannot bring it back.
 */
export const removeRoutine = (file: ExerciseFile, id: string, now: number = Date.now()): ExerciseFile => {
  if (!file.routines[id]) return file
  const routines = { ...file.routines }
  delete routines[id]
  return { ...file, routines, deletedRoutines: { ...(file.deletedRoutines || {}), [id]: now } }
}

/** Routines in the order they were created */
export const routineList = (file: ExerciseFile): Array<WorkoutRoutine> => Object.values(file.routines || {}).sort((a, b) => a.created - b.created)

/** The latest finished workout of a routine */
export const lastRoutineSession = (file: ExerciseFile, routineId: string): WorkoutSession | undefined => pastSessions(file).find((s) => s.routineId === routineId)
