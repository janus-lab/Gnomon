/**
 * Colour schemes (Settings > Features > Color scheme). Independent of Light/Dark:
 * every scheme has a light and a dark token set, and the existing `dark` class on
 * <html> picks between them in CSS (src/style/main.css).
 *
 * Tokens are what the UI is painted with:
 * - primary, primary-50 … primary-900: Tailwind `primary-*` (buttons, selected tabs,
 *   links, rings, highlights)
 * - gray-50 … gray-950: Tailwind `gray-*` (surfaces, panels, text, borders), lightly
 *   tinted per scheme
 * - toggle-on: switched-on toggles
 * - gradient-end: end of the active segment gradient (.bg-primary-gradient)
 * - highlight: suggestion highlight, drag target outline
 * - color-primary, color-primary-bright: the older CSS variables of the same names
 *
 * Classic is Nomie's own palette, value for value (the default: nothing changes for
 * anyone who does not pick a scheme). The other schemes are generated in OKLCH and
 * solved for fixed luminances (color-math.ts), so contrast is the same structure in
 * every scheme:
 * - light: white text on primary-500 and primary-500 text on white >= 4.5:1
 * - dark: primary-500 text on gray-900 >= 4.5:1, white text on primary-500 >= 3:1
 * - gray-* keep the classic luminances exactly, so all text/surface pairs keep their
 *   classic contrast.
 * Checked in color-schemes.spec.ts.
 */
import { hexToRgb, rgbToOklch, solveColor, type RGB } from './color-math'

export const PRIMARY_STEPS = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900'] as const
export const GRAY_STEPS = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'] as const

export type ColorTokens = Record<string, RGB>
export type SchemeTokens = { light: ColorTokens; dark: ColorTokens }

export type ColorSchemeId = 'classic' | 'evergreen' | 'terracotta' | 'plum' | 'lagoon' | 'ink' | 'system'

/** Design parameters of a generated scheme (OKLCH) */
export type SchemeSeed = {
  /** accent hue (degrees) and peak chroma */
  hue: number
  chroma: number
  /** neutral tint hue and chroma (0 = plain grey) */
  neutralHue: number
  neutralChroma: number
}

export type ColorScheme = {
  id: ColorSchemeId
  name: string
  description: string
  seed?: SchemeSeed
}

/** The schemes in the order shown in Settings. `system` only on Android 12+. */
export const COLOR_SCHEMES: Array<ColorScheme> = [
  { id: 'classic', name: 'Nomie Blue', description: 'The original Nomie colors' },
  {
    id: 'evergreen',
    name: 'Evergreen',
    description: 'Forest green on soft sage',
    seed: { hue: 158, chroma: 0.12, neutralHue: 150, neutralChroma: 0.012 },
  },
  {
    id: 'terracotta',
    name: 'Terracotta',
    description: 'Warm clay on sand',
    seed: { hue: 40, chroma: 0.14, neutralHue: 62, neutralChroma: 0.013 },
  },
  {
    id: 'plum',
    name: 'Plum',
    description: 'Deep berry on misty mauve',
    seed: { hue: 345, chroma: 0.14, neutralHue: 335, neutralChroma: 0.012 },
  },
  {
    id: 'lagoon',
    name: 'Lagoon',
    description: 'Clear teal on cool slate',
    seed: { hue: 200, chroma: 0.11, neutralHue: 225, neutralChroma: 0.014 },
  },
  {
    id: 'ink',
    name: 'Indigo Ink',
    description: 'Indigo on crisp graphite',
    seed: { hue: 275, chroma: 0.14, neutralHue: 270, neutralChroma: 0.008 },
  },
  { id: 'system', name: 'Wallpaper', description: 'Material You: follows your Android wallpaper colors' },
]

export const DEFAULT_COLOR_SCHEME: ColorSchemeId = 'classic'
export const isColorSchemeId = (id: any): id is ColorSchemeId => COLOR_SCHEMES.some((s) => s.id === id)
export const getColorScheme = (id: any): ColorScheme => COLOR_SCHEMES.find((s) => s.id === id) || COLOR_SCHEMES[0]

/** Nomie's own palette (tailwind.config.js before schemes, Tailwind 2 coolGray and emerald) */
const CLASSIC_HEX = {
  primary: '#00a4e4',
  'primary-50': '#eff9ff',
  'primary-100': '#def1ff',
  'primary-200': '#b6e5ff',
  'primary-300': '#75d3ff',
  'primary-400': '#2cbdff',
  'primary-500': '#00aaff',
  'primary-600': '#0083d4',
  'primary-700': '#0068ab',
  'primary-800': '#00588d',
  'primary-900': '#064974',
  'gray-50': '#f9fafb',
  'gray-100': '#f3f4f6',
  'gray-200': '#e5e7eb',
  'gray-300': '#d1d5db',
  'gray-400': '#9ca3af',
  'gray-500': '#6b7280',
  'gray-600': '#4b5563',
  'gray-700': '#374151',
  'gray-800': '#1f2937',
  'gray-900': '#111827',
  'gray-950': '#090c13',
  'toggle-on': '#10b981',
  'gradient-end': '#4f46e5',
  highlight: '#3b82f6',
  'color-primary': '#20699d',
  'color-primary-bright': '#07b2f5',
}
export const CLASSIC_TOKENS: ColorTokens = Object.fromEntries(Object.entries(CLASSIC_HEX).map(([k, v]) => [k, hexToRgb(v)]))

/** Target luminance of each accent step (light and dark mode) */
const ACCENT_Y = {
  light: { 50: 0.92, 100: 0.84, 200: 0.68, 300: 0.5, 400: 0.32, 500: 0.15, 600: 0.1, 700: 0.066, 800: 0.044, 900: 0.03 },
  dark: { 50: 0.92, 100: 0.84, 200: 0.7, 300: 0.54, 400: 0.39, 500: 0.26, 600: 0.16, 700: 0.1, 800: 0.062, 900: 0.04 },
}
/** Share of the peak chroma per step: pale tints and deep shades carry less colour */
const ACCENT_CHROMA = { 50: 0.18, 100: 0.32, 200: 0.55, 300: 0.78, 400: 0.95, 500: 1, 600: 0.95, 700: 0.85, 800: 0.72, 900: 0.6 }
const NEUTRAL_CHROMA = { 50: 0.35, 100: 0.45, 200: 0.55, 300: 0.65, 400: 0.75, 500: 0.85, 600: 0.9, 700: 0.95, 800: 1, 900: 1, 950: 1 }

const luminanceOf = (rgb: RGB) => {
  const lin = rgb.map((c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}

/** Build the light and dark token sets of a generated scheme */
export const tokensFromSeed = (seed: SchemeSeed): SchemeTokens => {
  const neutral: ColorTokens = {}
  for (const step of GRAY_STEPS) {
    neutral[`gray-${step}`] = solveColor(luminanceOf(CLASSIC_TOKENS[`gray-${step}`]), seed.neutralChroma * NEUTRAL_CHROMA[step], seed.neutralHue)
  }
  const build = (mode: 'light' | 'dark'): ColorTokens => {
    const t: ColorTokens = { ...neutral }
    for (const step of PRIMARY_STEPS) {
      t[`primary-${step}`] = solveColor(ACCENT_Y[mode][step], seed.chroma * ACCENT_CHROMA[step], seed.hue)
    }
    t.primary = t['primary-500']
    t['toggle-on'] = t['primary-500']
    t['gradient-end'] = mode === 'light' ? t['primary-700'] : t['primary-600']
    t.highlight = t['primary-500']
    t['color-primary'] = mode === 'light' ? t['primary-600'] : t['primary-500']
    t['color-primary-bright'] = mode === 'light' ? t['primary-500'] : t['primary-400']
    return t
  }
  return { light: build('light'), dark: build('dark') }
}

/**
 * Seed for the Wallpaper scheme from Android's system colours (Material You):
 * hue and chroma of the accent, tint of the neutral. Chroma is kept in a range that
 * reads as a calm UI accent, whatever the wallpaper.
 */
export const seedFromSystemColors = (accentHex: string, neutralHex: string): SchemeSeed => {
  const a = rgbToOklch(hexToRgb(accentHex))
  const n = rgbToOklch(hexToRgb(neutralHex))
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  return {
    hue: Math.round(a.h),
    chroma: clamp(a.C, 0.06, 0.15),
    neutralHue: Math.round(n.C < 0.002 ? a.h : n.h),
    neutralChroma: clamp(n.C, 0.004, 0.016),
  }
}

/** Token sets of a scheme. `system` needs a seed; without one it is Classic. */
export const schemeTokens = (id: ColorSchemeId, systemSeed?: SchemeSeed | null): SchemeTokens => {
  if (id === 'system') return systemSeed ? tokensFromSeed(systemSeed) : { light: CLASSIC_TOKENS, dark: CLASSIC_TOKENS }
  const scheme = getColorScheme(id)
  return scheme.seed ? tokensFromSeed(scheme.seed) : { light: CLASSIC_TOKENS, dark: CLASSIC_TOKENS }
}

/** Token names (all schemes have the same set) */
export const TOKEN_NAMES = Object.keys(CLASSIC_HEX)
