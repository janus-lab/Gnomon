// @vitest-environment jsdom
/**
 * Dashboard widgets for exercises and workouts (exercise-widgets.ts): an exercise measure is
 * a normal TrackableUsage, so Display Value, Bar/Line Chart and Min / Max draw it unchanged.
 */
import { describe, expect, it, vi } from 'vitest'
vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})
import TrackerClass from '../../modules/tracker/TrackerClass'
import { makeEntry, normalizeExerciseConfig } from './exercise-model'
import { exerciseMetricUsage, widgetMetricsFor, workoutsSummary } from './exercise-widgets'
import { emptyExerciseFile, finishWorkout, pauseWorkout, resumeWorkout, startWorkout, upsertRoutine } from './workout-model'

const DAY = 86400000
const T0 = new Date('2026-11-02T10:00:00').getTime()
const curls = new TrackerClass({ id: 'id-c', tag: 'curls', label: 'Curls', type: 'exercise', exercise: { measures: ['reps', 'weight'], sets: true, weightUnit: 'kg' } } as any)
const run = new TrackerClass({ id: 'id-r', tag: 'running', label: 'Running', type: 'exercise', exercise: { measures: ['distance', 'duration'], sets: false } } as any)
const log = (id: string, at: number, tracker: any, items: any[], units?: any) => {
  const entry = makeEntry(tracker, normalizeExerciseConfig(tracker.exercise), items)
  if (units) entry.units = units
  return { _id: id, end: at, note: `#${tracker.tag}(1)`, exercise: entry }
}

describe('exercise measures for widgets', () => {
  const logs = [
    log('a', T0, curls, [{ reps: 10, weight: 10 }, { reps: 8, weight: 12 }]),
    log('b', T0 + 2 * 3600000, curls, [{ reps: 10, weight: 14 }]), // same day, heavier
    log('c', T0 + DAY, curls, [{ reps: 12, weight: 22.05 }], { weight: 'lb' }), // entered in lb
    { _id: 'd', end: T0 + 2 * DAY, note: '#curls(30)' }, // typed in the note: no sets
  ]
  it('offers only what the exercise measures', () => {
    expect(widgetMetricsFor(normalizeExerciseConfig(curls.exercise)).map((m) => m.id)).toEqual(['topWeight', 'sets', 'volume', 'reps', 'bestReps'])
    expect(widgetMetricsFor(normalizeExerciseConfig(run.exercise)).map((m) => m.id)).toEqual(['distance', 'duration', 'pace'])
  })
  it('top weight: one value per entry, heaviest per day when grouped, in the tracker unit', () => {
    const u = exerciseMetricUsage(logs, curls, 'topWeight')!
    expect(u.values).toEqual([12, 14, 10]) // 22.05 lb = 10 kg
    expect(u.logs.map((l: any) => l._id)).toEqual(['a', 'b', 'c'])
    expect(u.byDay.values).toEqual([14, 10]) // max, not 26
    expect(u.max?.value).toBe(14)
    expect(u.totalDisplay).toBe(u.trackable.formatValue(14))
    expect(u.totalDisplay).toContain('kg')
    expect(u.trackable.label).toBe('Curls · Top weight')
  })
  it('volume and sets add up; pace averages; nothing measured → no usage', () => {
    expect(exerciseMetricUsage(logs, curls, 'volume')!.total).toBe(10 * 10 + 8 * 12 + 140 + 120)
    expect(exerciseMetricUsage(logs, curls, 'sets')!.byDay.values).toEqual([3, 1])
    const runs = [log('r1', T0, run, [{ distance: 5, duration: 1500 }]), log('r2', T0 + 3600000, run, [{ distance: 10, duration: 3300 }])]
    expect(exerciseMetricUsage(runs, run, 'pace')!.byDay.values).toEqual([315]) // (300 + 330) / 2 s per km
    expect(exerciseMetricUsage(runs, run, 'distance')!.total).toBe(15)
    expect(exerciseMetricUsage(runs, run, 'topWeight')).toBeUndefined()
    expect(exerciseMetricUsage([logs[3]], curls, 'reps')).toBeUndefined()
  })
  it('the tracker itself is not changed', () => {
    const before = JSON.stringify(curls)
    exerciseMetricUsage(logs, curls, 'topWeight')
    expect(JSON.stringify(curls)).toBe(before)
  })
})

describe('Workouts widget', () => {
  let f = upsertRoutine(emptyExerciseFile(), { id: 'r1', timer: { trackerId: 't', tag: 'upper_body' }, exercises: [] }, 0)
  f = finishWorkout(startWorkout(f, 'w1', T0, { routineId: 'r1' }), 'w1', T0 + 40 * 60000)
  f = startWorkout(f, 'w2', T0 + DAY)
  f = pauseWorkout(f, 'w2', T0 + DAY + 10 * 60000)
  f = resumeWorkout(f, 'w2', T0 + DAY + 20 * 60000)
  f = finishWorkout(f, 'w2', T0 + DAY + 30 * 60000)
  f = startWorkout(f, 'w3', T0 + 2 * DAY) // still running: not counted
  it('count, total and per-workout durations (pauses excluded) in the range', () => {
    const s = workoutsSummary(f, { start: T0 - DAY, end: T0 + 5 * DAY })
    expect([s.count, s.total, s.average, s.longest]).toEqual([2, 3600, 1800, 2400])
    expect(s.usage!.values).toEqual([2400, 1200])
    expect(s.usage!.trackable.formatValue(3600)).not.toBe('3600')
  })
  it('one routine, or a range without workouts', () => {
    expect(workoutsSummary(f, { start: 0, end: T0 + 5 * DAY }, { routineId: 'r1' }).count).toBe(1)
    const none = workoutsSummary(f, { start: T0 + 3 * DAY, end: T0 + 4 * DAY })
    expect(none.count).toBe(0)
    expect(none.usage).toBeUndefined()
  })
})
