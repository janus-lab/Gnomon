// @vitest-environment jsdom
/**
 * In Dark, the date range under a tracker's name in Stats ("Nov 1, 2026 - Dec 1, 2026") was black
 * on the dark header (seen in the README screenshots, Dec 2026): the label had no colour of its
 * own unless the caller passed one (Goals does, Stats does not). It now has a readable default.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
import { flushSync, mount, unmount } from 'svelte'
import dayjs from 'dayjs'
import DateRangeController from './date-range-controller.svelte'

const label = (props: Record<string, unknown>) => {
  const target = document.createElement('div')
  document.body.appendChild(target)
  const app = mount(DateRangeController, { target, props: { start: dayjs('2026-11-01'), end: dayjs('2026-12-01'), ...props } })
  flushSync()
  const p = [...target.querySelectorAll('p')].find((e) => /2026 -/.test(e.textContent || '')) as HTMLElement
  const cls = p?.className || ''
  unmount(app)
  target.remove()
  return cls
}

describe('date range controller', () => {
  it('the date label has a colour for Light and Dark when the caller gives none (Stats)', () => {
    const cls = label({})
    expect(cls).toMatch(/\btext-gray-\d00\b/)
    expect(cls).toMatch(/\bdark:text-gray-[1-3]00\b/)
  })
  it("a caller's own classes are kept as they were (Goals)", () => {
    const cls = label({ dateClass: 'text-xl font-bold text-center dark:text-white' })
    expect(cls).toContain('dark:text-white')
    expect(cls).not.toMatch(/text-gray-700/)
  })
})
