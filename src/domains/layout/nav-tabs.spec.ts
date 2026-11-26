// @vitest-environment jsdom
/**
 * Bottom navigation sections: defaults (all shown, Plan included), hiding and
 * showing, More can never be hidden, the choice survives a restart and is in
 * backups, and it never touches other preferences.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
})

import { NAV_TABS, hiddenTabsOf, isTabVisible, toggleTab, visibleTabs } from './nav-tabs'

describe('nav tabs', () => {
  it('by default every section is shown, Plan and Workout included, in the usual order', () => {
    expect(visibleTabs({})).toEqual(['timeline', 'dashboard', 'track', 'goals', 'plan', 'workout'])
    expect(visibleTabs(undefined)).toEqual(['timeline', 'dashboard', 'track', 'goals', 'plan', 'workout'])
    expect(NAV_TABS.map((t) => t.label)).toEqual(['Timeline', 'Dash', 'Track', 'Goals', 'Plan', 'Workout'])
    // a choice saved before Workout existed: Workout shows, the hidden ones stay hidden
    expect(visibleTabs({ hiddenTabs: ['plan'] })).toEqual(['timeline', 'dashboard', 'track', 'goals', 'workout'])
  })

  it('hide and show any section', () => {
    let prefs: any = {}
    prefs.hiddenTabs = toggleTab(prefs, 'plan', false)
    expect(visibleTabs(prefs)).toEqual(['timeline', 'dashboard', 'track', 'goals', 'workout'])
    prefs.hiddenTabs = toggleTab(prefs, 'timeline', false)
    expect(visibleTabs(prefs)).toEqual(['dashboard', 'track', 'goals', 'workout'])
    prefs.hiddenTabs = toggleTab(prefs, 'plan', true)
    expect(visibleTabs(prefs)).toEqual(['dashboard', 'track', 'goals', 'plan', 'workout'])
    expect(isTabVisible(prefs, 'timeline')).toBe(false)
    // Hiding twice does not duplicate
    prefs.hiddenTabs = toggleTab(prefs, 'goals', false)
    prefs.hiddenTabs = toggleTab(prefs, 'goals', false)
    expect(prefs.hiddenTabs).toEqual(['timeline', 'goals'])
  })

  it('More cannot be hidden; unknown values are ignored', () => {
    expect(hiddenTabsOf({ hiddenTabs: ['more', 'settings', 'plan', 42] })).toEqual(['plan'])
    expect(hiddenTabsOf({ hiddenTabs: 'plan' })).toEqual([])
    expect(NAV_TABS.find((t: any) => t.id === 'more')).toBeUndefined()
  })
})

describe('nav tabs preference', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('is saved, survives a restart, is in backups and leaves other preferences alone', async () => {
    const { Prefs } = await import('../preferences/Preferences')
    Prefs.update((p) => ({ ...p, theme: 'dark', colorScheme: 'plum', startPage: 'goals' }))
    Prefs.update((p) => ({ ...p, hiddenTabs: toggleTab(p, 'dashboard', false) }))

    vi.resetModules()
    const again = await import('../preferences/Preferences')
    const { get } = await import('svelte/store')
    const p = get(again.Prefs)
    expect(visibleTabs(p)).toEqual(['timeline', 'track', 'goals', 'plan', 'workout'])
    expect(p.theme).toBe('dark')
    expect(p.colorScheme).toBe('plum')
    expect(p.startPage).toBe('goals')

    const { collectLocalSettings, PREFERENCES_KEY } = await import('../backup/local-settings')
    const backup = JSON.parse(collectLocalSettings()[PREFERENCES_KEY])
    expect(backup.state.hiddenTabs).toEqual(['dashboard'])
  })
})
