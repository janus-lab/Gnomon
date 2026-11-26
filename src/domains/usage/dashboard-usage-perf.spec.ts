// @vitest-environment jsdom
/**
 * Dashboard speed fixes (round 8) must give exactly the old results:
 * - indexLogsByTag(logs).get(tag) = logFilter(logs, { trackables: [t] }) (was run per widget)
 * - TrackableUsage.backfill with a key map = the old findIndex version (was days x values)
 */
import { describe, expect, it, vi } from 'vitest'
vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})
import dayjs from 'dayjs'
import NLog from '../nomie-log/nomie-log'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { TrackableUsage } from './trackable-usage.class'
import { CalendarGroupByOptions, calendarMap } from '../../modules/time/time'
import logsToTrackableUsage, { indexLogsByTag, logFilter } from './usage-utils'

const known: any = {}
for (const tr of [
  new TrackerClass({ tag: 'water', type: 'value', math: 'sum', uom: 'cup' }),
  new TrackerClass({ tag: 'mood', type: 'range', math: 'mean' }),
  new TrackerClass({ tag: 'coffee', type: 'tick' }),
])
  known[`#${tr.tag}`] = tr.toTrackable()

const notes = ['#water(2) #water(1) @bob', '#mood(4) +home', '#coffee #Coffee', 'no tags at all', '@bob @anna +gym #mood(2)', '#steps(4000) ^pointer', '#water(3) #mood(5) #coffee']
const NOW = new Date('2026-11-26T12:00:00').getTime()
const logs = Array.from({ length: 300 }, (_, i) => new NLog({ _id: `l${i}`, note: notes[i % notes.length], end: NOW - i * 5400000 }))

describe('dashboard: logs per tag', () => {
  it('index lists the same logs, in the same order, as the old per-widget filter', () => {
    const index = indexLogsByTag(logs)
    for (const tag of ['#water', '#mood', '#coffee', '#steps', '@bob', '@anna', '+home', '+gym', '#unknown']) {
      const t = (known[tag] as any) || { tag }
      const old = logFilter(logs, { trackables: [t] }).map((l) => l._id)
      expect(index.get(tag)?.map((l) => l._id) || [], tag).toEqual(old)
    }
  })
  it('usage per widget is identical (values, dates, hours, logs, display value)', () => {
    const index = indexLogsByTag(logs)
    const start = dayjs(NOW).subtract(7, 'day')
    const end = dayjs(NOW)
    for (const tag of ['#water', '#mood', '#coffee']) {
      const t = known[tag]
      const a = logsToTrackableUsage(logFilter(logs, { trackables: [t], start, end }), { trackables: known })[tag]
      const b = logsToTrackableUsage(logFilter(index.get(tag) || [], { start, end }), { trackables: known })[tag]
      expect(b.values).toEqual(a.values)
      expect(b.hours).toEqual(a.hours)
      expect(b.displayValue).toEqual(a.displayValue)
      expect(b.logs.map((l) => l._id)).toEqual(a.logs.map((l) => l._id))
      expect(b.dates.map((d) => d.valueOf())).toEqual(a.dates.map((d) => d.valueOf()))
    }
  })
})

// The previous implementation, kept here as the reference
const oldBackfillValues = (u: TrackableUsage, start: Date, end: Date) => {
  const groupedBy: any = u.groupedBy || 'day'
  const dates = calendarMap(start, end, groupedBy).map((cd) => dayjs(cd.date))
  const values: Array<number> = dates.map(() => NaN)
  const f = CalendarGroupByOptions[groupedBy].keyFormat
  dates.forEach((date, index) => {
    const valueIndex = u.dates.findIndex((d) => dayjs(d).format(f) === dayjs(date).format(f))
    if (valueIndex > -1) values[index] = u.values[valueIndex]
  })
  return { values, dates: dates.map((d) => d.valueOf()) }
}

describe('usage backfill (bar and line charts)', () => {
  const usage = logsToTrackableUsage(logs, { trackables: known })['#water']
  it('fills days exactly as before', () => {
    const start = dayjs(NOW).subtract(30, 'day').toDate()
    const end = dayjs(NOW).toDate()
    const byDay = usage.reverse().byDay
    const now = byDay.backfill(start, end)
    const ref = oldBackfillValues(byDay, start, end)
    expect(now.values).toEqual(ref.values)
    expect(now.dates.map((d) => d.valueOf())).toEqual(ref.dates)
    expect(now.values.filter((v) => !isNaN(v)).length).toBeGreaterThan(5)
  })
  it('fills weeks exactly as before, also with repeated keys (first value wins)', () => {
    const start = dayjs(NOW).subtract(365, 'day').toDate()
    const end = dayjs(NOW).toDate()
    const weekly = usage.reverse().groupBy('week', 'YYYY-MM-D')
    const now = weekly.backfill(start, end)
    expect(now.values).toEqual(oldBackfillValues(weekly, start, end).values)
    // raw usage has several values per day: the first one is used, as before
    const raw = new TrackableUsage({ ...usage, groupedBy: 'day' } as any)
    expect(raw.backfill(start, end).values).toEqual(oldBackfillValues(raw, start, end).values)
  })
  it('a year of daily values is filled quickly', () => {
    const many = new TrackableUsage({
      trackable: known['#water'],
      values: Array.from({ length: 365 }, (_, i) => i),
      dates: Array.from({ length: 365 }, (_, i) => dayjs(NOW).subtract(i, 'day')),
      groupedBy: 'day',
    } as any)
    const t0 = performance.now()
    many.backfill(dayjs(NOW).subtract(365, 'day').toDate(), new Date(NOW))
    expect(performance.now() - t0).toBeLessThan(400) // the old version: days x values date formats
  })
})
