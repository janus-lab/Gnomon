import { describe, expect, it } from 'vitest'
import TrackerClass from './TrackerClass'

describe('range trackers keep their ends (ready build review)', () => {
  it('a maximum without a minimum no longer throws; it gets the default minimum', () => {
    expect(() => new TrackerClass({ tag: 'pain', type: 'range', max: 10, min: null })).not.toThrow()
    expect(new TrackerClass({ tag: 'pain', type: 'range', max: 10, min: null }).min).toBe('1')
  })
  it('0 is a real end on either side', () => {
    const t = new TrackerClass({ tag: 'mood', type: 'range', min: -10, max: 0 })
    expect([t.min, t.max]).toEqual(['-10', '0'])
    expect(new TrackerClass({ tag: 'pain', type: 'range', min: 0, max: 10 }).min).toBe('0')
  })
  it('missing ends get the defaults, as before', () => {
    const t = new TrackerClass({ tag: 'x', type: 'range' })
    expect([t.min, t.max]).toEqual(['1', '10'])
  })
})
