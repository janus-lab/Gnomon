// @vitest-environment jsdom
/**
 * The Last Used widget ("Sheets: 9 days ago") froze its dashboard as soon as its tracker
 * had been used: its effect wrote `last` and then read it, so every run scheduled itself
 * again (Svelte's effect_update_depth_exceeded). Found in round 14: two built-in templates
 * rely on it (Last caffeine, When did I last…?).
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('svelte', async () => await import('../../../../../node_modules/svelte/src/index-client.js'))
vi.mock('../../../preferences/Preferences', () => ({ getDateFormats: () => ({ mmm_d_yyyy: 'D MMM YYYY', time: 'HH:mm' }) }))
const usage = vi.hoisted(() => ({ store: null as any }))
vi.mock('../../../usage/UsageStore', async () => {
  const { writable } = await import('svelte/store')
  usage.store = writable({})
  return { UsageStore: usage.store }
})

import { flushSync, mount, unmount } from 'svelte'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import WidgetLastUsed from './widget-last-used.svelte'
import TrackerClass from '../../../../modules/tracker/TrackerClass'

dayjs.extend(relativeTime) // as main.ts does

describe('Last Used widget', () => {
  it('shows when the tracker was last used, without looping', () => {
    const errors: Array<any> = []
    const onError = (e: ErrorEvent) => errors.push(e.error || e.message)
    window.addEventListener('error', onError)
    const trackable = new TrackerClass({ tag: 'changed_sheets', label: 'Changed the sheets', type: 'tick' } as any).toTrackable()
    usage.store.set({ '#changed_sheets': { last: { d: dayjs().subtract(9, 'day').toISOString(), v: 1 } } })
    const target = document.createElement('div')
    document.body.appendChild(target)
    let app: any
    let thrown: any
    try {
      app = mount(WidgetLastUsed, { target, props: { widget: { id: 'w' }, trackable, usage: undefined } })
      flushSync()
      // A later use updates it
      usage.store.set({ '#changed_sheets': { last: { d: dayjs().subtract(2, 'day').toISOString(), v: 1 } } })
      flushSync()
    } catch (e) {
      thrown = e
    }
    window.removeEventListener('error', onError)
    expect(thrown?.message || '').not.toMatch(/effect_update_depth_exceeded/)
    expect(errors.map((e) => `${e?.message || e}`).join()).not.toMatch(/effect_update_depth_exceeded/)
    expect(target.textContent).toMatch(/2 days ago/)
    if (app) unmount(app)
  })

  it('says Unknown for a tracker never used', () => {
    usage.store.set({})
    const target = document.createElement('div')
    const app = mount(WidgetLastUsed, { target, props: { widget: { id: 'w' }, trackable: new TrackerClass({ tag: 'haircut', type: 'tick' } as any).toTrackable() } })
    flushSync()
    expect(target.textContent).toMatch(/Unknown/)
    unmount(app)
  })
})
