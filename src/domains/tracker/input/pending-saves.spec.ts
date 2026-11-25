import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import { beginPendingSave, FAILED_MARK_MS, PendingSaves, SAVED_MARK_MS } from './pending-saves'

beforeEach(() => {
  vi.useFakeTimers()
  PendingSaves.set({})
})
afterEach(() => vi.useRealTimers())

describe('pending saves', () => {
  it('pending -> saved -> gone', () => {
    const done = beginPendingSave('coffee')
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 1, status: 'pending' })
    done(true)
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 0, status: 'saved' })
    vi.advanceTimersByTime(SAVED_MARK_MS + 1)
    expect(get(PendingSaves).coffee).toBeUndefined()
  })

  it('stays pending until the last of several saves is done', () => {
    const a = beginPendingSave('coffee')
    const b = beginPendingSave('coffee')
    a(true)
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 1, status: 'pending' })
    b(true)
    expect(get(PendingSaves).coffee.status).toBe('saved')
  })

  it('a failure wins over later successes and stays longer', () => {
    const a = beginPendingSave('coffee')
    const b = beginPendingSave('coffee')
    a(false)
    b(true)
    expect(get(PendingSaves).coffee.status).toBe('failed')
    vi.advanceTimersByTime(SAVED_MARK_MS + 1)
    expect(get(PendingSaves).coffee.status).toBe('failed')
    vi.advanceTimersByTime(FAILED_MARK_MS)
    expect(get(PendingSaves).coffee).toBeUndefined()
  })

  it('a new tap during the check mark is not cleared by the old timer', () => {
    beginPendingSave('coffee')(true)
    vi.advanceTimersByTime(SAVED_MARK_MS - 100)
    const next = beginPendingSave('coffee')
    vi.advanceTimersByTime(200)
    expect(get(PendingSaves).coffee).toMatchObject({ pending: 1, status: 'pending' })
    next(true)
    expect(get(PendingSaves).coffee.status).toBe('saved')
  })

  it('settling twice counts once; trackers are independent', () => {
    const a = beginPendingSave('coffee')
    beginPendingSave('tea')
    a(true)
    a(true)
    expect(get(PendingSaves).coffee.pending).toBe(0)
    expect(get(PendingSaves).tea).toMatchObject({ pending: 1, status: 'pending' })
  })
})
