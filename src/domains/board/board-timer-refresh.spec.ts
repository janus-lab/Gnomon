// @vitest-environment jsdom
/**
 * Timer trackers on the Track tab (owner report, 1.0.0, Dec 2026): after Start, the timer was
 * listed under running timers but its button showed no running time until the app restarted;
 * after Stop and save it kept counting.
 *
 * Cause: getTrackablesFromStorage fills one module-level map (MasterTrackables) in place and
 * returned that same object every time, and each tab's button list is cached while the
 * trackables object is the same (board-trackables.ts). So the store changed, the object didn't,
 * and the tab kept its old buttons. These tests use the real stores and the real cache.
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
import { get } from 'svelte/store'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { TrackerStore, startTimer, stopTimer } from '../tracker/TrackerStore'
import { InitTrackableStore, TrackableStore } from '../trackable/TrackableStore'
import { getBoardTrackables } from './board-trackables'

const now = new Date('2026-12-10T10:00:00Z').getTime()
const board = { id: 'timers', elements: ['#reading'] }
// What the Track tab renders for this board, exactly as Uniboard asks for it
const button = () => getBoardTrackables(board, get(TrackableStore).trackables)[0]

beforeEach(async () => {
  mem.files.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  TrackerStore.set({})
  await TrackerStore.upsert(new TrackerClass({ tag: 'reading', label: 'Reading', type: 'timer', uom: 'timer' }))
  await InitTrackableStore()
})

describe('Track tab buttons follow a timer', () => {
  it('Start: the button shows the running timer at once', async () => {
    expect(button().tracker?.started).toBeFalsy()
    await startTimer(get(TrackerStore).reading)
    await vi.waitFor(() => expect(button().tracker?.started).toBe(now))
  })

  it('Stop: the button stops counting and keeps the time', async () => {
    await startTimer(get(TrackerStore).reading)
    await vi.waitFor(() => expect(button().tracker?.started).toBe(now))
    vi.setSystemTime(now + 70_000)
    await stopTimer(get(TrackerStore).reading)
    await vi.waitFor(() => expect(button().tracker?.started).toBeFalsy())
    expect(button().tracker?.timeTracked).toBe(70)
  })

  it('every rebuild of the trackables is a new object, so caches keyed on it see the change', async () => {
    const before = get(TrackableStore).trackables
    await InitTrackableStore()
    const after = get(TrackableStore).trackables
    expect(after).not.toBe(before)
    expect(Object.keys(after)).toEqual(Object.keys(before))
  })
})
