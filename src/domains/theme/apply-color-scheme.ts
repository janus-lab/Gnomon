/**
 * Apply a colour scheme (color-schemes.ts) to the page.
 *
 * Sets the scheme's light and dark tokens as inline variables on <html>
 * (--nomie-light-*, --nomie-dark-*; Classic removes them, so main.css's Classic values
 * apply) and data-color-scheme. It never touches the class list: Light/Dark
 * (setDocumentTheme) replaces html's classes, and the two must not reset each other.
 *
 * Wallpaper (Material You): Android 12+ reports its system accent and neutral colours
 * (NomieWindow.systemColors). They are kept as a seed in localStorage (this device
 * only, not in backups), so the scheme is in place before the first frame.
 */
import { writable } from 'svelte/store'
import {
  DEFAULT_COLOR_SCHEME,
  TOKEN_NAMES,
  isColorSchemeId,
  schemeTokens,
  seedFromSystemColors,
  type ColorSchemeId,
  type SchemeSeed,
} from './color-schemes'

export const SYSTEM_SEED_KEY = 'nomie-system-colors'

/** Whether this device offers the Wallpaper scheme (Android 12+). Known after refreshSystemColors(). */
export const SystemColorsAvailable = writable<boolean>(false)

export const getStoredSystemSeed = (): SchemeSeed | null => {
  try {
    const seed = JSON.parse(localStorage.getItem(SYSTEM_SEED_KEY) || 'null')
    return seed && typeof seed.hue === 'number' && typeof seed.chroma === 'number' ? seed : null
  } catch (e) {
    return null
  }
}

/** The scheme actually shown for a preference value (unknown values and Wallpaper without colours: Classic) */
export const effectiveColorScheme = (id: any): ColorSchemeId => {
  const scheme: ColorSchemeId = isColorSchemeId(id) ? id : DEFAULT_COLOR_SCHEME
  return scheme === 'system' && !getStoredSystemSeed() ? DEFAULT_COLOR_SCHEME : scheme
}

let applied: string | null = null

/** Apply the scheme. Returns the scheme now shown. Cheap when nothing changed. */
export const applyColorScheme = (id: any, root: HTMLElement = document.documentElement): ColorSchemeId => {
  const scheme = effectiveColorScheme(id)
  const seed = scheme === 'system' ? getStoredSystemSeed() : null
  const key = `${scheme}:${seed ? JSON.stringify(seed) : ''}`
  if (applied === key && root.getAttribute('data-color-scheme') === scheme) return scheme

  for (const name of TOKEN_NAMES) {
    root.style.removeProperty(`--nomie-light-${name}`)
    root.style.removeProperty(`--nomie-dark-${name}`)
  }
  if (scheme !== 'classic') {
    const tokens = schemeTokens(scheme, seed)
    for (const name of TOKEN_NAMES) {
      root.style.setProperty(`--nomie-light-${name}`, tokens.light[name].join(', '))
      root.style.setProperty(`--nomie-dark-${name}`, tokens.dark[name].join(', '))
    }
  }
  root.setAttribute('data-color-scheme', scheme)
  applied = key
  return scheme
}

type SystemColors = { available: boolean; accent?: string; neutral?: string }

/**
 * Read Android's system colours (Material You) and keep them as the Wallpaper seed.
 * `read` is NomieWindow.systemColors on Android. Resolves whether they are available.
 */
export const refreshSystemColors = async (read: () => Promise<SystemColors>): Promise<boolean> => {
  try {
    const colors = await read()
    if (!colors?.available || !colors.accent || !colors.neutral) {
      SystemColorsAvailable.set(false)
      return false
    }
    localStorage.setItem(SYSTEM_SEED_KEY, JSON.stringify(seedFromSystemColors(colors.accent, colors.neutral)))
    SystemColorsAvailable.set(true)
    return true
  } catch (e) {
    SystemColorsAvailable.set(false)
    return false
  }
}
