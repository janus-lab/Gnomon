# Architecture map

How the app is put together and which files control what. Read this before changing code you have not touched before. Data rules are in `STORAGE_ARCHITECTURE.md`, the change workflow in `FEATURE_DEVELOPMENT.md`, the hard rules in `/CLAUDE.md`.

## 1. Start-up

| Step | File | What happens |
|---|---|---|
| 1. Android launch screen | `android/.../MainActivity.java`, `res/values/styles.xml` | `installSplashScreen()` shows the Nomie elephant on Nomie blue. Clears the WebView HTTP cache once per install (application context). Applies the Full screen mode. Capacitor's `BridgeActivity` creates the WebView and loads `https://localhost/index.html` from the APK. |
| 2. HTML | `index.html` | Web loading screen (`.delete-on-app`), theme meta. |
| 3. Bundle entry | `src/main.ts` | Service worker (web) or its removal (Android), dayjs plugins, mounts `App.svelte`. |
| 4. App shell | `src/App.svelte` | Storage init, PIN, boot (`BootStore.ts`, once), day-change check (a new day refreshes the date-dependent stores and remounts the screens via `{#key todayKey}`; never boots again, CLAUDE.md I38), plugins, snapshot scheduler, Android lifecycle. `hideSplashScreen()` removes the web loading screen; on Android it then calls `notifyAppReady()` so the native launch screen goes (at most 6 s). |
| 5. Boot | `src/BootStore.ts` | Trackables, boards, people, context, today's usage (`loadToday`), a usage rebuild once per app version. |
| 6. Routes | `src/routes/routes.svelte` | `/track` (default), `/timeline`, `/dashboard`, `/goals`, `/history`, `/settings`, `/analytics` (lazy), `/setup`… Pages live in `src/routes/`. |

## 2. Main screens and their components

| Screen | Entry | Main pieces |
|---|---|---|
| Track | `routes/track.svelte` | `track-header.svelte` (tab strip `components/board-tabs`), `domains/board/Uniboard.svelte` (tabs pager), `UniboardTrackableGrid.svelte` (buttons), `components/shortcut-button` (one tracker button), capture box `domains/capture-log/capture-log.svelte` |
| Timeline | `routes/Timeline.svelte` | `domains/timeline/timeline-loader.svelte` (loading, patching after edits), `timeline-view.svelte`, `components/nvirtual-list` |
| Dashboard, Goals, History, Stats | `routes/dashboard.svelte`, `Goals.svelte`, `history.svelte` | `domains/dashboard2`, `domains/goals`, `domains/stats2`, `domains/calendar-view` |
| Plan ("My Day") | `routes/Plan.svelte` | `domains/plan/` (see §3b): `plan-page.svelte`, `plan-day-strip.svelte`, `plan-timeline.svelte`, `plan-card.svelte`, `plan-editor.svelte` |
| Workout | `routes/Workout.svelte` (bottom bar, or More → Workout when hidden) | `domains/exercise/workout-page.svelte`; `workout-pill.svelte` (timer above the tabs while a workout runs, in `App.svelte`) |
| Bottom navigation | `domains/layout/tabs.svelte` (phones), `desktop-sidebar.svelte` (≥ 900 px) | `domains/layout/nav-tabs.ts` (sections, preference `hiddenTabs`), `nav-tabs-setting.svelte` (Settings → Features), hidden sections listed at the top of More (`settings-page.svelte`) |
| Settings | `routes/settings.svelte` | `domains/settings/settings-*-list.svelte` (one list per section) |
| Modals, dialogs, toasts | `components/backdrop`, `components/modal`, `store/interact.ts`, `components/toast` | `Interact.alert/confirm/error`, `showToast` |

## 3. Trackers and logs

- **Trackables** (`domains/trackable/Trackable.class.ts`, `TrackableStore.ts`): everything that can appear on a button: trackers (`#tag`), people (`@name`), context (`+word`), pointers. `TrackableStore.trackables` is a map keyed by tag.
- **Tracker** (`modules/tracker/TrackerClass.ts`, stored in `trackers.json` via `domains/tracker/TrackerStore.ts`): type (`tick`, `value`, `range`, `timer`, `note`, `picker`…), math (sum/mean), default value, `one_tap` (Save on tap), `include` (Also Include: what every entry adds, worked out by `modules/tracker/include-expand.ts` when saving: formulas with `{value}`, `{#tag.last}`, `{#tag.today}` to 1 decimal, included trackers' own includes chained up to 4 deep, sum trackers merged; spec `docs/specs/ALSO_INCLUDE.md`), `portions` (quick amounts in the value input).
- **Tap → note** (`domains/tracker/input/TrackerInputStore.ts`): `onTrackerTap` builds the note text (`#tag(value)` plus includes); tick trackers need no modal, others open `input-modal.svelte`. Save on tap, or Save in the modal, goes to `takeAndSave` (see §4); otherwise the text is added to the capture box.
- **Log** (`domains/nomie-log/nomie-log.ts`, `NLog`): `{ _id, note, start, end, lat, lng, location, score, … }`. Everything (trackers, values, people, context) is parsed from `note` by `modules/tokenizer`. Unknown fields are kept.
- **Books**: logs are stored in books of about 10 days (`data/books/YYYY-MM-D`, `getBookIdFromDate`). Never change that mapping.
- **Usage** (`domains/usage/`): values per tag for a range (`logsToTrackableUsage`), today's values on the buttons (`today/TodayStore.ts`), last used (`UsageStore.ts`).

## 3b. Plan (day planner)

Plans the day with **existing trackers**; it never creates a second kind of tracker and never writes a log by itself.

- **Data**: one file, `plan.json` (`NPaths.storage.plan()`), separate from logs and `trackers.json`. `{ schema: 1, activities: { [id]: activity } }`; an activity = `{ id, trackerId, trackerTag, start, duration, days, from, created, updated, deleted?, exceptions?, done? }` (`plan-schedule.ts`).
  - `trackerId` is the tracker's stable id; `trackerTag` the fallback (`plan-trackers.ts`). Name, emoji, colour are always read from the tracker, so a rename shows at once; a deleted tracker shows the card as "unavailable".
  - Times are **wall-clock minutes after local midnight**; days are a weekday bit mask (bit = `Date.getDay()`); dates are local `YYYY-MM-DD` keys stepped with `new Date(y, m, d + n)` (`plan-dates.ts`). A 07:00 activity stays at 07:00 on DST days and after a time-zone change. An activity may pass midnight: it is shown on its start day, ending "+1".
  - One activity per recurring definition. One day only: `exceptions[date]` (`{ start, duration }` or `{ skip: true }`). Adding the same tracker at the same time and duration adds the days to the existing activity instead of copying it.
  - Done: `done[date] = { at, logId }`, written only after `saveLog` stored the log.
  - Removing a schedule leaves a tombstone (`deleted`), so merging an older backup cannot bring it back. Unknown fields and entries are kept.
- **Store** (`PlanStore.ts`): loaded once when Plan opens (switching days only filters memory). Every change goes through one queue and is shown only after its write succeeded; a failed write changes nothing. A file that cannot be read, or is not a plan, blocks writes. Backups and snapshots include it automatically (they contain every storage file); older backups without it leave the plan alone.
- **Recording** (`plan-record.ts`): the same input as a tap on Track (`getTrackerInputAsString`), then the normal `saveLog`: tick saves at once; value, range, note, picker, habit open their input; timer opens its timer (Start keeps it running, the card shows it; Stop + Save records). Insert behaves as on Track (adds to the note box, not recorded). Recording is offered on today's plan only.
- **Layout** (`plan-layout.ts`, pure): the day is cut at every start and end; busy pieces grow with time but long ones are compressed; free pieces are compact rows with their length; overlapping activities get lanes side by side at their own times. One increasing time→y function places cards, labels and the current-time line (which ignores touches; refreshed every 30 s while visible).
- **Actions** (`plan-actions.ts`): editor (create, change the schedule, change one day), "only this day / the schedule" choices, removal, record. Drag-and-drop is deliberately not used: the time scale is compressed, so a drag distance has no fixed meaning, and long-press drags compete with vertical scrolling in the WebView.
- **Extending**: new activity fields are plain JSON (kept by older versions); new per-day state goes in a `{ [date]: … }` map like `done`; keep reducers pure (`plan-schedule.ts`) and covered by `plan-schedule.spec.ts`.

- **Day strip** (`plan-day-strip.svelte`): the week of the selected day (week start from Settings). The arrows go to the adjacent day across the week boundary (`stepWeek`): → the next week's first day, ← the previous week's last day, so Sunday → is Monday.
- **Day swipe** (`plan-day-swipe.ts`, action on `.plan-body`, listening on the Layout's `.layout-frame` so the empty screen under a short day counts): the day follows a sideways finger; letting go past 25% of the width or a flick (> 0.45 px/ms, at least 30 px) moves one day (`addDays`), finger left = next day. `touch-action: pan-y` on the frame and the content leaves vertical scrolling to the browser (a scroll cancels the pointer). `#nomie-main` on Plan has `overflow-x: clip`: `hidden` would make it a scroll container and the frame's touch-action would stop there. The click that ends a swipe is swallowed (any next press clears that). Touch and pen only. No timers except a 400 ms backstop while a slide runs. Check: `scripts/plan-swipe-check.mjs`.

### One-time tasks (round 11; spec `docs/specs/ONE_TIME_TASKS.md`)

Repeating things are activities (trackers); one-time things are **tasks**. Plan holds intentions, the timeline holds facts: a task is never logged ahead; its outcome is an ordinary note written when the user decides (CLAUDE.md I37).

- **Data**: `plan.json` `tasks: { [id]: { id, text? | trackerId?+trackerTag?, on, start?, duration?, delays?, emoji?, color?, result?: { kind: 'done'|'missed', at, logId }, created, updated, deleted? } }` (`plan-tasks.ts`, pure). Reducers copy the file shallowly and clone only the changed task; lookups (by day, open/overdue, by note id) use an index cached per `tasks` object (`taskIndex`), so years of finished tasks cost a render almost nothing. Every task has a day; no `start` = Anytime. `activities` are untouched by task code (and older builds keep `tasks`: their reducers clone the whole file).
- **Derived, never stored**: open = no `result`; overdue = open and `on` < today; Plan tab dot = any overdue (`plan-task-store.ts` `OverdueTaskCount` from `PlanStore` + `PlanToday`, which the existing new-day check and return-to-app refresh; no timer).
- **Showing** (`plan-page.svelte`): an Anytime row above the timeline (today: earlier open tasks first, red, "from Thu", Today and ✗ on the card), timed tasks on the timeline as `taskOccurrence` items (key `task:<id>`) drawn by `task-card.svelte`. Tasks never appear on Track.
- **Look**: a text task has its own `emoji`/`color`, picked like a tracker's (the editor's square → `openTrackableVisuals(…, { image: false })`, Nomie's emoji/colour picker; no Image: it would be copied into plan.json). A new task starts with `randomEmoji()`/`randomColor()` as a new tracker does; from a pointer, the pointer's. Without one: the first `#tracker` in the text (Nomie's tokenizer), else initials on primary-700. A tracker task always shows its tracker.
- **Finishing** (`plan-task-record.ts`): Done = the task text saved as a note through `saveLog` (Nomie's own "Saved · Undo" toast, instant save, location); a tracker task uses the tracker's own input (`plan-record.ts` with a `mark` step). Didn't do = `missedNote`: `✗ Didn't do: …` with `#`, `@`, `+` turned into plain words (`stripCounting`, nothing counts) and `^pointers` kept. The task is marked only after the note is stored; one at a time per task.
- **A task follows its note**: `startPlanTasks()` (App) listens to `LedgerStore` `onLogIdsDeleted`; a deleted note (Undo, Timeline, Reopen) reopens its task (`reopenByLogIds`), always through the plan queue, so an Undo during the done write still wins. `onLogUpdate`: an edited note keeps its task finished at the note's new time (`retimeByLog`), so Reopen finds the note where it is. "Done, with a note…" reopens its sheet with the typed text when the save fails. It also reads `plan.json` once when the app is idle (never before the first screen).
- **Actions** (`plan-task-actions.ts`): editor (`task-editor.svelte`: Nomie syntax with the note box's suggestions via `capture-textarea` `askValues={false}`, or a tracker; Today/Tomorrow/date; Anytime or a time; Delete), menu (Done, Done with a note (`task-note-sheet.svelte`), the Delay row `task-delay-row.svelte` = a pop-menu row component, Didn't do, Edit; finished: Reopen), Delay (`delayTarget`: 1 hour from now rounded to 5 min, 1 day = tomorrow counted from today; counted in `delays`), Today on an overdue task (a delay to today, Anytime). Plan's + and free time ask Task or Activity (`askWhatToPlan`). Track's add menu: Add New Task (`boardActions.ts` `getAddTaskButton`).
- **Pointers**: the pointer editor's reminder is replaced by "Plan a task with ^tag…"; a pointer that still has a reminder keeps it and offers Move to Plan (task first, then the reminder off via `PointerStore.upsert(new PointerClass(…))`; never a plain object, which the store writes as null).
- **Restore**: "Keep this device" adds missing tasks; "Use backup version" takes a task on both sides whole from the side changed last (`smart-merge.ts` `WHOLE_ITEMS`).

## 3c. Exercise trackers and workouts

A tracker type, `exercise`, on top of the normal tracker and log model (`domains/exercise/`).

- **Tracker**: `tracker.exercise` (in `trackers.json`) = `{ measures: ['reps' | 'weight' | 'distance' | 'duration'], sets, weightUnit kg/lb, distanceUnit km/mi, defaults, since }` (`exercise-model.ts`, `normalizeExerciseConfig`; `TrackerClass` keeps it). Edited in the tracker editor (`exercise-config-editor.svelte`: presets Weights / Bodyweight / Timed / Distance, measurement chips, "In sets", units, defaults). The tracker's `uom` follows the main measurement (reps, km/mi, timer, kg/lb), `math` is sum.
- **Entry = one normal log.** Note: `#tag(value) summary` (`#curls(51) 3 × 17 reps, 10 kg`; value = total reps, else distance, else seconds, else top weight), plus the tracker's own "also include" text. Sets: `log.exercise` (an `NLog` known field, so `prepareLogForSave` keeps it). Units stored per entry; analytics convert. Timeline, search, Today values and the normal charts work from the note; `exercise-log-detail.svelte` shows the sets under the note ("Change sets" → `updateEntrySets`, same id and time, the generated part of the note replaced).
- **Input**: `getTrackerInputAsString` (the input every tap uses: Track, search, Plan) opens `openExerciseLogger` for this type instead of `input-modal`; `onTrackerTap` and Plan put `exercise` on the log they save. The logger (`exercise-logger.svelte`) starts from the previous session (`exercise.json` `recent[trackerId]` → one log read), else the defaults; "Start from my defaults" / "Same as last time". Places that only insert text (the note box's autocomplete, combos) get the summary text only.
- **Workouts** (`workout-model.ts` pure, `workout-actions.ts`, `ExerciseStore.ts`): a session stores `startedAt`, `pausedAt`, `pausedMs`, `endedAt`/`discardedAt`, `entries` (log ids) and `time`. Elapsed time is always computed from these timestamps (the screen only redraws every second while visible), so it survives backgrounding, the app being killed and restarts. The active workout is derived (started, not ended), never a stored pointer, so a restore cannot revive one. An exercise saved while a workout runs joins it when its switch is on (default); entries are added through LedgerStore's `onLogSaved` hook.
- **Routines** (`exercise.json` `routines`, `routine-editor.svelte`): a routine ("Upper body") is a normal **Timer tracker** (its name, icon, colour and where its time goes; created with `saveTrackable` when the routine is made, or an existing Timer) plus an ordered list of Exercise trackers, all referenced by `{ trackerId, tag }` and resolved like Plan (`plan-trackers.resolveTracker`). A session stores `routineId` and the `timer` it runs on from the start.
- **The workout's Timer runs live** (`workout-actions.ts`), with Nomie's own `startTimer` / `stopTimer` / `resetTimer`, as if Start had been tapped on it: its button on the board counts (Counter). Start starts it (one already running is kept and the workout starts at its start), Pause/Resume stop/start it, Finish saves one normal log `#tag(seconds)` (the tracker's `toNoteString`, start/end = workout, `saveLog`) then resets it, Discard resets it. The log id is chosen and stored with the session first (`time.state` pending → saved/failed): retries and the check after a restart look the log up by id. **Stopping and saving the Timer from its button** ends the workout with that log (`ExerciseStore.timerLogSaved`, from the ledger hook), so there are never two time logs. Timer writes are best effort: the workout's record is its own timestamps. A quick workout (no routine) uses the Time tracker chosen on the Workout screen (`settings.timeTrackerId`); nothing is recorded without one or when it was deleted.
- **Logger stopwatch**: ▶/■ next to time fields (per set, or the whole activity), computed from its start; the value goes into the field.
- **Dash widgets** (`exercise-widgets.ts`): Display Value, Bar/Line Chart and Min / Max can show another measure of an Exercise tracker (`widget.data.exerciseMetric`: top weight, sets, volume, reps, best-set reps, distance, time, pace) as a normal `TrackableUsage` built from the sets, with a stand-in tracker for unit and tally (`max` for heaviest, `mean` for pace); the widgets themselves are unchanged. **Workouts** widget (`type: 'workouts'`, optional `data.routineId`): count, total, average, bar chart of durations.
- **Analytics** (`exercise-stats.ts` pure, `exercise-stats-view.svelte` in the tracker's Stats screen): sessions, sets, reps, volume (weight × reps per set, only when both are measured), top weight, distance, time, days per week, progression per session (top weight, volume, reps, best set reps, distance, time, pace), all-time records (heaviest set, most volume, most reps, longest, fastest pace; read since the tracker became an Exercise tracker).
- **Load order**: `ExerciseStore` imports `LedgerStore` lazily (dynamic import); `App.svelte` imports the workout pill last. Importing LedgerStore before the storage modules start breaks boot (TDZ error).

### Dashboard loading (round 8)

`dashboard-widget-grid.svelte` queries the dashboard's whole time range once, indexes the logs by tag once (`indexLogsByTag`, the same logs as `logFilter({ trackables })`), then builds each widget's usage from its tag's logs only. It used to parse every log again for every widget (5–10 s for 12 widgets over two years at 4× CPU slowdown; now under 1 s). `TrackableUsage.backfill` uses a key map (was days × values date formats). Goals compute once on open (no 1 s debounce, no second pass from their own score update).

## 3d. Templates (round 14; spec `docs/specs/TEMPLATES.md`)

- **Where:** More → Templates (`domains/templates/`). **Available** = the built-ins (`templateRefs` in `templates-utils.ts`, files in `public/templates/`, grouped Body / Mind / Life), read-only, with **Copy to Build**. **Build** = your own (`templates.json`, `TemplateStore`), editable, downloadable.
- **A template** = trackables (trackers, contexts…), boards (tabs), dashboards, goals, pivots, locations, plugins and, since round 14, **routines** (`[{ id, timer: {trackerId, tag}, exercises: [...] }]`, the `exercise.json` shape, its trackers in `trackables`).
- **Installing** (`installTemplate` in `templates-svelte-helpers.ts`): `TemplateToImport` (strips Timer running state and exercise `since`, converts units) → `importStorageArchive(…, { addMissingOnly })` → stores reloaded → routines planned by `planRoutineInstall` (kept / skipped with a reason / exercises left out) and added by `addTemplateRoutines` through `updateExercise`. Problems are reported in one alert; a failed step is never "installed" (CLAUDE.md I39).
- **Routines in Build:** the editor's Workout routines section brings a routine's trackers along and locks them ("Used by a routine"); a routine's settings have **Save as template** (`routineTemplateStarter`).
- **Built-ins** are generated by `scripts/build-templates.mjs`: readable definitions, shared trackers (`SHARED`: `#water`, `#mood`, `#energy`, `#headache`, `#sleep_quality`, `#focus`) with one id, stable ids for everything (installing twice adds nothing). Their mechanics are Nomie's own: one-tap Ticks whose *Also include* adds an amount (`#caffeine(63)`, `#protein(20)`, `#drinks(1.6)`), value trackers that include `#spent({value})`, combos, pickers whose picks are contexts, weekly/monthly goals (Timer goals in seconds), dashboards with Last Used and exercise metrics (`data.exerciseMetric`, Workouts `data.routineId`).

## 3e. Sync between devices (rounds 15–16; spec `docs/specs/SYNC.md`, setup `docs/sync/`)

- **Off unless turned on** in Settings → Data → Sync. `storage.ts` calls `sync/sync-hooks.ts` around every put and delete: a no-op while off. With sync on (localStorage `nomie-sync-on`), the hooks mark writes dirty from the first moment, before the engine chunk loads (`sync-boot.ts` starts it when idle after start-up).
- **Chunks:** always loaded: `sync-hooks.ts`, `sync-status.ts` (the Settings row), `sync-boot.ts`. Loaded only when sync is on or the Sync screen opens: `sync-runner.ts` (+ engine `sync-device.ts`, appliers `sync-app.ts`, `sync-http.ts`), `sync-crypto.ts`, `sync-screen.svelte` (+ `qrcode`).
- **Flow:**
  - **Local:** a write → `willWrite` marks the path dirty (localStorage `nomie-sync-dirty`) → the write → `didWrite` queues a check. The check splits the stored file into items (`sync-items.ts`: logs by `_id`; map keys; list items plus `@order`; Plan/Exercise maps plus `@rest`) and compares their hashes with `sync/idx/<path>`. Differences go to the outbox `sync/out/<n>` (≤ 500 changes and ≤ 300 KB each) with a hybrid clock (`sync-clock.ts`); `onOutbox` tells the runner.
  - **Sending:** `push` sends the outbox as batches `<device>:<n>`, encrypted (`EncryptedRelay`: deflate + AES-256-GCM, the batch id as additional data); the relay is idempotent by id.
  - **Receiving:** `pullAll` → decrypt (a changed batch stops sync: `unreadable`) → `applyBatches`: held when many items would be deleted (Delete here too / Keep them); else the newest change per item, local unseen versions to `sync/kept` → `applyThroughStore` (the owning store) → index → `refreshAfterApply` (trackables, tabs, usage, today).
  - **When (runner):** on screen only. Open/resume → fetch, then the live WebSocket; a local change → push after 0.5 s; `online` → sync; polls every 60 s without live, 5 min with; failures back off 3 s → 5 min. Hidden/pagehide → one last push, connection closed, timers cleared.
- **Relay** (`relay/`): `core/relay.mjs` is the whole protocol v1 on the Fetch API (groups, batches, snapshots, live, `/join` page). Hosts: `node/server.mjs` (files, no deps), `cloudflare/worker.mjs` (Worker + SQLite Durable Object per group). One conformance suite (`conformance/suite.mjs`).
- **Pairing:** `pairingLink` = `<relay>/join#<code>`; the page hands it to the app as `nomie6sync://join?relay=…&code=…` (intent filter; `App.appUrlOpen` / `getLaunchUrl`) or opens the web version with `#sync-join=<code>`.
- **Which files:** `sync-paths.ts`. Not synced: `_last` times, `trackable-usage.json`, awards, saved searches, units, writing prompts, plugin storage, localStorage settings.
- **Tests:** `sync-core.spec.ts` (scenarios), `sync-simulation.spec.ts` (3 devices, random work, crashes, offline, lost replies), `sync-app.spec.ts` (the real stores), `sync-network.spec.ts` (encryption, codes, two devices over HTTP through the real home-server relay), `relay/relay-hosts.spec.ts` (conformance + home-server durability), `scripts/sync-check.mjs` (two browser profiles through the Sync screen).

## 4. Saving an entry (the critical path)

```
tap → onTrackerTap → note built → beginPendingSave (badge "+1" next frame)
    → takeAndSave: capture box emptied synchronously → saveLog
        → prepareLog: location (Location Lookup: a known position at once, never a wait), score, clean
        → _saveLog, inside ledgerLock: read the stored book → push → Storage.put → LedgerStore state
        → after: last-used, "Saved" toast, hooks (timeline patch)
    → badge ✓ (stored) or ! (failed; text back in the capture box, error shown)
grid sees the new ledger hash → refreshToday (one load at a time) → button values
no position known yet? → one new fix in the background → LedgerStore.addLocation (in the lock,
    only entries that still have none; one write per book) → timeline updated
```

- Files: `TrackerInputStore.ts`, `pending-saves.ts`, `capture-log/capture-save.ts`, `capture-log/CaptureLogStore.ts` (`take`/`restore`), `ledger/LedgerStore.ts` (`saveLog`, `prepareLog`, `_saveLog`), `usage/today/TodayStore.ts`.
- Timing of every step is recorded on the device: `modules/perf/save-timings.ts` (Settings → Data → Save timings).
- What limits the speed: the IndexedDB read and write of the book (each a separate transaction, both needed, see STORAGE_ARCHITECTURE §4) and one rendered frame. Everything else is under a few ms.
- **Location Lookup** (Settings → Features, on by default): `modules/locate/locate.ts`. `quickLocation()` = the cached position or Android's last known one, if under 2 minutes old (a few ms); `refreshLocation()` = one new fix at a time (Android: `NomieLocation`, web: `navigator.geolocation`), cached; `warmLocation()` at start, on return to the app and after saves. Until Preview 3 every save awaited the WebView's `getCurrentPosition`, which on Android waits for a brand new fix: 2-3 s per tap (CLAUDE.md I23).

## 5. State

- Svelte 5 with most components in Svelte 4 compatibility mode (`$store`, `on:` events); newer ones use runes (`$state`, `$derived`, `$effect`). Both are fine; do not convert components only for style.
- App state lives in Svelte stores in `domains/*/…Store.ts` (writable/derived). Generic persisted stores: `store/KVStore.ts`, `store/ArrayStore.ts`, `store/LSStore.ts`.
- Preferences: `domains/preferences/Preferences.ts` (`Prefs` store, saved to localStorage `data/localDB/preferences` on every change; `getRawPrefs()` for non-reactive reads).
- Reactivity traps (see CLAUDE.md invariants I16, I19): class instances such as `TrackerClass` are not deeply reactive; legacy components deep-read `$state` props; effects that write state they read loop.

## 6. Track tabs and gestures

- **Boards** (`domains/board/UniboardStore.ts`): saved boards in `boards.json` plus built-in `_all`, `_people`, `_context`; `main` is kept in sync with all trackers and placed last. `ActiveBoard` derives from `UniboardStore.activeId`; `setActiveBoard(board, immediate)`.
- **Pager** (`components/board-swiper/board-swiper.svelte`): native horizontal scrolling with scroll snap, one tab per swipe. The tab in view is read on `scrollend` and reported with `onIndex`; the pager follows the `index` prop (tab taps) at once and never while a finger is down.
- **Which tabs are rendered** (`Uniboard.svelte`): the tab in view, its neighbours after it painted, and the 4 most recently visited (`KEEP_MOUNTED`). Off-screen tabs: `content-visibility: auto`, max one screen high. Lists come from `board-trackables.ts` (cached).
- **Tab strip** (`components/board-tabs/board-tabs.svelte`): keeps the selected title in view. While a swipe moves, the pager reports the tab more than half in view (`onPreview` → `BoardInView`) and the strip selects it at once; the active board itself still changes when scrolling ends (`onIndex`).
- **Buttons and long press** (`components/button/button.svelte`, `modules/svelte-actions/long-press.ts`): long press = 251 ms, 9 px. Do not add gesture libraries that set `touch-action` on buttons (CLAUDE.md I18).

## 7. Styling

- Tailwind 2 (`tailwind.config.js`), global CSS in `src/style/` (`main.css` has the safe-area variables `--nomie-safe-*`), component styles in `<style lang="postcss">` blocks (many `global`).
- Dark mode: the `dark` class on `<html>` (`setDocumentTheme`, preference `theme`: auto/light/dark). It replaces html's whole class list.
- **Colour schemes** (preference `colorScheme`, Settings → Features → Color scheme), independent of dark mode:
  - Tokens: Tailwind `primary-*` and `gray-*` are CSS variables (`tailwind.config.js` → `rgb(var(--nomie-primary-500))`), plus `--nomie-toggle-on`, `gradient-end`, `highlight`, and the older `--color-primary`, `--color-primary-bright`. Each token has a light and a dark value (`--nomie-light-*`, `--nomie-dark-*`); `html.dark` picks one in `main.css`.
  - `main.css` holds Classic (the original palette, the default). `applyColorScheme()` (`domains/theme/apply-color-scheme.ts`) sets another scheme's values inline on `<html>` and `data-color-scheme`; called in `main.ts` before the first frame and from `App.svelte` on change.
  - Schemes are defined in `color-schemes.ts`: Classic as fixed values, the others as a seed (accent hue/chroma, neutral tint) that `tokensFromSeed` turns into palettes in OKLCH, solved for fixed luminances (`color-math.ts`), so contrast is the same in every scheme (tested).
  - Wallpaper (Material You, Android 12+): `NomieWindow.systemColors` returns the system accent and neutral; they become a seed for the same generator (kept in localStorage `nomie-system-colors`, refreshed at start and on resume).
  - Adding a scheme: one entry in `COLOR_SCHEMES` with a seed; the contrast tests cover it automatically.
- Tracker colours come from each tracker and are not themed. Status colours (success green, error red, goal states) stay fixed.
- Animations: only `transform` and `opacity` for anything that repeats or runs during saves (CLAUDE.md I20).

### Touch and popups (round 9)

- **Touch**: no browser tap highlight (`html { -webkit-tap-highlight-color: transparent }`); focus rings use `focus-visible:` (keyboard only); every `:hover` rule is wrapped in `@media (hover: hover)` by a small PostCSS step (`postcss.config.js`), so nothing sticks after a tap. Pressed states: Nomie's `Button` (`.nbtn:active`), list rows, pop menus, and one shared rule in `main.css` for the plain buttons of Plan, Workout and the exercise screens (also their `:disabled`).
- **Popups**: one stack (`BackdropStore2` + `backdrop2.svelte`). Bottom sheets sit above the gesture bar (`.modal-bottom`), centre and full-screen ones inside both safe areas. Frames: a tracker input (Nomie's or the exercise logger) has the `ToolbarGrid` header (name, ⋮) and the `tracker-input-footer` (Close, centred Save); an editor has the header Cancel · title · Save (widget, goal, tracker, plan, routine). Dialogs are `Interact.alert/confirm/prompt` (Cancel neutral, the action in the accent colour); they resolve on Android back.
- **Android back** (`handleBackButton`): an open menu, then the top sheet (never the busy blocker), then back in the app, then to the background.
- **Loading**: page loads (Timeline, Dash widgets, Goals, Plan, Workout, Track at start) use `<Spinner delay={PAGE_LOADER_DELAY}>` (400 ms, then a fade): a quick load shows nothing, like the sections that are instant. Nomie's loader runs at its original 1.5 s per cycle in the scheme's colours.
- **Workout pill**: placed 10 px above the measured bottom bar (note box + tabs).

## 8. Android and Capacitor

| Piece | Where | Boundary |
|---|---|---|
| Config | `capacitor.config.ts` | appId, `androidScheme: https`, `hostname: localhost` (frozen), SystemBars `insetsHandling: css` |
| Web side of native | `src/modules/native/` | `native.ts` (files, share, save to folder, `isNative()`), `file-store.ts` (`writeVerified`), `lifecycle.ts` (pause/resume), `native-sw.ts`, `window-mode.ts` (Full screen, `notifyAppReady`) |
| Capacitor plugins | `package.json` | `@capacitor/app`, `filesystem`, `share`, `preferences` |
| Own plugins | `android/app/src/main/java/com/nomie6/personal/` | `DocumentSaverPlugin` (`NomieDocuments.saveToDocument`: system "Save to" picker, read back, SHA-256), `WindowModePlugin` (`NomieWindow`: status bar mode, `appReady`, `systemColors`), `LocationPlugin` (`NomieLocation.lastKnown` / `current`: platform LocationManager, no Google Play Services) |
| Launch, icons | `res/values/styles.xml`, `res/values/colors.xml`, `res/drawable-nodpi/splash_icon.png`, `res/mipmap-*` | See ANDROID_BUILD.md §9 |
| Signing, versions | `android/app/build.gradle`, `android/app/version.properties` | Preview key pinned (CLAUDE.md I17) |

Rule: Android-only code sits in `src/modules/native/` or behind `isNative()`; the web build must keep working. A new native capability = a small plugin class registered in `MainActivity.onCreate` + a typed wrapper in `src/modules/native/` that fails safely on the web.

### Screen off, background and energy (round 10)

What runs when nobody looks at the app (CLAUDE.md I35):

- **The WebView keeps running.** Capacitor leaves its timers running when the app is paused (Cordova `KeepRunning` default, no `pauseTimers`), and Android does not freeze the app that was on top when the screen turned off (it is "top sleeping", not cached). So every JavaScript timer keeps firing with the screen off until the phone sleeps or Android freezes the app. Nomie does not pause the WebView itself (`KeepRunning` stays on): saving pending edits on the way to the background (`lifecycle.ts`) must be able to finish.
- **So the app's own timers sleep while the page is hidden.** `modules/clock/clock.ts`: `secondClock` is the one 1 s clock for every running-timer display, the workout clock and pill (only while visible and subscribed); `everyWhileVisible(fn, ms)` runs periodic checks (overdue reminders 10 s, new day 2 min, Plan's clock 30 s, backup notice hourly) only while visible and catches up once on return. Elapsed times always come from timestamps (`started`, `startedAt`), so nothing recorded depends on ticks.
- **No endless animations on things that can stay on screen.** A running-timer dot, the alarm icon, a tracker in the note and the AI button pulse or ripple a few times, then stay still (`.attention-pulse` in `main.css`): an endless animation keeps the screen redrawing at its full refresh rate. Loaders, save badges and edit-mode shaking are temporary.
- **Nothing leaves the device by itself.** Built-in plugins load in the background only when they have saved work (`plugins/plugin-autoload.ts`; Nomie Blockly: a saved automation). Installed plugins that listen to Nomie, the map, AI and template URLs use the network because the user uses them.
- **Coming back** (`resume` / `visibilitychange`): the new-day check, the theme (written only if it changed), a position from Android's last known one when it is younger than a minute (else one new fix), one snapshot check 15 s after the last return (`snapshot-scheduler.ts`).
- **Measured** with `scripts/idle-energy.mjs` (desktop Chromium: wakeups, script time, style and layout work, endless animations, requests off the device; on screen, hidden and on return). Its `--check` fails on any wakeup while hidden.

## 9. Backup and snapshots

- Backup file: `domains/storage/import-export.ts` (`exportStorage`, `buildStorageArchive`). Android: "Save to a folder" (verified copy) or "Share with an app" (asks the user).
- Restore: `importStorage` → `writeStorageArchive`, per file merge (`smart-merge.ts`), safety snapshot first on Android.
- Every file in storage is in a backup, so new data files (such as `plan.json`, `exercise.json`) need no backup code; add a round-trip test (see `plan-store.spec.ts`) and make the data merge-safe (object maps keyed by id, tombstones for deletions: Plan's `deleted`, `exercise.json` `deletedRoutines`).
- On-device snapshots: `domains/backup/snapshots.ts`, `snapshot-scheduler.ts` (STORAGE_ARCHITECTURE §6).

## 10. Sensitive areas

| Area | Why | Before changing |
|---|---|---|
| Log creation and editing (`LedgerStore`, `capture-save.ts`, `CaptureLogStore.take/restore`) | Every tap must be stored once, never twice, never acknowledged early | Tests in `tracker-tap.spec.ts`, `ledger-*.spec.ts` must pass; add one for the new case |
| Database writes (`storage.ts`, engines, `ledgerLock`) | Overlapping writes lose data | All book writes inside `ledgerLock` / `LedgerStore.exclusive` |
| Backup and restore | Only protection against uninstall/clear data | Round-trip tests (`backup-roundtrip.spec.ts`); never report success without verification |
| App lifecycle (`lifecycle.ts`, `capture-draft.ts`) | Android can kill the app in the background | Typed text and pending edits saved on change or on pause |
| Reactive state | Effect loops freeze the app (`effect_update_depth_exceeded`) | The smoke test seeds data; run it |
| Location Lookup | A wait for GPS in the save path makes every tap take seconds on the phone (desktop browsers answer at once, so it does not show up there) | `save-location.spec.ts`; `profile-tap.mjs --locate on --geo-delay 2500 --geo-cold` |
| Tab navigation and gestures | Easy to break swipes or create accidental taps | `scripts/track-tabs-check.mjs` must keep passing (all checks) |
| Colours | A hard-coded accent breaks every scheme but Classic; Classic must not change | Use tokens (CLAUDE.md I24); `color-schemes.spec.ts`; `scripts/theme-shots.mjs` before/after |
| Launch theme | Theme-wide attributes reach every view | `android-launch.spec.ts` |
