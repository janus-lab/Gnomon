# Nomie 6: Repository Audit

Audit date: 25 November 2026. Auditor: Hyperagent (Opus 5.5). Scope: read-only audit. Nothing in either repository was changed.

**Labels used in all six documents**

| Label | Meaning |
|---|---|
| **[VERIFIED]** | Seen in the source, the Git history, a build, a test run or a probe in this audit. Paths and line numbers point to `dailynomie/nomie6-oss` at commit `5c493fbf`. |
| **[ASSUMPTION]** | Inferred, or taken from outside documentation, and not yet confirmed on a device. |
| **[PROPOSED]** | A recommendation. Nothing has been implemented. |

---

## 1. Workspace layout

| Path | What it is |
|---|---|
| `/agent/workspace/nomie/fork` | HTTPS clone of `https://github.com/dailynomie/nomie6-oss` on `master` at `5c493fbf` (2026-11-11). Clean working tree. I added one read-only Git remote, `upstream`, which points at the local upstream clone so the two histories can be compared. No files changed. |
| `/agent/workspace/nomie/upstream` | HTTPS clone of `https://github.com/open-nomie/nomie6-oss` on `master` at `10c6b155` (2025-10-22). |
| `/agent/workspace/nomie/fork-build` | A **detached** `git worktree` of the fork at the same commit. It is used only for `npm ci`, the build, the tests and probe tests. It is not on a branch and nothing in it is committed. The probe tests are in `src/__audit_probes__/`, which is untracked. |
| `/agent/workspace/nomie/cap-probe` | A scratch Capacitor 8.6.2 project that wraps the built `dist/` to check how the assets are packaged. It is separate from the repository. |

**Branch policy for implementation [PROPOSED]:** create `android/capacitor-port` from `master` (or from `dev`, which is at the same commit) in the fork. Each phase in `IMPLEMENTATION_ROADMAP.md` gets its own sub-branch, merged only after review.

## 2. Which repository is the base?

**[VERIFIED]**

| | `open-nomie` (original) | `dailynomie` (fork) |
|---|---|---|
| Commits on master | 51 (the open-source release was squashed on 2022-12-30) | 1,846 |
| Last commit | 2025-10-22 (README pointing to the fork) | 2026-11-11 |
| Merge base with the other | `f1041fa6`, 2023-03-03 | same |
| Commits the other lacks | 4: removal of the privacy/ToS notice, plus a README change | 1,799 |
| Version | 6.x | `dn6.8.0v20261110` |
| Commit activity | — | 2023: 179, 2024: 60, 2025: 47, 2026: 1,554 |

The upstream repository has no improvements worth carrying over. Its four extra commits only remove the privacy notice and point the README to the fork. **The fork is the only sensible base.** Its relevant work includes:

- The move to Svelte 5 (`5.22.0`, pinned) and `@sveltejs/vite-plugin-svelte` 4. The compiler runs in Svelte 4 compatibility mode (`svelte.config.js`: `componentApi: 4`, `runes: false`), and some files opt in to runes (for example `src/App.svelte:1`).
- Vite 5 with `vite-plugin-pwa` 1.3 and a hand-written `PWAService` (`src/modules/pwa/PWAService.ts`).
- Substantial backup and restore hardening in Oct 2026: `buildStorageArchive` reports read failures, `getStrict` stops a failed read from being treated as a missing file, archives are detected by shape, `smartMerge` and `addMissing` never drop data silently, and local settings go through an allow-list (`src/domains/storage/import-export.ts`, `smart-merge.ts`, `src/domains/backup/local-settings.ts`). This work is covered by `backup-roundtrip.spec.ts` (407 lines) and `smart-merge.spec.ts`.
- The AI assistant (Claude and OpenRouter) and many UI and feature additions: goals, combos, pivot analytics, the template builder and others.

### 2.1 Important: a large reverted PR holds relevant work

**[VERIFIED]** PR #133 (`feat/walk-quick-wins`, merge `c35af307`, 639 commits) was **reverted in full** by `070ed740` on 2026-10-23 (922 files, +31,757/−43,190). The branch is gone from the remote, but its commits are still in history. Several of them matter for the port:

| Commit | Content | Relevance |
|---|---|---|
| `9eda5cf8` | `fix(storage): a failed PouchDB write reaches the caller` (await plus rethrow in `engine.pouchdb.ts` `put`) | Same bug is still on master (`engine.pouchdb.ts:178-189`) |
| `1b2f4c20`, `5b9d970a` | Playwright smoke tests run through Vitest: a saved note appears on Timeline, and a backup round trip | A ready-made e2e base |
| `15768f55`, `03f7ede4` | Restore preview, and "replace after a snapshot" | Safer restore on Android |
| `5c920f50` | The side store works when `localStorage` is missing | WebView robustness |
| `7aa14e64`…`dd21a3f3` | A device-settings module that routes `localStorage` access through one place | Makes a native Preferences backend possible |
| `7ca9c746` | Drops the unused `plotly.js` (keeps `-dist-min`), moves to vitest 4 | Bundle and audit hygiene |
| `ff288087`, `docs/ROADMAP.md`, `docs/guardrails/*` | Roadmap item "N5 Native shell: Capacitor…", N8 (PouchDB and uuid upgrade), storage guardrails such as *"Never rename storage keys or databases: `nomie6-pouch`, the `data/` root, `trackers.json`…"* | The maintainer already planned a Capacitor shell. The guardrails match the data-safety goals here. |

**[PROPOSED]** Cherry-pick `9eda5cf8`, `5c920f50` and the e2e harness (`1b2f4c20`, `5b9d970a`) selectively. Read the reverted `docs/guardrails/storage.md` from `c35af307` as design input. Do **not** re-apply the whole PR: it also contained the iOS restyle that the maintainer chose to revert. Before cherry-picking, ask the fork maintainer why #133 was reverted.

## 3. Stack inventory

**[VERIFIED]** from `package.json`, the configuration files and the source:

| Area | What is used |
|---|---|
| UI | Svelte 5.22.0 (compatibility mode), Tailwind 2.2, PostCSS, SCSS fragments |
| Router | Vendored `svelte-navigator` 3.2.2 (`src/vendor/svelte-navigator`), history API routing, all routes **statically** imported (`src/routes/routes.svelte:4-30`) |
| Build | Vite 5 (`vite.config.mjs`), `vite-plugin-pwa` 1.3 (`generateSW`, Workbox runtime caching), `rollup-plugin-svelte-svg` |
| Primary storage | **LocalForage 1.10** (IndexedDB), engine `local` (`src/domains/storage/engines/localforage/engine.localforage.ts`) |
| Optional storage | PouchDB 8 (engine `pouchdb`, CouchDB sync), custom "Nomie Server" REST engine (`nomie-server`, **disabled** in the selector: `settings-functions.ts`, `disabled: ['firebase','s3','nomie-server']…`) |
| Small state | `localStorage` (preferences side store, many device keys) |
| Charts and maps | chart.js 4, plotly.js-dist-min 2.25 (pivot analytics), Leaflet 1.9 with OSM tiles, esri-leaflet-geocoder, ArcGIS geocoding REST |
| Other | Anthropic SDK (`dangerouslyAllowBrowser`), muuri, sortablejs, html-to-image, papaparse, Web Workers (CSV export, related view) |
| Unused | `pocketbase` ^0.16 is in `dependencies` but **not imported anywhere in `src/`** (`rg pocketbase src` returns nothing). `api-server.js` and `src/routes/api/ai/*+server.ts` are dev or SvelteKit leftovers. The production AI path calls providers directly from the browser. |
| Tests | Vitest (56 spec files, 273 tests). Jest config is still present, but `npm test` (jest) is **broken**: `ts-jest` is not installed. |
| CI | `.github/workflows/svelte5-docker-build.yml` (Docker image build) and `publish.yaml`. **No workflow on master runs the tests.** |
| Node | `.nvmrc` = 20.20.2, `Dockerfile` = node:20-alpine. **Capacitor 8 needs Node 22 or later.** |

## 4. Build and test results

All of these ran in `fork-build` at `5c493fbf` on Node 24.22.3 and npm 11.19.1, in a 2-vCPU sandbox with 4 GB of RAM.

| Step | Result |
|---|---|
| `npm ci` | **OK** in 29 s. npm 11 blocked install scripts (esbuild, leveldown, puppeteer, svelte-navigator). The build worked anyway because esbuild ships platform binaries as optional packages. Capacitor documents the same behaviour for npm 12 and suggests `npx cap doctor`. |
| `vite build`, default heap | **Killed by OOM** at the 4 GB sandbox limit. The repository's Dockerfile uses `--max-old-space-size=8192`. |
| `vite build` with `NODE_OPTIONS=--max-old-space-size=2900` | **OK** in 2 m 13 s. |
| Output | `dist/` = 11 MB. **Main chunk `index-*.js` = 7,409.80 kB (2,286 kB gzip)**, CSS 302.92 kB. PWA precache: 22 entries, 7,870.85 KiB. `plotly.min.js` alone is 4.56 MB and is statically imported by `src/domains/analytics/analytics-view.svelte:10`. |
| Build warnings | Raw SCSS interpolation leaks into the CSS output (`--space-gap: #{$gap}`, `--color-background-selected: #{rgba($primary, 0.1)}`). Those custom properties are **invalid at runtime**. There are also many Svelte 5 deprecation warnings (`on:` directives, self-closing tags) and an invalid `<tr>` inside `<table>` in `src/routes/export/csv.svelte:221`. |
| `npx vitest run` | **272 passed, 1 failed** (55 of 56 files pass). The failure is `src/domains/goals/goals.spec.ts:129` ("DONTDOIT goal… expected 11 to be greater than 11"). The test depends on the current date and was not investigated further. |
| `npm test` (jest) | **Fails to start**: `Module ts-jest in the transform option was not found`. |
| Audit probes (Vitest + jsdom, untracked) | 7 probes. See `STORAGE_AUDIT.md` §6. All confirmed the suspected behaviour. |
| Capacitor packaging probe | `npx cap add android` (Capacitor 8.6.2) on the built `dist/` **works**. The assets are copied to `android/app/src/main/assets/public`, **including `sw.js` and `workbox-*.js`**. Generated `variables.gradle`: minSdk 24, compileSdk 36, targetSdk 36. Manifest: `allowBackup="true"`, only the `INTERNET` permission, and `configChanges` already includes `density`. |
| APK assembly | **Not done.** The sandbox has no JDK or Android SDK. Gradle builds, device runs and on-device performance numbers are open items for Phase 1. |

## 5. Code-health observations that affect the port

**[VERIFIED]**
- Duplicate or stray files: `src/domains/trackable/TrackableStore 2.ts`, `.npmrc 2`, `.npmrc 3`, `.claude/* 2.*` (copies from a macOS sync), `svelte.config_temp.mjs`, and `bin/*.zip` (old release archives checked into Git).
- `src/domains/storage/storage.ts:209` sets `window['NStorage'] = Storage`. That exposes the whole storage API to any script in the page, including the console and any future injected script. Plugins run in iframes and cannot reach it directly.
- The PIN (`Prefs.usePin`) is stored in **plain text** in `localStorage` (`data/localDB/preferences`). AI keys are only encrypted when a PIN is set (`src/modules/crypto/crypto-storage.ts`), and the PIN is 4 digits. This is out of scope for data loss but relevant to Android backup (`allowBackup`).
- `checkIfBlocked()` and `promptForUpgrade()` (`LedgerStore.ts`, end of file) are subscription stubs that always return `false`.

## 6. Repository risks for the port

| Risk | Evidence | Mitigation [PROPOSED] |
|---|---|---|
| The build needs more than 4 GB of RAM | OOM above | Set `NODE_OPTIONS` in the build scripts, and split Plotly into its own chunk (`PERFORMANCE_AUDIT.md`) |
| No tests in CI | Workflows | Add a Vitest job, then the e2e job from `1b2f4c20` |
| Toolchain floor | Capacitor 8 needs Node 22+, Android Studio 2025.2.1+, AGP 8.13, Gradle 8.14.3 | Raise `.nvmrc` to 22 LTS (a documented reason for a toolchain change). The app dependencies do not change. |
| A large reverted PR means a moving target | `070ed740` | Branch from current master and coordinate with the maintainer |
