// @vitest-environment jsdom
/**
 * Long press on a tracker button and "track on this day" (Streak, Calendar), round 9:
 * - an Exercise tracker's long press saved its bare tag (value 1, no sets): now it opens
 *   its logger like a tap;
 * - a running Timer's long press counted only the part since the last start (a pause's
 *   time was left on the timer) and left the timer holding the saved time;
 * - "track on this day" dropped an exercise's sets, and threw when the input was closed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ saved: [] as Array<any>, confirm: true, reset: [] as Array<any>, stop: [] as Array<any>, tap: [] as Array<any>, input: undefined as any }))

vi.mock('../../domains/tracker/TrackerStore', () => ({
  startTimer: vi.fn(async () => undefined),
  stopTimer: vi.fn(async (t: any) => calls.stop.push(t.tag)),
  resetTimer: vi.fn(async (t: any) => calls.reset.push(t.tag)),
}))
vi.mock('../../store/interact', () => ({ Interact: { confirm: vi.fn(async () => calls.confirm) } }))
vi.mock('../../domains/tracker/input/TrackerInputStore', () => ({
  onTrackerTap: vi.fn((t: any) => calls.tap.push(t.tag)),
  getTrackerInputAsString: vi.fn(async () => calls.input),
}))
vi.mock('../../domains/ledger/LedgerStore', () => ({ saveLog: vi.fn(async (log: any) => (calls.saved.push(log), log)) }))
vi.mock('../../domains/capture-log/CaptureLogStore', () => ({ ActiveLogStore: {} }))
vi.mock('../../domains/capture-log/capture-save', () => ({
  takeAndSave: vi.fn(async (_s: any, note: string, save: any) => !!(await save({ note }))),
}))
vi.mock('../../domains/nomie-log/LogEditorStore', () => ({ openLogEditor: vi.fn() }))
vi.mock('../../domains/preferences/Preferences', () => ({ getDateFormats: () => ({ tinyDate: 'D MMM' }) }))
vi.mock('../../modules/scoring/score-note', () => ({ default: () => 0 }))

import { onTrackerLongPress } from './tracker-utils'
import { trackOnThisDay } from '../../domains/steak/StreakStore'

const timer = (extra: any) => ({ tag: 'upper', type: 'timer', toNoteString: (v: number) => `#upper(${Math.round(v)})`, ...extra })

beforeEach(() => {
  calls.saved = []
  calls.reset = []
  calls.stop = []
  calls.tap = []
  calls.confirm = true
  calls.input = undefined
})

describe('long press', () => {
  it('an Exercise tracker opens its logger (like a tap) instead of saving the bare tag', async () => {
    await onTrackerLongPress({ tag: 'curls', type: 'exercise', toNoteString: () => '#curls' }, {} as any)
    expect(calls.tap).toEqual(['curls'])
    expect(calls.saved).toEqual([])
  })

  it('a running Timer saves its whole time (paused part included) and starts again from zero', async () => {
    const started = Date.now() - 60000
    await onTrackerLongPress(timer({ started, timeTracked: 120 }), {} as any)
    expect(calls.stop).toEqual(['upper'])
    expect(calls.saved.map((l) => l.note)).toEqual(['#upper(180)'])
    expect(calls.reset).toEqual(['upper'])
  })

  it('declining "Save Note?" leaves the stopped timer with its time (nothing reset, nothing saved)', async () => {
    calls.confirm = false
    await onTrackerLongPress(timer({ started: Date.now() - 30000, timeTracked: 0 }), {} as any)
    expect(calls.saved).toEqual([])
    expect(calls.reset).toEqual([])
  })

  it('other trackers still save their default value', async () => {
    await onTrackerLongPress({ tag: 'water', type: 'value', toNoteString: () => '#water(1)' }, {} as any)
    expect(calls.saved.map((l) => l.note)).toEqual(['#water(1)'])
  })
})

describe('track on this day (Streak, Calendar)', () => {
  const trackable = (type: string) => ({ tag: '#curls', type: 'tracker', tracker: { tag: 'curls', type, getIncluded: () => '' } }) as any

  it('keeps an exercise’s sets on the log', async () => {
    const exercise = { v: 1, sets: [{ reps: 10 }, { reps: 10 }] }
    calls.input = { raw: '#curls(20) 2 sets, 10/10 reps', exercise }
    expect(await trackOnThisDay(trackable('exercise'), new Date('2026-11-20T10:00:00'), {} as any)).toBe(true)
    expect(calls.saved).toHaveLength(1)
    expect(calls.saved[0].note).toBe('#curls(20) 2 sets, 10/10 reps')
    expect(calls.saved[0].exercise).toEqual(exercise)
  })

  it('closing the input saves nothing (and does not throw)', async () => {
    calls.input = undefined
    expect(await trackOnThisDay(trackable('value'), new Date('2026-11-20T10:00:00'), {} as any)).toBe(false)
    expect(calls.saved).toEqual([])
  })
})

describe('what a long press saves (ready build review)', () => {
  // A long press saved "#egg" without the include when the tracker had no default
  it('the include is added with or without a default, as a tap adds it', async () => {
    const { default: TrackerClass } = await import('./TrackerClass')
    expect(new TrackerClass({ tag: 'egg', type: 'tick', include: '#protein(6) #calories(78)' }).toNoteString()).toBe('#egg #protein(6) #calories(78)')
    expect(new TrackerClass({ tag: 'egg', type: 'tick', default: 2, include: '#protein({value}*6)' }).toNoteString()).toBe('#egg(2) #protein(12)')
    expect(new TrackerClass({ tag: 'water', type: 'value', default: 0 }).toNoteString()).toBe('#water(0)')
    expect(new TrackerClass({ tag: 'water', type: 'value' }).toNoteString(3)).toBe('#water(3)')
  })
})
