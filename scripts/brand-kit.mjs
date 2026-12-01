#!/usr/bin/env node
/**
 * The Gnomon brand kit: every file someone needs to show the project (README, GitHub social
 * preview, a talk, a sticker), made from the SVGs scripts/brand.mjs writes, so the kit can never
 * drift from the app's own logo.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=... node scripts/brand.mjs              # the logo itself
 *   PLAYWRIGHT_BROWSERS_PATH=... node scripts/brand-screens.mjs dist # app screenshots (demo data)
 *   PLAYWRIGHT_BROWSERS_PATH=... node scripts/brand-kit.mjs          # this kit
 *
 * Writes brand/kit/: logo/, wordmark/, lockup/, social/, screens/, palette.png, colors.json,
 * brand-sheet.png. See brand/kit/README.md (also written here) and docs/BRANDING.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const ROOT = process.cwd()
const KIT = path.join(ROOT, 'brand/kit')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const write = (p, data) => {
  fs.mkdirSync(path.dirname(path.join(KIT, p)), { recursive: true })
  fs.writeFileSync(path.join(KIT, p), data)
}
// An SVG file's inside (defs and drawing) and its viewBox, to place it in a bigger drawing
const inner = (svg) => svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
const viewBox = (svg) => /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number)

const ICON = read('brand/gnomon-icon.svg') // full bleed, 108 grid
const FG = read('brand/gnomon-foreground.svg')
const MONO = read('brand/gnomon-monochrome.svg')
const WORD_NAVY = read('brand/gnomon-wordmark.svg')
const WORD_WHITE = read('public/images/gnomon-wordmark-white.svg')
const LOCK_LIGHT = read('brand/gnomon-lockup-light.svg')
const LOCK_DARK = read('brand/gnomon-lockup-dark.svg')

export const COLORS = {
  'Night navy': { hex: '#1a2d44', use: 'Launch screen, wordmark on light, deep background' },
  'Dusk navy': { hex: '#2a4664', use: 'Sky, icon background (top), splash disc' },
  Ground: { hex: '#3d638c', use: 'The ground the gnomon stands on' },
  'Gnomon blue': { hex: '#5ab6f0', use: 'The gnomon, lit side; accents on dark' },
  'Deep blue': { hex: '#2f86cc', use: 'The gnomon, far side; links and buttons on light' },
  Sun: { hex: '#ffcf5c', use: 'The sun. Use sparingly: one warm spot per picture' },
  Shadow: { hex: '#0b1625', use: 'The one shadow' },
}
const FONT = `'Noto Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
const TAGLINE = 'Private life tracking<br>for Android and the web'
const SUBLINE = 'Based on Nomie 6. Offline first.<br>Your data stays on your devices.'

// --- SVG building blocks
const [wx, wy, ww, wh] = viewBox(WORD_NAVY)
const word = (fill, x, y, height) => {
  const s = height / wh
  return `<g transform="translate(${x} ${y}) scale(${s}) translate(${-wx} ${-wy})">${inner(fill === 'white' ? WORD_WHITE : WORD_NAVY)}</g>`
}
const wordWidth = (height) => (ww * height) / wh
// The launcher's view of the icon (centre 72 of 108) in a rounded square at (x, y), size s
let clipN = 0
const tile = (x, y, s, radius = 0.235) => {
  const id = `tile${clipN++}`
  const k = s / 72
  return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * radius}"/></clipPath><g clip-path="url(#${id})"><g transform="translate(${x - 18 * k} ${y - 18 * k}) scale(${k})">${inner(ICON)}</g></g>`
}
// One-colour mark (from the themed-icon layer), any colour
const monoMark = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72">${inner(MONO).replace(/fill="#000"/g, `fill="${fill}"`).replace(/stroke="#000"/g, `stroke="${fill}"`)}</svg>`
// A wide scene: sky, low sun, horizon, the gnomon and its one shadow (the icon, widened).
// gx: where the gnomon stands (fraction of the width); size: the mark's height in px;
// horizon: where its foot meets the ground (fraction of the height)
const scene = (W, H, { gx = 0.72, size = H * 0.7, horizon = 0.74, sky = ['#2a4664', '#1a2d44'] } = {}) => {
  const s = size / 108
  const x0 = W * gx - 54 * s
  const groundTop = H * horizon
  const y0 = groundTop - 66.2 * s
  const R = W * 8
  return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient><linearGradient id="gnd" gradientUnits="userSpaceOnUse" x1="0" y1="${groundTop - 8}" x2="0" y2="${H}"><stop offset="0" stop-color="#3d638c"/><stop offset=".45" stop-color="#2e5079"/><stop offset="1" stop-color="#22405f"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <circle cx="${W * gx}" cy="${groundTop + R}" r="${R}" fill="url(#gnd)"/>
  <g transform="translate(${x0} ${y0}) scale(${s})">${inner(FG)}</g>`
}

const page = async (browser) => {
  const p = await browser.newPage()
  return {
    async png(svgOrHtml, w, h, file, { scale = 1, transparent = false } = {}) {
      await p.setViewportSize({ width: w, height: h })
      const body = svgOrHtml.trim().startsWith('<svg') ? svgOrHtml : svgOrHtml
      await p.setContent(`<html><head><style>html,body{margin:0;background:transparent;font-family:${FONT}}#b{width:${w}px;height:${h}px;overflow:hidden}#b>svg{width:100%;height:100%;display:block}</style></head><body><div id="b">${body}</div></body></html>`)
      await p.evaluate(() => document.fonts.ready)
      const buf = await p.locator('#b').screenshot({ omitBackground: transparent, scale: scale === 1 ? 'css' : 'device' })
      write(file, buf)
    },
    close: () => p.close(),
  }
}

const browser = await chromium.launch()
const hi = await browser.newContext({ deviceScaleFactor: 2 })
const lo = await browser.newContext({ deviceScaleFactor: 1 })
const P2 = await page(hi)
const P1 = await page(lo)
const svgDoc = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`

// --- logo/
write('logo/gnomon-icon-full-bleed.svg', ICON)
write('logo/gnomon-icon.svg', svgDoc(512, 512, tile(0, 0, 512)))
write('logo/gnomon-mark-mono-navy.svg', monoMark('#1a2d44'))
write('logo/gnomon-mark-mono-white.svg', monoMark('#ffffff'))
for (const s of [1024, 512, 256, 128]) await P1.png(svgDoc(s, s, tile(0, 0, s)), s, s, `logo/gnomon-icon-${s}.png`, { transparent: true })
await P1.png(svgDoc(512, 512, `<clipPath id="c"><circle cx="256" cy="256" r="256"/></clipPath><g clip-path="url(#c)"><g transform="translate(-128 -128) scale(${512 / 72})">${inner(ICON)}</g></g>`), 512, 512, 'logo/gnomon-icon-circle-512.png', { transparent: true })
await P1.png(ICON, 1024, 1024, 'logo/gnomon-icon-full-bleed-1024.png')
await P1.png(monoMark('#1a2d44'), 512, 512, 'logo/gnomon-mark-mono-navy-512.png', { transparent: true })
await P1.png(monoMark('#ffffff'), 512, 512, 'logo/gnomon-mark-mono-white-512.png', { transparent: true })

// --- wordmark/
write('wordmark/gnomon-wordmark-navy.svg', WORD_NAVY)
write('wordmark/gnomon-wordmark-white.svg', WORD_WHITE)
const WW = Math.round(wordWidth(240)) + 2
await P1.png(svgDoc(WW, 240, word('navy', 1, 0, 240)), WW, 240, 'wordmark/gnomon-wordmark-navy.png', { transparent: true })
await P1.png(svgDoc(WW, 240, word('white', 1, 0, 240)), WW, 240, 'wordmark/gnomon-wordmark-white.png', { transparent: true })

// --- lockup/ (horizontal from brand.mjs; stacked made here)
write('lockup/gnomon-lockup-horizontal-light.svg', LOCK_LIGHT)
write('lockup/gnomon-lockup-horizontal-dark.svg', LOCK_DARK)
const [, , lw, lh] = viewBox(LOCK_LIGHT)
for (const t of ['light', 'dark']) await P1.png((t === 'light' ? LOCK_LIGHT : LOCK_DARK).replace('<svg ', '<svg width="100%" height="100%" '), Math.round((lw / lh) * 240), 240, `lockup/gnomon-lockup-horizontal-${t}.png`, { transparent: true })
const stacked = (fill) => {
  const W = 640, T = 300, wordH = 128
  const ws = wordWidth(wordH)
  return svgDoc(W, 520, `${tile((W - T) / 2, 0, T)}${word(fill, (W - ws) / 2, T + 52, wordH)}`)
}
write('lockup/gnomon-lockup-stacked-light.svg', stacked('navy'))
write('lockup/gnomon-lockup-stacked-dark.svg', stacked('white'))
await P1.png(stacked('navy'), 640, 520, 'lockup/gnomon-lockup-stacked-light.png', { transparent: true })
await P1.png(stacked('white'), 640, 520, 'lockup/gnomon-lockup-stacked-dark.png', { transparent: true })

// --- social/: GitHub social preview (1280 x 640) and the README banner
const textBlock = (x, y, sizes, { width }) => `
  <foreignObject x="${x}" y="${y}" width="${width}" height="${sizes.h}"><div xmlns="http://www.w3.org/1999/xhtml" style="font-family:${FONT};color:#fff">
    <div style="font-size:${sizes.tag}px;font-weight:600;line-height:1.25;letter-spacing:-.01em">${TAGLINE}</div>
    <div style="font-size:${sizes.sub}px;line-height:1.45;margin-top:${sizes.gap}px;color:#b9cde3">${SUBLINE}</div>
  </div></foreignObject>`
const social = svgDoc(1280, 640, `${scene(1280, 640, { gx: 0.78, size: 500, horizon: 0.78 })}${word('white', 96, 118, 128)}${textBlock(100, 296, { tag: 40, sub: 24, gap: 18, h: 220 }, { width: 640 })}`)
await P1.png(social, 1280, 640, 'social/github-social-preview.png')
const bannerW = 1280, bannerH = 400
const banner = svgDoc(bannerW, bannerH, `<clipPath id="bn"><rect width="${bannerW}" height="${bannerH}" rx="28"/></clipPath><g clip-path="url(#bn)">${scene(bannerW, bannerH, { gx: 0.8, size: 340, horizon: 0.82 })}${word('white', 72, 62, 100)}${textBlock(76, 196, { tag: 30, sub: 19, gap: 12, h: 150 }, { width: 860 })}</g>`)
await P2.png(banner, bannerW, bannerH, 'social/readme-banner.png', { transparent: true, scale: 2 })
// A plain scene, for slides or a wallpaper
await P1.png(svgDoc(1920, 1080, scene(1920, 1080, { gx: 0.62, size: 620, horizon: 0.72 })), 1920, 1080, 'social/gnomon-scene-1920x1080.png')

// --- screens/: framed phones from brand-screens.mjs output
const shots = path.join(KIT, 'screenshots')
if (fs.existsSync(shots)) {
  const order = ['track', 'timeline', 'plan', 'stats']
  for (const theme of ['light', 'dark']) {
    const have = order.filter((n) => fs.existsSync(path.join(shots, `${n}-${theme}.png`)))
    if (!have.length) continue
    const pw = 300, ph = Math.round((300 * 915) / 412), gap = 36, pad = 40
    const W = pad * 2 + have.length * pw + (have.length - 1) * gap, H = ph + pad * 2
    const phones = have
      .map((n, i) => {
        const data = fs.readFileSync(path.join(shots, `${n}-${theme}.png`)).toString('base64')
        const x = pad + i * (pw + gap)
        return `<div style="position:absolute;left:${x - 9}px;top:${pad - 9}px;width:${pw + 18}px;height:${ph + 18}px;border-radius:44px;background:#0b0f14;box-shadow:0 18px 40px rgba(10,20,35,.28)"></div><img src="data:image/png;base64,${data}" style="position:absolute;left:${x}px;top:${pad}px;width:${pw}px;height:${ph}px;border-radius:36px">`
      })
      .join('')
    await P2.png(`<div style="position:relative;width:${W}px;height:${H}px">${phones}</div>`, W, H, `screens/gnomon-screens-${theme}.png`, { transparent: true, scale: 2 })
  }
}

// --- palette
write('colors.json', JSON.stringify(COLORS, null, 2) + '\n')
const sw = Object.entries(COLORS)
const palette = `<div style="display:flex;gap:16px;padding:24px;background:#fff;width:${sw.length * 176 - 16}px">${sw
  .map(([name, c]) => `<div style="width:160px"><div style="height:120px;border-radius:18px;background:${c.hex};box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)"></div><div style="font:600 16px ${FONT};margin-top:10px;color:#1a2d44">${name}</div><div style="font:14px ui-monospace,monospace;color:#475569">${c.hex}</div><div style="font:12px ${FONT};color:#64748b;margin-top:4px;line-height:1.35">${c.use}</div></div>`)
  .join('')}</div>`
await P2.png(palette, sw.length * 176 + 32, 262, 'palette.png', { scale: 2 })

// --- brand sheet: everything on one page
const pngData = (p) => `data:image/png;base64,${fs.readFileSync(path.join(KIT, p)).toString('base64')}`
const shapes = ['50%', '30%', '50% 50% 8% 50%', '12%']
  .map((r) => `<div style="width:120px;height:120px;border-radius:${r};overflow:hidden"><svg viewBox="18 18 72 72" style="width:100%;height:100%">${inner(ICON)}</svg></div>`)
  .join('')
const themed = (bg, fg) => `<div style="width:120px;height:120px;border-radius:50%;background:${bg};overflow:hidden">${monoMark(fg).replace('<svg ', '<svg style="width:100%;height:100%" ')}</div>`
const sheet = `<div style="width:1600px;padding:56px;box-sizing:border-box;background:#f4f7fa;font-family:${FONT};color:#1a2d44">
  <div style="display:flex;align-items:center;justify-content:space-between">
    <div style="height:96px">${LOCK_LIGHT.replace('<svg ', '<svg style="height:100%;width:auto" ')}</div>
    <div style="text-align:right;color:#475569;font-size:18px;line-height:1.5">Brand sheet · v2 (one sun, one shadow)<br>Made by scripts/brand.mjs and scripts/brand-kit.mjs</div>
  </div>
  <div style="margin-top:40px;border-radius:28px;overflow:hidden;height:360px">${svgDoc(1488, 360, scene(1488, 360, { gx: 0.78, size: 270, horizon: 0.8 })).replace('<svg ', '<svg style="width:100%;height:100%;display:block" ')}</div>
  <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:40px;margin-top:40px">
    <div><h3 style="margin:0 0 16px;font-size:22px">The icon in every launcher shape</h3><div style="display:flex;gap:24px">${shapes}</div>
      <h3 style="margin:32px 0 16px;font-size:22px">Themed icons (Android 13+) and one-colour use</h3><div style="display:flex;gap:24px">${themed('#d6e3f8', '#24466f')}${themed('#1e2837', '#aac8f0')}<div style="width:120px;height:120px;border-radius:24px;background:#fff;padding:14px;box-sizing:border-box">${monoMark('#1a2d44').replace('<svg ', '<svg style="width:100%;height:100%" ')}</div></div></div>
    <div><h3 style="margin:0 0 16px;font-size:22px">The idea</h3><p style="margin:0;font-size:19px;line-height:1.6;color:#334155">A <b>gnomon</b> is the pointer on a sundial: it reads the day by its shadow. Gnomon keeps Nomie's eye and its letters, and adds one low sun and one long shadow: every entry is a mark the day leaves.</p>
      <h3 style="margin:28px 0 12px;font-size:22px">Rules</h3><ul style="margin:0;padding-left:22px;font-size:17px;line-height:1.7;color:#334155"><li>One sun, one shadow. Never add a second light or a ground blob.</li><li>Clear space around the icon: a quarter of its width.</li><li>Smallest icon: 16 px (favicon view); wordmark at least 14 px high.</li><li>Navy on light, white on dark. Don't recolour the gnomon or the sun.</li><li>The wordmark is lower case and drawn, never typed.</li></ul></div>
  </div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:40px">
    <div style="background:#fff;border-radius:24px;height:200px;display:flex;align-items:center;justify-content:center">${LOCK_LIGHT.replace('<svg ', '<svg style="height:110px;width:auto" ')}</div>
    <div style="background:#111827;border-radius:24px;height:200px;display:flex;align-items:center;justify-content:center">${LOCK_DARK.replace('<svg ', '<svg style="height:110px;width:auto" ')}</div>
  </div>
  <h3 style="margin:40px 0 0;font-size:22px">Colours</h3><img src="${pngData('palette.png')}" style="width:100%;margin-top:12px;border-radius:18px">
  <div style="margin-top:28px;font-size:16px;color:#64748b">Type in the app and on pages: the system UI font (Noto Sans on Android). Based on Nomie by Happy Data and DailyNomie (MIT).</div>
</div>`
// Height from the page itself
const probe = await hi.newPage()
await probe.setContent(`<html><body style="margin:0">${sheet}</body></html>`)
const sheetH = await probe.evaluate(() => document.body.firstElementChild.getBoundingClientRect().height)
await probe.close()
await P2.png(sheet, 1600, Math.ceil(sheetH), 'brand-sheet.png', { scale: 2 })

await P1.close()
await P2.close()
await browser.close()
console.log('brand kit written to brand/kit')
