# Gnomon brand kit

Everything needed to show Gnomon: on GitHub, in a post, on a slide, on a sticker. All of it is
generated from the logo drawing in `scripts/brand.mjs`, so it always matches the app.

![Brand sheet](brand-sheet.png)

## The idea

A **gnomon** is the pointer on a sundial: it reads the day by the shadow it casts. Gnomon keeps
Nomie's eye and Nomie's letters, and adds one low sun and one long shadow. Each entry you log
is a mark the day leaves.

## Files

| Folder | What | Use it for |
|---|---|---|
| `logo/gnomon-icon.svg`, `gnomon-icon-{1024,512,256,128}.png` | The app icon as launchers show it (rounded square) | Avatars, docs, anywhere the icon stands alone |
| `logo/gnomon-icon-circle-512.png` | Round crop | Profile pictures |
| `logo/gnomon-icon-full-bleed.svg`, `-1024.png` | The whole 108-unit drawing, no mask | Store-style listings, your own masks |
| `logo/gnomon-mark-mono-{navy,white}.svg`, `-512.png` | One colour (the themed-icon layer) | Print, stamps, embroidery, small monochrome places |
| `wordmark/gnomon-wordmark-{navy,white}.svg`, `.png` | The name, drawn from Nomie's letters | Text-only places |
| `lockup/gnomon-lockup-horizontal-{light,dark}.svg`, `.png` | Icon + name side by side | Headers, the app's wide layout |
| `lockup/gnomon-lockup-stacked-{light,dark}.svg`, `.png` | Icon above name | Square spaces, title slides |
| `social/github-social-preview.png` | 1280 × 640 | GitHub → Settings → Social preview |
| `social/readme-banner.png` | 1280 × 400 (2×), rounded | The top of the README |
| `social/gnomon-scene-1920x1080.png` | The scene without text | Slides, wallpaper |
| `screens/gnomon-screens-{light,dark}.png` | Four phones: Track, Timeline, Plan, Stats | README, posts |
| `screenshots/*.png` | The single screens, 412 × 915 at 2× | Anywhere one screen is enough |
| `palette.png`, `colors.json` | The colours with names and uses | Design work |

The screenshots use made-up demo data (`scripts/brand-screens.mjs`), never anyone's real logs.

## Colours

| Name | Hex | Use |
|---|---|---|
| Night navy | `#1a2d44` | Launch screen, wordmark on light, deep background |
| Dusk navy | `#2a4664` | Sky, icon background (top), splash disc |
| Ground | `#3d638c` | The ground the gnomon stands on |
| Gnomon blue | `#5ab6f0` | The gnomon, lit side; accents on dark |
| Deep blue | `#2f86cc` | The gnomon, far side; links and buttons on light |
| Sun | `#ffcf5c` | The sun. One warm spot per picture |
| Shadow | `#0b1625` | The one shadow |

## Rules

- **One sun, one shadow.** The light comes from behind, on the left; the shadow falls forward to
  the right from the gnomon's foot. Never add a second light, a ground blob or an outline.
- **Clear space:** a quarter of the icon's width on every side.
- **Smallest sizes:** the icon down to 16 px (use the favicon view, `public/favicon.svg`); the
  wordmark at least 14 px high.
- **Navy on light, white on dark.** Don't recolour the gnomon, the sun or the wordmark; for one
  colour use the mono mark.
- **The name** is written "Gnomon" in sentences and drawn lower case as the wordmark. It is never
  typed in a font as a logo.
- **Credit:** Gnomon is based on Nomie by Happy Data and DailyNomie (MIT). Say so where the
  project is described at length.

## Regenerating

```
PLAYWRIGHT_BROWSERS_PATH=/agent/toolchain/pw node scripts/brand.mjs                 # logo, app and web icons
npm run build:native && PLAYWRIGHT_BROWSERS_PATH=/agent/toolchain/pw node scripts/brand-screens.mjs dist
PLAYWRIGHT_BROWSERS_PATH=/agent/toolchain/pw node scripts/brand-kit.mjs             # this kit
```
