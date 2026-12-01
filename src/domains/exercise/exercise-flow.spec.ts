// @vitest-environment jsdom
/**
 * Exercise trackers and workouts through the real app code.
 *
 * Real: onTrackerTap (a tap on Track), getTrackerInputAsString, saveLog, LedgerStore,
 * NomieLog, TrackerClass/TrackerStore (trackers.json), ExerciseStore (exercise.json),
 * workout actions, Plan recording, backup archive build/restore.
 * Fake: the storage engine (in memory, can fail) and the screens, which answer as the
 * user would. Assertions read what is stored.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})

const mem = vi.hoisted(() => ({
  files: new Map<string, string>(),
  failPut: new Set<string>(),
  /** The exercise logger: (payload) => result | 'dismiss' */
  logger: null as any,
  /** The generic tracker input: an answer object */
  input: null as any,
  payloads: [] as Array<any>,
}))

vi.mock('../storage/storage', () => {
  const read = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => read(p),
    getStrict: async (p: string) => read(p),
    put: async (p: string, c: any) => {
      if ([...mem.failPut].some((f) => p.startsWith(f))) throw new Error(`write failed: ${p}`)
      mem.files.set(p, JSON.stringify(c))
    },
    delete: async (p: string) => mem.files.delete(p),
    convertPath: (p: string) => p,
    local: { get: () => null, put: () => null, remove: () => null },
  }
  return { default: S }
})
vi.mock('../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(), error: vi.fn(), confirm: vi.fn(async () => true), confetti: vi.fn() },
}))
vi.mock('../../components/toast/ToastStore', () => ({ showToast: vi.fn() }))
vi.mock('../usage/UsageStore', () => ({ UsageStore: { updateSync: vi.fn() }, updateLastUsed: vi.fn(async () => ({})) }))
vi.mock('../usage/today/TodayStore', () => ({ loadToday: vi.fn() }))
vi.mock('../ledger/ledger-add-location', () => ({
  logAppendLocationIfNeeded: async (l: any) => l,
  needsLocationAfterSave: () => false,
  markAwaitingLocation: () => {},
  whenLocated: () => new Promise(() => {}),
}))
vi.mock('../trackable/TrackableStore', () => ({ InitTrackableStore: vi.fn(async () => ({})), MasterTrackables: {}, saveTrackable: vi.fn() }))
vi.mock('../../modules/download/download', () => ({ default: { json: vi.fn() }, selectFile: vi.fn() }))
vi.mock('../import-export/ImporterStore', () => ({ hideImportModal: vi.fn(), showCSVImportModal: vi.fn(), showImportModal: vi.fn() }))
vi.mock('./exercise-logger.svelte', () => ({ default: { exerciseLogger: true } }))
vi.mock('../tracker/input/input-modal.svelte', () => ({ default: {} }))
vi.mock('../../components/backdrop/BackdropStore2', () => ({
  openModal: (opts: any) => {
    const payload = opts.componentProps.payload
    mem.payloads.push(payload)
    setTimeout(() => {
      if (opts.component?.exerciseLogger) {
        const answer = typeof mem.logger === 'function' ? mem.logger(payload) : mem.logger
        if (!answer || answer === 'dismiss') return opts.onClose?.()
        payload.onDone(answer)
      } else if (mem.input) {
        payload.onComplete({ tracker: payload.tracker, ...mem.input })
      }
    }, 0)
  },
  closeModal: vi.fn(),
}))

import { get } from 'svelte/store'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { LedgerStore } from '../ledger/LedgerStore'
import { ActiveLogStore } from '../capture-log/CaptureLogStore'
import { TrackerStore } from '../tracker/TrackerStore'
import { onTrackerTap } from '../tracker/input/TrackerInputStore'
import { ExerciseStore, loadExercise, resetExerciseStore } from './ExerciseStore'
import {
  discardActiveWorkout,
  finishActiveWorkout,
  linkTimeTracker,
  pauseActiveWorkout,
  recordWorkoutTime,
  resumeActiveWorkout,
  setWorkoutDeps,
  settlePendingTimes,
  startActiveWorkout,
  saveRoutine,
  deleteRoutine,
} from './workout-actions'
import { activeSession, elapsedMs } from './workout-model'
import { updateEntrySets } from './exercise-actions'
import { buildStorageArchive, writeStorageArchive } from '../storage/import-export'
import { recordOccurrence } from '../plan/plan-record'
import { loadPlan, resetPlanStore, updatePlan } from '../plan/PlanStore'
import { DAYS, addSchedule, occurrencesOn } from '../plan/plan-schedule'
import { todayKey } from '../plan/plan-dates'
import NomieLog from '../nomie-log/nomie-log'
import LedgerTools from '../ledger/ledger-tools'
const ledgerTools = new LedgerTools()

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const settle = () => sleep(20) // the onLogSaved follow-up (previous session, workout list) is not awaited by the tap
const storedLogs = (): Array<any> =>
  [...mem.files.entries()].filter(([k]) => k.startsWith('data/books/') && !k.endsWith('_last')).flatMap(([, v]) => JSON.parse(v))
const storedExercise = () => JSON.parse(mem.files.get('exercise.json') || 'null')
const storedTrackers = () => JSON.parse(mem.files.get('trackers.json') || 'null')

const make = async (props: any) => {
  const t = new TrackerClass(props)
  await TrackerStore.upsert(t)
  return get(TrackerStore)[t.tag] as TrackerClass
}
const CURLS = { tag: 'curls', label: 'Curls', type: 'exercise', exercise: { measures: ['reps', 'weight'], sets: true, defaults: { sets: 3, reps: 12, weight: 8 } } }
const PUSHUPS = { tag: 'pushups', label: 'Push-ups', type: 'exercise', exercise: { measures: ['reps'], sets: true } }
const PLANK = { tag: 'plank', label: 'Plank', type: 'exercise', exercise: { measures: ['duration'], sets: true, defaults: { duration: 45 } } }
const RUN = { tag: 'running', label: 'Running', type: 'exercise', exercise: { measures: ['distance', 'duration'] } }
const sets = (n: number, s: any) => Array.from({ length: n }, () => ({ ...s }))

let clock = Date.UTC(2026, 10, 26, 16, 0)
const MIN = 60000
const DAY = 86400000

beforeEach(async () => {
  mem.files.clear()
  mem.failPut.clear()
  mem.logger = null
  mem.input = null
  mem.payloads = []
  clock = Date.UTC(2026, 10, 26, 16, 0)
  setWorkoutDeps({ now: () => clock })
  LedgerStore.reset()
  LedgerStore.update((s) => ({ ...s, books: {} }))
  ActiveLogStore.set({ start: null, end: null })
  TrackerStore.set({})
  resetExerciseStore()
  resetPlanStore()
})

describe('Exercise tracker configurations', () => {
  it('curls, push-ups, plank, running: the config is stored with the tracker and survives a restart', async () => {
    for (const t of [CURLS, PUSHUPS, PLANK, RUN]) await make(t)
    const raw = storedTrackers()
    // the unit follows the main measurement (round 8: it used to stay 'num')
    expect(raw.curls).toMatchObject({ type: 'exercise', uom: 'reps', exercise: { measures: ['reps', 'weight'], sets: true, weightUnit: 'kg' } })
    expect(raw.pushups.exercise).toMatchObject({ measures: ['reps'], sets: true })
    expect(raw.plank.exercise).toMatchObject({ measures: ['duration'], sets: true, defaults: { duration: 45 } })
    expect(raw.running.exercise).toMatchObject({ measures: ['distance', 'duration'], sets: false, distanceUnit: 'km' })
    // As after a restart: trackers are rebuilt from the file
    const again = new TrackerClass(JSON.parse(JSON.stringify(raw.curls)))
    expect(again.exercise).toEqual(raw.curls.exercise)
  })

  it('other tracker types are built exactly as before (no exercise field appears)', () => {
    const v = new TrackerClass({ tag: 'water', type: 'value', uom: 'cup', default: 2 })
    expect('exercise' in JSON.parse(JSON.stringify(v))).toBe(false)
    expect(v.toNoteString(3)).toBe('#water(3)')
  })
})

describe('logging an exercise from Track', () => {
  it('first time: starts from the defaults; Save stores one log with the note and the sets', async () => {
    const curls = await make(CURLS)
    mem.logger = (p: any) => {
      expect(p.mode).toBe('log')
      expect(p.previous).toBeUndefined()
      return { items: sets(3, { reps: 17, weight: 10 }) }
    }
    await onTrackerTap(curls, {})
    await settle()
    const logs = storedLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].note).toBe('#curls(51) 3 × 17 reps, 10 kg')
    expect(logs[0].exercise).toMatchObject({ v: 1, trackerId: curls.id, tag: 'curls', measures: ['reps', 'weight'], sets: true, units: { weight: 'kg' } })
    expect(logs[0].exercise.items).toEqual(sets(3, { reps: 17, weight: 10 }))
    expect(storedExercise().recent[curls.id]).toMatchObject({ logId: logs[0]._id })
  })

  it('the next time starts from the previous session; changing reps and weight per set is kept', async () => {
    const curls = await make(CURLS)
    mem.logger = { items: sets(3, { reps: 15, weight: 10 }) }
    await onTrackerTap(curls, {})
    await settle()
    mem.logger = (p: any) => {
      expect(p.previous.items).toEqual(sets(3, { reps: 15, weight: 10 }))
      return { items: [{ reps: 15, weight: 10 }, { reps: 12, weight: 12.5 }, { reps: 10, weight: 12.5 }, { reps: 8, weight: 12.5 }] }
    }
    await onTrackerTap(curls, {})
    await settle()
    const second = storedLogs()[1]
    expect(second.note).toBe('#curls(45) 4 sets, 15/12/10/8 reps, 10/12.5/12.5/12.5 kg')
    expect(second.exercise.items).toHaveLength(4)
    // and the third time starts from the second
    mem.logger = (p: any) => {
      expect(p.previous.items).toEqual(second.exercise.items)
      return 'dismiss'
    }
    await onTrackerTap(curls, {})
    expect(storedLogs()).toHaveLength(2)
  })

  it('timed and distance exercises: plank sets and one running activity', async () => {
    const plank = await make(PLANK)
    const run = await make(RUN)
    mem.logger = (p: any) => (p.tracker.tag === 'plank' ? { items: [{ duration: 60 }, { duration: 50 }] } : { items: [{ distance: 5.2, duration: 1710 }] })
    await onTrackerTap(plank, {})
    await onTrackerTap(run, {})
    await settle()
    const [a, b] = storedLogs()
    expect(a.note).toBe('#plank(110) 2 sets, 1:00/0:50')
    expect(a.exercise.items).toEqual([{ duration: 60 }, { duration: 50 }])
    expect(b.note).toBe('#running(5.2) 5.2 km in 28:30, 5:29 per km')
    expect(b.exercise).toMatchObject({ sets: false, units: { distance: 'km' }, items: [{ distance: 5.2, duration: 1710 }] })
  })

  it('closing the logger saves nothing; a failed log write saves nothing and changes no previous session', async () => {
    const curls = await make(CURLS)
    mem.logger = 'dismiss'
    await onTrackerTap(curls, {})
    expect(storedLogs()).toHaveLength(0)
    mem.logger = { items: sets(2, { reps: 5, weight: 20 }) }
    mem.failPut.add('data/books/')
    await onTrackerTap(curls, {})
    await settle()
    expect(storedLogs()).toHaveLength(0)
    expect(storedExercise()?.recent?.[curls.id]).toBeUndefined()
  })

  it('the tracker\'s own "also include" text is added, as for any tracker', async () => {
    const curls = await make({ ...CURLS, include: '+gym' })
    mem.logger = { items: [{ reps: 10, weight: 20 }] }
    await onTrackerTap(curls, {})
    expect(storedLogs()[0].note).toBe('#curls(10) 1 × 10 reps, 20 kg +gym')
  })

  it('normal trackers still save exactly as before', async () => {
    const coffee = await make({ tag: 'coffee', type: 'tick', one_tap: true })
    const water = await make({ tag: 'water', type: 'value', uom: 'cup' })
    await onTrackerTap(coffee, {})
    mem.input = { action: 'save', value: 2 }
    await onTrackerTap(water, {})
    const logs = storedLogs()
    expect(logs.map((l) => l.note)).toEqual(['#coffee', '#water(2)'])
    expect(logs.every((l) => !('exercise' in l))).toBe(true)
    expect(mem.payloads.every((p) => !p.config)).toBe(true) // the exercise logger never opened
  })

  it('changing the sets of a stored entry keeps the log id, time and the user\'s own words', async () => {
    const curls = await make(CURLS)
    mem.logger = { items: sets(3, { reps: 10, weight: 10 }) }
    await onTrackerTap(curls, {})
    const [log] = storedLogs()
    const edited = new NomieLog({ ...log, note: `Felt strong ${log.note}` })
    await LedgerStore.updateLog(edited, log.end)
    await updateEntrySets(new NomieLog(storedLogs()[0]), [{ reps: 10, weight: 10 }, { reps: 10, weight: 12 }])
    const [after] = storedLogs()
    expect(storedLogs()).toHaveLength(1)
    expect(after).toMatchObject({ _id: log._id, end: log.end, note: 'Felt strong #curls(20) 2 sets, 10 reps, 10/12 kg' })
    expect(after.exercise.items).toEqual([{ reps: 10, weight: 10 }, { reps: 10, weight: 12 }])
  })

  it('a planned exercise is recorded with its sets (Plan uses the same input)', async () => {
    const curls = await make(CURLS)
    await loadPlan()
    await updatePlan((p) => addSchedule(p, { tracker: { id: curls.id, tag: 'curls' }, start: 600, duration: 30, days: DAYS.every }, todayKey(), 1, 'a1').plan)
    const occ = occurrencesOn(JSON.parse(mem.files.get('plan.json')!), todayKey())[0]
    mem.logger = { items: sets(2, { reps: 8, weight: 30 }) }
    const r = await recordOccurrence(occ, curls, {})
    expect(r.status).toBe('recorded')
    const [log] = storedLogs()
    expect(log.exercise.items).toHaveLength(2)
    expect(JSON.parse(mem.files.get('plan.json')!).activities.a1.done[todayKey()].logId).toBe(log._id)
  })

  it('the log model keeps exercise sets through save preparation and book rewrites; other logs unchanged', () => {
    const entry = { v: 1, trackerId: 't', tag: 'curls', measures: ['reps'], sets: true, units: {}, items: [{ reps: 5 }] }
    const prepared = ledgerTools.prepareLogForSave(new NomieLog({ note: '#curls(5)', exercise: entry, _dirty: true }))
    expect(JSON.parse(JSON.stringify(prepared)).exercise).toEqual(entry)
    expect('exercise' in JSON.parse(JSON.stringify(new NomieLog({ note: 'hi' })))).toBe(false)
  })
})

describe('workout sessions', () => {
  it('start, record several exercises, pause/resume, finish: times from timestamps, entries grouped', async () => {
    const curls = await make(CURLS)
    const push = await make(PUSHUPS)
    const w = await startActiveWorkout()
    mem.logger = (p: any) => {
      expect(p.workout.id).toBe(w.id) // the logger offers "Add to the current workout"
      return { items: sets(3, { reps: 10, ...(p.tracker.tag === 'curls' ? { weight: 10 } : {}) }), workout: p.workout.id }
    }
    clock += 5 * MIN
    await onTrackerTap(curls, {})
    clock += 5 * MIN
    await onTrackerTap(push, {})
    await settle()
    clock += 2 * MIN
    await pauseActiveWorkout()
    clock += 10 * MIN
    await resumeActiveWorkout()
    clock += 8 * MIN
    const r = await finishActiveWorkout()
    expect(r.time).toBe('not-linked')
    const s = storedExercise().sessions[w.id]
    expect(s).toMatchObject({ startedAt: Date.UTC(2026, 10, 26, 16, 0), endedAt: Date.UTC(2026, 10, 26, 16, 30), pausedMs: 10 * MIN })
    expect(elapsedMs(s, clock)).toBe(20 * MIN)
    const logs = storedLogs()
    expect(s.entries.map((e: any) => e.id)).toEqual(logs.map((l) => l._id))
    expect(logs.every((l) => l.exercise.workout === w.id)).toBe(true)
    expect(logs).toHaveLength(2) // no duration log without a linked Time tracker
  })

  it('an active workout survives the app being killed: restart, elapsed from the stored start, finish', async () => {
    const w = await startActiveWorkout()
    clock += 25 * MIN
    // the app is killed and started again
    resetExerciseStore()
    const file = await loadExercise()
    const active = activeSession(file)!
    expect(active.id).toBe(w.id)
    expect(elapsedMs(active, clock)).toBe(25 * MIN)
    clock += 5 * MIN
    await finishActiveWorkout()
    expect(elapsedMs(storedExercise().sessions[w.id], clock + 99 * MIN)).toBe(30 * MIN)
  })

  it('an exercise logged without choosing the workout stays out of it; discard keeps the logs', async () => {
    const curls = await make(CURLS)
    const w = await startActiveWorkout()
    mem.logger = { items: [{ reps: 5, weight: 5 }] } // switch off: no workout id
    await onTrackerTap(curls, {})
    await settle()
    expect(storedExercise().sessions[w.id].entries).toEqual([])
    await discardActiveWorkout()
    expect(activeSession(storedExercise())).toBeUndefined()
    expect(storedLogs()).toHaveLength(1)
  })
})

describe('workout duration to an existing Time tracker', () => {
  const timeTracker = () => make({ tag: 'workout_time', label: 'Workout', type: 'timer' })

  it('linked: the timer runs live during the workout; finish = one #tag(seconds) log from start to end, timer reset', async () => {
    const tt = await timeTracker()
    const { started: _s, timeTracked: _t, ...before } = storedTrackers().workout_time
    await linkTimeTracker(tt.id)
    const w = await startActiveWorkout()
    expect(storedTrackers().workout_time.started).toBeGreaterThan(0) // its button counts, as after tapping Start
    clock += 47 * MIN + 30000
    const r = await finishActiveWorkout()
    expect(r.time).toBe('saved')
    const logs = storedLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ note: '#workout_time(2850)', _id: storedExercise().sessions[w.id].time.logId })
    expect(new Date(logs[0].start).getTime()).toBe(w.startedAt)
    expect(new Date(logs[0].end).getTime()).toBe(clock)
    expect(storedExercise().sessions[w.id].time).toMatchObject({ state: 'saved', seconds: 2850, trackerId: tt.id })
    const after = storedTrackers().workout_time
    expect(after.started).toBeFalsy() // reset, as the timer's own Save does
    expect(after.timeTracked || 0).toBe(0)
    const { started: _s2, timeTracked: _t2, ...rest } = after
    expect(rest).toEqual(before) // nothing else about the tracker changed
    // finishing again, retrying or settling never adds a second record
    await recordWorkoutTime(w.id)
    await settlePendingTimes()
    expect(storedLogs()).toHaveLength(1)
  })

  it('not linked: nothing is recorded, the workout keeps its own start, end and duration', async () => {
    await timeTracker()
    const w = await startActiveWorkout()
    clock += 30 * MIN
    expect((await finishActiveWorkout()).time).toBe('not-linked')
    expect(storedLogs()).toHaveLength(0)
    expect(storedExercise().sessions[w.id]).toMatchObject({ startedAt: w.startedAt, endedAt: clock })
  })

  it('killed after the duration log was stored but before the workout noted it: no duplicate after restart', async () => {
    const tt = await timeTracker()
    await linkTimeTracker(tt.id)
    const w = await startActiveWorkout()
    clock += 20 * MIN
    // the exercise file write after the log save fails (as if the app died there)
    setWorkoutDeps({
      now: () => clock,
      save: async (log: any) => {
        const { saveLog } = await import('../ledger/LedgerStore')
        const r = await saveLog(log)
        mem.failPut.add('exercise.json')
        return r
      },
    })
    await finishActiveWorkout()
    expect(storedExercise().sessions[w.id].time.state).toBe('pending')
    mem.failPut.clear()
    setWorkoutDeps({ now: () => clock })
    resetExerciseStore() // restart
    await settlePendingTimes()
    expect(storedExercise().sessions[w.id].time.state).toBe('saved')
    await recordWorkoutTime(w.id)
    expect(storedLogs().filter((l) => l.note.startsWith('#workout_time'))).toHaveLength(1)
  })

  it('a failed duration save is reported and can be retried once', async () => {
    const tt = await timeTracker()
    await linkTimeTracker(tt.id)
    const w = await startActiveWorkout()
    clock += 10 * MIN
    mem.failPut.add('data/books/')
    expect((await finishActiveWorkout()).time).toBe('failed')
    expect(storedLogs()).toHaveLength(0)
    mem.failPut.clear()
    expect(await recordWorkoutTime(w.id)).toBe('saved')
    expect(await recordWorkoutTime(w.id)).toBe('saved')
    expect(storedLogs()).toHaveLength(1)
  })

  it('a linked Time tracker that was deleted: nothing recorded, no error, workout kept', async () => {
    const tt = await timeTracker()
    await linkTimeTracker(tt.id)
    TrackerStore.set({})
    await startActiveWorkout()
    clock += 10 * MIN
    expect((await finishActiveWorkout()).time).toBe('missing-tracker')
    expect(storedLogs()).toHaveLength(0)
  })
})

describe('routines: a Timer tracker with its exercises, run live', () => {
  const saveTracker = async (t: any) => {
    await TrackerStore.upsert(t)
    return true
  }
  beforeEach(() => setWorkoutDeps({ now: () => clock, saveTracker }))
  const upper = async () => {
    const curls = await make(CURLS)
    const push = await make(PUSHUPS)
    const r = await saveRoutine({ name: 'Upper body', emoji: '💪', exercises: [curls, push] })
    return { curls, push, r }
  }

  it('creating a routine creates a normal Timer tracker named after it; the routine references trackers', async () => {
    await make({ tag: 'upper_body', label: 'Upper body (old)', type: 'value' }) // tag taken by another tracker
    const { curls, push, r } = await upper()
    const t = storedTrackers().upper_body_2
    expect(t).toMatchObject({ label: 'Upper body', type: 'timer', uom: 'timer', emoji: '💪' })
    expect(storedTrackers().upper_body.type).toBe('value') // untouched
    const stored = storedExercise().routines[r.id]
    expect(stored.timer).toEqual({ trackerId: t.id, tag: 'upper_body_2' })
    expect(stored.exercises).toEqual([
      { trackerId: curls.id, tag: 'curls' },
      { trackerId: push.id, tag: 'pushups' },
    ])
    // an existing Timer tracker can be used instead; changing the exercises keeps the routine
    const tt = await make({ tag: 'gym_time', label: 'Gym', type: 'timer' })
    await saveRoutine({ id: r.id, timerId: tt.id, exercises: [push] })
    expect(storedExercise().routines[r.id]).toMatchObject({ timer: { tag: 'gym_time' }, exercises: [{ tag: 'pushups' }], created: stored.created })
    expect(Object.keys(storedExercise().routines)).toHaveLength(1)
  })

  it('start → the routine timer runs on its button; pause stops it, resume restarts it; finish → one log, timer reset', async () => {
    const { curls, r } = await upper()
    const w = await startActiveWorkout(r.id)
    expect(w).toMatchObject({ routineId: r.id, timer: { tag: 'upper_body' } })
    expect(storedTrackers().upper_body.started).toBeGreaterThan(0)
    mem.logger = (p: any) => ({ items: sets(3, { reps: 10, weight: 12 }), workout: p.workout.id })
    clock += 6 * MIN
    await onTrackerTap(curls, {})
    await settle()
    clock += 4 * MIN
    await pauseActiveWorkout()
    expect(storedTrackers().upper_body.started).toBeFalsy() // stopped, its time kept
    clock += 5 * MIN
    await resumeActiveWorkout()
    expect(storedTrackers().upper_body.started).toBeGreaterThan(0)
    clock += 20 * MIN
    const res = await finishActiveWorkout()
    expect(res.time).toBe('saved')
    const timeLogs = storedLogs().filter((l) => l.note.startsWith('#upper_body'))
    expect(timeLogs.map((l) => l.note)).toEqual(['#upper_body(1800)']) // 30 min without the pause
    expect(storedTrackers().upper_body.started).toBeFalsy()
    expect(storedTrackers().upper_body.timeTracked || 0).toBe(0)
    expect(storedExercise().sessions[w.id].entries).toHaveLength(1)
    expect(storedLogs()).toHaveLength(2) // curls + the routine's time
  })

  it('a routine timer already running (started from its button) is kept: the workout starts at its start', async () => {
    const { r } = await upper()
    const startedAt = clock - 12 * MIN
    await TrackerStore.updateSync((m: any) => {
      m.upper_body = new TrackerClass({ ...m.upper_body, started: startedAt })
      return m
    })
    const w = await startActiveWorkout(r.id)
    expect(w.startedAt).toBe(startedAt)
    expect(storedTrackers().upper_body.started).toBe(startedAt) // not restarted
    clock += 3 * MIN
    await finishActiveWorkout()
    expect(storedLogs().map((l) => l.note)).toEqual(['#upper_body(900)'])
  })

  it('stopping and saving the timer from its button ends the workout with that log: never a second time log', async () => {
    const { r } = await upper()
    const w = await startActiveWorkout(r.id)
    clock += 25 * MIN
    // what the timer's own Stop + Save writes
    await (await import('../ledger/LedgerStore')).saveLog(new NomieLog({ note: '#upper_body(1500)', start: new Date(w.startedAt), end: new Date(clock) }))
    await settle()
    const s = storedExercise().sessions[w.id]
    expect(s.endedAt).toBe(clock)
    expect(s.time).toMatchObject({ state: 'saved', seconds: 1500, tag: 'upper_body', logId: storedLogs()[0]._id })
    expect(activeSession(storedExercise())).toBeUndefined()
    await expect(finishActiveWorkout()).rejects.toThrow()
    await settlePendingTimes()
    expect(storedLogs()).toHaveLength(1)
  })

  it('other logs while a workout runs (another timer, plain notes) do not end it', async () => {
    const { r } = await upper()
    await make({ tag: 'reading', label: 'Reading', type: 'timer' })
    await startActiveWorkout(r.id)
    const { saveLog } = await import('../ledger/LedgerStore')
    await saveLog(new NomieLog({ note: '#reading(600) about #upper_body_routine' }))
    await saveLog(new NomieLog({ note: 'a plain note' }))
    await settle()
    expect(activeSession(storedExercise())).toBeTruthy()
  })

  // Round 9 review: any saved note mentioning the Timer's tag used to end the workout
  it('a note that only mentions the Timer, or a time back-filled for another day, leaves the workout running', async () => {
    const { r } = await upper()
    const w = await startActiveWorkout(r.id)
    clock += 10 * MIN
    const { saveLog } = await import('../ledger/LedgerStore')
    await saveLog(new NomieLog({ note: 'felt strong after #upper_body' }))
    await saveLog(new NomieLog({ note: '#upper_body(3600) yesterday', start: new Date(w.startedAt - DAY), end: new Date(w.startedAt - DAY + 3600000) }))
    await settle()
    expect(activeSession(storedExercise())?.id).toBe(w.id)
    expect(storedTrackers().upper_body.started).toBeTruthy() // still timing
  })

  it('a time for the Timer saved elsewhere (typed in the note box) ends the workout and resets the Timer', async () => {
    const { r } = await upper()
    const w = await startActiveWorkout(r.id)
    clock += 20 * MIN
    const { saveLog } = await import('../ledger/LedgerStore')
    await saveLog(new NomieLog({ note: '#upper_body(1200) good session', end: new Date(clock) }))
    await settle()
    await settle()
    expect(storedExercise().sessions[w.id]).toMatchObject({ endedAt: clock, time: { state: 'saved', seconds: 1200 } })
    expect(storedTrackers().upper_body.started).toBeFalsy()
    expect(storedLogs()).toHaveLength(1)
  })

  it('after the Timer’s tag is changed: its Stop + Save ends the workout, and Finish writes the current tag', async () => {
    const { r } = await upper()
    const w = await startActiveWorkout(r.id)
    clock += 5 * MIN
    // Nomie's tag change keeps the id and writes the new key (the old key may stay)
    const old = storedTrackers().upper_body
    await TrackerStore.upsert(new TrackerClass({ ...old, tag: 'upper' }))
    const { saveLog } = await import('../ledger/LedgerStore')
    await saveLog(new NomieLog({ note: '#upper(300)', end: new Date(clock) }))
    await settle()
    await settle()
    expect(storedExercise().sessions[w.id].time).toMatchObject({ state: 'saved', seconds: 300 })

    const w2 = await startActiveWorkout(r.id)
    clock += 7 * MIN
    await finishActiveWorkout()
    expect(storedLogs().map((l) => l.note).sort()).toEqual(['#upper(300)', '#upper(420)'])
    expect(storedExercise().sessions[w2.id].time.state).toBe('saved')
  })

  it('discard: the timer is reset and nothing is recorded', async () => {
    const { r } = await upper()
    await startActiveWorkout(r.id)
    clock += 10 * MIN
    await discardActiveWorkout()
    expect(storedTrackers().upper_body.started).toBeFalsy()
    expect(storedLogs()).toHaveLength(0)
  })

  it('killed during a routine workout: after a restart it is still running with its routine and timer', async () => {
    const { r } = await upper()
    const w = await startActiveWorkout(r.id)
    clock += 40 * MIN
    resetExerciseStore()
    const active = activeSession(await loadExercise())!
    expect(active).toMatchObject({ id: w.id, routineId: r.id, timer: { tag: 'upper_body' } })
    expect(elapsedMs(active, clock)).toBe(40 * MIN)
    await finishActiveWorkout()
    expect(storedLogs().map((l) => l.note)).toEqual(['#upper_body(2400)'])
  })

  it('a routine whose Timer tracker was deleted still runs; nothing recorded. Deleting a routine keeps trackers and history', async () => {
    const { r } = await upper()
    await TrackerStore.updateSync((m: any) => {
      delete m.upper_body
      return m
    })
    const w = await startActiveWorkout(r.id)
    clock += 5 * MIN
    expect((await finishActiveWorkout()).time).toBe('missing-tracker')
    expect(storedLogs()).toHaveLength(0)
    await deleteRoutine(r.id)
    expect(storedExercise().routines[r.id]).toBeUndefined()
    expect(storedExercise().sessions[w.id]).toMatchObject({ routineId: r.id, endedAt: clock })
    expect(storedTrackers().curls).toBeTruthy()
  })

  it('a quick workout (no routine) uses the Time tracker setting; a routine uses its own timer, not the setting', async () => {
    const { r } = await upper()
    const tt = await make({ tag: 'workout_time', label: 'Workout', type: 'timer' })
    await linkTimeTracker(tt.id)
    await startActiveWorkout(r.id)
    expect(storedTrackers().workout_time.started).toBeFalsy()
    clock += MIN
    await finishActiveWorkout()
    expect(storedLogs().map((l) => l.note)).toEqual(['#upper_body(60)'])
  })
})

describe('backup and restore', () => {
  it('backups contain exercise.json and the sets on the logs; a restore brings both back', async () => {
    const curls = await make(CURLS)
    await startActiveWorkout()
    mem.logger = (p: any) => ({ items: sets(2, { reps: 9, weight: 40 }), workout: p.workout.id })
    await onTrackerTap(curls, {})
    await settle()
    await finishActiveWorkout()
    const { archive, failures } = await buildStorageArchive()
    expect(failures).toEqual([])
    expect(archive.files['exercise.json']).toEqual(storedExercise())
    const before = { exercise: storedExercise(), logs: storedLogs() }
    mem.files.clear()
    resetExerciseStore()
    await writeStorageArchive(JSON.parse(JSON.stringify(archive)), undefined, 'merge')
    resetExerciseStore() // the app reloads after a restore
    await loadExercise()
    expect(get(ExerciseStore).file).toEqual(before.exercise)
    expect(storedLogs()).toEqual(before.logs)
  })

  it('an older backup without exercise data leaves workouts alone; an older one with a running workout does not restart it', async () => {
    const oldBackup = { files: { 'trackers.json': {} } }
    const w = await startActiveWorkout()
    const { archive: during } = await buildStorageArchive()
    clock += 30 * MIN
    await finishActiveWorkout()
    const after = storedExercise()
    await writeStorageArchive(oldBackup as any, undefined, 'merge')
    expect(storedExercise()).toEqual(after)
    await writeStorageArchive(JSON.parse(JSON.stringify(during)), undefined, 'merge')
    resetExerciseStore()
    expect(activeSession(await loadExercise())).toBeUndefined()
    expect(storedExercise().sessions[w.id].endedAt).toBe(after.sessions[w.id].endedAt)
  })

  it('an unreadable exercise file is never replaced', async () => {
    mem.files.set('exercise.json', JSON.stringify(['not', 'workouts']))
    await expect(startActiveWorkout()).rejects.toThrow()
    expect(JSON.parse(mem.files.get('exercise.json')!)).toEqual(['not', 'workouts'])
  })
})

describe('the previous session after a delete (ready build review)', () => {
  it('Undo of the latest session: the next one starts from the session before, not the defaults', async () => {
    const curls = await make(CURLS)
    mem.logger = { items: sets(3, { reps: 15, weight: 10 }) }
    await onTrackerTap(curls, {})
    await settle()
    clock += DAY
    mem.logger = { items: sets(2, { reps: 9, weight: 14 }) }
    await onTrackerTap(curls, {})
    await settle()
    const [first, second] = storedLogs()
    await LedgerStore.deleteLogs([second]) // the toast's Undo
    await settle()
    expect(storedExercise().recent[curls.id].logId).toBe(first._id)
    mem.logger = (p: any) => {
      expect(p.previous?.items).toEqual(sets(3, { reps: 15, weight: 10 }))
      return 'dismiss'
    }
    await onTrackerTap(curls, {})
  })
  it('the only session deleted: back to the defaults; deleting an older one changes nothing', async () => {
    const curls = await make(CURLS)
    mem.logger = { items: sets(3, { reps: 15, weight: 10 }) }
    await onTrackerTap(curls, {})
    await settle()
    await LedgerStore.deleteLogs([storedLogs()[0]])
    await settle()
    expect(storedExercise().recent[curls.id]).toBeUndefined()
    mem.logger = { items: sets(1, { reps: 5, weight: 5 }) }
    await onTrackerTap(curls, {})
    await settle()
    clock += DAY
    mem.logger = { items: sets(1, { reps: 6, weight: 6 }) }
    await onTrackerTap(curls, {})
    await settle()
    const [older, latest] = storedLogs()
    await LedgerStore.deleteLogs([older])
    await settle()
    expect(storedExercise().recent[curls.id].logId).toBe(latest._id)
  })
})
