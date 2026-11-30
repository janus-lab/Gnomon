# CLAUDE.md: instructions for developing this Nomie fork

This repository is a **personal Android build of Nomie 6** (fork of `dailynomie/nomie6-oss`), installed by sideloading on the owner's phone. It is also still a working web/PWA app. The owner's priorities, in order:

1. Data integrity: never lose or corrupt a log.
2. Android stability.
3. Smooth performance.
4. Reliable local backup and recovery.
5. Maintainable code that can be extended safely.

Read `docs/ARCHITECTURE.md` (which file does what), `docs/STORAGE_ARCHITECTURE.md` before touching anything that reads or writes data, and `docs/FEATURE_DEVELOPMENT.md` (workflow and recipes) before starting a feature.

## Ground rules

- **Work on a feature branch** (`feature/<name>`, `fix/<name>`) from the branch of the last device-tested preview (now `android/performance-polish`). Keep commits small and explain *why* in the message.
- **Never push, publish or open pull requests** unless the owner explicitly asks. This is a personal project.
- **No new storage engine, no data migration, no cloud sync, no accounts**, without the owner's separate approval. SQLite is *not* approved.
- **Do not upgrade major dependencies** (Svelte, Vite, Capacitor, Tailwind) without a documented reason and the owner's approval.
- **Never weaken, skip or delete a test to make a build pass.** If a test is wrong, show why in the commit message and replace it with a stricter one.
- Do not add speculative features. Change only what the task needs.

## Invariants that must never be broken

| # | Invariant | Where it is enforced | Test |
|---|---|---|---|
| I1 | Every write to a book (save, update, delete, import, mass edit) runs inside the ledger lock and reads the latest stored book inside it | `LedgerStore.ts` (`ledgerLock`, `LedgerStore.exclusive`) | `ledger-integrity.spec.ts` §1 |
| I2 | An operation reports success only after its write succeeded | `deleteLogs`, `updateLog`, `_saveLog` | §2 |
| I3 | `saveLog` resolves `undefined` on failure and never rejects. UI that clears input after saving must use `saveThenClear` | `LedgerStore.ts`, `capture-log/capture-save.ts` | §4 |
| I4 | Rewriting a book keeps every stored row (including empty notes) and every stored field (unknown fields, `offset: 0`, coordinates 0) | `ledger-tools.getBook`, `NLog` constructor and `toJSON` | §5, §6, `backup-roundtrip.spec.ts` |
| I5 | Derived fields (`trackers`, `people`, `context`, `pointers`, `duration`, `startDate`, `endDate`, `_dirty`) are never stored | `NLog.toJSON` | §6 |
| I6 | A KV/Array store whose load failed refuses to write | `store/KVStore.ts`, `store/ArrayStore.ts` | `store-load-guard.spec.ts` |
| I7 | Storage paths, the `data/` root, the `localforage` and `nomie6-pouch` database names, and localStorage keys are never renamed | everywhere | backups depend on them |
| I8 | Backups stay in the `nomie-storage-archive` schema 1 format, detected by shape | `storage/import-export.ts` | `backup-roundtrip.spec.ts` |
| I9 | The Android app id `com.nomie6.personal`, `server.androidScheme: 'https'` and `server.hostname: 'localhost'` never change: the origin owns all IndexedDB/localStorage data | `capacitor.config.ts`, `android/app/build.gradle` | review |
| I10 | No service worker in native builds | `vite.config.mjs` (`--mode native`), `scripts/clean-native-dist.mjs`, `src/main.ts` | the build fails otherwise |
| I11 | A snapshot or backup counts only after it was read back and its SHA-256 verified. An empty Nomie is never snapshotted over snapshots with logs | `modules/native/file-store.ts`, `domains/backup/snapshots.ts` | `snapshots.spec.ts`, `native-export.spec.ts` |
| I12 | Modules imported by `storage.ts` must not statically import code that loads `LedgerStore` (circular import → blank app) | see commit `2be5096c` | `scripts/smoke-web.mjs` |
| I13 | A save that takes text from the capture box (one-tap trackers, long press) uses `takeAndSave`: the box is emptied synchronously before the write, and restored if it fails. Never "save the box, clear it later" | `capture-log/capture-save.ts`, `CaptureLogStore.take/restore` | `tracker-tap.spec.ts` |
| I14 | Views that show logs apply saves/edits/deletes so the list equals a fresh load of the loaded range (`applyLogChanges`); never merge a partial re-query into a list | `timeline/timeline-utils.ts`, `timeline-loader.svelte` | `timeline-refresh.spec.ts` |
| I15 | Safe areas: use `var(--nomie-safe-top/right/bottom/left)`, never `env(safe-area-inset-*)` directly. Anything pinned to the top or bottom of the screen must clear them | `src/style/main.css` | `scripts/layout-check.mjs` |
| I16 | Do not pass large `$state` data into legacy (Svelte 3/4) components: their `$:` statements deep-read it (every log, every getter) on each update. Shield it like `nvirtual-list.svelte` | `components/nvirtual-list` | `nvirtual-list.spec.ts` |
| I17 | The preview APK is signed with the pinned key `~/.nomie/preview-debug.keystore` (SHA-256 `F8:C4:B4…3B:70:F2`); a different key cannot update the installed preview app | `android/app/build.gradle` | the build fails without the file |
| I18 | Buttons and tracker grids must not block native scrolling: no gesture library that sets `touch-action` (Hammer.js did, and horizontal swipes on tracker buttons stopped working). Long press = `modules/svelte-actions/long-press.ts` | `components/button` | `long-press.spec.ts`, `scripts/track-tabs-check.mjs` |
| I19 | The save feedback badge (`pending-saves.ts`) only mirrors real results: ✓ after the write resolved, ! on failure. Never show success before `saveLog` resolved with a log | `domains/tracker/input/` | `tracker-tap.spec.ts`, `pending-saves.spec.ts` |
| I20 | Nothing that runs during saves or repeats may change layout every frame or leave timers running: animate `transform`/`opacity` with CSS, clear every interval on destroy | `components/toast`, `components/counter` | `toast-timers.spec.ts`, `profile-tap.mjs` idleBusyMs |
| I21 | Android launch: no `android:background` in a theme; no views built with the activity before `super.onCreate()`; the page calls `notifyAppReady()` when its first screen is drawn | `res/values/styles.xml`, `MainActivity.java`, `App.svelte` | `android-launch.spec.ts` |
| I22 | Today's values: `loadToday` results apply newest-first only; grids refresh through `refreshTodayForLedger` (one load at a time, none on remount) | `domains/usage/today/TodayStore.ts` | `today-refresh.spec.ts` |
| I23 | Saving never waits for a location fix. A position from the last 2 minutes (cache, or Android's last known via `NomieLocation`) is added at once; otherwise the entry is stored first and the position added to the stored entry when a fix arrives (in the ledger lock, only if it still has none). Never call `navigator.geolocation` or `locate()` from the save path: the Android WebView waits for a brand new fix every time (2-3 s per tap in Preview 3) | `modules/locate/locate.ts`, `domains/ledger/ledger-add-location.ts`, `LocationPlugin.java` | `save-location.spec.ts`, `locate.spec.ts`, `android-location.spec.ts`, `profile-tap.mjs --locate on --geo-delay 2500 --geo-cold` |
| I24 | UI colours come from the colour scheme tokens: Tailwind `primary-*` / `gray-*` or `rgb(var(--nomie-…))`, never a new hard-coded accent hex or `blue-*`/`indigo-*` class (status colours such as success green and error red stay fixed, as do tracker colours). Classic must stay value for value the previous palette. The scheme lives in inline variables on `<html>` and `data-color-scheme`, never in html's class list (Light/Dark replaces it) | `domains/theme/`, `tailwind.config.js`, `src/style/main.css` | `color-schemes.spec.ts` (Classic values, contrast per scheme and mode), `apply-color-scheme.spec.ts` (independence, persistence), `scripts/theme-shots.mjs` |
| I25 | The planner never creates or changes a log by itself, and marks an activity done only after `saveLog` stored the tracker's log (keep the log id). Activities reference trackers by id (tag as fallback) and never copy their name, emoji or colour. Plan times are wall-clock minutes and local date keys, never timestamps. `plan.json` changes go through `updatePlan` (one queue, write before show) | `domains/plan/` | `plan-record.spec.ts` (every tracker type, failures), `plan-store.spec.ts` (restart, concurrency, failed writes, backups), `plan-schedule.spec.ts` (recurrence, DST), `scripts/plan-check.mjs` |
| I26 | Bottom navigation sections can be hidden (`hiddenTabs`), More never; hiding a section changes only the preference, never its page or data | `domains/layout/nav-tabs.ts`, `tabs.svelte` | `nav-tabs.spec.ts`, `plan-check.mjs` |
| I27 | Exercise sets live on their log (`log.exercise`, an NLog known field) and the log is saved through the normal input + `saveLog`; never as extra counter/value logs. An Exercise tracker's `uom`/`math` always follow its config (TrackerClass). Workout elapsed time is computed from stored timestamps only. A workout's time runs on a normal Timer tracker (a routine's own, or the quick-workout setting) through Nomie's `startTimer`/`stopTimer`/`resetTimer` only; Finish saves one `#tag(seconds)` log whose id is stored before saving (look up before any retry); a log of that Timer saved elsewhere ends the workout instead (never two time logs). Timer writes are best effort, never the workout's record. Other tracker types behave as before | `domains/exercise/`, `TrackerInputStore.getTrackerInputAsString`, `nomie-log.ts` | `exercise-flow.spec.ts` (every flow, routines, live timer, stop from the board, restart, no duplicate time log, backups, normal trackers unchanged), `exercise-model.spec.ts`, `scripts/exercise-check.mjs` |
| I28 | `KVStore._write` serializes into a new object and never writes serialized copies back into the store state (that dropped every other tracker on the next write) | `store/KVStore.ts` | `store-load-guard.spec.ts` |
| I29 | Nomie timer: the tracked time is `stored || default || 0` (never undefined) and Stop adds time only for a running timer (it was NaN: the time was lost) | `tracker/TrackerStore.ts` `startStopTimer` | `timer-start-stop.spec.ts` |
| I30 | The dashboard reads each log's trackables once per load (`indexLogsByTag`), never per widget; `TrackableUsage.backfill` stays linear (key map, first value wins). Widgets for exercise measures use a stand-in trackable (`exercise-widgets.ts`), never a changed tracker | `dashboard-widget-grid.svelte`, `usage-utils.ts`, `trackable-usage.class.ts` | `dashboard-usage-perf.spec.ts` (same results as the old code), `exercise-widgets.spec.ts`, `scripts/profile-dash-goals.mjs` |
| I31 | Restore "Keep this device" (add-missing) completes `plan.json` / `exercise.json` item by item (`addMissingFile`: activities, sessions, routines, recent); an item on both sides stays the device's, whole. Other files keep the top-level rule (an existing tracker is never completed field by field). Unfinished workouts in a backup are not added | `storage/smart-merge.ts`, `import-export.ts` `writeStorageArchive` | `backup-roundtrip.spec.ts` ("Keep this device": plan and workouts) |
| I32 | Dialogs: `Interact.alert/confirm/prompt` always resolve (Android back = Cancel = `false`); a prompt's Cancel never returns the typed text. Android back (`handleBackButton`): open menu first, then the top sheet, never the `blocker`. No browser `alert/confirm/prompt` in reachable code | `alertbox/alertbox.svelte`, `store/interact.ts`, `modules/native/lifecycle.ts` | `components/alertbox/dialogs.spec.ts` |
| I33 | A running workout ends from elsewhere only on its Timer's tag **with a value** (`#tag(seconds)`) on a log ending after its start (renamed tag included); its Timer is then reset. While a Timer runs a workout its input offers no Insert. Every entry path keeps `log.exercise` (tap, Streak/Calendar, Plan); long press on an Exercise tracker opens its logger; long press on a Timer saves its whole time and resets it | `exercise/ExerciseStore.ts` `timerLogSaved`, `tracker/input/input-modal.svelte`, `steak/StreakStore.ts`, `modules/tracker/tracker-utils.ts` | `exercise-flow.spec.ts` (routines), `modules/tracker/tracker-long-press.spec.ts` |
| I34 | Touch UI: no tap highlight (`html`, inherited); focus rings only `focus-visible:`; `:hover` only inside `@media (hover: hover)` (`postcss.config.js` does it, never undo); every tappable thing has a pressed state (Nomie `Button`, or the shared list in `main.css`); `disabled:` does not exist here (plain CSS). Popups use Nomie's frames: tracker input = `ToolbarGrid` header (title, ⋮) + `tracker-input-footer` (Close, centred `.action-button`); editors = `ToolbarGrid` header Cancel · title · Save, no footer. Sheets are placed by `backdrop2` (never add safe-area padding inside one). Section headers: `ToolbarGrid` like Goals. Page loads: `<Spinner delay={PAGE_LOADER_DELAY}>` | `style/main.css`, `postcss.config.js`, `components/backdrop/backdrop2.svelte`, `components/spinner/spinner.svelte` | `scripts/ui-sweep.mjs` (exit 1 on native dialogs, errors, overflow, sheets in the inset, covered pill), `track-tabs-check.mjs` |

| I35 | Screen off / background / idle (energy): no timer runs while the page is hidden. Clocks use `secondClock`, periodic checks `everyWhileVisible` (`modules/clock/clock.ts`); never a bare `setInterval` in a component or store. Times always come from timestamps, so skipped ticks change nothing recorded. No endless CSS animation on anything that can stay on screen (use `.attention-pulse`, finite iterations; loaders and save badges are temporary). Nothing leaves the device unless the user uses a feature that needs it (map, AI, an installed plugin, a template URL); built-in plugins load in the background only with saved work (`plugin-autoload.ts`). Coming back to the app does only cheap work (Android's last-known position before a new fix; one snapshot check). Never rewrite `<html>`'s classes or other global state when nothing changed | `modules/clock/clock.ts`, `components/counter/counter.svelte`, `exercise/workout-pill.svelte`, `pointers/pointer-loader.svelte`, `plugins/plugin-autoload.ts`, `modules/locate/locate.ts` `warmLocation`, `style/main.css` `.attention-pulse` | `modules/clock/clock.spec.ts`, `pointers/pointer-loader.spec.ts`, `plugins/plugin-autoload.spec.ts`, `backup/snapshot-scheduler.spec.ts`, `scripts/idle-energy.mjs --check` (exit 1 on any wakeup while hidden, an endless animation or a request off the device) |
| I36 | Deleting a routine records `exercise.json` `deletedRoutines[id] = time`; a routine listed there is dropped when the file is read unless saved after it. "Use backup version" (`mergeFile`) takes a routine on both sides whole from the side saved last (`updated`), never merges its exercise list | `exercise/workout-model.ts`, `storage/smart-merge.ts` (`mergeFile`, `addMissingFile`) | `backup-roundtrip.spec.ts` (deleted routines) |

| I37 | One-time tasks (`plan.json` `tasks`): Plan holds intentions, the timeline facts. A task is never logged ahead; Done / Didn't do write an ordinary note through `saveLog` and only then mark the task (`result.logId`); a task counts as finished only while that note exists (`onLogIdsDeleted` reopens it). A "didn't do" note contains nothing that counts (`#`, `@`, `+` become plain words; `^` stays). A forgotten task is never marked missed by itself. Delete leaves a tombstone and writes no note. Task code never changes `activities`; restore takes a task whole from the side changed last. No reminders or notifications; tasks never show on Track. A task change makes a **new `tasks` object** and clones only the task it changes; never modify `plan.tasks` or a task in place (the by-day index is cached per `tasks` object and would go stale). Every reopen goes through `updatePlan`'s queue (an Undo during the done write must win); an edited note moves its task's `result.at` (`onLogUpdate`) | `plan/plan-tasks.ts`, `plan-task-record.ts`, `plan-task-store.ts`, `plan-task-actions.ts`, `storage/smart-merge.ts` | `plan-tasks.spec.ts`, `plan-task-flow.spec.ts`, `backup-roundtrip.spec.ts` (tasks), `scripts/task-check.mjs` |
| I38 | A new day while the app is open (2-minute check, return to the app) refreshes only what depends on the date: `bootCoreComponents` (today's values, boards, goals…), `checkGoals`, and the screens remount (`{#key todayKey}` around `RouterView`). It never re-runs the start-up (`boot`/`bootNomie`): that waited for storage's one-time "ready" and left a blank page with a spinner. `Storage.onReady` must run a caller that comes after ready at once; `bootNomie` rejects on failure, never hangs | `App.svelte` `checkIfNewDay`, `BootStore.ts`, `storage/engines/localforage/engine.localforage.ts` | `BootStore.spec.ts`, `engine.localforage.spec.ts`, `scripts/new-day-check.mjs` |
| I39 | Templates only add. Installing writes trackers/tabs/dashboards/goals through the importer's add-missing mode, then routines through `updateExercise` (never `exercise.json` whole), only after the first step succeeded; a routine keeps its template id (installing twice adds nothing) and resolves its trackers by id, then tag (the phone's tracker wins). A Timer's running state (`started`, `timeTracked`) and an exercise's `since` never go into or come out of a template. "Installed" only when every step saved. Built-in templates are generated by `scripts/build-templates.mjs` (shared tags: one definition and id); never hand-edit `public/templates/*-template.json` of the new ten | `templates/template-routines.ts`, `templates-svelte-helpers.ts` (`installTemplate`), `storage-export.helper.ts` (`TemplateToImport`), `scripts/build-templates.mjs` | `template-routines.spec.ts`, `scripts/template-check.mjs`, `build-templates.mjs --check` |

## Where things are

| Area | Files |
|---|---|
| Boot | `src/main.ts`, `src/App.svelte`, `src/BootStore.ts` |
| Storage facade (persistence boundary) | `src/domains/storage/storage.ts`, engines in `src/domains/storage/engines/` (LocalForage is the one in use) |
| Logs (the ledger) | `src/domains/ledger/LedgerStore.ts` (save/update/delete/query), `ledger-tools.ts`, `ledger-importer.ts`, `ledger-books-to-get.ts` |
| Log model | `src/domains/nomie-log/nomie-log.ts` (`NLog`) |
| Trackers, people, context, pointers | `src/domains/trackable/TrackableStore.ts`, `src/domains/tracker/TrackerStore.ts`, `src/store/KVStore.ts`, `src/store/ArrayStore.ts` |
| Capture box | `src/domains/capture-log/` (`capture-log.svelte`, `CaptureLogStore.ts`, `capture-save.ts`, `capture-draft.ts`) |
| Backup, restore, import | `src/domains/storage/import-export.ts`, `smart-merge.ts` (`addMissingFile` for plan/exercise), `src/domains/backup/` |
| Dialogs, popups, back button | `src/store/interact.ts`, `src/components/alertbox/`, `src/components/backdrop/` (`backdrop2.svelte` places every sheet), `src/components/pop-menu/`, `src/components/menu/`, `src/modules/native/lifecycle.ts` (`handleBackButton`) |
| Touch styling | `src/style/main.css` (tap highlight, shared pressed/disabled states), `postcss.config.js` (hover only where hover exists), `src/components/spinner/` (`PAGE_LOADER_DELAY`) |
| Android only | `src/modules/native/` (files, share, lifecycle, service-worker removal), `src/domains/backup/snapshot*.ts`, `android/`, `capacitor.config.ts` |
| Preferences | `src/domains/preferences/Preferences.ts` (localStorage `data/localDB/preferences`) |
| Routes | `src/routes/routes.svelte` (Analytics is lazy-loaded) |
| Tracker taps and save feedback | `src/domains/tracker/input/TrackerInputStore.ts`, `pending-saves.ts`, `src/modules/perf/save-timings.ts` |
| Colour schemes | `src/domains/theme/` (`color-schemes.ts` definitions and palette generator, `color-math.ts`, `apply-color-scheme.ts`, `color-scheme-picker.svelte`), tokens in `src/style/main.css`, `tailwind.config.js`; Wallpaper colours `WindowModePlugin.systemColors` |
| Plan (day planner) | `src/domains/plan/` (`plan-schedule.ts` model, `plan-dates.ts`, `plan-layout.ts`, `PlanStore.ts` (`plan.json`), `plan-record.ts`, `plan-actions.ts`, components), route `src/routes/Plan.svelte` |
| One-time tasks | `src/domains/plan/plan-tasks.ts` (model, Delay, strip), `plan-task-record.ts` (notes), `plan-task-store.ts` (dot, idle load, note deleted → reopen), `plan-task-actions.ts` (menu, editor, Delay, Track's Add New Task), `task-card.svelte`, `task-editor.svelte`, `task-note-sheet.svelte`, `task-delay-row.svelte`; pointer editor `trackable/trackable-editor/pointer/trackable-editor-pointer.svelte`; spec `docs/specs/ONE_TIME_TASKS.md` |
| Bottom navigation | `src/domains/layout/tabs.svelte`, `nav-tabs.ts`, `nav-tabs-setting.svelte`, `desktop-sidebar.svelte` |
| Exercise trackers, workouts | `src/domains/exercise/` (`exercise-model.ts` config/sets/text, `exercise-stats.ts`, `workout-model.ts` (sessions, routines), `ExerciseStore.ts` (`exercise.json`, ledger hook), `workout-actions.ts` (live Timer, routines), `routine-editor.svelte`, `exercise-widgets.ts` (Dash measures, Workouts widget), `exercise-input.ts` + `exercise-logger.svelte`, `exercise-config-editor.svelte`, `exercise-log-detail.svelte`, `exercise-stats-view.svelte`, `workout-page.svelte`, `workout-pill.svelte`), route `src/routes/Workout.svelte` |
| Timers, background, energy | `src/modules/clock/clock.ts` (`secondClock`, `everyWhileVisible`), `src/modules/native/lifecycle.ts` (pause/resume), `src/domains/backup/snapshot-scheduler.ts`, `src/domains/plugins/plugin-autoload.ts`, `scripts/idle-energy.mjs` |
| Location Lookup | `src/modules/locate/locate.ts` (quick / refresh / warm), `src/domains/ledger/ledger-add-location.ts`, `LedgerStore.addLocation`, `android/.../LocationPlugin.java` (`NomieLocation`) |
| Track tabs and gestures | `src/domains/board/Uniboard.svelte`, `board-trackables.ts`, `UniboardStore.ts`, `src/components/board-swiper/`, `src/components/board-tabs/`, `src/modules/svelte-actions/long-press.ts` |
| Android launch screen, icons | `android/app/src/main/res/values/styles.xml`, `colors.xml`, `drawable-nodpi/splash_icon.png`, `mipmap-*`, `MainActivity.java` |

## Commands

```bash
npm test                 # all unit and regression tests (Vitest), must pass
npm run bench            # ledger query benchmark
npm run build:native     # web bundle for Android (no service worker)
npx cap sync android     # copy it into android/
cd android && ./gradlew assemblePreview   # test APK (installs next to the real app)
cd android && ./gradlew assembleRelease   # the real app, needs the owner's key (docs/ANDROID_BUILD.md)
PLAYWRIGHT_BROWSERS_PATH=… node scripts/smoke-web.mjs dist        # bundle smoke test
PLAYWRIGHT_BROWSERS_PATH=… node scripts/profile-startup.mjs dist  # start-up, memory and save timing
PLAYWRIGHT_BROWSERS_PATH=… node scripts/layout-check.mjs dist     # nothing under an emulated status bar
PLAYWRIGHT_BROWSERS_PATH=… node scripts/profile-tap.mjs dist --kind simple|complex|location [--warm 60] [--locate on --geo-delay 2500 --geo-cold]  # save steps, feedback, rapid taps; --geo-* = Android WebView-like location
PLAYWRIGHT_BROWSERS_PATH=… node scripts/plan-check.mjs dist --out /tmp/plan  # Plan screens + flows checked in storage
PLAYWRIGHT_BROWSERS_PATH=… node scripts/exercise-check.mjs dist --out /tmp/ex  # Exercise logger, stopwatch, workouts, routines, live Timer, Stats, editor, Dash widgets
PLAYWRIGHT_BROWSERS_PATH=… node scripts/profile-dash-goals.mjs dist --runs 3 --throttle 4  # Dash (12 widgets) and Goals opening, 8,760 logs
PLAYWRIGHT_BROWSERS_PATH=… node scripts/theme-shots.mjs dist --out /tmp/shots  # every colour scheme x Light/Dark, contact sheets
PLAYWRIGHT_BROWSERS_PATH=… node scripts/track-tabs-check.mjs dist # Track tabs: switching time, swipes, the title following a swipe, 16 checks
PLAYWRIGHT_BROWSERS_PATH=… node scripts/ui-sweep.mjs dist --theme light|dark --insets 40,24 --out /tmp/ui  # every section and popup: contrast, overflow, native dialogs, sheets vs gesture bar, workout pill; screenshots
PLAYWRIGHT_BROWSERS_PATH=… node scripts/profile-views.mjs dist --dataset clean|inflated  # Timeline/Track opening
PLAYWRIGHT_BROWSERS_PATH=… node scripts/idle-energy.mjs dist --scenario quiet|busy --check  # wakeups, endless animations, network: on screen idle, hidden, coming back
node scripts/build-templates.mjs [--check]  # makes public/templates/*-template.json (the ten built-ins); --check: files match the source
PLAYWRIGHT_BROWSERS_PATH=… node scripts/template-check.mjs dist  # templates: install all ten from Available, totals from their buttons, routines, Save as template
PLAYWRIGHT_BROWSERS_PATH=… node scripts/new-day-check.mjs dist  # the day changes while open: screen off over midnight, and on screen into a new month
PLAYWRIGHT_BROWSERS_PATH=… node scripts/task-check.mjs dist --out /tmp/tasks  # one-time tasks: add (Track, Plan), Done/Undo/Reopen, Delay, Didn't do, overdue + dot, tracker task, pointers; checked in storage
PLAYWRIGHT_BROWSERS_PATH=… node scripts/profile-plan.mjs dist --tasks 20 --throttle 4  # Plan opening and day switching with activities and tasks
```

The Vite build needs about 3 GB of heap (`build:native` sets it). Run builds one at a time on small machines.

## Before you say a change is done

1. `npm test` passes, with no test removed or weakened.
2. For data changes: a regression test that fails on the old code and passes on the new code.
3. `npm run build:native` succeeds, `scripts/smoke-web.mjs dist` reports no page errors, and for layout changes `scripts/layout-check.mjs dist` has no findings.
4. For performance claims: before and after numbers from the matching script (FEATURE_DEVELOPMENT.md §4), against a build of the previous preview.
4b. For anything with a timer, an animation, a lifecycle hook or the network: `scripts/idle-energy.mjs dist --scenario quiet --check` and `--scenario busy --check` pass (I35).
5. Say exactly what was and was not tested. Never claim device validation that did not happen.
