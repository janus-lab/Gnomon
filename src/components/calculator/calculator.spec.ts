// @vitest-environment jsdom
/**
 * The value keypad (NCalculator) must give the number that was typed (ready build review):
 * "3 + 1.5" gave 31.5 (the half-typed "1.5" was text, and 3 + "1.5" joins them), "1.005" gave
 * 15, a second "." gave "1.5.5" (read back as 1), and "." first gave "undefined.5".
 */
import { describe, expect, it, vi } from 'vitest'
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
import { flushSync, mount, unmount } from 'svelte'
import Calculator from './calculator.svelte'
import calculate from '../../utils/calculate/calculate'

const keypad = (props: any = {}) => {
  const target = document.createElement('div')
  document.body.appendChild(target)
  let last: any = undefined
  const app = mount(Calculator, { target, props: { ...props }, events: { change: (e: any) => (last = e.detail) } as any })
  flushSync()
  const press = (keys: string) => {
    for (const k of keys.split(' ')) {
      ;(target.querySelector(`[id="calc-button-${k}"]`) as HTMLButtonElement).click()
      flushSync()
    }
  }
  return { press, value: () => Number(last), done: () => (unmount(app), target.remove()) }
}

describe('value keypad', () => {
  it.each([
    ['3 + 1 . 5', 4.5],
    ['1 . 5 + 2', 3.5],
    ['1 . 0 0 5', 1.005],
    ['1 . 5 . 5', 1.55],
    ['1 . . 5', 1.5],
    ['2 . 5 * 4', 10],
    ['1 0 - 0 . 5', 9.5],
    ['1 2', 12],
    ['7', 7],
  ])('%s = %d', (keys, expected) => {
    const k = keypad()
    k.press(keys)
    expect(k.value()).toBeCloseTo(expected, 10)
    k.done()
  })
  it('"." as the first key, or right after an operator, means 0.', () => {
    const a = keypad()
    a.press('. 5')
    expect(a.value()).toBe(0.5)
    a.done()
    const b = keypad()
    b.press('2 + . 5')
    expect(b.value()).toBe(2.5)
    b.done()
  })
  it('a pre-filled amount (the last one) is replaced by the first key, "." included', () => {
    const k = keypad({ value: 180, defaultEphemeral: true })
    k.press('. 5')
    expect(k.value()).toBe(0.5)
    k.done()
  })
  it('the sum itself works on numbers given as text', () => {
    expect(calculate([3, '+', '1.5'])).toBe(4.5)
    expect(calculate(['1.5', '+', 2])).toBe(3.5)
  })
})
