/**
 * The app's data for Also Include formulas (spec ALSO_INCLUDE §4.4): trackers by tag, the last
 * value from the usage store, the tracked day's total from TodayStore; all from memory.
 */
import { describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'

const stores = vi.hoisted(() => ({}) as any)
vi.mock('./TrackerStore', async () => {
  const { writable } = await import('svelte/store')
  stores.trackers = writable({})
  return { TrackerStore: stores.trackers }
})
vi.mock('../usage/UsageStore', async () => {
  const { writable } = await import('svelte/store')
  stores.usage = writable({})
  return { UsageStore: stores.usage }
})
vi.mock('../usage/today/TodayStore', async () => {
  const { writable } = await import('svelte/store')
  stores.today = writable({ usage: {} })
  return { TodayStore: stores.today }
})

import { appIncludeContext, installIncludeContext, lastValueOf } from './include-context'
import TrackerClass from '../../modules/tracker/TrackerClass'

describe('include context', () => {
  it('reads trackers (any case), last values and today totals from the stores', () => {
    stores.trackers.set({ Coffee: { tag: 'Coffee', include: '#caffeine(63)' }, weight: { tag: 'weight' } })
    stores.usage.set({ '#weight': { last: { v: 80.4, d: new Date() } }, '#broken': { last: { v: 'x' } } })
    stores.today.set({ usage: { '#protein': { total: 42.5 } } })
    const ctx = appIncludeContext()
    expect(ctx.tracker!('coffee')?.include).toBe('#caffeine(63)')
    expect(ctx.last!('weight')).toBe(80.4)
    expect(ctx.last!('broken')).toBeUndefined()
    expect(ctx.last!('never')).toBeUndefined()
    expect(ctx.today!('protein')).toBe(42.5)
    expect(ctx.today!('none')).toBe(0)
    expect(lastValueOf('Weight')).toBe(80.4)
  })
  it('once installed, every getIncluded chains through the stored trackers', () => {
    stores.trackers.set({ egg: { tag: 'egg', include: '#protein({value}*6)' }, protein: { tag: 'protein' } })
    installIncludeContext()
    expect(new TrackerClass({ tag: 'breakfast', include: '#egg(2)' }).getIncluded(undefined)).toBe('#egg(2) #protein(12)')
  })
})
