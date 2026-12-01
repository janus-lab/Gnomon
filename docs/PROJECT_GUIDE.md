# Project guide

## What this is

Nomie 6 is a life tracker. You write notes with tags (`#mood(4) #water @bob +home`), and Nomie turns them into trackers, stats, goals and dashboards. This fork, **Gnomon** (since the ready build; version 1.0.0, versionCode 25; `docs/BRANDING.md`, presenting it: `README.md`, `docs/GITHUB.md`; releases: `docs/RELEASING.md`, published as janus-lab/Gnomon), is built from `dailynomie/nomie6-oss` (the maintained fork of `open-nomie/nomie6-oss`). It adds a personal **Android app** (Capacitor 8) on top of the same Svelte code, and data-integrity fixes that also apply to the web app.

## Stack

Svelte 5.22 (most components in Svelte 4 compatibility mode; some use runes), Vite 5, Tailwind 2, TypeScript. Storage: LocalForage (IndexedDB) and localStorage. Charts: Chart.js, plus Plotly in Analytics (lazy-loaded). Maps: Leaflet. Android: Capacitor 8.6 (`@capacitor/app`, `filesystem`, `share`, `preferences`), minSdk 29, target SDK 36. Tests: Vitest. Browser checks: Playwright.

## Source map

```
src/
  main.ts            start: service worker (web) or its removal (Android), dayjs, App
  App.svelte         boot, day-change check, plugins, snapshot scheduler, lifecycle
  BootStore.ts       storage ready → PIN → trackables → core stores
  routes/            pages (routes.svelte lists them; Analytics is lazy)
  domains/           features
    ledger/          logs: LedgerStore (save/update/delete/query/import), ledger-tools, importer
    nomie-log/       NLog model, log editor, mass editor, filters
    storage/         Storage facade, engines (localforage | pouchdb | nomie-server), backup/restore
    backup/          backup reminder, local settings in backups, on-device snapshots (Android)
    capture-log/     capture box, save-then-clear, draft
    trackable/ tracker/ people/ context/ pointers/   what can be tracked
    board/ dashboard2/ goals/ stats/ stats2/ analytics/ timeline/ ...   views
    settings/ setup/ preferences/   settings, onboarding, preferences
  store/             generic stores: KVStore, ArrayStore, LSStore, interact (dialogs), device
  modules/           services: native/ (Android), pwa/, locate/, export/, import/, tokenizer/...
  components/        reusable UI
  utils/             helpers (mutex, math, text...)
android/             Capacitor Android project (committed; build output is ignored)
capacitor.config.ts  app id and origin (frozen)
scripts/             clean-native-dist, smoke-web, layout-check, profile-startup, profile-tap,
                     profile-views, track-tabs-check (see docs/TESTING.md)
docs/                these guides (ARCHITECTURE.md = file map); audit/2026-11-25/ holds the original audit
```

## Build

| Target | Command |
|---|---|
| Web dev server | `npm run dev` (port 5001) |
| Web/PWA production | `NODE_OPTIONS=--max-old-space-size=2900 npm run vbuild` (build through npm so the version is set) |
| Android | `npm run build:native && npx cap sync android && cd android && ./gradlew assembleRelease`. See `docs/ANDROID_BUILD.md`; published releases are built by `.github/workflows/release.yml` (`docs/RELEASING.md`) |

## Conventions

- Branches: `personal/main` is the one line; all previews (1–22 and later) are on it, in order, each tagged `preview-6.8.0-android.<N>` at the commit that set its version (the tag message holds the APK's SHA-256). The older branch names (`android/*`, `feature/*`, `fix/*`, `polish/*` up to `fix/sync-hardening`) are kept as history: each is an earlier point of `personal/main`, none has anything it lacks. New work branches from `personal/main`. No pushes without the owner's request.
- Commits: conventional prefix (`fix(ledger):`, `feat(android):`, `perf(startup):`, `test:`, `docs:`), a one-line summary, then *why* in the body.
- Persisted data: through `Storage`, `LedgerStore`, `createKVStore` or `createArrayStore` only. See `docs/STORAGE_ARCHITECTURE.md`.
- Android-only code: in `src/modules/native/` or behind `isNative()`. The web build must keep working.
- New user-facing text: `Lang.t('key', 'Default text')` where nearby code does it.
- Keep changes local to the task. Do not reformat unrelated files.

## Known limitations and open items

- Previews 1 and 2 were tested on the owner's OPPO X8 Ultra (Android 17); preview 3's changes need the round 3 checks (docs/TESTING.md §7).
- Location Lookup no longer delays saving (Preview 4): an entry saved without a recent position gets it a few seconds later; with no fix at all it stays without one.
- Saving keeps an IndexedDB read and write per entry (about 30 ms at 4x CPU throttle in desktop Chromium); the button badge hides it. A memory cache of books would save the read but weaken protection against other writers, so it was not done.
- Days with hundreds of entries still make the Timeline slow on very inflated data (TESTING.md §5b).
- Tailwind scans every `*.html` under the project (`tailwind.config.js`, `./**/*.html`), build output and `node_modules` included, so a local build can carry a few unused CSS rules that a clean clone doesn't (Dec 2026: `.italic`, from Gradle's `android/build/reports/problems/problems-report.html`; JavaScript identical). Release APKs are built from a clean checkout. Narrowing the globs needs a check that no class the app uses comes only from outside `src/`.
- The first start after each version runs a 5-year usage rebuild that keeps those books in memory (heap about 61 MB in the profile). It is fast now, but memory could be reduced by streaming the rebuild.
- `svelte-navigator` uses history routing; Capacitor serves `index.html` for unknown paths, so deep routes work after a reload.
- The OSM tile server needs network access, and its usage policy applies. Map and AI features need a network connection.
- The CouchDB sync engine is hidden in the app and has known gaps (STORAGE_ARCHITECTURE.md §8).
- The build prints many Svelte 5 deprecation warnings (`on:` directives) and SCSS-in-CSS warnings. They are harmless and left alone, to avoid rewriting components.
