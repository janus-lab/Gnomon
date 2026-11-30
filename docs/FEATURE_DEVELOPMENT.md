# Adding features without breaking Nomie

For Claude and for the owner. Read `/CLAUDE.md` (rules and invariants) and `ARCHITECTURE.md` (which file does what) first. Keep solutions simple: no abstractions for features nobody asked for.

## 1. Workflow for every feature request

1. **Understand the request.** Restate what the user will see and do, in one or two sentences. Ask when a choice would change stored data or existing behaviour.
2. **Find the code.** Use `ARCHITECTURE.md` §1–§9 and `rg`. Read the files you will change, and their tests.
3. **Propose a plan** before larger changes: files to change, new files, whether stored data is touched, tests to add. Wait for the owner's go-ahead when data, storage, native permissions or existing behaviour change. A new feature is talked through with the owner first (against Nomie's original vision and the app as it is now) and written down as `docs/specs/<NAME>.md` once agreed; no code before that (example: `docs/specs/ONE_TIME_TASKS.md`).
4. **List the effects on existing functionality**, using the sensitive areas in `ARCHITECTURE.md` §10. Say which ones are touched.
5. **Branch:** `git switch -c feature/<short-name> personal/main`. `personal/main` always holds the latest delivered preview; every preview has a tag (`git tag -l 'preview-*'`), so `git switch -c fix/x preview-6.8.0-android.17` starts from an older one. After delivery: `git branch -f personal/main HEAD` (it only ever moves forward) and tag the version commit. Never push.
6. **Tests:** a regression test for every behaviour change, written to fail on the old code where possible. Tests check stored contents, not only function calls.
7. **Run the tests:** `npm test` (all), and the browser checks that apply (§4).
8. **Build and inspect:** `npm run build:native`, `scripts/smoke-web.mjs dist`, then the APK (`ANDROID_BUILD.md` §4) and its checks (package, versionCode, signer).
9. **Produce the APK:** raise `versionCode` in `android/app/version.properties` (it must always go up), build `assemblePreview`, record its SHA-256.
10. **Document:** update the docs the change affects, add the device checks to `TESTING.md`, and in the final message say what was tested automatically and what needs the phone.

Classify first:

| Kind | Examples | Care |
|---|---|---|
| UI only | a new button style, a layout change | Normal; `layout-check.mjs` for anything near the screen edges |
| Reads stored data | a new chart, a new list | Check with large histories (`profile-views.mjs --dataset inflated`) |
| Writes stored data or adds a field | a new tracker option, a new log field | §3 below; tests that read the stored books |
| Engine, origin, app id, sync, migration | — | Stop. Written plan and the owner's approval first |

## 2. Recipes

**A new tracker behaviour** (e.g. a new tracker option)
- The option is a field on `TrackerClass` (`modules/tracker/TrackerClass.ts`), saved in `trackers.json` with the tracker. Give it a default in the constructor so old trackers behave as before.
- The editor: `domains/trackable/trackable-editor/tracker/trackable-editor-tracker.svelte` (look at how `one_tap` is edited; bind switches through `components/toggle-switch`, which handles class fields).
- What a tap does: `domains/tracker/input/TrackerInputStore.ts` (`onTrackerTap`, `getTrackerInputAsString`). Saves must go through `takeAndSave` + `saveLog` and keep the pending badge (`beginPendingSave`).
- Tests: extend `tracker-tap.spec.ts` (it uses the real save path with an in-memory store).

**A UI component**
- Put reusable pieces in `src/components/<name>/<name>.svelte`, feature pieces in the feature's `src/domains/<feature>/`. Use runes (`<svelte:options runes={true} />`) for new components.
- Style with Tailwind classes; respect dark mode (`dark:`); use `var(--nomie-safe-*)` near screen edges.
- Colours: `primary-*` for accents, `gray-*` for surfaces and text, so the colour scheme applies; in plain CSS `rgb(var(--nomie-primary-500))`. No new hex accents or `blue-*` classes (CLAUDE.md I24). Check a new screen with `scripts/theme-shots.mjs`.
- Buttons: `components/button/button.svelte` (has long press). Do not add gesture libraries.
- Anything that animates repeatedly: `transform`/`opacity` only, no JS timers for animation.
- Component tests: see `toggle-switch.spec.ts` for the `vi.mock('svelte', …index-client.js)` line that mounting needs.

**A setting**
- Web-side setting: add the field with a default to `PreferencesStateType` and `InitialState` in `domains/preferences/Preferences.ts`. It is saved automatically (localStorage). Read it with `$Prefs.x` in components, `getRawPrefs().x` elsewhere. Show it in the right `domains/settings/settings-*-list.svelte`.
- A setting Android must know before the page loads (like Full screen): store it natively in SharedPreferences through a plugin method (see `WindowModePlugin`).
- Preferences are part of backups (`domains/backup/local-settings.ts`); check there whether a new field is included or excluded (secrets such as API keys must not be).

**Native Android functionality**
- A plugin class in `android/app/src/main/java/com/nomie6/personal/` (`@CapacitorPlugin(name = "Nomie…")`), registered in `MainActivity.onCreate` before `super.onCreate`.
- A typed wrapper in `src/modules/native/` that catches errors and does something sensible on the web (`isNative()`).
- New permissions: in `AndroidManifest.xml` with a comment why, only with the owner's approval.
- Never build views with the activity before `super.onCreate()` (invariant I21).
- Do not use browser APIs that talk to hardware (location, camera, sensors) on a path the user waits for without checking how the Android WebView implements them: it can differ a lot from Chrome (location: CLAUDE.md I23). Prefer a small native plugin.

**Exercise trackers** (`domains/exercise/`, ARCHITECTURE §3c)
- A new measurement (e.g. laps): add it to `ExerciseMeasure`/`MEASURES`, `cleanSet` limits, `formatMeasure`, the logger field, `metricsFor`/`personalRecords`; old entries simply do not have it. Never rename stored keys (`reps`, `weight`, `duration`, `distance`).
- Keep `exercise-model.ts`, `exercise-stats.ts`, `workout-model.ts` pure and covered by `exercise-model.spec.ts`; flows go in `exercise-flow.spec.ts` (real input + saveLog + stores, storage in memory).
- Anything that records time into another tracker must follow the Time link pattern in `workout-actions.ts` (id chosen first, look up before retry).
- A new Dash measure for exercises: add it to `widgetMetricsFor`, `valueOf`, `unitOf` and `tally` in `exercise-widgets.ts` (and a case in `exercise-widgets.spec.ts`); the widgets need no change. A new widget type: `widget-types.ts`, a component in `widget/types/`, a branch in `widget-display-type.svelte`, data in `dashboard-widget-grid.svelte` from the already-loaded logs (never a query per widget, I30).
- Anything that runs a Nomie Timer goes through `startTimer` / `stopTimer` / `resetTimer` (TrackerStore) and treats it as best effort; the feature's own timestamps are its record.
- A new tracker type in general: add it to `ITrackerType`, `tracker-types.ts`, the editor (hide options that do not apply), and branch in `getTrackerInputAsString`, not in each caller.

**A new section in the bottom navigation**
- Add it to `NAV_TABS` in `domains/layout/nav-tabs.ts` (id = route path), the tab in `tabs.svelte` inside `{#if shown.includes('id')}`, the route in `routes/routes.svelte`, the sidebar entry in `desktop-sidebar.svelte`. Visible by default (users hide it in Settings); the More page lists it while hidden. Check six tabs at 320 px (`plan-check.mjs`).

**Using a tracker from another feature** (as Plan does)
- Reference it by `tracker.id` with `tag` as a fallback (`domains/plan/plan-trackers.ts`); never copy its label, emoji or colour.
- To record it, use the same input as Track (`getTrackerInputAsString`) and `saveLog`; act on success only (`domains/plan/plan-record.ts` shows how, including timers and Insert). Note: Nomie's `ListItem` reacts to touch taps, not mouse clicks; in Playwright use `.tap()` on list items.

**Extending stored data**
- New fields or new paths only; never repurpose or rename existing ones (STORAGE_ARCHITECTURE §2, §7).
- New log fields: plain JSON values; `NLog` keeps unknown fields, so older versions keep them too.
- New collections: `createKVStore` / `createArrayStore` (or a single-file store with a write queue like `domains/plan/PlanStore.ts`), a path in `src/paths.ts`, and a backup round-trip test. Backups include every storage file automatically; make the shape merge-safe (maps keyed by id, tombstones for deletions).
- Bulk changes to many logs: book by book inside `LedgerStore.exclusive`, a `safetySnapshot('pre-…')` first on Android, per-book error reporting.
- No destructive migrations. If old data must be read differently, read both shapes; do not rewrite stored data.

## 3. Regression tests

- Where: next to the code, `*.spec.ts`. Run one file with `npx vitest run path/to/file.spec.ts`.
- Data tests: mock only the storage engine (see the `vi.mock('../../storage/storage', …)` block in `tracker-tap.spec.ts`), run the real `LedgerStore`, and assert on the stored books.
- UI behaviour that needs a real browser (gestures, layout, effect loops): a Playwright script in `scripts/` like `track-tabs-check.mjs`, run against `dist`.
- Show the test failing without the change (stash the fix, run, restore) and say so in the commit message.

## 4. Benchmarks for performance-sensitive changes

| Change touches | Run before and after |
|---|---|
| Saving entries, capture box | `scripts/profile-tap.mjs dist --kind simple|complex|location` (add `--warm 60` for long sessions). **Always also run with `--locate on --geo-delay 2500 --geo-cold`**: Location Lookup is on by default, and desktop Chromium answers location requests at once while the Android WebView takes seconds |
| Track tabs, buttons, gestures | `scripts/track-tabs-check.mjs dist` |
| Timeline, usage, Track loading | `scripts/profile-views.mjs dist --dataset clean` and `--dataset inflated` |
| Start-up, queries | `scripts/profile-startup.mjs dist`, `npm run bench` |

Keep a worktree of the previous preview as the baseline (`git worktree add ../baseline <commit>`, symlink `node_modules`, `npm run build:native`). Numbers from desktop Chromium compare builds; only Settings → Data → Save timings on the phone measures the phone. Regressions over about 10% need a reason.

## 5. Review checklist

- [ ] No invariant in CLAUDE.md broken; sensitive areas touched are named
- [ ] `npm test` green; new tests for new behaviour; no test weakened
- [ ] Build, smoke test (and layout check / tabs check where relevant) green
- [ ] Performance measured if relevant, before and after
- [ ] versionCode raised; APK package, signer and SHA-256 checked
- [ ] UI (CLAUDE.md I34): Nomie frames for popups and section headers; a pressed state for every new button (Nomie `Button`, or add the class to the shared list in `main.css`); no `disabled:`/`hover`-only affordances; colours from tokens; `Interact` dialogs, never the browser's; page loaders with `delay={PAGE_LOADER_DELAY}`; `ui-sweep.mjs` (both themes, `--insets 40,24`) passes and its screenshots look right
- [ ] Energy (CLAUDE.md I35): no bare `setInterval`/endless loop (use `secondClock` / `everyWhileVisible`); no endless CSS animation on something that can stay on screen; nothing sent off the device unless the user uses a feature that needs it; `idle-energy.mjs --scenario quiet --check` and `--scenario busy --check` pass
- [ ] Docs and TESTING.md device checks updated; tested vs untested stated plainly
