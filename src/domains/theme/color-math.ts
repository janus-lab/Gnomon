/**
 * Colour maths for the colour schemes (color-schemes.ts).
 *
 * Palettes are built in OKLCH (perceptual lightness, chroma, hue) and solved for an
 * exact WCAG relative luminance per step, so every scheme has the same contrast
 * structure as Nomie's own palette, whatever its hue. No dependencies.
 */

export type RGB = [number, number, number]

const toLinear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
const fromLinear = (v: number) => {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, c)) * 255)
}

export const hexToRgb = (hex: string): RGB => {
  let h = hex.replace('#', '').trim()
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const rgbToHex = ([r, g, b]: RGB): string => '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')

/** WCAG 2 relative luminance (0 = black, 1 = white) */
export const luminance = ([r, g, b]: RGB): number => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)

/** WCAG 2 contrast ratio (1 to 21) */
export const contrast = (a: RGB, b: RGB): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** OKLCH (L 0-1, C ~0-0.37, h degrees) to linear sRGB, unclamped */
const oklchToLinear = (L: number, C: number, h: number): [number, number, number] => {
  const a = C * Math.cos((h * Math.PI) / 180)
  const b = C * Math.sin((h * Math.PI) / 180)
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b
  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

/** sRGB to OKLCH */
export const rgbToOklch = (rgb: RGB): { L: number; C: number; h: number } => {
  const [r, g, b] = rgb.map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const h = (Math.atan2(B, A) * 180) / Math.PI
  return { L, C: Math.sqrt(A * A + B * B), h: h < 0 ? h + 360 : h }
}

const inGamut = (lin: [number, number, number]) => lin.every((v) => v >= -0.0005 && v <= 1.0005)
const linY = (lin: [number, number, number]) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

/**
 * The colour of hue h and (up to) chroma C whose relative luminance is targetY.
 * Chroma is reduced only as far as needed to stay inside sRGB.
 */
export const solveColor = (targetY: number, C: number, h: number): RGB => {
  for (let c = C; c >= 0; c = c > 0.002 ? c * 0.94 : -1) {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2
      if (linY(oklchToLinear(mid, c, h)) < targetY) lo = mid
      else hi = mid
    }
    const lin = oklchToLinear((lo + hi) / 2, c, h)
    if (inGamut(lin)) return lin.map(fromLinear) as RGB
  }
  const gray = fromLinear(targetY)
  return [gray, gray, gray]
}
