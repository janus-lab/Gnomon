/**
 * Timers that sleep while Nomie is not on screen (CLAUDE.md I35).
 *
 * The Android WebView keeps running the page's JavaScript timers when the screen is off
 * or the app is in the background (Capacitor keeps the WebView running; Android only
 * freezes the app later, and not at all while it is the app on top with the screen off).
 * Every timer that fires there wakes the phone's CPU for nothing: nobody sees a clock or
 * a reminder check on a dark screen. So:
 *
 * - secondClock: Date.now(), once a second, only while the page is visible and someone
 *   is subscribed. One timer for every running-timer display, workout clock and pill.
 *   Becoming visible updates it at once, so a clock never shows a stale time.
 * - everyWhileVisible(fn, ms): fn every ms while visible. Hidden, nothing runs; when the
 *   page is visible again and a period has passed meanwhile, fn runs once at once (the
 *   check that would have happened), then the period starts again.
 *
 * Times are always computed from timestamps, never by counting ticks, so skipping ticks
 * changes nothing that is recorded.
 */
import { readable, type Readable } from 'svelte/store'

export const isPageVisible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden'

const onVisibilityChange = (fn: () => void): (() => void) => {
  if (typeof document === 'undefined') return () => undefined
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}

export const secondClock: Readable<number> = readable(Date.now(), (set) => {
  let timer: ReturnType<typeof setInterval> | undefined
  const stop = () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }
  const update = () => {
    if (isPageVisible()) {
      set(Date.now())
      if (timer === undefined) timer = setInterval(() => set(Date.now()), 1000)
    } else stop()
  }
  update()
  const off = onVisibilityChange(update)
  return () => {
    stop()
    off()
  }
})

/** Runs fn every ms while the page is visible (see above). Returns a function that stops it. */
export const everyWhileVisible = (fn: () => unknown, ms: number): (() => void) => {
  let timer: ReturnType<typeof setInterval> | undefined
  let last = Date.now()
  const run = () => {
    last = Date.now()
    try {
      const r = fn() as any
      if (r && typeof r.catch === 'function') r.catch((e: unknown) => console.error('Periodic check failed', e))
    } catch (e) {
      console.error('Periodic check failed', e)
    }
  }
  const stop = () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }
  const update = () => {
    if (!isPageVisible()) return stop()
    if (timer === undefined) {
      if (Date.now() - last >= ms) run()
      timer = setInterval(run, ms)
    }
  }
  update()
  const off = onVisibilityChange(update)
  return () => {
    stop()
    off()
  }
}
