// @vitest-environment jsdom
/**
 * Location source used by saving (CLAUDE.md I23). quickLocation must never wait for a
 * new fix; refreshLocation is one request at a time and always ends.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nat = vi.hoisted(() => ({
  native: false,
  lastKnown: vi.fn(),
  current: vi.fn(),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => nat.native },
  registerPlugin: () => ({ lastKnown: (...a: any[]) => nat.lastKnown(...a), current: (...a: any[]) => nat.current(...a) }),
}))

import locate, { getCachedLocation, quickLocation, refreshLocation, warmLocation } from './locate'

const cache = (ageMs: number) =>
  localStorage.setItem('loc-cache', JSON.stringify({ time: Date.now() - ageMs, latitude: 1, longitude: 2, lat: 1, lng: 2 }))
let geoCalls: Array<{ ok: Function; fail: Function; options: any }> = []

beforeEach(() => {
  localStorage.clear()
  nat.native = false
  nat.lastKnown.mockReset()
  nat.current.mockReset()
  geoCalls = []
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: (ok: Function, fail: Function, options: any) => geoCalls.push({ ok, fail, options }) },
  })
})
afterEach(() => vi.useRealTimers())

describe('quickLocation (web)', () => {
  it('returns a position from the last 2 minutes without asking for a fix', async () => {
    cache(60_000)
    expect(await quickLocation()).toMatchObject({ latitude: 1, longitude: 2 })
    expect(geoCalls).toHaveLength(0)
  })
  it('returns null for an older position, still without asking for a fix', async () => {
    cache(3 * 60_000)
    expect(await quickLocation()).toBeNull()
    expect(geoCalls).toHaveLength(0)
  })
  it('ignores a position from the future (clock changed)', () => {
    cache(-10 * 60_000)
    expect(getCachedLocation()).toBeNull()
  })
})

describe('quickLocation (Android)', () => {
  beforeEach(() => (nat.native = true))
  it("uses the position Android already has when it is recent, and caches it", async () => {
    nat.lastKnown.mockResolvedValue({ permission: true, available: true, latitude: 5, longitude: 6, ageMs: 30_000 })
    const pos = await quickLocation()
    expect(pos).toMatchObject({ latitude: 5, longitude: 6 })
    expect(Date.now() - pos!.time).toBeGreaterThanOrEqual(30_000)
    expect(getCachedLocation()).toMatchObject({ latitude: 5 })
    expect(nat.current).not.toHaveBeenCalled()
  })
  it('does not use an old last-known position', async () => {
    nat.lastKnown.mockResolvedValue({ permission: true, available: true, latitude: 5, longitude: 6, ageMs: 10 * 60_000 })
    expect(await quickLocation()).toBeNull()
  })
  it('never waits more than 300 ms for the native call', async () => {
    vi.useFakeTimers()
    nat.lastKnown.mockReturnValue(new Promise(() => {}))
    const p = quickLocation()
    await vi.advanceTimersByTimeAsync(301)
    expect(await p).toBeNull()
  })
  it('without permission: null, no prompt', async () => {
    nat.lastKnown.mockResolvedValue({ permission: false, available: false })
    expect(await quickLocation()).toBeNull()
    expect(nat.current).not.toHaveBeenCalled()
  })
})

describe('refreshLocation', () => {
  it('asks once for concurrent callers and caches the result', async () => {
    const a = refreshLocation()
    const b = refreshLocation()
    expect(geoCalls).toHaveLength(1)
    expect(geoCalls[0].options.maximumAge).toBe(120000)
    geoCalls[0].ok({ coords: { latitude: 7, longitude: 8 } })
    expect(await a).toMatchObject({ latitude: 7 })
    expect(await b).toMatchObject({ latitude: 7 })
    expect(getCachedLocation()).toMatchObject({ latitude: 7, longitude: 8 })
  })
  it('always ends, even if the platform never answers', async () => {
    vi.useFakeTimers()
    const p = refreshLocation()
    const outcome = p.then(() => 'resolved', () => 'rejected')
    await vi.advanceTimersByTimeAsync(20_001)
    expect(await outcome).toBe('rejected')
    // and the next request is a new one
    const next = refreshLocation()
    expect(geoCalls).toHaveLength(2)
    geoCalls[1].ok({ coords: { latitude: 1, longitude: 1 } })
    await next
  })
  it('Android: asks NomieLocation.current, with the permission prompt only when asked', async () => {
    nat.native = true
    nat.current.mockResolvedValue({ available: true, latitude: 3, longitude: 4, ageMs: 0 })
    await refreshLocation({ prompt: true })
    expect(nat.current).toHaveBeenCalledWith({ timeoutMs: 15000, prompt: true })
    expect(geoCalls).toHaveLength(0)
  })
})

describe('warmLocation and locate()', () => {
  it('warmLocation does nothing when the cache is younger than a minute', () => {
    cache(30_000)
    warmLocation()
    expect(geoCalls).toHaveLength(0)
  })
  it('warmLocation refreshes an older cache in the background', async () => {
    cache(90_000)
    warmLocation()
    expect(geoCalls).toHaveLength(1)
    geoCalls[0].ok({ coords: { latitude: 1, longitude: 1 } })
    await new Promise((r) => setTimeout(r, 0))
    expect(getCachedLocation()).toMatchObject({ latitude: 1 })
  })
  it('Android: warmLocation uses a position Android got in the last minute, without a new fix', async () => {
    nat.native = true
    cache(90_000)
    nat.lastKnown.mockResolvedValue({ permission: true, available: true, latitude: 5, longitude: 6, ageMs: 20_000 })
    warmLocation()
    await new Promise((r) => setTimeout(r, 0))
    expect(nat.current).not.toHaveBeenCalled()
    expect(getCachedLocation()).toMatchObject({ latitude: 5, longitude: 6 })
  })
  it('Android: warmLocation asks for a new fix when Android has nothing that recent', async () => {
    nat.native = true
    cache(90_000)
    nat.lastKnown.mockResolvedValue({ permission: true, available: true, latitude: 5, longitude: 6, ageMs: 5 * 60_000 })
    nat.current.mockResolvedValue({ available: true, latitude: 7, longitude: 8, ageMs: 0 })
    warmLocation({ prompt: true })
    await new Promise((r) => setTimeout(r, 0))
    expect(nat.current).toHaveBeenCalledWith(expect.objectContaining({ prompt: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(getCachedLocation()).toMatchObject({ latitude: 7 })
  })
  it('locate() still gives waiting screens up to 3 s, and the late fix is cached', async () => {
    vi.useFakeTimers()
    const p = locate().then(() => 'resolved', () => 'rejected')
    await vi.advanceTimersByTimeAsync(3001)
    expect(await p).toBe('rejected')
    geoCalls[0].ok({ coords: { latitude: 9, longitude: 10 } })
    await vi.advanceTimersByTimeAsync(0)
    expect(getCachedLocation()).toMatchObject({ latitude: 9 })
  })
})
