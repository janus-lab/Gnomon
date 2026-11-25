// @vitest-environment jsdom
/**
 * Every "Saved" message used to leave a 100 ms timer running for the rest of the
 * session (the interval id was stored in a variable named clearInterval, which hid
 * the global function). After a day of tracker taps hundreds of timers kept waking
 * the app. The running-timer counter on tracker buttons leaked the same way on
 * every remount (e.g. switching Track tabs).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
import { flushSync, mount, unmount } from 'svelte'
import Toast from './toast.svelte'
import Counter from '../counter/counter.svelte'

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom has no Web Animations; Svelte transitions need element.animate
  ;(Element.prototype as any).animate = function () {
    const animation: any = { onfinish: null, cancel() {}, finish() {}, currentTime: 0, playState: 'finished' }
    queueMicrotask(() => animation.onfinish && animation.onfinish())
    return animation
  }
})
afterEach(() => vi.useRealTimers())

const mountIn = (component: any, props: any) => {
  const target = document.createElement('div')
  document.body.appendChild(target)
  const app = mount(component, { target, props })
  flushSync()
  return app
}

describe('timers of short-lived components', () => {
  it('a toast runs its countdown without JS timers (one CSS animation)', () => {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(Toast, { target, props: { toast: { message: 'Saved: #coffee', timeout: 2200, type: 'success', buttonLabel: 'Undo', buttonClick: () => {} } } })
    flushSync()
    expect(vi.getTimerCount()).toBe(0)
    const bar = target.querySelector('.toast-countdown') as HTMLElement
    expect(bar.style.animationDuration).toBe('2000ms')
    unmount(app)
  })

  it('a toast removed early stops its timer', () => {
    const app = mountIn(Toast, { toast: { id: 't2', message: 'Saved: #coffee', timeout: 2200, type: 'success' } })
    vi.advanceTimersByTime(300)
    unmount(app)
    flushSync()
    vi.advanceTimersByTime(5000)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('50 toasts in a row leave no timers behind', () => {
    for (let i = 0; i < 50; i++) {
      const app = mountIn(Toast, { toast: { id: `t${i}`, message: 'Saved', timeout: 2200, type: 'success' } })
      vi.advanceTimersByTime(2400)
      unmount(app)
    }
    flushSync()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a running-timer counter stops ticking when it is removed', () => {
    const app = mountIn(Counter, { started: Date.now() - 5000, initialDuration: 0 })
    expect(vi.getTimerCount()).toBe(1)
    unmount(app)
    flushSync()
    expect(vi.getTimerCount()).toBe(0)
  })
})
