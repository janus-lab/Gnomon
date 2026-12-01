#!/usr/bin/env node
/**
 * Gnomon brand assets: every logo file the app, the Android build and the browser use, made
 * from the drawing below (logo B, chosen 2026-12-01: a gnomon with Nomie's eye, its long shadow
 * under a low sun, on Nomie-icon navy).
 *
 *   PLAYWRIGHT_BROWSERS_PATH=... node scripts/brand.mjs
 *
 * Writes (and overwrites):
 *   brand/                     the source SVGs (icon, layers, wordmark, lockups) and a preview
 *   android/app/src/main/res/  launcher layers (foreground, background, monochrome for themed
 *                              icons) per density, legacy square/round icons, the splash icon
 *   public/                    favicon.svg/.png/.ico, app-icons/gnomon-*.png (any, maskable,
 *                              apple-touch), images/gnomon-*.svg (wordmark, splash, lockups)
 * The 108-unit grid is Android's adaptive icon: launchers show the centre 72 units (any
 * shape), the mark stays inside a circle of radius 36 around the centre.
 * The wordmark is drawn from Nomie's own wordmark letters (n, o, m from
 * public/images/nomie-words.svg; the g is its o with a descender), so it keeps Nomie's shapes.
 * Rasterised with Chromium (Playwright), so the PNGs match what the browser draws.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const ROOT = process.cwd()
const out = (p, data) => {
  fs.mkdirSync(path.dirname(path.join(ROOT, p)), { recursive: true })
  fs.writeFileSync(path.join(ROOT, p), data)
}

// ---- Colours (navy of the Nomie elephant icon, Nomie blue, the sun)
export const C = { navyTop: '#2a4664', navyBottom: '#1a2d44', blueA: '#5ab6f0', blueB: '#2f86cc', edge: '#1f6fb0', sun: '#ffcf5c', ink: '#0b1625', pupil: '#05090f', word: '#1a2d44' }

const defs = `<defs><linearGradient id="g-navy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.navyTop}"/><stop offset="1" stop-color="${C.navyBottom}"/></linearGradient><linearGradient id="g-blue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.blueA}"/><stop offset="1" stop-color="${C.blueB}"/></linearGradient><mask id="g-eye" maskUnits="userSpaceOnUse" x="0" y="0" width="108" height="108"><rect width="108" height="108" fill="#fff"/><circle cx="56.5" cy="56" r="4.6" fill="#000"/></mask></defs>`
const GNOMON = 'M41 74 L63 74 L63 31 Z'
// The mark (adaptive foreground): sun, ground, long shadow, the gnomon with Nomie's eye
const markBody = `<circle cx="35" cy="35" r="9" fill="${C.sun}" opacity=".16"/><circle cx="35" cy="35" r="6.5" fill="${C.sun}"/><ellipse cx="55" cy="76" rx="25" ry="2.6" fill="${C.ink}" opacity=".45"/><polygon points="60,73.5 82,73.1 60,77.5" fill="${C.ink}" opacity=".7"/><path d="${GNOMON}" fill="url(#g-blue)" stroke="url(#g-blue)" stroke-width="4" stroke-linejoin="round"/><path d="M63 31 L63 74" stroke="${C.edge}" stroke-width="4" stroke-linecap="round" opacity=".45"/><circle cx="56.5" cy="56" r="4.6" fill="#fff"/><circle cx="57.4" cy="56.6" r="2.3" fill="${C.pupil}"/>`
// Themed icon (Android 13+): one colour, the system tints it; the eye is a hole with its pupil
const monoBody = `<circle cx="35" cy="35" r="6.5" fill="#000"/><polygon points="60,73.5 82,73.1 60,77.5" fill="#000" opacity=".5"/><path d="${GNOMON}" fill="#000" stroke="#000" stroke-width="4" stroke-linejoin="round" mask="url(#g-eye)"/><circle cx="57.4" cy="56.6" r="2.3" fill="#000"/>`
const bg = `<rect width="108" height="108" fill="url(#g-navy)"/>`
const svg108 = (body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"${extra}>${defs}${body}</svg>`

// ---- Wordmark from Nomie's letters
const nomieWords = fs.readFileSync(path.join(ROOT, 'public/images/nomie-words.svg'), 'utf8')
const nomieD = /\sd="([^"]+)"/.exec(nomieWords)[1]
const subpaths = nomieD.trim().split(/(?=M)/).filter((s) => s.trim())
const shiftX = (d, dx) =>
  d.replace(/([MLCHV])([^MLCHVZ]*)/g, (_, c, args) => {
    const n = (args.match(/-?\d*\.?\d+/g) || []).map(Number)
    if (c === 'V') return `${c}${n.map((v) => +v.toFixed(3)).join(' ')}`
    if (c === 'H') return `${c}${n.map((v) => +(v + dx).toFixed(3)).join(' ')}`
    return `${c}${n.map((v, i) => +(i % 2 === 0 ? v + dx : v).toFixed(3)).join(' ')}`
  })
// Nomie's glyphs (x ranges in its 376 x 108 wordmark): n 0-70.3, o 75-150.8 (+ counter), m 155.2-267.6
const G = { n: { d: [subpaths[0]], x0: 0, w: 70.3 }, o: { d: [subpaths[1], subpaths[2]], x0: 75, w: 75.8 }, m: { d: [subpaths[3]], x0: 155.2, w: 112.4 } }
const GAP = 4.5
const STROKE = 21.5 // the letters' stroke weight
let x = 1.5
const parts = []
let hook = ''
for (const ch of 'gnomon') {
  const glyph = ch === 'g' ? G.o : G[ch]
  for (const d of glyph.d) parts.push(shiftX(d, x - glyph.x0))
  if (ch === 'g') {
    // the descender: Nomie's straight right stem, continuing down into a round hook
    const sx = x + glyph.w - STROKE / 2
    hook = `M${+sx.toFixed(2)} 44 V108 C${+sx.toFixed(2)} 134 ${+(x + 52 - 0.5).toFixed(2)} 146 ${+(x + 34).toFixed(2)} 146 C${+(x + 24).toFixed(2)} 146 ${+(x + 16).toFixed(2)} 143 ${+(x + 10).toFixed(2)} 138`
  }
  x += glyph.w + GAP
}
const WORD_W = +(x - GAP + 1.5).toFixed(1)
export const WORD = { d: parts.join(''), hook, stroke: STROKE, viewBox: `0 30 ${WORD_W} 130`, w: WORD_W, h: 130 }
const wordSvg = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${WORD.viewBox}" aria-label="Gnomon"><path fill-rule="evenodd" clip-rule="evenodd" fill="${fill}" d="${WORD.d}"/><path fill="none" stroke="${fill}" stroke-width="${WORD.stroke}" stroke-linecap="round" d="${WORD.hook}"/></svg>`

// Lockup (wide layouts): the icon tile and the wordmark
const lockup = (wordFill) => {
  const s = 0.62 // wordmark scale: x-height about half the tile
  const tile = 108
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tile + 20 + WORD_W * s} ${tile}" aria-label="Gnomon">${defs}<clipPath id="g-tile"><rect width="${tile}" height="${tile}" rx="26"/></clipPath><g clip-path="url(#g-tile)"><g transform="translate(-27 -27) scale(1.5)">${bg}${markBody}</g></g><g transform="translate(${tile + 20} ${54 - 70.5 * s}) scale(${s})"><path fill-rule="evenodd" fill="${wordFill}" d="${WORD.d}"/><path fill="none" stroke="${wordFill}" stroke-width="${WORD.stroke}" stroke-linecap="round" d="${WORD.hook}"/></g></svg>`
}

const files = {
  'brand/gnomon-icon.svg': svg108(bg + markBody), // full bleed (maskable, sources)
  'brand/gnomon-foreground.svg': svg108(markBody),
  'brand/gnomon-background.svg': svg108(bg),
  'brand/gnomon-monochrome.svg': svg108(monoBody),
  'brand/gnomon-wordmark.svg': wordSvg(C.word),
  'brand/gnomon-lockup-light.svg': lockup(C.word),
  'brand/gnomon-lockup-dark.svg': lockup('#ffffff'),
  // The launcher's view: the centre 72 units in a rounded square (favicon, "any" web icons)
  'public/favicon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72">${defs}<clipPath id="g-r"><rect x="18" y="18" width="72" height="72" rx="16"/></clipPath><g clip-path="url(#g-r)">${bg}${markBody}</g></svg>`,
  // Loading screen in the browser and after Android's splash: the same disc and mark, same size
  'public/images/gnomon-splash-mark.svg': svg108(`<circle cx="54" cy="54" r="36" fill="${C.navyTop}"/>${markBody}`),
  'public/images/gnomon-wordmark.svg': wordSvg(C.word),
  'public/images/gnomon-wordmark-white.svg': wordSvg('#ffffff'),
  'public/images/gnomon-lockup-light.svg': lockup(C.word),
  'public/images/gnomon-lockup-dark.svg': lockup('#ffffff'),
}
for (const [p, s] of Object.entries(files)) out(p, s)
out('brand/wordmark.json', JSON.stringify(WORD, null, 2) + '\n')

// ---- Rasterise
const browser = await chromium.launch()
const page = await browser.newPage()
const png = async (svg, size, { crop = false, shape = 'none', opaque = false } = {}) => {
  // crop: the centre 72 units (what a launcher shows); shape: 'round' | 'rounded' | 'none'
  const radius = shape === 'round' ? '50%' : shape === 'rounded' ? `${Math.round(size * 0.22)}px` : '0'
  const inner = crop ? `<div style="position:absolute;left:${-size / 4}px;top:${-size / 4}px;width:${size * 1.5}px;height:${size * 1.5}px">${svg}</div>` : svg
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent"><div id="b" style="position:relative;width:${size}px;height:${size}px;overflow:hidden;border-radius:${radius}">${inner}</div><style>svg{width:100%;height:100%;display:block}</style></body></html>`)
  return page.locator('#b').screenshot({ omitBackground: !opaque })
}
const icon = svg108(bg + markBody)
const fore = svg108(markBody)
const back = svg108(bg)
const mono = svg108(monoBody)
const RES = 'android/app/src/main/res'
const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
for (const [d, k] of Object.entries(DENS)) {
  out(`${RES}/mipmap-${d}/ic_launcher_foreground.png`, await png(fore, 108 * k))
  out(`${RES}/mipmap-${d}/ic_launcher_background.png`, await png(back, 108 * k, { opaque: true }))
  out(`${RES}/mipmap-${d}/ic_launcher_monochrome.png`, await png(mono, 108 * k))
  // Launchers without adaptive icons (none on Android 10+, kept for completeness)
  out(`${RES}/mipmap-${d}/ic_launcher.png`, await png(icon, 48 * k, { crop: true, shape: 'rounded' }))
  out(`${RES}/mipmap-${d}/ic_launcher_round.png`, await png(icon, 48 * k, { crop: true, shape: 'round' }))
}
// Android 12+ splash: the mark on the theme's icon disc (240 dp box, 160 dp disc = 108/72)
out(`${RES}/drawable-nodpi/splash_icon.png`, await png(fore, 960))
// Web
for (const s of [72, 96, 120, 128, 144, 152, 180, 192, 384, 512]) out(`public/app-icons/gnomon-${s}.png`, await png(icon, s, { crop: true, shape: 'rounded' }))
for (const s of [192, 384, 512]) out(`public/app-icons/gnomon-maskable-${s}.png`, await png(icon, s, { opaque: true }))
out('public/app-icons/gnomon-apple-touch-180.png', await png(icon, 180, { crop: true, opaque: true }))
out('public/favicon.png', await png(icon, 192, { crop: true, shape: 'rounded' }))
// favicon.ico: 16, 32, 48 as PNG entries
const icoSizes = [16, 32, 48]
const imgs = []
for (const s of icoSizes) imgs.push(await png(icon, s, { crop: true, shape: s <= 16 ? 'none' : 'rounded' }))
const head = Buffer.alloc(6 + 16 * imgs.length)
head.writeUInt16LE(0, 0)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(imgs.length, 4)
let offset = head.length
imgs.forEach((b, i) => {
  const e = 6 + 16 * i
  head.writeUInt8(icoSizes[i], e)
  head.writeUInt8(icoSizes[i], e + 1)
  head.writeUInt16LE(1, e + 4)
  head.writeUInt16LE(32, e + 6)
  head.writeUInt32LE(b.length, e + 8)
  head.writeUInt32LE(offset, e + 12)
  offset += b.length
})
out('public/favicon.ico', Buffer.concat([head, ...imgs]))
out('brand/gnomon-icon-512.png', await png(icon, 512, { crop: true, shape: 'rounded' }))
await browser.close()
console.log(`brand assets written (wordmark ${WORD_W} x 130 units)`)
