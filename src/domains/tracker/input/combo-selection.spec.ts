import { describe, expect, it } from 'vitest'
import { isComboItemSelected as sel } from './combo-selection'

const item = (type: string, value: any, tag = 'x') => ({ tag, value, tracker: { type } })
const touched = new Set(['x'])
const none = new Set<string>()

describe('combo input: what is saved', () => {
  it('a value or range set to 0 is saved once touched (was dropped)', () => {
    expect(sel(item('value', 0), touched, false)).toBe(true)
    expect(sel(item('range', '0'), touched, true)).toBe(true)
  })
  it('a touched timer is saved (was never saved); an untouched one is not', () => {
    expect(sel(item('timer', 1800), touched, true)).toBe(true)
    // untouched, a timer starts at 1 ("no value"): never saved by itself
    expect(sel(item('timer', 1), none, false)).toBe(false)
    expect(sel(item('timer', 0), none, false)).toBe(false)
  })
  it('untouched items: a non-zero default is saved unless touch only; 0 never', () => {
    expect(sel(item('value', 5), none, false)).toBe(true)
    expect(sel(item('value', 5), none, true)).toBe(false)
    expect(sel(item('range', 0), none, false)).toBe(false)
  })
  it('toggles: on is saved, off is not, touched or not', () => {
    expect(sel(item('tick', 1), touched, true)).toBe(true)
    expect(sel(item('tick', 0), touched, false)).toBe(false)
    expect(sel({ tag: 'anna', value: 0 }, touched, false)).toBe(false)
    expect(sel({ tag: 'anna', value: true }, none, true)).toBe(true)
  })
  it('an emptied field saves nothing', () => {
    expect(sel(item('value', ''), touched, false)).toBe(false)
    expect(sel(item('value', 'abc'), touched, false)).toBe(false)
  })
})
