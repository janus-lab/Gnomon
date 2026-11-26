import { SideStore } from '../../domains/storage/side-storage'
import type { StorageTypes } from '../../domains/storage/storage'
import { writable } from 'svelte/store'

import { showToast } from '../../components/toast/ToastStore'
import type { NavTabId } from '../layout/nav-tabs'
import type { ColorSchemeId } from '../theme/color-schemes'

export type ThemeTypes = 'dark' | 'light' | 'auto'
export type PrefsWeekStartTypes = 'sunday' | 'monday'
export type AIServiceType = 'claude' | 'openrouter' | 'chatgpt'

export type AIServiceConfig = {
  apiKey?: string
  encrypted?: boolean
}

export type AIConfig = {
  enabled?: boolean
  selectedService?: AIServiceType
  services?: {
    claude?: AIServiceConfig
    chatgpt?: AIServiceConfig
  }
}

export type PreferencesStateType = {
  use24hour?: boolean
  useMetric?: boolean
  usePin?: string
  storageType?: StorageTypes
  betaFeatures?: boolean
  peopleBoard?: boolean
  contextBoard?: boolean
  allBoard?: boolean
  nowBoard?: boolean
  theme?: 'dark' | 'light' | 'auto'
  /** Colour scheme (domains/theme/color-schemes.ts), independent of theme. Missing = Classic. */
  colorScheme?: ColorSchemeId
  fontSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  language?: string
  weekStarts?: PrefsWeekStartTypes
  compactTrackers?: boolean
  hideBackupMessage?: boolean
  backupNoticeDiscarded?: boolean
  backupNoticeShownAt?: number
  backupDays: number
  pluginCleanupDays?: number
  lastPluginCleanup?: string
  hideMessages?: boolean
  allowFileEdit?: boolean
  lastBackup?: string
  alwaysLocate?: boolean
  onboarded?: boolean
  startPage?: 'track' | 'timeline' | 'history' | 'goals' | 'dashboard' | 'plan'
  /** Bottom navigation sections the user hid (layout/nav-tabs.ts). Missing = all shown. More cannot be hidden. */
  hiddenTabs?: Array<NavTabId>
  ai?: AIConfig
}

const sideStorage = new SideStore('preferences')
const InitialState: PreferencesStateType = sideStorage.get('state') || {
  use24hour: false,
  useMetric: false,
  usePin: undefined,
  storageType: undefined,
  betaFeatures: false,
  peopleBoard: false,
  contextBoard: false,
  allBoard: false,
  nowBoard: false,
  startPage: 'track',
  theme: 'auto',
  colorScheme: 'classic',
  fontSize: 'md',
  language: 'en-us',
  weekStarts: 'sunday',
  compactTrackers: false,
  lastBackup: undefined,
  backupDays: 7,
  pluginCleanupDays: -1,
  lastPluginCleanup: undefined,
  hideBackupMessage: false,
  backupNoticeDiscarded: false,
  hideMessages: false,
  allowFileEdit: false,
  alwaysLocate: true,
  ai: {
    enabled: false,
    selectedService: 'claude',
    services: {
      claude: { apiKey: undefined },
      openrouter: { apiKey: undefined },
      chatgpt: { apiKey: undefined },
    },
  },
}

export const Prefs = writable(InitialState)
let localPrefs = InitialState

Prefs.subscribe((s: PreferencesStateType) => {
  localPrefs = s
  sideStorage.put('state', s)
})

export const getRawPrefs = (): PreferencesStateType => {
  return sideStorage.get('state')
}

export const enabledBetaFeatures = async (): Promise<void> => {
  Prefs.update((p) => {
    p.betaFeatures = true
    return p
  })
  showToast({ message: 'Beta Features Enabled', type: 'success' })
}

// Media query listener for tracking OS theme changes
let mediaQueryListenerCleanup: (() => void) | null = null

/**
 * <html>'s classes for a theme, written only when they change. This runs every 2 minutes
 * and on every return to the app (App.svelte); clearing and re-adding the same classes made
 * the WebView restyle the whole page each time for nothing.
 */
const applyThemeClasses = (theme: string) => {
  const classes = `mode-${theme} ${theme}`
  if (document.documentElement.className !== classes) document.documentElement.className = classes
}

/**
 * Sets the Theme of the Browser
 * Does this by applying .mode-dark .mode-light to the Body
 * It will also check for auto and listen for OS theme changes
 * @param theme
 */
export const setDocumentTheme = (theme: ThemeTypes) => {
  // Clean up any existing listener
  if (mediaQueryListenerCleanup) {
    mediaQueryListenerCleanup()
    mediaQueryListenerCleanup = null
  }

  const isDarkMode = window.matchMedia('(prefers-color-scheme: dark)').matches
  let themeToSet = theme
  if (theme === 'auto') {
    themeToSet = isDarkMode ? 'dark' : 'light'
  }
  applyThemeClasses(themeToSet)

  // If theme is set to 'auto', listen for OS theme changes
  if (theme === 'auto') {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')

    // Modern browsers: use addEventListener
    const handleThemeChange = (e: MediaQueryListEvent | MediaQueryList) => {
      const newDarkMode = e.matches
      const newTheme = newDarkMode ? 'dark' : 'light'
      applyThemeClasses(newTheme)
    }

    // Try to use addEventListener (modern approach)
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleThemeChange)
      mediaQueryListenerCleanup = () => {
        mediaQuery.removeEventListener('change', handleThemeChange)
      }
    }
    // Fallback for older browsers
    else if (mediaQuery.addListener) {
      mediaQuery.addListener(handleThemeChange)
      mediaQueryListenerCleanup = () => {
        mediaQuery.removeListener(handleThemeChange)
      }
    }
  }
}

export const getDateFormats = (): {
  time: string
  date: string
  dateDay: string
  shortDate: string
  tinyDate: string
  hour: string
  mmm_d_yyyy: string
  hourCompact: string
  tinyNumber: string
  monthYear: string
} => {
  let format: {
    time: string
    date: string
    dateDay: string,
    shortDate: string
    tinyDate: string
    mmm_d_yyyy: string
    hourCompact: string
    hour: string
    tinyNumber: string
    monthYear: string
  } = {
    time: 'h:mm A',
    hour: 'h A',
    hourCompact: 'ha',
    date: 'MMM Do YYYY',
    dateDay: 'ddd MMM Do YYYY',
    shortDate: 'M/D/YYYY',
    tinyDate: 'MMM D',
    mmm_d_yyyy: 'MMM D, YYYY',
    tinyNumber: 'M/D',
    monthYear: 'MMM YYYY'
  }
  if (localPrefs.use24hour) {
    format = {
      time: 'HH:mm',
      hour: 'HH00',
      date: 'Do MMM YYYY',
      dateDay: 'ddd Do MMM YYYY',
      hourCompact: 'HH',
      shortDate: 'D MM YYYY',
      tinyDate: 'D MMM',
      mmm_d_yyyy: 'D MMM, YYYY',
      tinyNumber: 'D/M',
      monthYear: 'MMM YYYY'
    }
  }
  return format
}

export const getStorageType = (): StorageTypes => {
  return localPrefs.storageType
}

export const saveStorageType = (type: StorageTypes) => {
  Prefs.update((s) => {
    s.storageType = type
    return s
  })
}
