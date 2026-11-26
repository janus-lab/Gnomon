/**
 * ExerciseStore: exercise.json (workout sessions, previous-session pointers, settings).
 * Same rules as PlanStore: loaded once, every change through one queue, shown only after
 * the write succeeded, writes refused when the file could not be read.
 * The exercise sets themselves are on their logs (log.exercise), not here.
 */
import { get, writable } from 'svelte/store'
import Storage from '../storage/storage'
import NPaths from '../../paths'
import { getBookIdFromDate } from '../ledger/ledger-books-to-get'
import extractor from '../../utils/extract/extract'
import { activeSession, addWorkoutEntry, emptyExerciseFile, finishWithTimerLog, normalizeExerciseFile, rememberRecent, type ExerciseFile } from './workout-model'
import { readEntry, type ExerciseEntry } from './exercise-model'

export type ExerciseStoreState = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  file: ExerciseFile
  error?: string
}

export const exercisePath = () => NPaths.storage.exercise()

export const ExerciseStore = writable<ExerciseStoreState>({ status: 'idle', file: emptyExerciseFile() })

let loading: Promise<ExerciseFile> | undefined
let queue: Promise<any> = Promise.resolve()

// Every stored log passes LedgerStore's onLogSaved hook, whichever screen saved it.
// Registered on first use, not at import: LedgerStore and the tracker input import each
// other indirectly, and a top-level call would run before LedgerStore exists.
// LedgerStore is imported when first needed, so loading this module never changes the
// order in which the app's storage modules start.
const ledger = async () => (await import('../ledger/LedgerStore')).LedgerStore
let hooked: Promise<void> | undefined
const hookLedger = () =>
  (hooked =
    hooked ||
    ledger().then((L) => {
      L.hook('onLogSaved', (log: any) => {
        if (log?.exercise) exerciseLogSaved(log)
        else if (log?.note) timerLogSaved(log)
      })
    }))

export const loadExercise = async (force: boolean = false): Promise<ExerciseFile> => {
  await hookLedger()
  const state = get(ExerciseStore)
  if (!force && state.status === 'ready') return state.file
  if (!force && loading) return loading
  ExerciseStore.update((s) => ({ ...s, status: 'loading' }))
  loading = (async () => {
    try {
      const file = normalizeExerciseFile(await Storage.getStrict(exercisePath()))
      ExerciseStore.set({ status: 'ready', file })
      return file
    } catch (e: any) {
      const error = `Workouts could not be loaded (${e?.message || e}). Nothing was changed.`
      ExerciseStore.set({ status: 'error', file: emptyExerciseFile(), error })
      throw new Error(error)
    } finally {
      loading = undefined
    }
  })()
  return loading
}

/** Change exercise.json; resolves with the stored file, rejects (nothing changed) when the write fails */
export const updateExercise = (change: (file: ExerciseFile) => ExerciseFile): Promise<ExerciseFile> => {
  const run = async () => {
    await loadExercise()
    const state = get(ExerciseStore)
    if (state.status !== 'ready') throw new Error(state.error || 'Workouts are not loaded')
    const next = change(state.file)
    if (next === state.file) return next
    await Storage.put(exercisePath(), next)
    ExerciseStore.set({ status: 'ready', file: next })
    return next
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}

/**
 * After a log with exercise sets was stored: remember it as the exercise's previous
 * session and add it to its workout. The log is already safe; a failure here only
 * costs the prefill or the workout's list, so it is reported, not thrown.
 */
export const exerciseLogSaved = async (log: { _id?: string; end?: any; exercise?: ExerciseEntry }): Promise<boolean> => {
  const entry = readEntry(log?.exercise)
  if (!entry || !log._id) return false
  const at = new Date(log.end || Date.now()).getTime()
  try {
    await updateExercise((f) => {
      let next = rememberRecent(f, entry.trackerId, log._id, at)
      if (entry.workout && next.sessions[entry.workout]) {
        next = addWorkoutEntry(next, entry.workout, { id: log._id, trackerId: entry.trackerId, at })
      }
      return next
    })
    return true
  } catch (e) {
    console.error('The exercise was saved, but its workout/previous-session note was not', e)
    return false
  }
}

// Trackers by id, read when needed (TrackerStore is not imported at load: see ledger())
const currentTagOf = async (trackerId: string): Promise<string | undefined> => {
  try {
    const { TrackerStore } = await import('../tracker/TrackerStore')
    const all: any = get(TrackerStore) || {}
    return (Object.values(all) as Array<any>).filter((t) => t?.id === trackerId).pop()?.tag
  } catch (e) {
    return undefined
  }
}
// The workout ended with a time saved elsewhere (typed in the note box, say): its Timer
// must not keep counting. Its own Stop + Save already reset it. Best effort, like every
// Timer write of a workout.
const resetIfRunning = async (trackerId: string) => {
  try {
    const { TrackerStore, resetTimer } = await import('../tracker/TrackerStore')
    const t = (Object.values(get(TrackerStore) || {}) as Array<any>).filter((x) => x?.id === trackerId).pop()
    if (t?.started) await resetTimer(t)
  } catch (e) {
    console.error('Could not reset the workout timer', e)
  }
}
const escapeTag = (tag: string) => tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A log of the running workout's Timer tracker was stored from somewhere else (its button
 * on the board: Stop, Save). That log is the workout's time: the workout ends with it, so
 * Finish never records a second one.
 * Only a time for this workout counts: the Timer's tag with a value (`#tag(seconds)`, as
 * a stopped timer saves it), on a log that ends after the workout started. A note that
 * just mentions the tag ("felt strong after #upper_body") or a time back-filled for
 * another day leaves the workout running. The tag may have been renamed since the start.
 */
export const timerLogSaved = async (log: { _id?: string; note?: string; end?: any }): Promise<boolean> => {
  if (!log?._id) return false
  let file: ExerciseFile
  try {
    file = await loadExercise()
  } catch (e) {
    return false
  }
  const s = activeSession(file)
  if (!s?.timer) return false
  const note = log.note || ''
  const tags = [s.timer.tag]
  const renamed = await currentTagOf(s.timer.trackerId)
  if (renamed && renamed !== s.timer.tag) tags.push(renamed)
  const token = extractor.parse(note).find((t: any) => t.type === 'tracker' && tags.includes(t.id))
  if (!token || !new RegExp(`#${escapeTag(token.id)}\\(`, 'i').test(note)) return false
  const end = new Date(log.end || Date.now()).getTime()
  if (!(end >= s.startedAt - 60000)) return false
  const seconds = Number(token.value) || 0
  try {
    await updateExercise((f) => (activeSession(f)?.id === s.id ? finishWithTimerLog(f, s.id, Date.now(), { logId: log._id, seconds, end }) : f))
    await resetIfRunning(s.timer.trackerId)
    return true
  } catch (e) {
    console.error('The timer was saved, but the workout could not be ended with it', e)
    return false
  }
}

/** A stored log by id and time (one book read), or null */
export const readLogAt = async (id: string, at: number): Promise<any | null> => {
  try {
    return await (await ledger()).getLog(id, getBookIdFromDate(new Date(at)))
  } catch (e) {
    return null // no book for that date
  }
}

/** The exercise's previous entry (for prefilling), or undefined */
export const previousEntry = async (trackerId: string): Promise<ExerciseEntry | undefined> => {
  try {
    const file = await loadExercise()
    const recent = file.recent[trackerId]
    if (!recent) return undefined
    const log = await readLogAt(recent.logId, recent.at)
    return readEntry(log?.exercise)
  } catch (e) {
    return undefined
  }
}

/** Tests: forget the loaded copy (as after a restart) */
export const resetExerciseStore = () => {
  loading = undefined
  queue = Promise.resolve()
  ExerciseStore.set({ status: 'idle', file: emptyExerciseFile() })
}
