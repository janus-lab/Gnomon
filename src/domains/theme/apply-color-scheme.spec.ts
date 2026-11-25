// @vitest-environment jsdom
/**
 * Choosing, persisting and applying a colour scheme, and its independence from
 * Light/Dark (Prefs.theme, setDocumentTheme). Real Preferences store and localStorage.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  })
})
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
vi.mock('../../components/toast/ToastStore', () => ({ showToast: vi.fn() }))

import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import { TOKEN_NAMES, schemeTokens } from './color-schemes'
import {
  SYSTEM_SEED_KEY,
  SystemColorsAvailable,
  applyColorScheme,
  effectiveColorScheme,
  refreshSystemColors,
} from './apply-color-scheme'
import { Prefs, setDocumentTheme, getRawPrefs } from '../preferences/Preferences'
import { collectLocalSettings, sanitizePreferences } from '../backup/local-settings'
import Picker from './color-scheme-picker.svelte'

const html = document.documentElement
const inlineVars = () => Array.from(html.style).filter((p) => p.startsWith('--nomie-'))
const PREFS_KEY = 'data/localDB/preferences'

beforeEach(() => {
  localStorage.removeItem(SYSTEM_SEED_KEY)
  applyColorScheme('classic')
  setDocumentTheme('light')
  Prefs.update((p) => ({ ...p, theme: 'light', colorScheme: 'classic' }))
  SystemColorsAvailable.set(false)
})

describe('applyColorScheme', () => {
  it('Classic adds no inline colours (main.css holds them)', () => {
    expect(applyColorScheme('classic')).toBe('classic')
    expect(inlineVars()).toEqual([])
    expect(html.getAttribute('data-color-scheme')).toBe('classic')
  })

  it('a scheme sets its light and dark tokens; switching back removes them', () => {
    applyColorScheme('evergreen')
    const t = schemeTokens('evergreen')
    expect(inlineVars()).toHaveLength(TOKEN_NAMES.length * 2)
    expect(html.style.getPropertyValue('--nomie-light-primary-500')).toBe(t.light['primary-500'].join(', '))
    expect(html.style.getPropertyValue('--nomie-dark-primary-500')).toBe(t.dark['primary-500'].join(', '))
    expect(html.style.getPropertyValue('--nomie-dark-gray-900')).toBe(t.dark['gray-900'].join(', '))
    applyColorScheme('plum')
    expect(html.style.getPropertyValue('--nomie-light-primary-500')).toBe(schemeTokens('plum').light['primary-500'].join(', '))
    applyColorScheme('classic')
    expect(inlineVars()).toEqual([])
  })

  it('unknown or missing values (old preferences) show Classic', () => {
    expect(applyColorScheme(undefined)).toBe('classic')
    expect(applyColorScheme('neon-disco')).toBe('classic')
    expect(inlineVars()).toEqual([])
  })
})

describe('independent of Light/Dark', () => {
  it('changing Light/Dark keeps the scheme', () => {
    applyColorScheme('terracotta')
    const before = inlineVars().map((p) => [p, html.style.getPropertyValue(p)])
    setDocumentTheme('dark')
    expect(html.classList.contains('dark')).toBe(true)
    expect(inlineVars().map((p) => [p, html.style.getPropertyValue(p)])).toEqual(before)
    expect(html.getAttribute('data-color-scheme')).toBe('terracotta')
    setDocumentTheme('light')
    expect(html.classList.contains('dark')).toBe(false)
    expect(html.getAttribute('data-color-scheme')).toBe('terracotta')
    expect(inlineVars()).toHaveLength(TOKEN_NAMES.length * 2)
  })

  it('changing the scheme keeps Light/Dark', () => {
    setDocumentTheme('dark')
    applyColorScheme('lagoon')
    expect(html.classList.contains('dark')).toBe(true)
    expect(html.classList.contains('mode-dark')).toBe(true)
    applyColorScheme('classic')
    expect(html.classList.contains('dark')).toBe(true)
  })

  it('the two preferences are stored side by side and survive a restart', async () => {
    Prefs.update((p) => ({ ...p, colorScheme: 'ink' }))
    Prefs.update((p) => ({ ...p, theme: 'dark' }))
    let stored = JSON.parse(localStorage.getItem(PREFS_KEY) as string).state
    expect(stored.colorScheme).toBe('ink')
    expect(stored.theme).toBe('dark')
    Prefs.update((p) => ({ ...p, theme: 'auto' }))
    expect(getRawPrefs().colorScheme).toBe('ink')
    Prefs.update((p) => ({ ...p, colorScheme: 'evergreen' }))
    expect(getRawPrefs().theme).toBe('auto')

    // restart: a fresh Preferences module reads what was stored
    vi.resetModules()
    const fresh = await import('../preferences/Preferences')
    expect(get(fresh.Prefs).colorScheme).toBe('evergreen')
    expect(get(fresh.Prefs).theme).toBe('auto')
  })

  it('backups keep the scheme; the device-only wallpaper colours stay out', () => {
    expect(sanitizePreferences({ theme: 'dark', colorScheme: 'plum' })).toMatchObject({ theme: 'dark', colorScheme: 'plum' })
    localStorage.setItem(SYSTEM_SEED_KEY, JSON.stringify({ hue: 1, chroma: 0.1, neutralHue: 1, neutralChroma: 0.01 }))
    const settings = collectLocalSettings()
    expect(Object.keys(settings)).not.toContain(SYSTEM_SEED_KEY)
  })
})

describe('Wallpaper scheme', () => {
  it('without system colours (web, Android < 12) it shows Classic', async () => {
    expect(await refreshSystemColors(async () => ({ available: false }))).toBe(false)
    expect(get(SystemColorsAvailable)).toBe(false)
    expect(effectiveColorScheme('system')).toBe('classic')
    expect(applyColorScheme('system')).toBe('classic')
    expect(inlineVars()).toEqual([])
  })

  it('with system colours it builds a palette from them and keeps it for the next start', async () => {
    expect(await refreshSystemColors(async () => ({ available: true, accent: '#7d5260', neutral: '#79747e' }))).toBe(true)
    expect(get(SystemColorsAvailable)).toBe(true)
    expect(JSON.parse(localStorage.getItem(SYSTEM_SEED_KEY) as string).hue).toBeGreaterThan(0)
    expect(applyColorScheme('system')).toBe('system')
    expect(inlineVars()).toHaveLength(TOKEN_NAMES.length * 2)
  })

  it('a failing native call is "not available", never an error', async () => {
    expect(await refreshSystemColors(async () => Promise.reject(new Error('not implemented')))).toBe(false)
  })
})

describe('Settings picker', () => {
  const setup = () => {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(Picker, { target })
    flushSync()
    const choices = () => Array.from(target.querySelectorAll('[role=radio]')) as Array<HTMLButtonElement>
    const pick = (id: string) => {
      ;(target.querySelector(`[data-scheme=${id}]`) as HTMLButtonElement).click()
      flushSync()
    }
    return { choices, pick, done: () => unmount(app) }
  }

  it('lists every scheme with its name; Wallpaper only where available', () => {
    const { choices, done } = setup()
    expect(choices().map((c) => c.dataset.scheme)).toEqual(['classic', 'evergreen', 'terracotta', 'plum', 'lagoon', 'ink'])
    expect(choices()[1].textContent).toContain('Evergreen')
    SystemColorsAvailable.set(true)
    flushSync()
    expect(choices().map((c) => c.dataset.scheme)).toContain('system')
    done()
  })

  it('choosing a scheme stores it, marks it selected and leaves Light/Dark alone', () => {
    Prefs.update((p) => ({ ...p, theme: 'dark' }))
    const { choices, pick, done } = setup()
    expect(choices().find((c) => c.getAttribute('aria-checked') === 'true')?.dataset.scheme).toBe('classic')
    pick('evergreen')
    expect(getRawPrefs().colorScheme).toBe('evergreen')
    expect(getRawPrefs().theme).toBe('dark')
    expect(choices().find((c) => c.getAttribute('aria-checked') === 'true')?.dataset.scheme).toBe('evergreen')
    pick('classic')
    expect(getRawPrefs().colorScheme).toBe('classic')
    done()
  })

  it('each choice previews its own colours, not the current ones', () => {
    const { done } = setup()
    const swatch = document.querySelector('[data-scheme=terracotta] .swatch') as HTMLElement
    expect(swatch.style.background.replace(/\s/g, '')).toBe(`rgb(${schemeTokens('terracotta').light['primary-500'].join(',')})`)
    done()
  })
})
