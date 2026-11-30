// @vitest-environment jsdom
/**
 * Workout routines in templates (round 14).
 *
 * Pure: routine planning (kept / conflicts / dropped exercises / the phone's tracker wins),
 * adding is idempotent, a running Timer never goes into a template, exercise units.
 * Real install: TemplateToImport → importStorageArchive (add-missing) → ExerciseStore,
 * on an in-memory storage that can fail. Assertions read what is stored.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})

const mem = vi.hoisted(() => ({ files: new Map<string, string>(), failPut: new Set<string>() }))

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
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
vi.mock('../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(), error: vi.fn(), confirm: vi.fn(async () => true), confetti: vi.fn() },
}))
vi.mock('../../components/toast/ToastStore', () => ({ showToast: vi.fn() }))
vi.mock('../../components/backdrop/BackdropStore2', () => ({ openModal: vi.fn(), closeModal: vi.fn() }))
vi.mock('./template-editor-modal.svelte', () => ({ default: {} }))
vi.mock('./template-manager-modal.svelte', () => ({ default: {} }))
vi.mock('./template-preview-modal.svelte', () => ({ default: {} }))
vi.mock('../../vendor/svelte-navigator', () => ({ navigate: vi.fn() }))
vi.mock('../dashboard2/DashStore', () => ({ initializeDashStore: vi.fn() }))
vi.mock('../board/UniboardStore', () => ({ initUniboardStore: vi.fn() }))
vi.mock('../locations/LocationStore', () => ({ LocationStore: { init: vi.fn() } }))
vi.mock('../goals/GoalStore', () => ({ GoalStore: { init: vi.fn() } }))
vi.mock('../analytics/PivotStore', () => ({ PivotStore: { init: vi.fn() } }))
vi.mock('../plugins/PluginStore', () => ({ PluginStore: { init: vi.fn() } }))
vi.mock('../backup/native-snapshots', () => ({ safetySnapshot: vi.fn(async () => true) }))
vi.mock('../import-export/ImporterStore', () => ({ hideImportModal: vi.fn(), showCSVImportModal: vi.fn(), showImportModal: vi.fn() }))
vi.mock('../../modules/download/download', () => ({ default: { json: vi.fn() }, selectFile: vi.fn() }))

import TrackerClass from '../../modules/tracker/TrackerClass'
import { Trackable } from '../trackable/Trackable.class'
import { emptyExerciseFile, normalizeExerciseFile, removeRoutine } from '../exercise/workout-model'
import { resetExerciseStore } from '../exercise/ExerciseStore'
import { TemplateToImport } from '../storage/storage-export.helper'
import { Template } from './templates-utils'
import { addTemplateRoutines, cleanTemplateTracker, exerciseInUnits, planRoutineInstall, routineTags, routineTemplateStarter } from './template-routines'
import { installTemplate } from './templates-svelte-helpers'

const ex = (tag: string, id = `id-${tag}`, extra: any = {}) =>
  new TrackerClass({ id, tag, label: tag.replace(/_/g, ' '), type: 'exercise', exercise: { measures: ['reps', 'weight'], sets: true, weightUnit: 'kg', distanceUnit: 'km', defaults: { sets: 3, reps: 8, weight: 40 } }, ...extra } as any)
const timer = (tag: string, id = `id-${tag}`, extra: any = {}) => new TrackerClass({ id, tag, label: 'Push day', type: 'timer', uom: 'timer', emoji: '🔺', ...extra } as any)
const tick = (tag: string, id = `id-${tag}`) => new TrackerClass({ id, tag, label: tag, type: 'tick' } as any)
const map = (...list: Array<TrackerClass>) => Object.fromEntries(list.map((t) => [t.tag, t])) as any

const push = { id: 'tpl-push', timer: { trackerId: 'id-push_day', tag: 'push_day' }, exercises: [{ trackerId: 'id-bench_press', tag: 'bench_press' }, { trackerId: 'id-dips', tag: 'dips' }] }

describe('planning a routine install', () => {
  it('adds a new routine, using the tracker already on the phone (by tag, with its own id)', () => {
    const plan = planRoutineInstall([push], emptyExerciseFile(), map(timer('push_day'), ex('bench_press', 'phone-bench'), ex('dips')))
    expect(plan.add).toEqual([{ id: 'tpl-push', timer: { trackerId: 'id-push_day', tag: 'push_day' }, exercises: [{ trackerId: 'phone-bench', tag: 'bench_press' }, { trackerId: 'id-dips', tag: 'dips' }] }])
    expect(plan.skipped).toEqual([])
    expect(plan.dropped).toEqual([])
  })

  it('keeps a routine that is already on the phone (same id)', () => {
    const file = addTemplateRoutines(emptyExerciseFile(), [push], 1000)
    const plan = planRoutineInstall([push], file, map(timer('push_day'), ex('bench_press'), ex('dips')))
    expect(plan.add).toEqual([])
    expect(plan.kept).toEqual(['tpl-push'])
  })

  it('skips a routine whose Timer tag is another kind of tracker, and leaves out a non-exercise', () => {
    const taken = planRoutineInstall([push], emptyExerciseFile(), map(tick('push_day'), ex('bench_press'), ex('dips')))
    expect(taken.add).toEqual([])
    expect(taken.skipped[0].reason).toBe('#push_day is already a Tick tracker on this phone')

    const dropped = planRoutineInstall([push], emptyExerciseFile(), map(timer('push_day'), ex('bench_press'), tick('dips')))
    expect(dropped.add[0].exercises.map((e) => e.tag)).toEqual(['bench_press'])
    expect(dropped.dropped).toEqual([{ id: 'tpl-push', name: 'Push day', tag: 'dips', reason: 'it is a Tick tracker on this phone' }])
  })

  it('adding twice, or a routine added meanwhile, never makes two; a deleted one can be installed again', () => {
    let file = addTemplateRoutines(emptyExerciseFile(), [push], 1000)
    file = addTemplateRoutines(file, [push], 2000)
    expect(Object.keys(file.routines)).toEqual(['tpl-push'])
    expect(file.routines['tpl-push'].created).toBe(1000)

    // Deleted (tombstone at 3000), then installed again by the owner at 4000: it is back
    file = removeRoutine(file, 'tpl-push', 3000)
    file = normalizeExerciseFile(JSON.parse(JSON.stringify(addTemplateRoutines(file, [push], 4000))))
    expect(file.routines['tpl-push']?.updated).toBe(4000)
  })

  it('knows which tags its routines use', () => {
    expect([...routineTags([push])]).toEqual(['push_day', 'bench_press', 'dips'])
  })
})

describe('trackers in a template', () => {
  it('a running Timer is stored, downloaded and installed stopped; an exercise loses its since date', () => {
    const running = timer('push_day', 'id-push_day', { started: 1700000000000, timeTracked: 42 })
    const bench = ex('bench_press', 'id-bench_press', {})
    ;(bench as any).exercise.since = 1690000000000
    const template = new Template({ name: 'PPL', trackables: [running.toTrackable(), bench.toTrackable()] } as any)

    const stored = template.asObject
    expect(stored.trackables[0].tracker.started).toBeUndefined()
    expect(stored.trackables[0].tracker.timeTracked).toBeUndefined()
    expect(stored.trackables[1].tracker.exercise.since).toBeUndefined()

    const archive: any = TemplateToImport(template, true)
    expect(archive.files['trackers.json'].push_day.started).toBeFalsy()
    expect(archive.files['trackers.json'].push_day.timeTracked).toBeFalsy()
    expect(cleanTemplateTracker({ tag: 'x', started: 5 } as any)).toEqual({ tag: 'x' })
  })

  it('exercise trackers install in the phone units', () => {
    const lb = exerciseInUnits(ex('bench_press').asObject as any, false) as any
    expect(lb.exercise.weightUnit).toBe('lb')
    expect(lb.exercise.defaults.weight).toBe(90) // 40 kg = 88.2 lb, to the 5 lb step
    const archive: any = TemplateToImport(new Template({ name: 'x', trackables: [ex('bench_press').toTrackable()] } as any), false)
    expect(archive.files['trackers.json'].bench_press.exercise.weightUnit).toBe('lb')
    expect(archive.files['trackers.json'].bench_press.uom).toBe('reps')
    const kept: any = exerciseInUnits(ex('bench_press').asObject as any, true)
    expect(kept.exercise.defaults.weight).toBe(40)
  })

  it('"Save as template" on a routine holds the routine and its trackers', () => {
    const starter = routineTemplateStarter(push as any, map(timer('push_day'), ex('bench_press'), ex('dips'), tick('other')))
    expect(starter.name).toBe('Push day')
    expect(starter.trackables.map((t: any) => t.tracker.tag)).toEqual(['push_day', 'bench_press', 'dips'])
    expect(starter.routines).toEqual([{ id: 'tpl-push', timer: push.timer, exercises: push.exercises }])
  })
})

describe('installing a template with routines (stored)', () => {
  const stored = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : undefined)
  const template = () =>
    new Template({
      name: 'PPL',
      trackables: [timer('push_day'), ex('bench_press'), ex('dips')].map((t) => new Trackable(t.toTrackable())),
      routines: [push],
    } as any)

  beforeEach(() => {
    mem.files.clear()
    mem.failPut.clear()
    resetExerciseStore()
  })

  it('adds the trackers and the routine once; installing again changes nothing', async () => {
    mem.files.set('exercise.json', JSON.stringify({ ...emptyExerciseFile(), sessions: { s1: { id: 's1', startedAt: 1, pausedMs: 0, entries: [], endedAt: 5, updated: 5 } } }))
    const first = await installTemplate(template())
    expect(first.ok).toBe(true)
    expect(Object.keys(stored('trackers.json')).sort()).toEqual(['bench_press', 'dips', 'push_day'])
    const file = stored('exercise.json')
    expect(Object.keys(file.routines)).toEqual(['tpl-push'])
    expect(file.routines['tpl-push'].exercises.map((e: any) => e.tag)).toEqual(['bench_press', 'dips'])
    expect(Object.keys(file.sessions)).toEqual(['s1']) // history untouched

    const again = await installTemplate(template())
    expect(again.ok).toBe(true)
    expect(again.routines?.kept).toEqual(['tpl-push'])
    expect(Object.keys(stored('exercise.json').routines)).toEqual(['tpl-push'])
  })

  it("keeps the phone's own tracker and routine uses it", async () => {
    mem.files.set('trackers.json', JSON.stringify({ bench_press: { ...ex('bench_press', 'mine').asObject, label: 'My bench' } }))
    const r = await installTemplate(template())
    expect(r.ok).toBe(true)
    expect(stored('trackers.json').bench_press.label).toBe('My bench')
    expect(stored('exercise.json').routines['tpl-push'].exercises[0]).toEqual({ trackerId: 'mine', tag: 'bench_press' })
  })

  it('a routine that cannot be saved is reported, never "installed"', async () => {
    mem.failPut.add('exercise.json')
    const r = await installTemplate(template())
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/workout routines could not be saved/)
    expect(stored('exercise.json')).toBeUndefined()
    mem.failPut.clear()
    resetExerciseStore()
    const retry = await installTemplate(template())
    expect(retry.ok).toBe(true)
    expect(Object.keys(stored('exercise.json').routines)).toEqual(['tpl-push'])
  })

  it('trackers that cannot be saved stop the install before the routines', async () => {
    mem.failPut.add('trackers.json')
    const r = await installTemplate(template())
    expect(r.ok).toBe(false)
    expect(stored('exercise.json')).toBeUndefined()
  })
})
