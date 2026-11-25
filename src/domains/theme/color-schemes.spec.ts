/**
 * Colour schemes: Classic is exactly Nomie's previous palette, and every other scheme
 * keeps readable contrast in Light and in Dark mode.
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import twColors from 'tailwindcss/colors'
import {
  CLASSIC_TOKENS,
  COLOR_SCHEMES,
  GRAY_STEPS,
  PRIMARY_STEPS,
  TOKEN_NAMES,
  schemeTokens,
  seedFromSystemColors,
  tokensFromSeed,
  type SchemeTokens,
} from './color-schemes'
import { contrast, hexToRgb, luminance, rgbToHex, rgbToOklch, type RGB } from './color-math'

const root = path.resolve(__dirname, '../../..')
const WHITE: RGB = [255, 255, 255]
const generated = COLOR_SCHEMES.filter((s) => s.seed)

/** The palette in tailwind.config.js and main.css before colour schemes (Nov 2026) */
const PREVIOUS_PRIMARY = {
  DEFAULT: '#00A4E4', 50: '#eff9ff', 100: '#def1ff', 200: '#b6e5ff', 300: '#75d3ff', 400: '#2cbdff',
  500: '#00aaff', 600: '#0083d4', 700: '#0068ab', 800: '#00588d', 900: '#064974',
}

const checkContrast = (name: string, t: SchemeTokens) => {
  const L = t.light
  const D = t.dark
  // Light: buttons (white text on accent), links and selected text (accent on white)
  expect(contrast(WHITE, L['primary-500']), `${name} light white/primary-500`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(L['primary-500'], WHITE), `${name} light primary-500/white`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(L['primary-600'], L['gray-100']), `${name} light primary-600/gray-100`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(L['primary-700'], L['primary-100']), `${name} light primary-700/primary-100`).toBeGreaterThanOrEqual(4.5)
  // Dark: accent text on dark surfaces, white text on accent buttons
  expect(contrast(D['primary-500'], D['gray-900']), `${name} dark primary-500/gray-900`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(D['primary-500'], D['gray-800']), `${name} dark primary-500/gray-800`).toBeGreaterThanOrEqual(3.5)
  expect(contrast(D['primary-400'], D['gray-900']), `${name} dark primary-400/gray-900`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(WHITE, D['primary-500']), `${name} dark white/primary-500`).toBeGreaterThanOrEqual(3)
  expect(contrast(D['primary-200'], D['primary-900']), `${name} dark primary-200/primary-900`).toBeGreaterThanOrEqual(4.5)
  // Toggles stand out from their off state
  expect(contrast(L['toggle-on'], L['gray-300']), `${name} light toggle`).toBeGreaterThanOrEqual(3)
  expect(contrast(D['toggle-on'], D['gray-700']), `${name} dark toggle`).toBeGreaterThanOrEqual(2)
}

describe('Classic is the previous palette', () => {
  it('matches the old primary, Tailwind 2 grey, green, indigo and blue values', () => {
    for (const [k, hex] of Object.entries(PREVIOUS_PRIMARY)) {
      expect(rgbToHex(CLASSIC_TOKENS[k === 'DEFAULT' ? 'primary' : `primary-${k}`])).toBe(hex.toLowerCase())
    }
    for (const step of GRAY_STEPS.filter((s) => s !== '950')) {
      expect(rgbToHex(CLASSIC_TOKENS[`gray-${step}`])).toBe((twColors.coolGray as any)[step])
    }
    expect(rgbToHex(CLASSIC_TOKENS['gray-950'])).toBe('#090c13')
    expect(rgbToHex(CLASSIC_TOKENS['toggle-on'])).toBe(twColors.emerald[500])
    expect(rgbToHex(CLASSIC_TOKENS['gradient-end'])).toBe(twColors.indigo[600])
    expect(rgbToHex(CLASSIC_TOKENS.highlight)).toBe(twColors.blue[500])
    expect(rgbToHex(CLASSIC_TOKENS['color-primary'])).toBe('#20699d')
    expect(rgbToHex(CLASSIC_TOKENS['color-primary-bright'])).toBe('#07b2f5')
  })

  it('main.css holds the Classic values for light and dark, and maps them by the dark class', () => {
    const css = fs.readFileSync(path.join(root, 'src/style/main.css'), 'utf8')
    for (const name of TOKEN_NAMES) {
      const value = CLASSIC_TOKENS[name].join(', ')
      expect(css).toContain(`--nomie-light-${name}: ${value};`)
      expect(css).toContain(`--nomie-dark-${name}: ${value};`)
      expect(css).toContain(`--nomie-${name}: var(--nomie-light-${name});`)
    }
    const dark = css.slice(css.indexOf('html.dark {'), css.indexOf('}', css.indexOf('html.dark {')))
    for (const name of TOKEN_NAMES) expect(dark).toContain(`--nomie-${name}: var(--nomie-dark-${name});`)
  })

  it('Tailwind paints primary-* and gray-* from the tokens, with opacity support', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const config = require(path.join(root, 'tailwind.config.js'))
    const colors = config.theme.extend.colors
    expect(colors.primary[500]({})).toBe('rgb(var(--nomie-primary-500))')
    expect(colors.primary.DEFAULT({})).toBe('rgb(var(--nomie-primary))')
    expect(colors.gray[800]({ opacityValue: '0.5' })).toBe('rgba(var(--nomie-gray-800), 0.5)')
    expect(colors.gray[950]({ opacityVariable: '--tw-bg-opacity', opacityValue: 'var(--tw-bg-opacity)' })).toBe(
      'rgba(var(--nomie-gray-950), var(--tw-bg-opacity))'
    )
    expect(Object.keys(colors.gray)).toEqual([...GRAY_STEPS])
    expect(Object.keys(colors.primary).sort()).toEqual(['DEFAULT', ...PRIMARY_STEPS].sort())
  })
})

describe('generated schemes', () => {
  it('there are five, each with every token in light and dark', () => {
    expect(generated.map((s) => s.id)).toEqual(['evergreen', 'terracotta', 'plum', 'lagoon', 'ink'])
    for (const s of generated) {
      const t = schemeTokens(s.id)
      expect(Object.keys(t.light).sort()).toEqual([...TOKEN_NAMES].sort())
      expect(Object.keys(t.dark).sort()).toEqual([...TOKEN_NAMES].sort())
    }
  })

  it('keep readable contrast in light and dark mode', () => {
    for (const s of generated) checkContrast(s.name, schemeTokens(s.id))
  })

  it('accent steps go from light to dark in both modes', () => {
    for (const s of generated) {
      for (const mode of ['light', 'dark'] as const) {
        const ys = PRIMARY_STEPS.map((step) => luminance(schemeTokens(s.id)[mode][`primary-${step}`]))
        for (let i = 1; i < ys.length; i++) expect(ys[i], `${s.id} ${mode} ${PRIMARY_STEPS[i]}`).toBeLessThan(ys[i - 1])
      }
    }
  })

  it('neutrals keep the Classic contrast for every text/surface pair (within rounding)', () => {
    for (const s of generated) {
      const t = schemeTokens(s.id).light
      for (const a of GRAY_STEPS) {
        expect(Math.abs(luminance(t[`gray-${a}`]) - luminance(CLASSIC_TOKENS[`gray-${a}`]))).toBeLessThan(0.006)
      }
      for (const [fg, bg] of [['500', '100'], ['400', '900'], ['500', '50'], ['300', '800'], ['600', '200']]) {
        const ratio = contrast(t[`gray-${fg}`], t[`gray-${bg}`])
        const classic = contrast(CLASSIC_TOKENS[`gray-${fg}`], CLASSIC_TOKENS[`gray-${bg}`])
        expect(ratio / classic, `${s.id} gray-${fg}/gray-${bg}`).toBeGreaterThan(0.97)
        expect(contrast(t[`gray-${fg}`], WHITE) / contrast(CLASSIC_TOKENS[`gray-${fg}`], WHITE)).toBeGreaterThan(0.97)
      }
    }
  })

  it('neutrals are only a tint: grey enough for text', () => {
    for (const s of generated) {
      for (const step of GRAY_STEPS) expect(rgbToOklch(schemeTokens(s.id).light[`gray-${step}`]).C).toBeLessThan(0.025)
    }
  })

  it('the schemes are clearly different from each other and from Classic', () => {
    const hues = [rgbToOklch(CLASSIC_TOKENS['primary-500']).h, ...generated.map((s) => rgbToOklch(schemeTokens(s.id).light['primary-500']).h)]
    for (let i = 0; i < hues.length; i++)
      for (let j = i + 1; j < hues.length; j++) {
        const d = Math.abs(hues[i] - hues[j]) % 360
        expect(Math.min(d, 360 - d), `hue ${i} vs ${j}`).toBeGreaterThan(25)
      }
  })
})

describe('Wallpaper scheme (Material You)', () => {
  const wallpapers: Array<[string, string, string]> = [
    ['typical blue', '#4a6fa5', '#76777a'],
    ['saturated red', '#ff0000', '#7f7272'],
    ['neon green', '#39ff14', '#757870'],
    ['yellow', '#c9a400', '#7a776c'],
    ['grey wallpaper', '#777777', '#777777'],
    ['near black', '#101010', '#202020'],
    ['near white', '#f5f5f5', '#eeeeee'],
  ]
  it('keeps the same contrast whatever the wallpaper', () => {
    for (const [name, accent, neutral] of wallpapers) checkContrast(name, tokensFromSeed(seedFromSystemColors(accent, neutral)))
  })
  it('without system colours it is Classic', () => {
    expect(schemeTokens('system', null)).toEqual({ light: CLASSIC_TOKENS, dark: CLASSIC_TOKENS })
  })
  it('follows the accent hue', () => {
    const seed = seedFromSystemColors('#4a6fa5', '#76777a')
    expect(Math.abs(seed.hue - rgbToOklch(hexToRgb('#4a6fa5')).h)).toBeLessThan(1)
  })
})
