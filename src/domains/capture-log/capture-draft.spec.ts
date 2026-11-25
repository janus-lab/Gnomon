// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearCaptureDraft, flushCaptureDraft, readCaptureDraft, rememberCaptureDraft } from './capture-draft'

beforeEach(() => {
  localStorage.clear()
  vi.useRealTimers()
})

describe('capture draft', () => {
  it('keeps typed text, written at once when the app goes to the background', () => {
    rememberCaptureDraft('half a thought #mood(4)')
    expect(readCaptureDraft()).toBeUndefined() // not yet: debounced
    flushCaptureDraft()
    expect(readCaptureDraft()).toBe('half a thought #mood(4)')
  })
  it('is written shortly after typing stops', async () => {
    vi.useFakeTimers()
    rememberCaptureDraft('typed')
    vi.advanceTimersByTime(500)
    expect(readCaptureDraft()).toBe('typed')
  })
  it('is removed when the capture box is cleared after a save, even with a write pending', () => {
    rememberCaptureDraft('saved note')
    flushCaptureDraft()
    rememberCaptureDraft('saved note ')
    clearCaptureDraft()
    flushCaptureDraft()
    expect(readCaptureDraft()).toBeUndefined()
  })
  it('ignores drafts older than three days', () => {
    localStorage.setItem('capture-draft', JSON.stringify({ note: 'old', saved: Date.now() - 4 * 24 * 3600 * 1000 }))
    expect(readCaptureDraft()).toBeUndefined()
  })
})
