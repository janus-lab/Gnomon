/**
 * Storage's "ready" signal is sent once (init). A caller that asks after that must run
 * at once: before, it waited forever, and the day change after midnight left the app a
 * blank page with a spinner (Preview 12, owner's report).
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { setItem: vi.fn(), getItem: vi.fn(), removeItem: vi.fn(), keys: vi.fn(async () => []) } }))

describe('LocalForageEngine.onReady', () => {
  it('waits for init, then runs every waiting caller once; later callers run at once', async () => {
    vi.resetModules()
    const { LocalForageEngine } = await import('./engine.localforage')
    const early = vi.fn()
    LocalForageEngine.onReady!(early)
    expect(early).not.toHaveBeenCalled()
    await LocalForageEngine.init()
    expect(early).toHaveBeenCalledTimes(1)
    const late = vi.fn()
    LocalForageEngine.onReady!(late)
    expect(late).toHaveBeenCalledTimes(1)
    await LocalForageEngine.init() // a second init does not run the early callers again
    expect(early).toHaveBeenCalledTimes(1)
  })
})
