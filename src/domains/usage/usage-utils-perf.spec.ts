// @vitest-environment jsdom
/**
 * logsToTrackableUsage used to recompute a tag's display value after every instance
 * (quadratic: 12.5 s for one week of the D5-inflated data). The display values must
 * be the same as before, computed once per tag.
 */
import { describe, expect, it, vi } from 'vitest'
vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})
import NLog from '../nomie-log/nomie-log'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { Trackable } from '../trackable/Trackable.class'
import logsToTrackableUsage, { logToTrackableUsage } from './usage-utils'

const known = () => {
  const t: any = {}
  for (const tr of [
    new TrackerClass({ tag: 'water', type: 'value', math: 'sum', uom: 'cup' }),
    new TrackerClass({ tag: 'mood', type: 'range', math: 'mean' }),
    new TrackerClass({ tag: 'coffee', type: 'tick' }),
  ])
    t[`#${tr.tag}`] = tr.toTrackable()
  return t
}
const logs = () =>
  Array.from({ length: 40 }, (_, i) => new NLog({ _id: `l${i}`, note: `#water(${i % 4}) #mood(${(i % 5) + 1}) #coffee @bob ${i % 3 ? '#water(2)' : ''}`, end: Date.now() - i * 60000 }))

describe('logsToTrackableUsage display values', () => {
  it('match the old per-instance computation (last result kept)', () => {
    const batch = logsToTrackableUsage(logs(), { trackables: known() })
    // the old behaviour: logToTrackableUsage without deferral, log by log, oldest first
    let old: any = {}
    logs()
      .sort((a, b) => (a.end > b.end ? 1 : -1))
      .forEach((l) => (old = logToTrackableUsage(l, old, { trackables: known() })))
    expect(Object.keys(batch).sort()).toEqual(Object.keys(old).sort())
    for (const tag of Object.keys(old)) {
      expect(batch[tag].displayValue).toEqual(old[tag].displayValue)
      expect(batch[tag].values).toEqual(old[tag].values)
    }
  })

  it('tallies each tag once, not once per instance', () => {
    const spy = vi.spyOn(Trackable.prototype, 'tallyValues')
    const many = Array.from({ length: 300 }, (_, i) => new NLog({ _id: `m${i}`, note: Array(10).fill('#water(1)').join(' '), end: Date.now() - i * 1000 }))
    const map = logsToTrackableUsage(many, { trackables: known() })
    expect(map['#water'].values).toHaveLength(3000)
    expect(spy.mock.calls.length).toBe(Object.keys(map).length)
    spy.mockRestore()
  })
})
