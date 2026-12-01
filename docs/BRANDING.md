# Gnomon branding

**Gnomon** is this fork's name: Nomie 6 and more. A gnomon is the pointer on a sundial (said "NO-mon", an
echo of Nomie). The app ID (`com.nomie6.personal.preview`), the signing key, storage paths, backup
format and the sync protocol did **not** change with the name, so each build installs over the
previous one with all data, and syncs with devices on Preview 22/23.

Credit stays in Settings (bottom of the page): "Based on Nomie by Happy Data and DailyNomie" (MIT, `LICENSE`).

## The logo

Logo B (picked 2026-12-01). A blue gnomon with Nomie's eye stands under a low sun and casts a long
shadow, on the navy of Nomie's elephant icon. The wordmark uses Nomie's own letters (n, o, m from
`public/images/nomie-words.svg`); the g is its o with a descender.

| Colour | Use |
|---|---|
| `#2a4664` → `#1a2d44` | navy (icon background; `#1a2d44` launch screen, `#2a4664` its icon disc) |
| `#5ab6f0` → `#2f86cc` | the gnomon |
| `#ffcf5c` | the sun |
| `#1a2d44` / white | wordmark on light / dark |

## One script makes every file

```
PLAYWRIGHT_BROWSERS_PATH=/agent/toolchain/pw node scripts/brand.mjs
```

It draws the logo on Android's 108-unit adaptive grid (launchers show the centre 72 units; the mark
stays inside a radius of 36). Change the drawing or colours at the top of the script, run it, and
it overwrites:

| Where | Files |
|---|---|
| `android/app/src/main/res/mipmap-*/` | `ic_launcher_foreground`, `ic_launcher_background`, `ic_launcher_monochrome` (themed icons, Android 13+), legacy `ic_launcher` and `ic_launcher_round` (5 densities) |
| `android/app/src/main/res/mipmap-anydpi-v26/` | `ic_launcher.xml`, `ic_launcher_round.xml` (layers; not written by the script) |
| `android/app/src/main/res/drawable-nodpi/splash_icon.png` | Android 12+ launch screen icon (960 px = 240 dp at xxxhdpi; theme in `values/styles.xml`, colours in `values/colors.xml`) |
| `public/` | `favicon.ico` (16/32/48), `favicon.svg`, `favicon.png` |
| `public/app-icons/` | `gnomon-<72…512>.png` (manifest "any"), `gnomon-maskable-<192,384,512>.png`, `gnomon-apple-touch-180.png` |
| `public/images/` | `gnomon-wordmark(-white).svg`, `gnomon-splash-mark.svg` (loading screen), `gnomon-lockup-light/dark.svg` (wide layout) |
| `brand/` | source SVGs (icon, layers, wordmark, lockups), `wordmark.json` (paths used by `src/components/logo/logo.svelte`), a 512 px preview |

After changing the wordmark, copy `brand/wordmark.json` into `logo.svelte` (viewBox, `d`, `hook`, stroke).

## Where the name and logo appear

- Android: launcher label (`values/strings.xml`, `capacitor.config.ts` appName), icon, launch screen.
- Browser: `index.html` title, favicons, apple-touch icon, theme colour, the loading screen (the same
  disc and mark, at Android's splash size, so the hand-over doesn't jump); `manifest.js`.
- In the app: the Track header wordmark (shown when there's one tab), the welcome slide, the wide
  layout's sidebar lockup, the AI chat header, page titles (`… → Gnomon`), Settings' version line, the
  relay's join page (`relay/core/relay.mjs`).
- Sentences where the app speaks of itself ("stays in Gnomon"). Proper names keep "Nomie": Nomie
  Server, Nomie Blockly, Nomie Insights, AfterNomie/DailyNomie, the "Nomie Blue" theme, "Nomie backup"
  (the file format), award names stored in the data, the original FAQ.

Check: `node scripts/brand-check.mjs dist` (19 checks, Light and Dark, screenshots in /tmp/bs).
