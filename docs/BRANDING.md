# Gnomon branding

**Gnomon** is this fork's name: Nomie 6 and more. A gnomon is the pointer on a sundial (said "NO-mon", an
echo of Nomie). The app ID (`com.nomie6.personal.preview`), the signing key, storage paths, backup
format and the sync protocol did **not** change with the name, so each build installs over the
previous one with all data, and syncs with devices on Preview 22/23.

Credit stays in Settings (bottom of the page): "Based on Nomie by Happy Data and DailyNomie" (MIT, `LICENSE`).

## The logo

Logo B (picked 2026-12-01), refined the same day (v2, build 25). A blue gnomon with Nomie's eye
stands on the ground in front of a soft horizon, on the navy of Nomie's elephant icon. **One sun,
one shadow:** the sun is behind, to the left, with a warm glow; the gnomon's one shadow falls
forward to the right from its foot and tapers. (v1, in build 24, also had a dark contact shadow
under the gnomon and a dark strip down its edge, so it looked as if it had two or three shadows.) The wordmark uses Nomie's own letters (n, o, m from
`public/images/nomie-words.svg`); the g is its o with a descender.

| Colour | Use |
|---|---|
| `#2a4664` → `#1a2d44` | navy sky (icon background; `#1a2d44` launch screen, `#2a4664` its icon disc) |
| `#3d638c` → `#2e5079` | the ground |
| `#0b1625` at 62 % | the one shadow |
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
| `android/app/src/main/res/mipmap-*/` | `ic_gnomon_background` (sky and ground), `ic_gnomon_foreground` (sun, shadow, gnomon), `ic_gnomon_monochrome` (themed icons, Android 13+), legacy `ic_gnomon` and `ic_gnomon_round` (5 densities) |
| `android/app/src/main/res/mipmap-anydpi-v26/` | `ic_gnomon.xml`, `ic_gnomon_round.xml` (the three layers; not written by the script) |
| `android/app/src/main/res/drawable-nodpi/splash_icon.png` | Android 12+ launch screen icon (960 px = 240 dp at xxxhdpi; theme in `values/styles.xml`, colours in `values/colors.xml`) |
| `public/` | `favicon.ico` (16/32/48; 16 and 32 use a tighter view so the gnomon still reads), `favicon.svg` (the tighter view: browser tabs draw it at 16–32 px), `favicon.png` |
| `public/app-icons/` | `gnomon-<72…512>.png` (manifest "any"), `gnomon-maskable-<192,384,512>.png`, `gnomon-apple-touch-180.png` |
| `public/images/` | `gnomon-wordmark(-white).svg`, `gnomon-splash-mark.svg` (loading screen), `gnomon-lockup-light/dark.svg` (wide layout) |
| `brand/` | source SVGs (icon, layers, wordmark, lockups), `wordmark.json` (paths used by `src/components/logo/logo.svelte`), a 512 px preview |

After changing the wordmark, copy `brand/wordmark.json` into `logo.svelte` (viewBox, `d`, `hook`, stroke).

## The launcher entry (why the icon is called ic_gnomon)

Build 24 showed Gnomon's icon in the installer but Nomie's old one on the owner's home screen
(ColorOS, Android 17): the launcher kept the icon it had cached for the app's launcher entry
(`MainActivity`) across the update. Since build 25 the launcher entry is its own component, an
`<activity-alias android:name=".GnomonLauncher">` that opens `MainActivity` (which keeps the sync
join link), and the icon resources are named `ic_gnomon*`. Launchers see a new entry and load its
icon fresh. Keep both: renaming the alias again would drop the home-screen icon once more.
`node scripts/apk-check.mjs <apk>` reads what Android will show from a built APK.

## The version people see

`android/app/version.properties` holds it (`versionName=1.0.0`, `versionCode=25`). Android shows
it in App info, and the app shows `Gnomon · Version 1.0.0 (25)` in Settings, About and What's New
(`import.meta.env.GNOMON_VERSION`, from `vite.config.mjs`). There is no `-preview` suffix.
Nomie's own release label (`dn6.8.0v…` in `package.json`) is unchanged: backups, templates, What's
New entries and the once-per-version usage rebuild use it, and Settings names it in the credit.

## Brand kit

`brand/kit/` (index: `brand/kit/README.md`): icons, one-colour mark, wordmark, horizontal and
stacked lockups, the GitHub social preview, the README banner, a scene without text, framed phone
screenshots, the palette and a brand sheet with the rules. Made by `scripts/brand-kit.mjs` from the
files above; screenshots by `scripts/brand-screens.mjs dist` (demo data only). How to present the
repository on GitHub: `docs/GITHUB.md`.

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

Checks: `node scripts/brand-check.mjs dist` (21 checks, Light and Dark, screenshots in /tmp/bs) and
`node scripts/apk-check.mjs <apk>` (15 checks on the APK).
