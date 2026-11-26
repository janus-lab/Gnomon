// @vitest-environment jsdom
/**
 * Round 10: the overdue-reminders check (pointer-loader) ran every 10 s around the clock,
 * with the screen off too, and every "Later" left an extra timer behind (after the 2 hour
 * pause a new 10 s timer was added next to the 2 hour one). Now: every 10 s while on
 * screen, nothing while hidden, "Later" = no popup for 2 hours, one timer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ confirm: vi.fn(() => Promise.resolve(false)), open: vi.fn() }))
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
vi.mock('../trackable/TrackableStore', async () => {
  const { writable } = await import('svelte/store')
  return { AllTrackablesAsArray: writable([{ type: 'pointer', ptr: { reminder: true, reminderdate: new Date('2026-11-27T09:00:00') } }]) }
})
vi.mock('../pointers/pointer-store', () => ({ openPointersModal: h.open }))
vi.mock('../../store/interact', () => ({ Interact: { confirm: h.confirm } }))

import { flushSync, mount, unmount } from 'svelte'
import PointerLoader from './pointer-loader.svelte'

let visibility: 'visible' | 'hidden' = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
const setVisibility = (v: 'visible' | 'hidden') => {
  visibility = v
  document.dispatchEvent(new Event('visibilitychange'))
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  flushSync()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-27T10:00:00'))
  visibility = 'visible'
  h.confirm.mockClear()
})
afterEach(() => vi.useRealTimers())

describe('overdue reminders check', () => {
  it('asks every 10 s on screen, never while hidden, and asks at once on return', async () => {
    const target = document.createElement('div')
    const c = mount(PointerLoader, { target })
    flushSync()
    setVisibility('hidden')
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(5 * 60_000)
    await settle()
    expect(h.confirm).not.toHaveBeenCalled()
    setVisibility('visible')
    await settle()
    expect(h.confirm).toHaveBeenCalledTimes(1)
    unmount(c)
  })

  it('"Later" pauses it for 2 hours with one timer, then it asks again', async () => {
    const target = document.createElement('div')
    const c = mount(PointerLoader, { target })
    flushSync()
    vi.advanceTimersByTime(10_000)
    await settle() // asked, answered Later
    expect(h.confirm).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(119 * 60_000)
    await settle()
    expect(h.confirm).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2 * 60_000)
    await settle()
    expect(h.confirm).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(1)
    unmount(c)
    expect(vi.getTimerCount()).toBe(0)
  })
})
