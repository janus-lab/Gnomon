/**
 * Round 10: each return to the app queued its own snapshot check 15 s later (a native
 * file listing); a few screen on/off cycles in a row queued several. Now one check, 15 s
 * after the last return.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ listeners: {} as Record<string, Function>, list: vi.fn(async () => [{ created: new Date(), logs: 1 }]) }))
vi.mock('@capacitor/app', () => ({ App: { addListener: (name: string, fn: Function) => (h.listeners[name] = fn) } }))
vi.mock('../../modules/native/native', () => ({ isNative: () => true }))
vi.mock('../ledger/LedgerStore', () => ({ LedgerStore: { hook: vi.fn(), listBooks: vi.fn(async () => ['b']) } }))
vi.mock('./native-snapshots', () => ({
  getSnapshots: () => ({ list: h.list, recover: vi.fn(async () => undefined), create: vi.fn(), lastKnownGood: vi.fn() }),
}))

import { startSnapshotScheduler } from './snapshot-scheduler'

afterEach(() => vi.useRealTimers())

describe('snapshot check on return to the app', () => {
  it('runs once, 15 s after the last of several quick returns', async () => {
    vi.useFakeTimers()
    startSnapshotScheduler()
    await vi.advanceTimersByTimeAsync(16_000) // the start-up check
    h.list.mockClear()
    for (let i = 0; i < 5; i++) {
      h.listeners.resume()
      await vi.advanceTimersByTimeAsync(3_000)
    }
    expect(h.list).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(h.list).toHaveBeenCalledTimes(1)
  })
})
