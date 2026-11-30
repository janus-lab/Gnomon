/**
 * Weekly goals count the whole week, also when it crosses a month boundary.
 *
 * Before round 14 a weekly goal grouped its days by 'YYYY-MM-w', so the week of
 * Sun 29 Nov – Sat 5 Dec 2026 became two half-weeks (November's and December's), and the
 * goal only saw one of them: "≤ 10 drinks per week" could pass with 14 drinks.
 */
import dayjs from 'dayjs'
import weekOfYear from 'dayjs/plugin/weekOfYear'
import { describe, expect, it } from 'vitest'
import { GoalClass } from './goal-class'
import { TrackableUsage } from '../usage/trackable-usage.class'
import TrackerClass from '../../modules/tracker/TrackerClass'

dayjs.extend(weekOfYear) // as main.ts does

const usageOf = (days: Array<[string, number]>) =>
  new TrackableUsage({
    trackable: new TrackerClass({ tag: 'drinks', type: 'value', math: 'sum' } as any).toTrackable(),
    dates: days.map(([d]) => dayjs(`${d}T12:00:00`)),
    values: days.map(([, v]) => v),
  } as any)

describe('weekly goals', () => {
  // Sun 29 Nov, Mon 30 Nov, Tue 1 Dec, Fri 4 Dec 2026: one week (dayjs weeks start on Sunday)
  const week = usageOf([
    ['2026-11-29', 4],
    ['2026-11-30', 3],
    ['2026-12-01', 4],
    ['2026-12-04', 3],
  ])

  it('a week across two months is one week, with every day in it', () => {
    const goal = new GoalClass({ tag: '#drinks', duration: 'week', comparison: 'lte', target: 10 } as any)
    const scores = goal.calculateScores(week)
    expect(scores).toHaveLength(1)
    expect(scores[0].actual).toBe(14)
    expect(scores[0].success).toBe(false)
  })

  it('separate weeks stay separate, a reached "at least" goal succeeds', () => {
    const goal = new GoalClass({ tag: '#drinks', duration: 'week', comparison: 'gte', target: 5 } as any)
    const scores = goal.calculateScores(
      usageOf([
        ['2026-11-22', 2],
        ['2026-11-28', 4],
        ['2026-11-29', 6],
      ])
    )
    expect(scores.map((s) => s.actual)).toEqual([6, 6])
    expect(scores.map((s) => s.success)).toEqual([true, true])
  })
})
