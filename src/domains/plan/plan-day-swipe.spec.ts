/** Swiping between days in Plan: when a drag counts as a swipe, and when it moves a day */
import { describe, expect, it } from 'vitest'
import { swipeIntent, swipeStep } from './plan-day-swipe'

describe('Plan day swipe', () => {
  it('finger left = the next day, right = the day before, past a quarter of the width', () => {
    expect(swipeStep(-120, 400, 412)).toBe(1)
    expect(swipeStep(120, 400, 412)).toBe(-1)
    expect(swipeStep(-90, 400, 412)).toBe(0) // under a quarter, slow: snaps back
  })
  it('a quick flick moves even when short; a tiny one never does', () => {
    expect(swipeStep(-80, 60, 412)).toBe(1)
    expect(swipeStep(-25, 10, 412)).toBe(0)
  })
  it('only a mostly sideways move is a swipe; up and down is the scroll', () => {
    expect(swipeIntent(5, 4)).toBeUndefined()
    expect(swipeIntent(30, 5)).toBe(true)
    expect(swipeIntent(5, 30)).toBe(false)
    expect(swipeIntent(20, 20)).toBe(false) // diagonal: the scroll keeps it
  })
})
