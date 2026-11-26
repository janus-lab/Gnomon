/**
 * Opening the exercise logger. getTrackerInputAsString (the input every tap uses) calls
 * openExerciseLogger for Exercise trackers instead of the generic input, and builds the
 * note the same way as for any tracker: `#tag(value)` + summary + the tracker's include.
 * The structured sets travel with the result as `exercise` and are put on the log by the
 * caller that saves it (onTrackerTap, Plan).
 */
import { openModal } from '../../components/backdrop/BackdropStore2'
import type TrackerClass from '../../modules/tracker/TrackerClass'
import ExerciseLogger from './exercise-logger.svelte'
import { makeEntry, normalizeExerciseConfig, primaryValue, summaryText, type ExerciseConfig, type ExerciseEntry, type ExerciseSet } from './exercise-model'
import { ExerciseStore, loadExercise, previousEntry } from './ExerciseStore'
import { activeSession, type WorkoutSession } from './workout-model'
import { get } from 'svelte/store'

export type ExerciseLoggerResult = { items: Array<ExerciseSet>; workout?: string }

export type ExerciseLoggerPayload = {
  tracker: TrackerClass
  config: ExerciseConfig
  mode: 'log' | 'add' | 'edit'
  previous?: ExerciseEntry
  previousAt?: number
  entry?: ExerciseEntry
  workout?: WorkoutSession
  nextLabel?: string
  onSave?: (items: Array<ExerciseSet>) => Promise<any>
  onDone: (result: ExerciseLoggerResult | undefined) => void
}

export type ExerciseInputResponse = {
  tracker: TrackerClass
  value: number
  suffix: string
  action: 'save' | 'add'
  exercise: ExerciseEntry
}

export const isExerciseTracker = (t: any): boolean => t?.type === 'exercise'

const position = () => (window.document.body.clientWidth > 500 ? 'center' : 'bottom')

export const openLogger = (payload: Omit<ExerciseLoggerPayload, 'onDone'>): Promise<ExerciseLoggerResult | undefined> =>
  new Promise((resolve) => {
    openModal({
      id: `exercise-logger-${payload.tracker.id}-${payload.mode}`,
      component: ExerciseLogger,
      componentProps: { payload: { ...payload, onDone: resolve } },
      position: position(),
      onClose: () => resolve(undefined),
    } as any)
  })

/** The exercise input for a tap: resolves with the note parts and the entry, or undefined (closed) */
export const openExerciseLogger = async (props: { tracker: TrackerClass; allowSave?: boolean; nextLabel?: string }): Promise<ExerciseInputResponse | undefined> => {
  const tracker = props.tracker
  const config = normalizeExerciseConfig(tracker.exercise)
  let workout: WorkoutSession | undefined
  try {
    workout = activeSession(await loadExercise())
  } catch (e) {
    workout = undefined // workouts unreadable: log the exercise on its own
  }
  const previous = await previousEntry(tracker.id)
  const previousAt = get(ExerciseStore).file.recent[tracker.id]?.at
  const mode = props.allowSave === false ? 'add' : 'log'
  const result = await openLogger({ tracker, config, mode, previous, previousAt, workout, nextLabel: props.nextLabel })
  if (!result || !result.items.length) return undefined
  const exercise = makeEntry(tracker as any, config, result.items, mode === 'log' ? result.workout : undefined)
  return {
    tracker,
    value: primaryValue(exercise),
    suffix: summaryText(exercise),
    action: mode === 'log' ? 'save' : 'add',
    exercise,
  }
}
