// @vitest-environment jsdom
/**
 * Long press on buttons (tracker long press = quick save / timer).
 * The old Hammer.js action set touch-action: pan-y on every button, so horizontal swipes
 * starting on a tracker button never scrolled the Track tabs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import longPress, { LONG_PRESS_MS } from './long-press'

const pointer = (type: string, props: any = {}) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 100, clientY: 100, ...props })

let node: HTMLElement
let presses: number
let action: ReturnType<typeof longPress>
beforeEach(() => {
  vi.useFakeTimers()
  node = document.createElement('button')
  document.body.appendChild(node)
  presses = 0
  node.addEventListener('press', () => presses++)
  action = longPress(node)
})
afterEach(() => {
  action.destroy()
  node.remove()
  vi.useRealTimers()
})

describe('long press action', () => {
  it('fires once after the finger stays down', () => {
    node.dispatchEvent(pointer('pointerdown'))
    vi.advanceTimersByTime(LONG_PRESS_MS - 1)
    expect(presses).toBe(0)
    vi.advanceTimersByTime(1)
    expect(presses).toBe(1)
    vi.advanceTimersByTime(2000)
    expect(presses).toBe(1)
  })

  it('a normal tap (released early) is not a long press', () => {
    node.dispatchEvent(pointer('pointerdown'))
    vi.advanceTimersByTime(120)
    node.dispatchEvent(pointer('pointerup'))
    vi.advanceTimersByTime(1000)
    expect(presses).toBe(0)
  })

  it('a swipe is not a long press: moving more than 9 px cancels', () => {
    node.dispatchEvent(pointer('pointerdown'))
    node.dispatchEvent(pointer('pointermove', { clientX: 105, clientY: 101 }))
    vi.advanceTimersByTime(100)
    node.dispatchEvent(pointer('pointermove', { clientX: 130, clientY: 102 }))
    vi.advanceTimersByTime(1000)
    expect(presses).toBe(0)
  })

  it('the browser taking over for scrolling (pointercancel) cancels', () => {
    node.dispatchEvent(pointer('pointerdown'))
    node.dispatchEvent(pointer('pointercancel'))
    vi.advanceTimersByTime(1000)
    expect(presses).toBe(0)
  })

  it('a second finger cancels', () => {
    node.dispatchEvent(pointer('pointerdown'))
    node.dispatchEvent(pointer('pointerdown', { pointerId: 2, isPrimary: false }))
    vi.advanceTimersByTime(1000)
    expect(presses).toBe(0)
  })

  it('leaves touch-action alone, so the browser can scroll both ways', () => {
    // No inline style at all (Hammer wrote touch-action and other properties here);
    // the computed value in a real browser is checked by scripts/track-tabs-check.mjs
    expect(node.getAttribute('style')).toBeNull()
  })

  it('stops after destroy', () => {
    node.dispatchEvent(pointer('pointerdown'))
    action.destroy()
    vi.advanceTimersByTime(1000)
    expect(presses).toBe(0)
  })
})
