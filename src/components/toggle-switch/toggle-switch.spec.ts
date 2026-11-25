// @vitest-environment jsdom
/**
 * The Save-on-tap switch in the tracker editor did not move when tapped; it moved only
 * when another control redrew the editor (device test, Nov 2026). The fixture binds
 * the switch to tracker.one_tap on a TrackerClass, as trackable-editor-tracker does.
 */
import { describe, expect, it, vi } from 'vitest'

// Vitest resolves 'svelte' to its server build; components need the client runtime
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
import { flushSync, mount, unmount } from 'svelte'
import ClassBoundToggle from './__fixtures__/class-bound-toggle.svelte'
import TrackerClass from '../../modules/tracker/TrackerClass'

const setup = (holder: TrackerClass) => {
  const target = document.createElement('div')
  document.body.appendChild(target)
  const app = mount(ClassBoundToggle, { target, props: { holder } })
  flushSync()
  const sw = () => target.querySelector('.onoffswitch') as HTMLElement
  const tap = () => {
    ;(target.querySelector('.onoffswitch-btn') as HTMLButtonElement).click()
    flushSync()
  }
  return { sw, tap, done: () => unmount(app) }
}

describe('toggle switch bound to a tracker field', () => {
  it('moves at once when tapped, with no other control touched', () => {
    const tracker = new TrackerClass({ type: 'tick', tag: 'coffee' })
    const { sw, tap, done } = setup(tracker)
    expect(sw().classList.contains('off')).toBe(true)
    tap()
    expect(sw().classList.contains('on')).toBe(true)
    expect(tracker.one_tap).toBe(true)
    tap()
    expect(sw().classList.contains('off')).toBe(true)
    expect(tracker.one_tap).toBe(false)
    done()
  })

  it('the setting is stored with the tracker and shows again when the editor reopens', () => {
    const tracker = new TrackerClass({ type: 'tick', tag: 'coffee' })
    const first = setup(tracker)
    first.tap()
    first.done()
    // What TrackerStore writes, read back as the next editor session does
    const reopened = new TrackerClass(JSON.parse(JSON.stringify(tracker)))
    expect(reopened.one_tap).toBe(true)
    const second = setup(reopened)
    expect(second.sw().classList.contains('on')).toBe(true)
    second.done()
  })

  it('starts on for a tracker that already saves on tap', () => {
    const { sw, done } = setup(new TrackerClass({ type: 'tick', tag: 'x', one_tap: true }))
    expect(sw().classList.contains('on')).toBe(true)
    done()
  })
})
