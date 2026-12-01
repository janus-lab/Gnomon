// @vitest-environment jsdom
/**
 * A person without a photo or emoji showed an empty circle in log chips and lists (seen in the
 * README screenshots, Dec 2026): the avatar was given person.label, which a Person does not have
 * (it has displayName and username), so no initials were drawn. Contexts and trackers were fine.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
import { flushSync, mount, unmount } from 'svelte'
import TrackableAvatar from './trackable-avatar.svelte'
import { Trackable } from '../../domains/trackable/Trackable.class'
import Person from '../../domains/people/Person.class'

const render = (trackable: Trackable) => {
  const target = document.createElement('div')
  document.body.appendChild(target)
  const app = mount(TrackableAvatar, { target, props: { trackable, size: 24 } })
  flushSync()
  const text = (target.querySelector('.n-avatar')?.textContent || '').trim()
  unmount(app)
  target.remove()
  return text
}

describe('trackable avatar', () => {
  it('a person without a photo or emoji shows initials', () => {
    const t = new Trackable({ type: 'person', person: new Person('maria') })
    expect(render(t)).toBe('MA')
  })
  it('uses the display name when there is one', () => {
    const t = new Trackable({ type: 'person', person: new Person({ username: 'sam', displayName: 'Sam Lee' }) })
    expect(render(t)).toMatch(/^S/)
    expect(render(t)).not.toBe('')
  })
  it('an emoji still wins over initials', () => {
    const t = new Trackable({ type: 'person', person: new Person({ username: 'bob', emoji: '🐻' }) })
    expect(render(t)).toBe('🐻')
  })
})
