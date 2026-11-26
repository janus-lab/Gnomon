// @vitest-environment jsdom
/**
 * Round 10 (screen off / background): Nomie's periodic work sleeps while the page is
 * hidden (CLAUDE.md I35).
 * - Every running-timer display had its own 1 s timer, and they kept running with the
 *   screen off (4 timers for 2 running Timers on Track, 240 wakeups a minute, hidden too).
 * - secondClock: one shared timer, none while hidden or without subscribers.
 * - everyWhileVisible: periodic checks (reminders, new day, backup notice, Plan's clock)
 *   stop while hidden and catch up once when the page is visible again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))

import { flushSync, mount, unmount } from 'svelte'
import { everyWhileVisible, secondClock } from './clock'
import Counter from '../../components/counter/counter.svelte'

let visibility: 'visible' | 'hidden' = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
const setVisibility = (v: 'visible' | 'hidden') => {
  visibility = v
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-27T10:00:00'))
  visibility = 'visible'
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('secondClock', () => {
  it('ticks once a second while visible, with one timer for every subscriber', () => {
    const a: number[] = []
    const b: number[] = []
    const offA = secondClock.subscribe((t) => a.push(t))
    const offB = secondClock.subscribe((t) => b.push(t))
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(3000)
    expect(a.length).toBe(4) // the current time at once, then 3 ticks
    expect(b.length).toBe(4)
    offA()
    offB()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('runs no timer while hidden, and shows the current time at once when visible again', () => {
    const seen: number[] = []
    const off = secondClock.subscribe((t) => seen.push(t))
    setVisibility('hidden')
    expect(vi.getTimerCount()).toBe(0)
    const before = seen.length
    vi.advanceTimersByTime(60_000)
    expect(seen.length).toBe(before)
    setVisibility('visible')
    expect(seen[seen.length - 1]).toBe(Date.now())
    expect(vi.getTimerCount()).toBe(1)
    off()
  })
})

describe('everyWhileVisible', () => {
  it('runs every period while visible and not at all while hidden', () => {
    const fn = vi.fn()
    const stop = everyWhileVisible(fn, 10_000)
    vi.advanceTimersByTime(30_000)
    expect(fn).toHaveBeenCalledTimes(3)
    setVisibility('hidden')
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(10 * 60_000)
    expect(fn).toHaveBeenCalledTimes(3)
    stop()
  })

  it('catches up once when visible again after a period, but not after a short look away', () => {
    const fn = vi.fn()
    const stop = everyWhileVisible(fn, 10_000)
    vi.advanceTimersByTime(4_000)
    setVisibility('hidden')
    vi.advanceTimersByTime(2_000)
    setVisibility('visible') // 6 s since the start: not due yet
    expect(fn).toHaveBeenCalledTimes(0)
    setVisibility('hidden')
    vi.advanceTimersByTime(5 * 60_000)
    setVisibility('visible') // overdue: the check that would have run, once
    expect(fn).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10_000)
    expect(fn).toHaveBeenCalledTimes(2)
    stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a failing check does not stop the next ones', () => {
    const fn = vi.fn(() => {
      throw new Error('boom')
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const stop = everyWhileVisible(fn, 1000)
    vi.advanceTimersByTime(3000)
    expect(fn).toHaveBeenCalledTimes(3)
    stop()
    err.mockRestore()
  })
})

describe('running-timer display (Counter)', () => {
  const started = () => Date.now() - 65_000 // 1 min 05 s ago
  it('several running timers share one timer, and none runs while the screen is off', () => {
    const els = [0, 1, 2].map(() => {
      const target = document.createElement('div')
      document.body.appendChild(target)
      return { target, c: mount(Counter, { target, props: { started: started(), initialDuration: 0 } }) }
    })
    flushSync()
    expect(vi.getTimerCount()).toBe(1)
    expect(els[0].target.textContent?.replace(/\s/g, '')).toContain('01:05')
    vi.advanceTimersByTime(2000)
    flushSync()
    expect(els[0].target.textContent?.replace(/\s/g, '')).toContain('01:07')
    setVisibility('hidden')
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    setVisibility('visible')
    flushSync()
    // the time comes from 'started': correct at once after the screen comes back
    expect(els[2].target.textContent?.replace(/\s/g, '')).toContain('02:07')
    els.forEach((e) => unmount(e.c))
    expect(vi.getTimerCount()).toBe(0)
  })
})
