/**
 * Bottom navigation sections. The user can hide any of them except More
 * (Settings → Features → Bottom navigation). Hiding a section only hides its tab:
 * its page, data and settings stay, and it can still be opened from More/search.
 * Preference `hiddenTabs` lists the hidden ones; missing = all shown (Plan and Workout included).
 */
export type NavTabId = 'timeline' | 'dashboard' | 'track' | 'goals' | 'plan' | 'workout'

export const NAV_TABS: Array<{ id: NavTabId; label: string; langKey: string }> = [
  { id: 'timeline', label: 'Timeline', langKey: 'tabs.timeline' },
  { id: 'dashboard', label: 'Dash', langKey: 'tabs.dashboard' },
  { id: 'track', label: 'Track', langKey: 'tabs.track' },
  { id: 'goals', label: 'Goals', langKey: 'tabs.goals' },
  { id: 'plan', label: 'Plan', langKey: 'tabs.plan' },
  { id: 'workout', label: 'Workout', langKey: 'tabs.workout' },
]

const IDS = NAV_TABS.map((t) => t.id)

export const isNavTabId = (v: any): v is NavTabId => IDS.includes(v)

/** Hidden tabs from the stored preference; anything unknown (or More) is ignored */
export const hiddenTabsOf = (prefs: { hiddenTabs?: any } | undefined): Array<NavTabId> =>
  Array.isArray(prefs?.hiddenTabs) ? prefs.hiddenTabs.filter(isNavTabId) : []

export const isTabVisible = (prefs: { hiddenTabs?: any } | undefined, id: NavTabId): boolean => !hiddenTabsOf(prefs).includes(id)

export const visibleTabs = (prefs: { hiddenTabs?: any } | undefined): Array<NavTabId> => {
  const hidden = hiddenTabsOf(prefs)
  return IDS.filter((id) => !hidden.includes(id))
}

/** The next hiddenTabs value after switching one tab on or off */
export const toggleTab = (prefs: { hiddenTabs?: any } | undefined, id: NavTabId, visible: boolean): Array<NavTabId> => {
  const hidden = hiddenTabsOf(prefs).filter((t) => t !== id)
  return visible ? hidden : [...hidden, id]
}
