/**
 * Exercise trackers and workouts: configurations, sets, totals, note text, analytics,
 * workout time from timestamps (pure functions).
 */
import TrackerClass from '../../modules/tracker/TrackerClass'
import { describe, expect, it } from 'vitest'
import {
  cleanSets,
  entryTotals,
  makeEntry,
  normalizeExerciseConfig,
  primaryUom,
  primaryValue,
  startingSets,
  summaryText,
  entryNoteChunk,
  type ExerciseConfig,
} from './exercise-model'
import { exerciseSessions, metricsFor, personalRecords, progression, summarize } from './exercise-stats'
import {
  activeSession,
  addWorkoutEntry,
  discardWorkout,
  elapsedMs,
  emptyExerciseFile,
  upsertRoutine,
  removeRoutine,
  routineList,
  lastRoutineSession,
  finishWithTimerLog,
  finishWorkout,
  normalizeExerciseFile,
  pastSessions,
  pauseWorkout,
  rememberRecent,
  resumeWorkout,
  startWorkout,
} from './workout-model'
import { smartMerge } from '../storage/smart-merge'

const curls = normalizeExerciseConfig({ measures: ['reps', 'weight'], sets: true, defaults: { sets: 3, reps: 12, weight: 10 } })
const pushups = normalizeExerciseConfig({ measures: ['reps'], sets: true })
const plank = normalizeExerciseConfig({ measures: ['duration'], sets: true, defaults: { sets: 3, duration: 45 } })
const running = normalizeExerciseConfig({ measures: ['distance', 'duration'], sets: false })
const cycling = normalizeExerciseConfig({ measures: ['distance', 'duration'], distanceUnit: 'mi' })
const T = { id: 't-curls', tag: 'curls' }

describe('exercise configurations', () => {
  it('each exercise keeps only its measurements; sets are optional', () => {
    expect(curls).toMatchObject({ measures: ['reps', 'weight'], sets: true, weightUnit: 'kg' })
    expect(pushups).toMatchObject({ measures: ['reps'], sets: true })
    expect(plank).toMatchObject({ measures: ['duration'], sets: true })
    expect(running).toMatchObject({ measures: ['distance', 'duration'], sets: false, distanceUnit: 'km' })
    expect(cycling).toMatchObject({ sets: false, distanceUnit: 'mi' }) // distance without "sets" given: one activity
  })

  it('repairs stored configs: unknown measurements dropped, nothing chosen = reps + weight, unknown fields kept', () => {
    expect(normalizeExerciseConfig({ measures: ['laps', 'reps'], future: 1 })).toMatchObject({ measures: ['reps'], future: 1 })
    expect(normalizeExerciseConfig(undefined).measures).toEqual(['reps', 'weight'])
    expect(normalizeExerciseConfig({ measures: ['reps'], defaults: { reps: -3, sets: 'x' } }).defaults).toEqual({})
  })

  it('the note value and unit follow the main measurement', () => {
    expect(primaryUom(curls)).toBe('reps')
    expect(primaryUom(running)).toBe('km')
    expect(primaryUom(cycling)).toBe('mile')
    expect(primaryUom(plank)).toBe('timer')
    expect(primaryUom(normalizeExerciseConfig({ measures: ['weight'], weightUnit: 'lb' }))).toBe('pound')
  })
})

describe('the tracker shows exercise values in the right unit', () => {
  it('a Timed exercise stored with uom num (editor bug) reads as a timer: 70 s shows as time, not "70"', () => {
    const plank = new TrackerClass({ tag: 'plank', type: 'exercise', uom: 'num', math: 'mean', exercise: { measures: ['duration'], sets: true } } as any)
    expect(plank.uom).toBe('timer')
    expect(plank.math).toBe('sum')
    expect(plank.displayValue(70)).toBe(new TrackerClass({ tag: 't', type: 'timer', uom: 'timer' } as any).displayValue(70))
    expect(plank.displayValue(70)).not.toBe('70')
    expect(new TrackerClass({ tag: 'run', type: 'exercise', uom: 'num', exercise: { measures: ['distance', 'duration'], sets: false, distanceUnit: 'mi' } } as any).uom).toBe('mile')
    expect(new TrackerClass({ tag: 'curls', type: 'exercise', uom: 'kg', exercise: { measures: ['reps', 'weight'] } } as any).uom).toBe('reps')
  })
  it('a weight-only exercise averages the day (two 80 kg entries are 80 kg, not 160)', () => {
    const press = new TrackerClass({ tag: 'press', type: 'exercise', exercise: { measures: ['weight'], sets: true } } as any)
    expect([press.uom, press.math]).toEqual(['kg', 'mean'])
    // the others still add up
    expect(new TrackerClass({ tag: 'curls', type: 'exercise', exercise: { measures: ['reps', 'weight'] } } as any).math).toBe('sum')
    expect(new TrackerClass({ tag: 'run', type: 'exercise', exercise: { measures: ['distance', 'duration'] } } as any).math).toBe('sum')
  })
  it('other tracker types keep their own unit and math', () => {
    const water = new TrackerClass({ tag: 'water', type: 'value', uom: 'cup', math: 'mean' } as any)
    expect([water.uom, water.math]).toEqual(['cup', 'mean'])
    expect(new TrackerClass({ tag: 'x', type: 'value', uom: 'num', exercise: { measures: ['duration'] } } as any).uom).toBe('num')
  })
})

describe('sets and starting values', () => {
  it('defaults: the configured number of sets with the default values', () => {
    expect(startingSets(curls)).toEqual([
      { reps: 12, weight: 10 },
      { reps: 12, weight: 10 },
      { reps: 12, weight: 10 },
    ])
    expect(startingSets(running)).toEqual([{ distance: 5, duration: 60 }])
  })

  it('the previous session is the starting point (only what differs needs changing)', () => {
    const prev = makeEntry(T, curls, [
      { reps: 15, weight: 10 },
      { reps: 15, weight: 10 },
      { reps: 15, weight: 10 },
    ])
    expect(startingSets(curls, prev)).toEqual(prev.items)
    expect(startingSets(curls, prev, true)).toEqual(startingSets(curls)) // "Start from my defaults"
  })

  it('a previous session in other units is converted; new measurements get defaults', () => {
    const prev = makeEntry(T, normalizeExerciseConfig({ measures: ['reps', 'weight'], weightUnit: 'lb' }), [{ reps: 10, weight: 22.05 }])
    const now = normalizeExerciseConfig({ measures: ['reps', 'weight', 'duration'], defaults: { duration: 30 } })
    expect(startingSets(now, prev)).toEqual([{ reps: 10, weight: 10, duration: 30 }])
  })

  it('cleaning: only measured fields, numbers, empty sets dropped, a weight alone is not a set', () => {
    expect(cleanSets([{ reps: '17', weight: '10,5', distance: 3 }, { reps: '', weight: 10 }, {}], curls)).toEqual([{ reps: 17, weight: 10.5 }])
    expect(cleanSets([{ distance: 5 }, { distance: 6 }], running)).toEqual([{ distance: 5 }]) // one activity
    expect(cleanSets([{ reps: -1 }, { reps: 2.6 }], pushups)).toEqual([{ reps: 3 }])
  })
})

describe('totals and note text', () => {
  it('weighted: volume = weight × reps summed over sets; best set = heaviest', () => {
    const e = makeEntry(T, curls, [
      { reps: 17, weight: 10 },
      { reps: 15, weight: 12.5 },
      { reps: 12, weight: 15 },
    ])
    const t = entryTotals(e)
    expect(t).toMatchObject({ sets: 3, reps: 44, volume: 170 + 187.5 + 180, maxWeight: 15, bestSet: { reps: 12, weight: 15 } })
    expect(primaryValue(e)).toBe(44)
    expect(summaryText(e)).toBe('3 sets, 17/15/12 reps, 10/12.5/15 kg')
  })

  it('identical sets read as "3 × 17 reps, 10 kg"; the note is #tag(total reps) + summary', () => {
    const e = makeEntry(T, curls, [1, 2, 3].map(() => ({ reps: 17, weight: 10 })))
    expect(summaryText(e)).toBe('3 × 17 reps, 10 kg')
    expect(entryNoteChunk('curls', e)).toBe('#curls(51) 3 × 17 reps, 10 kg')
  })

  it('no volume without weight; plank and push-ups add up their own measurement', () => {
    const p = makeEntry({ id: 'p', tag: 'pushups' }, pushups, [{ reps: 20 }, { reps: 18 }])
    expect(entryTotals(p).volume).toBeUndefined()
    expect(summaryText(p)).toBe('2 sets, 20/18 reps')
    const pl = makeEntry({ id: 'pl', tag: 'plank' }, plank, [{ duration: 60 }, { duration: 60 }, { duration: 60 }])
    expect(entryTotals(pl)).toMatchObject({ sets: 3, duration: 180 })
    expect(entryTotals(pl).volume).toBeUndefined()
    expect(summaryText(pl)).toBe('3 × 1:00')
    expect(primaryValue(pl)).toBe(180)
  })

  it('running: one activity with distance, time and pace', () => {
    const r = makeEntry({ id: 'r', tag: 'running' }, running, [{ distance: 5.2, duration: 28 * 60 + 30 }])
    expect(entryTotals(r)).toMatchObject({ sets: 1, distance: 5.2, duration: 1710, pace: 329 })
    expect(entryNoteChunk('running', r)).toBe('#running(5.2) 5.2 km in 28:30, 5:29 per km')
  })

  it('note text never contains characters the note parser reads as trackers, people or context', () => {
    const texts = [
      summaryText(makeEntry(T, curls, [{ reps: 8, weight: 100 }, { reps: 6, weight: 102.5 }])),
      summaryText(makeEntry({ id: 'r', tag: 'r' }, cycling, [{ distance: 20.4, duration: 3700 }])),
      summaryText(makeEntry({ id: 'p', tag: 'p' }, plank, [{ duration: 30 }, { duration: 45 }])),
    ]
    texts.forEach((t) => expect(t).not.toMatch(/[#@+^()]/))
  })
})

describe('analytics from structured entries', () => {
  const day = (d: number) => new Date(2026, 10, d, 18).getTime()
  const log = (id: string, d: number, items: any[], config: ExerciseConfig = curls, tracker = T) => ({ _id: id, end: day(d), note: '', exercise: makeEntry(tracker, config, items) })
  const logs = [
    log('a', 2, [{ reps: 12, weight: 10 }, { reps: 12, weight: 10 }, { reps: 12, weight: 10 }]),
    log('b', 5, [{ reps: 15, weight: 10 }, { reps: 15, weight: 10 }, { reps: 15, weight: 10 }]),
    log('c', 9, [{ reps: 10, weight: 12.5 }, { reps: 8, weight: 12.5 }]),
    { _id: 'plain', end: day(9), note: '#curls(20)' }, // typed in the note box: no sets, ignored
    log('other', 9, [{ reps: 50 }], pushups, { id: 'p', tag: 'pushups' }),
  ]

  it('sessions, sets, reps, volume, top weight and frequency', () => {
    const sessions = exerciseSessions(logs, T, curls)
    expect(sessions.map((s) => s.logId)).toEqual(['a', 'b', 'c'])
    const s = summarize(sessions, curls, { start: day(1), end: day(15) })
    expect(s).toMatchObject({ sessions: 3, days: 3, sets: 8, reps: 99, volume: 360 + 450 + 225, maxWeight: 12.5, perWeek: 1.5 })
  })

  it('progression per session and personal records', () => {
    const sessions = exerciseSessions(logs, T, curls)
    expect(progression(sessions, 'topWeight').map((p) => p.value)).toEqual([10, 10, 12.5])
    expect(progression(sessions, 'volume').map((p) => p.value)).toEqual([360, 450, 225])
    const prs = Object.fromEntries(personalRecords(sessions, curls).map((r) => [r.id, r]))
    expect(prs.heaviest).toMatchObject({ value: '10 × 12.5 kg', logId: 'c' })
    expect(prs.volume).toMatchObject({ value: '450 kg', logId: 'b' })
    expect(prs.bestReps).toMatchObject({ value: '15 reps', logId: 'b' })
    expect(metricsFor(curls).map((m) => m.id)).toEqual(['topWeight', 'volume', 'reps', 'bestReps'])
  })

  it('unweighted exercises offer no volume; distance exercises get distance, time and pace', () => {
    expect(metricsFor(pushups).map((m) => m.id)).toEqual(['reps', 'bestReps'])
    expect(metricsFor(running).map((m) => m.id)).toEqual(['distance', 'duration', 'pace'])
    const runs = [
      log('r1', 3, [{ distance: 5, duration: 1500 }], running, { id: 'r', tag: 'running' }),
      log('r2', 6, [{ distance: 10, duration: 3300 }], running, { id: 'r', tag: 'running' }),
    ]
    const sessions = exerciseSessions(runs, { id: 'r', tag: 'running' }, running)
    expect(summarize(sessions, running).volume).toBeUndefined()
    const prs = Object.fromEntries(personalRecords(sessions, running).map((r) => [r.id, r]))
    expect(prs.distance.logId).toBe('r2')
    expect(prs.pace).toMatchObject({ logId: 'r1', value: '5:00 /km' })
  })

  it('three years of sessions (about 650 × 5 sets) are analysed quickly', () => {
    const many = Array.from({ length: 650 }, (_, i) =>
      ({ _id: `m${i}`, end: day(1) + i * 40 * 3600000, note: '', exercise: makeEntry(T, curls, Array.from({ length: 5 }, (_, k) => ({ reps: 8 + ((i + k) % 5), weight: 10 + (i % 20) * 2.5 }))) })
    )
    const t0 = performance.now()
    const sessions = exerciseSessions(many, T, curls)
    summarize(sessions, curls, { start: day(1), end: day(1) + 650 * 40 * 3600000 })
    personalRecords(sessions, curls)
    metricsFor(curls).forEach((m) => progression(sessions, m.id))
    const ms = performance.now() - t0
    expect(sessions).toHaveLength(650)
    expect(ms).toBeLessThan(250) // Node on the build machine, not a phone
  })

  it('entries in other units are converted to the tracker units', () => {
    const lb = normalizeExerciseConfig({ measures: ['reps', 'weight'], weightUnit: 'lb' })
    const sessions = exerciseSessions([log('x', 2, [{ reps: 5, weight: 22.0462 }], lb)], T, curls)
    expect(sessions[0].totals.maxWeight).toBe(10)
  })
})

describe('workout sessions: elapsed time from stored timestamps', () => {
  const t0 = Date.UTC(2026, 10, 26, 16, 0)
  const min = 60000

  it('running, paused, resumed and finished', () => {
    let f = startWorkout(emptyExerciseFile(), 'w1', t0)
    expect(elapsedMs(activeSession(f)!, t0 + 10 * min)).toBe(10 * min)
    f = pauseWorkout(f, 'w1', t0 + 10 * min)
    expect(elapsedMs(f.sessions.w1, t0 + 14 * min)).toBe(10 * min) // stands still while paused
    f = resumeWorkout(f, 'w1', t0 + 15 * min)
    expect(elapsedMs(f.sessions.w1, t0 + 20 * min)).toBe(15 * min)
    f = finishWorkout(f, 'w1', t0 + 40 * min)
    expect(f.sessions.w1).toMatchObject({ startedAt: t0, endedAt: t0 + 40 * min, pausedMs: 5 * min })
    expect(elapsedMs(f.sessions.w1, t0 + 999 * min)).toBe(35 * min)
    expect(activeSession(f)).toBeUndefined()
    expect(pastSessions(f).map((s) => s.id)).toEqual(['w1'])
  })

  it('finishing while paused ends at the pause; one workout at a time; discard keeps nothing active', () => {
    let f = startWorkout(emptyExerciseFile(), 'w1', t0)
    expect(() => startWorkout(f, 'w2', t0 + 1)).toThrow()
    f = pauseWorkout(f, 'w1', t0 + 30 * min)
    f = finishWorkout(f, 'w1', t0 + 90 * min, { trackerId: 'tt', tag: 'workout', logId: 'L1' })
    expect(f.sessions.w1.endedAt).toBe(t0 + 30 * min)
    expect(f.sessions.w1.time).toMatchObject({ seconds: 1800, state: 'pending', logId: 'L1' })
    f = startWorkout(f, 'w2', t0 + 100 * min)
    f = discardWorkout(f, 'w2', t0 + 101 * min)
    expect(activeSession(f)).toBeUndefined()
    expect(pastSessions(f).map((s) => s.id)).toEqual(['w1'])
  })

  it('entries are listed once; the previous session per exercise is the latest', () => {
    let f = startWorkout(emptyExerciseFile(), 'w1', t0)
    f = addWorkoutEntry(f, 'w1', { id: 'L1', trackerId: 't', at: t0 })
    f = addWorkoutEntry(f, 'w1', { id: 'L1', trackerId: 't', at: t0 })
    expect(f.sessions.w1.entries).toHaveLength(1)
    f = rememberRecent(f, 't', 'L2', t0 + 10)
    f = rememberRecent(f, 't', 'L0', t0 - 10) // an older entry (retrospective) does not replace it
    expect(f.recent.t).toEqual({ logId: 'L2', at: t0 + 10, first: t0 - 10 })
  })

  it('merging an older backup never makes a finished workout active again', () => {
    const older = startWorkout(emptyExerciseFile(), 'w1', t0)
    const current = finishWorkout(addWorkoutEntry(older, 'w1', { id: 'L1', trackerId: 't', at: t0 }), 'w1', t0 + 3600000)
    const merged = normalizeExerciseFile(smartMerge(JSON.parse(JSON.stringify(current)), JSON.parse(JSON.stringify(older))))
    expect(activeSession(merged)).toBeUndefined()
    expect(merged.sessions.w1.entries).toHaveLength(1)
  })

  it('rejects files that are not exercise data', () => {
    expect(() => normalizeExerciseFile([1, 2])).toThrow()
    expect(() => normalizeExerciseFile('x')).toThrow()
    expect(normalizeExerciseFile(null)).toEqual(emptyExerciseFile())
  })
})

describe('routines in exercise.json', () => {
  const T = { trackerId: 'id-ub', tag: 'upper_body' }
  const C = { trackerId: 'id-c', tag: 'curls' }
  const P = { trackerId: 'id-p', tag: 'pushups' }
  it('stored by id with tracker references; duplicates and broken references dropped; created kept on change', () => {
    let f = upsertRoutine(emptyExerciseFile(), { id: 'r1', timer: T, exercises: [C, P, C, { tag: '' } as any] }, 1000)
    expect(f.routines.r1).toEqual({ id: 'r1', timer: T, exercises: [C, P], created: 1000, updated: 1000 })
    f = upsertRoutine(f, { id: 'r1', timer: T, exercises: [P] }, 2000)
    expect(f.routines.r1).toMatchObject({ exercises: [P], created: 1000, updated: 2000 })
    expect(() => upsertRoutine(f, { id: 'r2', timer: undefined as any, exercises: [] }, 1)).toThrow()
    f = upsertRoutine(f, { id: 'r0', timer: { trackerId: 'x', tag: 'legs' }, exercises: [] }, 3000)
    expect(routineList(f).map((r) => r.id)).toEqual(['r1', 'r0'])
    expect(removeRoutine(f, 'r1').routines.r1).toBeUndefined()
  })
  it('older files have no routines; unreadable routine entries are skipped, unknown fields kept', () => {
    expect(normalizeExerciseFile({ schema: 1, sessions: {} }).routines).toEqual({})
    const f = normalizeExerciseFile({ schema: 1, routines: { a: { timer: T, exercises: [C, 'x'], note: 'keep' }, b: { exercises: [] }, c: 5 } })
    expect(Object.keys(f.routines)).toEqual(['a'])
    expect(f.routines.a).toMatchObject({ id: 'a', exercises: [C], note: 'keep' })
  })
  it('a routine workout: start with its timer, an earlier start when the timer was running, never in the future', () => {
    let f = upsertRoutine(emptyExerciseFile(), { id: 'r1', timer: T, exercises: [C] }, 0)
    expect(() => startWorkout(f, 'w0', 10, { routineId: 'nope' })).toThrow()
    f = startWorkout(f, 'w1', 100000, { routineId: 'r1', timer: T, startedAt: 40000 })
    expect(f.sessions.w1).toMatchObject({ routineId: 'r1', timer: T, startedAt: 40000 })
    expect(startWorkout(emptyExerciseFile(), 'w', 5000, { startedAt: 9000 }).sessions.w.startedAt).toBe(5000)
  })
  it('the timer log from its button ends the workout once; a workout without a timer is not ended by it', () => {
    let f = startWorkout(emptyExerciseFile(), 'w1', 0, { timer: T })
    f = pauseWorkout(f, 'w1', 60000)
    f = finishWithTimerLog(f, 'w1', 99999, { logId: 'L1', seconds: 61.4, end: 61000 })
    expect(f.sessions.w1).toMatchObject({ endedAt: 61000, time: { logId: 'L1', seconds: 61, state: 'saved', tag: 'upper_body' } })
    expect(f.sessions.w1.pausedAt).toBeUndefined()
    expect(finishWithTimerLog(f, 'w1', 1, { logId: 'L2', seconds: 5, end: 5 }).sessions.w1.time.logId).toBe('L1')
    const g = startWorkout(emptyExerciseFile(), 'w2', 0)
    expect(finishWithTimerLog(g, 'w2', 1, { logId: 'L', seconds: 1, end: 1 })).toEqual(g)
  })
  it('last workout of a routine', () => {
    let f = upsertRoutine(emptyExerciseFile(), { id: 'r1', timer: T, exercises: [] }, 0)
    f = finishWorkout(startWorkout(f, 'a', 0, { routineId: 'r1' }), 'a', 10)
    f = finishWorkout(startWorkout(f, 'b', 20), 'b', 30)
    expect(lastRoutineSession(f, 'r1')?.id).toBe('a')
    expect(lastRoutineSession(f, 'zz')).toBeUndefined()
  })
})

describe('workouts (ready build review)', () => {
  const t0 = new Date('2026-12-01T10:00:00').getTime()
  const min = 60_000
  it('a paused workout ended from its Timer button: the pause is not workout time', () => {
    let f = startWorkout(emptyExerciseFile(), 'w1', t0, { timer: { trackerId: 't', tag: 'push_day' } } as any)
    f = pauseWorkout(f, 'w1', t0 + 20 * min)
    f = finishWithTimerLog(f, 'w1', t0 + 80 * min, { logId: 'l', seconds: 1200, end: t0 + 80 * min })
    const s = f.sessions.w1
    // Before: the hour of pause counted, so the workout lasted 80 minutes for a 20-minute timer
    expect(elapsedMs(s, t0 + 90 * min)).toBe(20 * min)
    expect(s.time?.seconds).toBe(1200)
  })
  it('a finished workout takes no more entries', () => {
    let f = startWorkout(emptyExerciseFile(), 'w1', t0)
    f = finishWorkout(f, 'w1', t0 + 30 * min)
    f = addWorkoutEntry(f, 'w1', { id: 'late', trackerId: 'curls', at: t0 + 40 * min } as any)
    expect(f.sessions.w1.entries.map((e: any) => e.id)).toEqual([])
  })
})
