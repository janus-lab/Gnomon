// @vitest-environment jsdom
/**
 * Nomie's timer (startTimer / stopTimer, TrackerStore). A Timer tracker has no default
 * value (the editor does not offer one for timers), and Stop computed
 * `undefined + seconds` = NaN: the button showed 00:00:00 and the time was lost.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})
const mem = vi.hoisted(() => ({ files: new Map<string, string>() }))
vi.mock('../storage/storage', () => {
  const read = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  return {
    default: {
      storageType: () => 'local',
      get: async (p: string) => read(p),
      getStrict: async (p: string) => read(p),
      put: async (p: string, c: any) => void mem.files.set(p, JSON.stringify(c)),
      delete: async (p: string) => mem.files.delete(p),
      list: async () => [...mem.files.keys()],
      local: { get: () => null, put: () => null, remove: () => null },
    },
  }
})
vi.mock('../trackable/TrackableStore', () => ({ InitTrackableStore: vi.fn(async () => ({})), MasterTrackables: {} }))
import { get } from 'svelte/store'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { TrackerStore, resetTimer, startTimer, stopTimer } from './TrackerStore'

const stored = () => JSON.parse(mem.files.get('trackers.json') as string)
let now = new Date('2026-11-26T10:00:00Z').getTime()

beforeEach(async () => {
  mem.files.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  TrackerStore.set({})
})

const timer = async (props: any = {}) => {
  const t = new TrackerClass({ tag: 'reading', label: 'Reading', type: 'timer', uom: 'timer', ...props })
  await TrackerStore.upsert(t)
  return get(TrackerStore).reading as TrackerClass
}

describe('Nomie timer start / stop', () => {
  it('a timer without a default value: Stop keeps the time (was NaN, saved as null)', async () => {
    let t = await timer()
    t = await startTimer(t)
    vi.setSystemTime(now + 70_000)
    t = await stopTimer(t)
    expect(t.timeTracked).toBe(70)
    expect(stored().reading.timeTracked).toBe(70)
    expect(stored().reading.started).toBeUndefined()
  })
  it('resume adds to the time already tracked; reset clears it', async () => {
    let t = await timer()
    t = await startTimer(t)
    vi.setSystemTime(now + 30_000)
    t = await stopTimer(t)
    t = await startTimer(t)
    vi.setSystemTime(now + 50_000)
    t = await stopTimer(t)
    expect(t.timeTracked).toBe(50)
    t = await resetTimer(t)
    expect([stored().reading.timeTracked, stored().reading.started]).toEqual([0, undefined])
  })
  it('a timer with a default value still starts from it (unchanged)', async () => {
    let t = await timer({ default: 600 })
    t = await startTimer(t)
    vi.setSystemTime(now + 60_000)
    t = await stopTimer(t)
    expect(t.timeTracked).toBe(660)
  })
  it('Stop on a timer that is not running changes nothing (no NaN)', async () => {
    let t = await timer({ timeTracked: 25 })
    t = await stopTimer(t)
    expect(t.timeTracked).toBe(25)
    expect(stored().reading.timeTracked).toBe(25)
  })
})
