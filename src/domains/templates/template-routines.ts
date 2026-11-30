/**
 * Workout routines in templates (pure functions; the install itself is in templates-svelte-helpers).
 *
 * A template carries routines as `routines: [{ id, timer: { trackerId, tag }, exercises: [...] }]`,
 * the same shape exercise.json uses, plus the routine's trackers in `trackables`.
 *
 * Installing only adds (like the rest of a template):
 * - a routine keeps its template id, so a routine already on the phone is kept and
 *   installing twice never makes two;
 * - its trackers are found by id, then tag, so a tracker already on the phone (with its
 *   history) is the one the routine uses;
 * - a routine whose Timer tag belongs to another kind of tracker is not added, and an
 *   exercise whose tag is not an Exercise tracker here is left out; both are reported.
 * Templates never carry history: no sessions, previous sets or running timers.
 */
import type TrackerClass from '../../modules/tracker/TrackerClass'
import { convertDistance, convertWeight, normalizeExerciseConfig, weightStep } from '../exercise/exercise-model'
import { upsertRoutine, type ExerciseFile, type TrackerRef, type WorkoutRoutine } from '../exercise/workout-model'
import { resolveTracker, trackerIndex } from '../plan/plan-trackers'

export type TemplateRoutine = { id: string; timer: TrackerRef; exercises: Array<TrackerRef> }

type TrackerMap = { [tag: string]: TrackerClass }

const isRef = (r: any): r is TrackerRef => !!r && typeof r === 'object' && typeof r.tag === 'string' && !!r.tag
const ref = (r: TrackerRef): TrackerRef => (r.trackerId ? { trackerId: r.trackerId, tag: r.tag } : ({ tag: r.tag } as TrackerRef))

/** Routines stored in a template, in a usable shape (anything broken is left out) */
export const normalizeTemplateRoutines = (raw: any): Array<TemplateRoutine> =>
  (Array.isArray(raw) ? raw : [])
    .filter((r) => r && typeof r.id === 'string' && r.id && isRef(r.timer))
    .map((r) => ({ id: r.id, timer: ref(r.timer), exercises: (Array.isArray(r.exercises) ? r.exercises : []).filter(isRef).map(ref) }))

/** A routine as a template stores it: no dates, no other fields */
export const routineForTemplate = (routine: WorkoutRoutine): TemplateRoutine => ({
  id: routine.id,
  timer: ref(routine.timer),
  exercises: (routine.exercises || []).filter(isRef).map(ref),
})

/** The trackers a routine needs (its Timer first), as they are now */
export const routineTrackers = (routine: TemplateRoutine | WorkoutRoutine, trackers: TrackerMap): Array<TrackerClass> => {
  const index = trackerIndex(trackers as any)
  return [routine.timer, ...(routine.exercises || [])]
    .map((r) => resolveTracker({ trackerId: r.trackerId, trackerTag: r.tag }, index))
    .filter((t, i, all): t is TrackerClass => !!t && all.findIndex((x) => x?.tag === t.tag) === i)
}

/** Tags a template's routines use (for "Used by a routine") */
export const routineTags = (routines: Array<TemplateRoutine>): Set<string> => {
  const tags = new Set<string>()
  normalizeTemplateRoutines(routines).forEach((r) => [r.timer, ...r.exercises].forEach((x) => tags.add(x.tag)))
  return tags
}

/**
 * A tracker as a template carries it: without a running Timer's state (a template saved
 * while a timer runs would otherwise install a running timer) and without the date an
 * Exercise tracker became one (`since`, the earliest day its analytics read).
 */
export const cleanTemplateTracker = <T extends { [key: string]: any }>(raw: T): T => {
  if (!raw || typeof raw !== 'object') return raw
  const t: any = { ...raw }
  delete t.started
  delete t.timeTracked
  if (t.exercise && typeof t.exercise === 'object') {
    const { since, ...rest } = t.exercise
    t.exercise = rest
  }
  return t
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step

/** An Exercise tracker in the phone's units (Metric / Imperial), its defaults converted */
export const exerciseInUnits = <T extends { [key: string]: any }>(raw: T, useMetric: boolean): T => {
  if (!raw || raw.type !== 'exercise' || !raw.exercise) return raw
  const c = normalizeExerciseConfig(raw.exercise)
  const weightUnit = useMetric ? 'kg' : 'lb'
  const distanceUnit = useMetric ? 'km' : 'mi'
  const defaults = { ...c.defaults }
  if (c.weightUnit !== weightUnit && defaults.weight) defaults.weight = roundTo(convertWeight(defaults.weight, c.weightUnit, weightUnit), weightStep(weightUnit))
  if (c.distanceUnit !== distanceUnit && defaults.distance) defaults.distance = Math.round(convertDistance(defaults.distance, c.distanceUnit, distanceUnit) * 10) / 10
  return { ...raw, exercise: { ...c, weightUnit, distanceUnit, defaults } }
}

export type RoutineInstallPlan = {
  /** New routines, their trackers resolved to the ones on the phone */
  add: Array<TemplateRoutine>
  /** Already on the phone (same id): kept as they are */
  kept: Array<string>
  /** Not added, with the reason */
  skipped: Array<{ id: string; name: string; reason: string }>
  /** Exercises left out of an added routine, with the reason */
  dropped: Array<{ id: string; name: string; tag: string; reason: string }>
}

const kindOf = (t: TrackerClass) => (t.type === 'tick' ? 'Tick' : t.type === 'value' ? 'Value' : t.type === 'range' ? 'Range' : t.type === 'note' ? 'Combo' : `${t.type || 'other'}`.replace(/^./, (c) => c.toUpperCase()))

/**
 * What installing these routines does, given exercise.json and the trackers that will be
 * on the phone (the phone's own trackers win over the template's, as in add-missing).
 */
export const planRoutineInstall = (routines: Array<TemplateRoutine>, file: ExerciseFile, trackers: TrackerMap): RoutineInstallPlan => {
  const index = trackerIndex(trackers as any)
  const find = (r: TrackerRef) => resolveTracker({ trackerId: r.trackerId, trackerTag: r.tag }, index)
  const result: RoutineInstallPlan = { add: [], kept: [], skipped: [], dropped: [] }
  normalizeTemplateRoutines(routines).forEach((r) => {
    if (file.routines[r.id]) {
      result.kept.push(r.id)
      return
    }
    const timer = find(r.timer)
    const name = timer?.label || r.timer.tag
    if (!timer) return result.skipped.push({ id: r.id, name, reason: `its Timer tracker #${r.timer.tag} is missing` })
    if (timer.type !== 'timer') return result.skipped.push({ id: r.id, name, reason: `#${timer.tag} is already a ${kindOf(timer)} tracker on this phone` })
    const exercises: Array<TrackerRef> = []
    r.exercises.forEach((e) => {
      const t = find(e)
      if (!t) result.dropped.push({ id: r.id, name, tag: e.tag, reason: 'it is missing' })
      else if (t.type !== 'exercise') result.dropped.push({ id: r.id, name, tag: e.tag, reason: `it is a ${kindOf(t)} tracker on this phone` })
      else if (!exercises.some((x) => x.tag === t.tag)) exercises.push({ trackerId: t.id, tag: t.tag })
    })
    result.add.push({ id: r.id, timer: { trackerId: timer.id, tag: timer.tag }, exercises })
  })
  return result
}

/** exercise.json with the planned routines added (one already there, even if added meanwhile, is kept) */
export const addTemplateRoutines = (file: ExerciseFile, add: Array<TemplateRoutine>, now: number): ExerciseFile =>
  add.reduce((f, r) => (f.routines[r.id] ? f : upsertRoutine(f, { id: r.id, timer: r.timer, exercises: r.exercises }, now)), file)

/** One readable line per problem, for the result message */
export const describeRoutineProblems = (plan: RoutineInstallPlan): Array<string> => [
  ...plan.skipped.map((s) => `${s.name} was not added: ${s.reason}.`),
  ...plan.dropped.map((d) => `${d.name}: left out #${d.tag}, ${d.reason}.`),
]

/** What "Save as template" on a routine starts with: the routine and its trackers, nothing else */
export const routineTemplateStarter = (routine: TemplateRoutine | WorkoutRoutine, trackers: TrackerMap) => {
  const [timer, ...rest] = routineTrackers(routine, trackers)
  const exercises = rest.filter((t) => t.type === 'exercise')
  const name = timer?.label || routine.timer.tag
  return {
    name,
    description: exercises.length ? `${name}: ${exercises.map((t) => t.label || t.tag).join(', ')}` : `${name} workout routine`,
    trackables: [timer, ...exercises].filter(Boolean).map((t) => (t as TrackerClass).toTrackable()),
    routines: [routineForTemplate({ ...routine, exercises: exercises.map((t) => ({ trackerId: t.id, tag: t.tag })) } as WorkoutRoutine)],
  }
}
