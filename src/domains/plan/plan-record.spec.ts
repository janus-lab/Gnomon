// @vitest-environment jsdom
/**
 * Recording planned activities through each tracker type's normal behaviour.
 *
 * Real: recordOccurrence, getTrackerInputAsString (the function a tap on Track
 * uses), saveLog, LedgerStore, NomieLog, TrackerStore timers, ActiveLogStore,
 * PlanStore. Fake: the storage engine (in memory, can fail) and the tracker's
 * input screen, which answers as the user would (Save / Insert / Start / dismiss).
 * Assertions read the stored books and plan.json.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  })
})

const mem = vi.hoisted(() => ({
  files: new Map<string, string>(),
  failPut: new Set<string>(),
  putDelay: 0,
  modal: null as any, // what the user does in the tracker's input screen
  modalsOpened: 0,
}))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

vi.mock('../storage/storage', () => {
  const read = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => read(p),
    getStrict: async (p: string) => read(p),
    put: async (p: string, c: any) => {
      const serialized = JSON.stringify(c)
      if (mem.putDelay) await sleep(mem.putDelay)
      if ([...mem.failPut].some((f) => p.startsWith(f))) throw new Error(`write failed: ${p}`)
      mem.files.set(p, serialized)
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
vi.mock('../trackable/TrackableStore', () => ({ InitTrackableStore: vi.fn(async () => ({})) }))
// The tracker's input screen (input-modal.svelte), driven like a user would
vi.mock('../../components/backdrop/BackdropStore2', () => ({
  openModal: (opts: any) => {
    mem.modalsOpened++
    const payload = opts.componentProps.payload
    const answer = mem.modal
    setTimeout(async () => {
      if (!answer || answer === 'dismiss') return // closed without Save: like the real modal, no answer
      if (answer === 'start') {
        const { startTimer } = await import('../tracker/TrackerStore')
        await startTimer(payload.tracker) // input-modal: Start, then close
        return
      }
      payload.onComplete({ tracker: payload.tracker, ...answer })
    }, 0)
  },
  closeModal: vi.fn(),
}))
vi.mock('../tracker/input/input-modal.svelte', () => ({ default: {} }))

import { get } from 'svelte/store'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { LedgerStore } from '../ledger/LedgerStore'
import { ActiveLogStore } from '../capture-log/CaptureLogStore'
import { TrackerStore } from '../tracker/TrackerStore'
import { recordOccurrence } from './plan-record'
import { loadPlan, resetPlanStore, updatePlan } from './PlanStore'
import { DAYS, addSchedule, occurrencesOn } from './plan-schedule'
import { todayKey } from './plan-dates'

const storedLogs = (): Array<any> =>
  [...mem.files.entries()].filter(([k]) => k.startsWith('data/books/') && !k.endsWith('_last')).flatMap(([, v]) => JSON.parse(v))
const storedPlan = () => JSON.parse(mem.files.get('plan.json') || 'null')

let seq = 0
/** Plan the tracker for today and return today's occurrence */
const planFor = async (tracker: TrackerClass) => {
  const id = `act-${++seq}`
  await updatePlan((p) => addSchedule(p, { tracker: { id: tracker.id, tag: tracker.tag }, start: 600, duration: 30, days: DAYS.every }, todayKey(), 1, id).plan)
  return occurrencesOn(storedPlan(), todayKey()).find((o) => o.activityId === id)!
}
const doneOf = (occ: any) => storedPlan().activities[occ.activityId].done?.[occ.date]

const make = async (props: any) => {
  const t = new TrackerClass(props)
  await TrackerStore.upsert(t)
  return get(TrackerStore)[t.tag] as TrackerClass
}

beforeEach(async () => {
  mem.files.clear()
  mem.failPut.clear()
  mem.putDelay = 0
  mem.modal = null
  mem.modalsOpened = 0
  LedgerStore.reset()
  LedgerStore.update((s) => ({ ...s, books: {} }))
  ActiveLogStore.set({ start: null, end: null })
  TrackerStore.set({})
  resetPlanStore()
  await loadPlan()
})

describe('each tracker type records with its own behaviour', () => {
  it('tick: one tap saves the normal "#tag" log, no input screen; done points at that log', async () => {
    const water = await make({ tag: 'water', type: 'tick' })
    const occ = await planFor(water)
    const r = await recordOccurrence(occ, water, {})
    expect(r.status).toBe('recorded')
    expect(mem.modalsOpened).toBe(0)
    const logs = storedLogs()
    expect(logs.map((l) => l.note)).toEqual(['#water'])
    expect(doneOf(occ)).toMatchObject({ logId: logs[0]._id })
  })

  it('tick with a default value records it, as on Track', async () => {
    const water = await make({ tag: 'water', type: 'tick', default: 2 })
    const r = await recordOccurrence(await planFor(water), water, {})
    expect(r.status).toBe('recorded')
    expect(storedLogs().map((l) => l.note)).toEqual(['#water(2)'])
  })

  it.each([
    ['value', { tag: 'weight', type: 'value', uom: 'kg' }, { action: 'save', value: 72.5 }, '#weight(72.5)'],
    ['range', { tag: 'mood', type: 'range', min: 1, max: 10 }, { action: 'save', value: 7 }, '#mood(7)'],
    ['habit', { tag: 'meditate', type: 'habit' }, { action: 'save', value: 1 }, '#meditate(1)'],
    ['note', { tag: 'journal', type: 'note' }, { action: 'save', value: 1, suffix: 'felt great' }, '#journal felt great'],
    ['picker', { tag: 'lunch', type: 'picker', picks: ['pasta', 'salad'] }, { action: 'save', suffix: 'pasta' }, '#lunch pasta'],
  ])('%s: the tracker input opens; Save stores its normal log and only then marks done', async (_type, props, answer, note) => {
    const tracker = await make(props)
    const occ = await planFor(tracker)
    mem.modal = answer
    const r = await recordOccurrence(occ, tracker, {})
    expect(r.status).toBe('recorded')
    expect(mem.modalsOpened).toBe(1)
    expect(storedLogs().map((l) => l.note)).toEqual([note])
    expect(doneOf(occ)?.logId).toBe(storedLogs()[0]._id)
  })

  it('timer: Start only runs the timer (nothing recorded); Stop + Save records the measured time', async () => {
    const focus = await make({ tag: 'focus', type: 'timer' })
    const occ = await planFor(focus)
    mem.modal = 'start'
    const first = recordOccurrence(occ, focus, {})
    await sleep(30)
    expect(get(TrackerStore).focus.started).toBeTruthy()
    expect(storedLogs()).toEqual([])
    expect(doneOf(occ)).toBeUndefined()
    // Second tap: the timer screen shows the running timer; the user stops and saves 25 min
    mem.modal = { action: 'save', value: 1500 }
    const r = await recordOccurrence(occ, get(TrackerStore).focus, {})
    expect(r.status).toBe('recorded')
    expect(storedLogs().map((l) => l.note)).toEqual(['#focus(1500)'])
    expect(doneOf(occ)).toBeTruthy()
    void first // the first input was closed without an answer and stays unanswered
  })
})

describe('never marked done without a saved log', () => {
  it('dismissing the input saves nothing and marks nothing', async () => {
    const weight = await make({ tag: 'weight', type: 'value' })
    const occ = await planFor(weight)
    mem.modal = 'dismiss'
    const pending = recordOccurrence(occ, weight, {})
    const outcome = await Promise.race([pending.then(() => 'answered'), sleep(60).then(() => 'still open')])
    expect(outcome).toBe('still open')
    expect(storedLogs()).toEqual([])
    expect(doneOf(occ)).toBeUndefined()
  })

  it('Insert adds to the note box as on Track: not saved, not done', async () => {
    const weight = await make({ tag: 'weight', type: 'value' })
    const occ = await planFor(weight)
    mem.modal = { action: 'add', value: 70 }
    const r = await recordOccurrence(occ, weight, {})
    expect(r.status).toBe('added-to-note')
    expect(storedLogs()).toEqual([])
    expect(get(ActiveLogStore).note).toContain('#weight(70)')
    expect(doneOf(occ)).toBeUndefined()
  })

  it('a one-tap tracker saves on Insert too, as on Track', async () => {
    const weight = await make({ tag: 'weight', type: 'value', one_tap: true })
    const occ = await planFor(weight)
    mem.modal = { action: 'add', value: 70 }
    const r = await recordOccurrence(occ, weight, {})
    expect(r.status).toBe('recorded')
    expect(storedLogs().map((l) => l.note)).toEqual(['#weight(70)'])
  })

  it('a failed log write marks nothing', async () => {
    const water = await make({ tag: 'water', type: 'tick' })
    const occ = await planFor(water)
    mem.failPut.add('data/books/')
    const r = await recordOccurrence(occ, water, {})
    expect(r.status).toBe('not-saved')
    expect(storedLogs()).toEqual([])
    expect(doneOf(occ)).toBeUndefined()
  })

  it('if the plan cannot be updated the log stays saved once and the user is told', async () => {
    const water = await make({ tag: 'water', type: 'tick' })
    const occ = await planFor(water)
    mem.failPut.add('plan.json')
    const r = await recordOccurrence(occ, water, {})
    expect(r.status).toBe('plan-not-updated')
    expect(storedLogs()).toHaveLength(1)
    expect(doneOf(occ)).toBeUndefined()
  })

  it('a second tap while the first is saving does not save twice', async () => {
    const water = await make({ tag: 'water', type: 'tick' })
    const occ = await planFor(water)
    mem.putDelay = 30
    const [a, b] = await Promise.all([recordOccurrence(occ, water, {}), recordOccurrence(occ, water, {})])
    expect([a.status, b.status].sort()).toEqual(['busy', 'recorded'])
    expect(storedLogs()).toHaveLength(1)
  })

  it('a deleted tracker cannot be recorded and nothing breaks', async () => {
    const water = await make({ tag: 'water', type: 'tick' })
    const occ = await planFor(water)
    const r = await recordOccurrence(occ, undefined, {})
    expect(r.status).toBe('unavailable')
    expect(storedLogs()).toEqual([])
  })

  it('the tracker record itself is not changed by planning or recording a tick', async () => {
    const water = await make({ tag: 'water', type: 'tick', color: '#123456' })
    const before = mem.files.get('trackers.json')
    await recordOccurrence(await planFor(water), water, {})
    expect(mem.files.get('trackers.json')).toBe(before)
  })
})
