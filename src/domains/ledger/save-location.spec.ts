// @vitest-environment jsdom
/**
 * Saving never waits for a location fix (CLAUDE.md I23, Nov 2026).
 *
 * Bug (Preview 3 on the phone): with Location Lookup on (the default), saveLog awaited
 * navigator.geolocation. The Android WebView waits for a brand new fix on every request
 * (Chromium's platform provider never uses the position Android already has), so every
 * tap took 2-3 s before it was stored, or 3 s and then saved without a position.
 *
 * Intended:
 * - a position from the last 2 minutes is added at once;
 * - without one, the entry is stored at once, and the position is added to the stored
 *   entry when a new fix arrives: only if the entry still exists and still has none,
 *   nothing else in the book changes, one fix and one write per book for rapid taps;
 * - no fix: the entry stays as it was saved.
 * Real: saveLog, LedgerStore, NLog. Mocked: the storage engine (in memory) and the
 * location source. Assertions read the stored books.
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

type Pos = { time: number; latitude: number; longitude: number }
const mem = vi.hoisted(() => ({
  files: new Map<string, string>(),
  puts: [] as Array<string>,
  alwaysLocate: true,
  known: null as Pos | null,
  fix: null as null | { resolve: (p: Pos) => void; reject: (e: any) => void; promise: Promise<Pos> },
  refreshCalls: 0,
}))

vi.mock('../storage/storage', () => {
  const clone = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => clone(p),
    getStrict: async (p: string) => clone(p),
    put: async (p: string, c: any) => {
      mem.puts.push(p)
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
vi.mock('../locations/LocationStore', () => ({ findNearestLocationHeavy: () => null }))
vi.mock('../preferences/Preferences', async (orig) => ({
  ...((await orig()) as any),
  getRawPrefs: () => ({ alwaysLocate: mem.alwaysLocate }),
}))
vi.mock('../../modules/locate/locate', () => ({
  LOCATION_FRESH_MS: 120000,
  quickLocation: async () => mem.known,
  warmLocation: () => {},
  refreshLocation: () => {
    mem.refreshCalls++
    if (!mem.fix) {
      let resolve: any, reject: any
      const promise = new Promise<Pos>((res, rej) => ((resolve = res), (reject = rej)))
      mem.fix = { resolve, reject, promise }
    }
    return mem.fix.promise
  },
}))

import NLog from '../nomie-log/nomie-log'
import { LedgerStore, saveLog, locationPatchesSettled } from './LedgerStore'

const ATHENS = { time: Date.now(), latitude: 37.9838, longitude: 23.7275 }
const stored = () => {
  const out: Array<any> = []
  for (const [k, v] of mem.files) if (/books\/[^_]+$/.test(k)) out.push(...JSON.parse(v))
  return out
}
const bookPuts = () => mem.puts.filter((p) => /books\/[^_]+$/.test(p)).length
const save = (note: string, extra: any = {}) => saveLog(new NLog({ note, end: Date.now(), ...extra }))
const tick = () => new Promise((r) => setTimeout(r, 0))
/** The location request starts right after the save resolved */
const fixRequested = async () => {
  for (let i = 0; i < 20 && !mem.fix; i++) await tick()
  if (!mem.fix) throw new Error('no location request')
  return mem.fix
}

beforeEach(async () => {
  await locationPatchesSettled().catch(() => {})
  mem.files.clear()
  LedgerStore.reset()
  LedgerStore.update((s) => ({ ...s, books: {} }))
  mem.puts = []
  mem.alwaysLocate = true
  mem.known = null
  mem.fix = null
  mem.refreshCalls = 0
})

describe('saving with Location Lookup on', () => {
  it('stores the entry without waiting for a fix that has not arrived', async () => {
    const result = await Promise.race([save('#coffee'), new Promise((r) => setTimeout(() => r('still waiting'), 500))])
    expect(result).not.toBe('still waiting')
    expect(stored()).toHaveLength(1)
    expect(stored()[0].note).toBe('#coffee')
    expect(stored()[0].lat).toBeFalsy()
    ;(await fixRequested()).reject({ code: 3 })
    await locationPatchesSettled()
  })

  it('adds the position to the stored entry when the fix arrives, without touching other entries', async () => {
    mem.known = ATHENS
    await save('#water') // known position: added at once
    mem.known = null
    await save('#coffee')
    const before = stored().find((l) => l.note === '#water')
    ;(await fixRequested()).resolve({ time: Date.now(), latitude: 40.6401, longitude: 22.9444 })
    await locationPatchesSettled()
    const after = stored()
    expect(after).toHaveLength(2)
    const coffee = after.find((l) => l.note === '#coffee')
    expect(coffee.lat).toBeCloseTo(40.6401)
    expect(coffee.lng).toBeCloseTo(22.9444)
    expect(after.find((l) => l.note === '#water')).toEqual(before)
  })

  it('uses a known position at once: one write, no extra lookup', async () => {
    mem.known = ATHENS
    await save('#coffee')
    await locationPatchesSettled()
    expect(stored()[0].lat).toBeCloseTo(37.9838)
    expect(stored()[0].lng).toBeCloseTo(23.7275)
    expect(bookPuts()).toBe(1)
    expect(mem.refreshCalls).toBe(0)
  })

  it('keeps the entry as saved when no fix comes', async () => {
    await save('#coffee')
    const saved = stored()[0]
    ;(await fixRequested()).reject({ code: 3, message: 'Timeout expired' })
    await locationPatchesSettled()
    expect(stored()).toEqual([saved])
    expect(bookPuts()).toBe(1)
  })

  it('does not bring back an entry deleted (Undo) before the fix arrived', async () => {
    const res = await save('#coffee')
    await LedgerStore.deleteLogs([res!.log])
    expect(stored()).toHaveLength(0)
    ;(await fixRequested()).resolve(ATHENS)
    await locationPatchesSettled()
    expect(stored()).toHaveLength(0)
  })

  it('never replaces a position the entry already has', async () => {
    const res = await saveLog(new NLog({ note: '#coffee', end: Date.now(), lat: 1.5, lng: 2.5 }))
    expect(res).toBeTruthy()
    await locationPatchesSettled()
    expect(stored()[0].lat).toBe(1.5)
    expect(stored()[0].lng).toBe(2.5)
    expect(mem.refreshCalls).toBe(0)
  })

  it('rapid taps: every entry stored at once and located later with one fix and one extra write', async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) => save(`#coffee ${i}`)))
    expect(stored()).toHaveLength(10)
    expect(bookPuts()).toBe(10)
    ;(await fixRequested()).resolve(ATHENS)
    await locationPatchesSettled()
    const after = stored()
    expect(after).toHaveLength(10)
    expect(new Set(after.map((l) => l._id)).size).toBe(10)
    expect(after.every((l) => l.lat && l.lng)).toBe(true)
    expect(mem.refreshCalls).toBe(1)
    expect(bookPuts()).toBe(11)
  })

  it('a save made while the position is being written is kept (lock)', async () => {
    await save('#coffee')
    ;(await fixRequested()).resolve(ATHENS)
    const second = save('#tea') // races the position write
    await locationPatchesSettled()
    await second
    await locationPatchesSettled()
    const notes = stored().map((l) => l.note).sort()
    expect(notes).toEqual(['#coffee', '#tea'])
    expect(stored().find((l) => l.note === '#coffee').lat).toBeCloseTo(37.9838)
  })
})

describe('saving with Location Lookup off', () => {
  it('does not look up a position', async () => {
    mem.alwaysLocate = false
    mem.known = ATHENS
    await save('#coffee')
    await tick()
    await locationPatchesSettled()
    expect(stored()[0].lat).toBeFalsy()
    expect(mem.refreshCalls).toBe(0)
  })
})
