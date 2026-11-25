/**
 * Today's values on the tracker buttons after saves.
 * - Loads that finish out of order must not put an older count on screen.
 * - Rapid saves must not start one storage query each (they competed with the writes).
 * - Mounting a tracker grid again with nothing saved must not query again (Track tabs).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const q = vi.hoisted(() => ({ calls: [] as Array<{ resolve: (logs: any[]) => void; start: any }> }))
vi.mock('../../ledger/LedgerStore', () => ({
  LedgerStore: { query: (opts: any) => new Promise((resolve) => q.calls.push({ resolve, start: opts.start })) },
}))
// Usage = number of logs, enough to tell results apart
vi.mock('../usage-utils', () => ({ default: (logs: any[]) => ({ coffee: { displayValue: logs.length } }) }))
vi.mock('../../../modules/object-hash/object-hash', () => ({ objectHash: (o: any) => JSON.stringify(o) }))

import { get } from 'svelte/store'
import { loadToday, refreshToday, refreshTodayForLedger, TodayStore } from './TodayStore'

const logs = (n: number) => Array.from({ length: n }, (_, i) => ({ _id: `${i}` }))
const tick = () => new Promise((r) => setTimeout(r, 0))
const shown = () => (get(TodayStore).usage as any).coffee?.displayValue

beforeEach(() => {
  q.calls.length = 0
})

describe('today refresh', () => {
  it('an older load that finishes last does not replace a newer count', async () => {
    const older = loadToday({ knownTrackables: {} })
    const newer = loadToday({ knownTrackables: {} })
    q.calls[1].resolve(logs(5)) // newer finishes first
    await newer
    q.calls[0].resolve(logs(4)) // older finishes later
    await older
    expect(shown()).toBe(5)
  })

  it('ten rapid refreshes run two loads, the last with the newest data', async () => {
    const all = Array.from({ length: 10 }, () => refreshToday({ knownTrackables: {} }))
    expect(q.calls).toHaveLength(1)
    q.calls[0].resolve(logs(1))
    await all[0]
    await tick()
    expect(q.calls).toHaveLength(2)
    q.calls[1].resolve(logs(10))
    await tick()
    await tick()
    expect(q.calls).toHaveLength(2)
    expect(shown()).toBe(10)
  })

  it('a grid mounted again with the same ledger does not load again', async () => {
    const first = refreshTodayForLedger('h1', { knownTrackables: {} })
    expect(q.calls).toHaveLength(1)
    q.calls[0].resolve(logs(2))
    await first
    expect(refreshTodayForLedger('h1', { knownTrackables: {} })).toBeUndefined()
    expect(q.calls).toHaveLength(1)
    refreshTodayForLedger('h2', { knownTrackables: {} })
    expect(q.calls).toHaveLength(2)
    q.calls[1].resolve(logs(3))
    await tick()
  })
})
