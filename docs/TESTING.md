# Testing

## 1. Commands

| Command | What it does | When |
|---|---|---|
| `npm test` | All Vitest unit and regression tests (114 files, 855 tests at the time of writing) | Every change; must pass |
| `npm run test:watch` | Vitest in watch mode | While developing |
| `npm run bench` | `ledger-query.bench.ts`: query time for 3,650 / 7,300 / 18,250 logs | Changes to `ledger-tools.ts`, `LedgerStore.query` |
| `node scripts/smoke-web.mjs dist` | Built bundle in headless Chromium: fresh install, boot, Analytics, Settings, Timeline, History. Fails on any page error | After every `npm run build:native` |
| `node scripts/input-check.mjs dist [--out dir]` | Tracker input through the screens (ready build review): keypad decimals, quick amount then a key, range default 0, `{value}ml`, a combo's 0, long press with Also Include, a habit's default, no trackers.json rewrite on save. Reads stored notes; exit 1 on failure |
| `node scripts/apk-check.mjs [--release <cert-sha256>] app.apk` | What Android will show, read from a built APK (`--release`: the public app `io.github.janus_lab.gnomon` and the release certificate; also run by `.github/workflows/release.yml`): label, tidy version name, one launcher entry (`.GnomonLauncher` opening MainActivity, which keeps the join link), adaptive `ic_gnomon` icons with a themed layer equal to brand.mjs output, no `ic_launcher` left, the pinned key. Needs ANDROID_HOME, JAVA_HOME. Exit 1 on failure |
| `node scripts/timer-check.mjs dist [--out dir]` | Timer trackers on the Track tab through the screens: Start shows the running time on the button at once, tapping it offers Stop, Stop and Save stores the time and stops the button counting (1.0.1). Exit 1 on failure |
| `node scripts/brand-screens.mjs dist [--out dir]` | Screenshots with made-up demo data (Track, Timeline, Plan, History, Stats; Light and Dark, 412 × 915 at 2×) into `brand/kit/screenshots` |
| `node scripts/brand-kit.mjs` | The brand kit in `brand/kit/` from brand.mjs's files and the screenshots (`brand/kit/README.md`) |
| `node scripts/brand.mjs` | Writes every logo file (Android launcher layers, splash icon, favicons, web icons, wordmark, lockups) from one drawing: `docs/BRANDING.md` |
| `node scripts/brand-check.mjs dist` | Gnomon branding in the build: titles, icons served, loading screen, header wordmark, Settings credit, lockups in Light and Dark, welcome slide. Screenshots in /tmp/bs. Exit 1 on failure |
| `node scripts/plan-swipe-check.mjs dist [--out dir]` | Plan's day swipe with real touch input (Chrome DevTools touch events): next/previous day across weeks, snap back, flick, vertical scroll, a swipe over a card, mouse, empty day; `--out` saves a mid-swipe shot. Exit 1 on failure |
| `node scripts/restore-check.mjs dist [--out dir]` | An original-format Nomie backup restored on a fresh install through Settings → Import Data: tabs, trackers, logs, positivity, no needless question. Exit 1 on failure |
| `node scripts/include-check.mjs dist [--out dir]` | Also Include 2 (round 20+): what taps store, the editor, quick amounts, Light and Dark shots |
| `node scripts/sync-check.mjs dist [--out dir] [--relay https://…]` | Sync between two browser devices through a local home-server relay (or a deployed relay with `--relay`) |
| `node scripts/note-time-check.mjs dist [--out dir]` | The note box's time question (ready build) with a controlled clock: under 5 minutes, Now, When you started, closing it, a picked date. Exit 1 on failure |
| `node scripts/update-check.mjs <oldDist> <newDist> [--via dist]` | Sync across an app update (round 21): the old version stops at a new batch, then recovers after updating |
| `node scripts/layout-check.mjs dist [--shots dir]` | Emulated edge-to-edge phone (40px status bar, 24px gesture bar; and full screen with a 32px cutout): lists controls under the top inset on Track, tracker editor, a dialog, Timeline, Settings. Wide layout (1000 px): the side navigation lists Workout and hides sections hidden in Settings | After layout or CSS changes |
| `node scripts/profile-tap.mjs dist [--kind simple\|complex\|location] [--locate on] [--geo-delay 2500] [--geo-cold] [--warm 60] [--trace f] [--profile f]` | Taps a Save-on-tap tracker: tap → badge painted, tap → write, tap → "Saved", the app's own step timings, main-thread work while idle, how many new entries got a position, and 10 rapid taps must store exactly 10 entries. `--geo-delay N` answers location requests like the Android WebView (a new fix after N ms, or a timeout); `--geo-cold` forgets cached positions before each tap. **Desktop Chromium answers location at once: without `--geo-*` a slow location step cannot show up** | Tracker, capture, toast, location or save changes |
| `node scripts/plan-check.mjs dist [--out dir] [--schemes a,b] [--many 300]` | Plan: screenshots (Light/Dark, schemes) and 32 checks (round 11: + and free time ask Task or Activity) read from storage: six tabs fit at 320 px, order and overlaps, free-time rows, now line (today only, ignores touches), deleted tracker, other weekdays, recording a tick and a value tracker, restart, editor create, only-this-day change, hide/show Plan, a 300-activity day | Any change in `domains/plan/` or the navigation |
| `node scripts/exercise-check.mjs dist [--out dir]` | Exercise trackers: 50 checks read from storage (the log editor on an exercise entry: Change sets, round 10): logger from Track (defaults, per-set edits, Add set, previous session), running, normal tracker unchanged, quick workout with its Time tracker running live (start, pause, restart, finish = one log, timer reset), routine created in its editor (new Timer tracker, exercises in order), started (its button counts on Track), exercise logged from its list, stopped with the Timer's own Stop + Save (ends the workout, one log), Workout tab, Timeline sets, Stats section, tracker editor (Weights, lb; Timed stores a time unit; 1:10 timed with the stopwatch shows as time), Dash widgets (top weight, volume chart, plain value unchanged, Workouts); Light/Dark screenshots | Any change in `domains/exercise/`, tracker input, tracker editor, timers or widgets |
| `node scripts/profile-dash-goals.mjs dist [--runs 3] [--throttle 4]` | Opening Dash (12 widgets) and Goals (8 goals) over 8,760 logs: time until every widget/goal shows, main-thread busy time. Desktop Chromium, CPU throttled: not phone numbers | Dashboard, widgets, usage, goals |
| `node scripts/theme-shots.mjs dist [--out dir] [--schemes a,b] [--modes light,dark] [--no-boards]` | Screenshots of Track, Timeline, Settings and the input dialog in every colour scheme and mode, plus contact sheets per screen | Any UI or colour change (compare Classic with the previous build: it must not change) |
| `node scripts/track-tabs-check.mjs dist [--profile f]` | 5 tabs × 20 trackers, real touch input: tab tap → buttons painted (first visit, revisit), swipe from a tracker button, swipe back, 3 rapid swipes, no snap back, vertical scroll keeps the tab, selected title visible, no accidental tap or long press, the title changes in the frame the next tab is half in view (not after the snap), a drag past halfway and back changes nothing (16 checks) | Track, board, button, gesture changes |
| `node scripts/ui-sweep.mjs dist --theme light\|dark [--insets 40,24] [--out dir] [--only a,b]` | Seeds every tracker type, history, a dashboard, goals, a plan and a routine; opens every section and its popups (inputs, logger, menus, confirm, editors, search, a running workout): low-contrast text (reported), overflow, native browser dialogs, page errors, sheets in the gesture-bar inset, a covered workout pill (these fail); a screenshot per state | Any UI change, before every release, in both themes |
| `node scripts/idle-energy.mjs dist --scenario quiet\|busy [--idle 20] [--hidden 60] [--check]` | What the app does untouched: per screen idle on screen, hidden (screen off / background, `visibilitychange`), and in the 5 s after coming back: timer and frame wakeups per minute by source, script ms, style recalcs and layouts per minute, endless animations on visible elements, requests that leave the device. `busy` = a Timer and a workout running, AI on. `--check`: exit 1 on any wakeup while hidden, an endless animation or a request off the device. Desktop Chromium: counts, not milliwatts; Chromium's own throttling of hidden pages is not reproduced (it measures what the app asks for) | Any timer, animation, lifecycle, plugin or network change (CLAUDE.md I35) |
| `node scripts/template-check.mjs dist [--out dir]` | Templates, 30 checks read from storage: Available grouped with descriptions; each of the ten built-ins installed from its preview (trackers, contexts, tab, dashboard, goals, routines); installing again adds nothing; Copy to Build; button totals (2 espressos + a double = 252 mg, eggs + yogurt = 32 g, glass + bottle = 750 ml, pint + ouzo = 3.6, Takeaway €12 → Spent €12, trigger picker → contexts); a template routine starts with its exercises and records its Timer; Save as template + the routine lock; Timer goals as times; the Last Used dashboard; no page errors | `domains/templates/`, `public/templates/`, `scripts/build-templates.mjs`, the importer, exercise routines, goals, dashboards |
| `node scripts/build-templates.mjs --check` | The built-in template files match their source in the script (and every tag a button, goal, widget or routine uses is in its template) | Any change to `public/templates/` or the script |
| `node scripts/new-day-check.mjs dist [--out dir]` | The day changes while the app is open, 14 checks: screen off over midnight and on again; on screen into a new month. The "It's Monday!" message, then a usable app (no blank page or spinner), the typed note kept and saved once, a tap saved on the new day, Plan on the new day. Preview 12 fails 4 of 8 (the owner's bug) | `App.svelte`, `BootStore.ts`, storage engines, anything date-dependent at start-up |
| `node scripts/task-check.mjs dist [--out dir]` | One-time tasks, 58 checks read from storage (round 12: a new task's random look, no ring on any card, picking and typing an emoji, no Image tab, the strip's arrows across the week, a pointer task's look): Add New Task from Track (stays on Track, toast) and from Plan (+ asks); Done saves the exact text, Nomie's Undo reopens, a double tap saves one note, Reopen deletes the note; the menu; Delay 1 hour / 1 day / Custom (counted, nothing recorded); Didn't do (pointer kept; overdue: nothing counts, planned day); tracker task; Done with a note; Edit → Delete (tombstone, no note); pointers (Move to Plan keeps pointers.json whole; Plan a task with ^tag); the next day: overdue in Anytime (red, "from Thu"), the dot, Today; restart | Plan, tasks, pointers, the ledger hooks |
| `node scripts/profile-plan.mjs dist [--activities 60] [--tasks 120] [--history 0] [--runs 3] [--throttle 4]` | Plan: tap on its tab → cards painted, switching days, and a Done tap, with activities and tasks over two weeks (a build without tasks ignores them); `--history N` adds N finished tasks (years of use). Desktop Chromium. Headless screenshots need a colour emoji font (`~/.fonts/NotoColorEmoji.ttf`), else emojis are blank | Plan or task rendering |
| `node scripts/profile-views.mjs dist --dataset clean\|inflated` | Opening Timeline and Track with a clean history or a D5-inflated one (kept apart) | Timeline, usage, Track tab changes |
| `node scripts/profile-startup.mjs dist --days 1095 --runs 5` | Seeds 3 years of logs; measures boot, usable, heap, long tasks, save time with 4× CPU throttling. `--rebuild 1` = first start after an update | Performance work: run before and after |

The browser scripts need Playwright's Chromium: `PLAYWRIGHT_BROWSERS_PATH=<dir> npx playwright install chromium-headless-shell`, and the same variable when running them.

## 2. Regression tests that guard user data

| File | Guards |
|---|---|
| `src/domains/ledger/ledger-integrity.spec.ts` | 1 overlapping saves/edits/deletes · 2 deletes resolve only after the write, reject on failure · 3 backdated/future saves into unloaded or empty books, a non-list book is never overwritten · 4 failed saves keep the text (`saveThenClear`) · 5 empty-note logs survive edit/delete/import, views still hide them · 6 unknown fields, `offset: 0`, coordinates 0 survive edit/move/import, derived fields are not stored · moving a log writes the destination first · inline edits of two logs both saved, flush on background |
| `src/store/store-load-guard.spec.ts` | KV/Array stores that failed to load refuse to write |
| `src/domains/storage/backup-roundtrip.spec.ts` | Backup format, restore onto empty and existing data, merge modes, secrets never in backups, unknown log fields through backup/restore/merge |
| `src/domains/storage/native-export.spec.ts` | Android backup counts only when the file verified and was shared |
| `src/domains/backup/snapshots.spec.ts` | Verified writes, interrupted writes, damaged snapshots, recovery, empty-state rule, retention and last known-good |
| `src/domains/capture-log/capture-draft.spec.ts` | Capture draft kept, flushed, cleared after save |
| `src/utils/mutex/mutex.spec.ts` | The ledger lock primitive |
| `src/domains/tracker/input/tracker-tap.spec.ts` | D5: one tap = one entry (sequential, rapid, with capture text, included children, nested/circular includes, value modal, failed writes) |
| `src/domains/timeline/timeline-refresh.spec.ts` | D2/D3: after edits, saves and deletes the Timeline equals a fresh load; storage holds exactly one copy |
| `src/components/toggle-switch/toggle-switch.spec.ts` | The Save-on-tap switch moves when tapped, with nothing else touched |
| `src/modules/native/native.spec.ts`, `file-store.spec.ts` | Save to a folder counts only a matching copy; share results; emoji at chunk boundaries |
| `src/domains/usage/usage-utils-perf.spec.ts`, `src/components/nvirtual-list/nvirtual-list.spec.ts` | Usage tallies once per tag; the virtual list never deep-reads its items |
| `src/domains/tracker/input/pending-saves.spec.ts`, `tracker-tap.spec.ts` (immediate feedback) | The badge shows +N before the write, ✓ only after it, ! on failure with the text kept |
| `src/domains/usage/today/today-refresh.spec.ts` | Today's values: newest load wins, rapid saves cause two loads, remounts none |
| `src/components/toast/toast-timers.spec.ts` | Toasts and running-timer counters leave no timers behind |
| `src/modules/svelte-actions/long-press.spec.ts` | Long press: hold fires; tap, swipe, scroll takeover, second finger do not; touch-action untouched |
| `src/domains/board/board-trackables.spec.ts` | Each tab's list matches the previous filter and order; cached |
| `src/domains/ledger/save-location.spec.ts`, `src/modules/locate/locate.spec.ts`, `src/modules/native/android-location.spec.ts` | Saving never waits for a location fix; a known position (≤ 2 min) is added at once, otherwise added to the stored entry later (only if it still exists and has none, one write per book, other entries untouched); no fix keeps the entry as saved; lastKnown never holds a save more than 300 ms; NomieLocation registered |
| `src/domains/exercise/exercise-model.spec.ts`, `exercise-flow.spec.ts` | Exercise: configs (curls, push-ups, plank, running, cycling), defaults vs previous session (unit conversion), cleaning, totals and volume only when weighted, note text safe for the parser, analytics and records, 650 sessions quickly; through the real tap + saveLog: logged sets on the log, previous session, timed/distance, dismiss, failed write, include text, normal trackers unchanged, editing sets, Plan recording; workouts: pause/resume, restart, discard; Time tracker: one log, not linked, killed between log and state (no duplicate), failed and retried, deleted tracker; backups, older backups, unreadable file |
| `src/domains/exercise/exercise-widgets.spec.ts` | Dash measures: only what the exercise measures, top weight heaviest per day and converted from lb, volume/sets sums, pace average, typed entries ignored, tracker unchanged; Workouts widget counts, durations without pauses, routine filter, empty range |
| `src/domains/tracker/timer-start-stop.spec.ts` | Nomie timer: Stop keeps the time of a timer without default (was NaN), resume adds, reset clears, default kept, Stop when not running changes nothing |
| `src/domains/usage/dashboard-usage-perf.spec.ts` | Dashboard speed fixes give the old results: logs per tag = old per-widget filter, usage identical, backfill identical (days, weeks, repeated keys), a year filled quickly |
| `src/components/alertbox/dialogs.spec.ts` | Prompt Cancel answers false (not the typed text); Interact alert/confirm/prompt resolve on Android back; OK still wins; back closes a drop-down or header menu first, never the busy blocker, else goes back |
| `src/modules/tracker/tracker-long-press.spec.ts` | Long press: Exercise opens its logger, a running Timer saves its whole time and resets, declining keeps it; Streak/Calendar keep an exercise's sets, closing saves nothing |
| `src/store/store-load-guard.spec.ts` | KV/Array stores: no writes after a failed load; several writes in a row keep every item (the lost-trackers bug) |
| `src/domains/plan/plan-schedule.spec.ts`, `plan-store.spec.ts`, `plan-record.spec.ts`, `src/domains/layout/nav-tabs.spec.ts` | Planner: recurrence, one-day vs schedule edits/removals, overlaps, midnight, DST; plan.json survives restarts, concurrent edits all kept, failed writes change nothing, unreadable file never replaced, backups contain it and restore it, older backups leave it, merges keep removals; recording each tracker type through the real input and save path, never marked done without a stored log, no duplicate on double tap; navigation sections hidden/shown, More always shown |
| `src/domains/theme/color-schemes.spec.ts`, `apply-color-scheme.spec.ts`, `src/modules/native/android-system-colors.spec.ts` | Classic equals the previous palette (and main.css); contrast in every scheme and mode, also for extreme wallpapers; scheme and Light/Dark independent both ways; choice survives a restart and is in backups; picker stores the choice; Wallpaper falls back to Classic |
| `src/domains/storage/backup-roundtrip.spec.ts` (round 10 block) | A deleted routine stays deleted in both restore modes (`deletedRoutines`); "Use backup version" takes a routine whole from the side saved last (a removed exercise stays removed; a newer backup routine wins) |
| `src/modules/clock/clock.spec.ts`, `src/domains/pointers/pointer-loader.spec.ts`, `src/domains/backup/snapshot-scheduler.spec.ts`, `src/domains/plugins/plugin-autoload.spec.ts` | Energy (I35): one shared clock, none while hidden; running-timer displays right at once after the screen comes back; periodic checks sleep while hidden and catch up once; reminders' "Later" is one 2 hour snooze (no stacked timers); one snapshot check after quick returns; Blockly loads in the background only with a saved automation |
| `src/domains/plan/plan-tasks.spec.ts`, `plan-task-flow.spec.ts`, `backup-roundtrip.spec.ts` (round 11 block) | One-time tasks: add/edit/delete (tombstone), Delay (1 hour rounding and midnight, 1 day from today, counted), Today on overdue, overdue across midnight, what a day shows; activities untouched and `tasks` kept by the activity reducers; the didn't-do note counts nothing (#, @, + → words, ^ kept); Done saves the exact text then marks, a failed save marks nothing, a double tap saves one note, plan write failure says so; a deleted note reopens its task (no write when unrelated); the dot count; idle load; restore in both modes (deleted stays deleted, newer side whole, old backups) |
| `src/domains/plan/plan-polish.spec.ts`, `plan-task-flow.spec.ts` (timing block), `plan-task-actions.spec.ts` | Round 12: the strip's arrows (Sunday → Monday, both week starts, 60 weeks); a task's emoji/colour (stored, kept by delay/finish/reopen, removed, validated); changes clone only the changed task (frozen input, other tasks shared); the index answers as a full scan after every change; an Undo during the done write reopens the task; an edited note moves its task's time; `#Coffee's` finds coffee; "Done, with a note" reopens with the typed text after a failed save |
| `src/domains/templates/template-routines.spec.ts` | Round 14: routine install planning (kept, Timer tag taken, exercise left out, the phone's tracker wins), adding twice, a deleted routine installed again, running Timer state and `since` stripped (stored, installed), exercise units; the real install on in-memory storage: once, the phone's tracker kept, a failed `exercise.json` or `trackers.json` write reported and completed on retry. The stripping and unit tests fail on Preview 13 |
| `src/domains/sync/sync-core.spec.ts` | Round 15, sync (no network): items, clocks, hashing; two devices, never open together; no echo; edits of different entries merge; the same entry: newer wins, the other kept; deletes not undone by an offline device; delete vs a newer edit; moved entries; trackers and tabs per item; held deletes (and moves not held); a lost reply makes no duplicate; crash after a save; crash in the bookkeeping; a failed index save retried; joining with own data; a newer batch format stops; a clock an hour behind; restoring a kept copy. Round 16: "Keep them" for a held mass delete; device names; the outbox byte budget; R1 a save during an apply wins; R2 a crash after an applied write doesn't resend it; R3 …and keeps the replaced version; R4 a write in flight when a check ends; R5 a delete removes duplicates (R1–R5 fail on the round-15 engine) |
| `src/domains/sync/sync-simulation.spec.ts` | Round 15: 3 simulated devices, 40 seeds × 260 random steps (adds, edits, moves, deletes, trackers, tabs, Plan tasks, offline, crashes, failed bookkeeping writes, relay failures and lost replies). Afterwards: identical data everywhere, the newest change of every item, nothing silently lost, untouched entries present. Round 16 adds saves during an apply and crashes right after an applied write. Long search: `SYNC_SEEDS=1000 SYNC_STEPS=800 npx vitest run src/domains/sync/sync-simulation.spec.ts` (1000/1000 passed, round 16). Its checks (convergence, nothing missing) don't see a lost edit when all devices agree on it: the targeted R1–R5 tests do; `SYNC_SEED=n` runs one, `SYNC_DEBUG=1` prints the differences |
| `src/domains/sync/sync-app.spec.ts` | Round 16 adds A1: a note moved to another day on another device doesn't reopen the task it finished (A1b: a real delete still does), and R6 (guard): starting sync again while the old engine is busy never reuses a batch id. Round 15: sync with the real LedgerStore, TrackerStore, GoalStore, PlanStore, ExerciseStore: off until started; the tablet's entry, tracker, goal, task and routine reach storage and the stores; a phone save reaches the tablet; a later local change keeps the remote one; a never-loaded store is loaded first; a non-list book is never overwritten; a failed write is applied again later; bulk entries rebuild usage once |
| `src/domains/storage/storage-sync-hooks.spec.ts` | Round 15: the Storage facade tells sync before and after every put/delete (also a failed one), never for `sync/…`, nothing while off, and a failing hook never breaks a save (the first test fails on Preview 14) |
| `src/domains/sync/sync-network.spec.ts` | Round 16: pairing codes (round trip, forgiving input, last-letter typos caught), pairing links, relay addresses (https only; http for this computer); keys derived the same from the same secret; a changed batch, or one moved to another id or group, refused; nothing readable sent. Two devices over HTTP through the real home-server relay: an entry each way, names inside the encryption, only ciphertext on the relay's disk; a wrong code refused; a changed batch on the relay stops sync (never applied or skipped); relay down: changes wait, then go; live pings |
| `src/domains/sync/sync-review.spec.ts` | Round 16: the independent review's scenarios against the round-15 engine, all 9 fail on it: a save during an apply; a crash after an applied write (index, kept copy, clock); a write in flight; a duplicate key; two engines on one storage (no batch id reused); a join through a held mass delete; a batch naming an unknown file stops sync instead of being lost. Crashes are timed by what is stored, so they hit the same moment whatever order the engine saves in |
| `src/domains/ledger/list-books.spec.ts` | Round 16: `listBooks` never returns `sync/…` bookkeeping (fails on Preview 15) |
| `relay/relay-hosts.spec.ts` | Round 16: the relay conformance suite (11 checks: info, CORS, groups and tokens, idempotent append, concurrent appends, paging, validation, snapshots, live, live refused, delete) on the in-memory core and the home server; home server: confirmed batches and their ids survive a restart, a torn last line is cut off, a damaged line is refused (500), its web files (routes, cache headers, no path escape), no token on disk. Cloudflare: `cd relay/cloudflare && npx wrangler dev`, then `npm run relay:check -- http://127.0.0.1:8787` (11/11 on 2026-11-30) |
| `src/domains/goals/goal-week.spec.ts` | Round 14: a weekly goal counts a week that crosses a month boundary as one week (both fail on Preview 13) |
| `src/domains/dashboard2/widget/types/widget-last-used.spec.ts` | Round 14: the Last Used widget shows "2 days ago" without an effect loop (fails on Preview 13) |
| `src/BootStore.spec.ts`, `src/domains/storage/engines/localforage/engine.localforage.spec.ts` | Round 13: storage's "ready" runs a late caller at once (and waiting callers once); `bootNomie` resolves when storage is already ready and rejects when loading fails. Both fail on Preview 12 |
| `src/modules/native/android-launch.spec.ts` | Launch theme has no android:background; SplashScreen API; no activity-built views before onCreate; no template graphics |

The original audit probes are kept in `docs/audit/2026-11-25/APPENDIX_ledger-probes.spec.ts.txt`.

## 3. Device test procedure (Android)

Run on the **preview** build first (`com.nomie6.personal.preview`, separate data), then on the release build. Record the results in the table in §4. **Do not call a build stable until this table is filled in from a real device.**

Setup: install the APK. For performance, use a release-type build (preview or release), never debug.

| # | Test | Steps | Pass when |
|---|---|---|---|
| D1 | Fresh install | Install, open, finish onboarding (Local) | Track screen shows; no error |
| D2 | Record and edit | Add 5 logs from the capture box and tracker buttons; edit one; change one's date to another month | All shown on Timeline with the right dates |
| D3 | Backdated entry | Capture with a date 2 years ago | Shown on that day in History; still there after restart |
| D4 | Delete | Delete 2 logs; immediately swipe the app away from Recents | After reopening they are gone, the others are still there |
| D5 | Rapid saves | Tap one tracker button 20 times as fast as possible | 20 logs |
| D6 | Kill right after saving | Save a log, within 1 s swipe the app away (or `adb shell am force-stop com.nomie6.personal.preview`) | The log is there after reopening |
| D7 | Unsaved text | Type in the capture box, press Home, `adb shell am kill …` (or let Android kill it), reopen | The text is back in the capture box |
| D8 | Background/foreground, screen off/on | Leave it in the background 10 min; screen off/on; across midnight | No reload loop; Today shows the new day on return |
| D9 | Offline | Airplane mode; record, edit, delete, open History, Stats, Analytics | All work (map tiles and AI excluded) |
| D10 | Back button | Open a tracker sheet, a menu, Settings; press back repeatedly | Closes the top sheet, then goes back, then moves the app to the background (not closed) |
| D11 | Keyboard | Capture box with keyboard open, on the smallest screen you have | Input and Save visible above the keyboard |
| D12 | Backup | Settings → Backup Data → save to Files/Drive | Share sheet opens; the file opens as JSON elsewhere; closing the sheet says "not saved anywhere" |
| D13 | Restore | Preview app with no data: Import Data → that file | All logs, trackers and boards are back |
| D14 | Import from the web version | Backup in the browser Nomie → import in the app | Same counts as in the browser |
| D15 | Snapshots | Settings → Backup → On-device snapshots → Make one now → Check it | Listed, "intact" |
| D16 | Snapshot recovery | Make a snapshot; then in the app `chrome://inspect` → Application → clear IndexedDB + localStorage (debug build), or use Delete Everything; reopen | The app offers to restore the snapshot (after Delete Everything: restore it from the snapshot list); data is back |
| D17 | Update keeps data | Install build N, add logs, raise versionCode, install N+1 with `adb install -r` | Logs still there; new code running (version in Settings → About) |
| D18 | Large history | Import a backup with several years of data (or generate one with `scripts/profile-startup.mjs` in a browser and export it) | Start under ~3 s on your phone; Timeline scrolls smoothly; Analytics opens |
| D19 | Save latency | Release build, large history: time from tap to "Saved" toast | Feels instant (< 0.5 s) |

## 4. Results log

| Date | Build (versionName) | Device / Android / WebView | Tests passed | Failures and notes |
|---|---|---|---|---|
| 2026-11-25 | 6.8.0-android.1-preview | OPPO X8 Ultra / Android 17 | D1, D4, D6, D7, D9, D10, D13–D16, D18 | D2/D3 Timeline not updated after date edits until restart (stored data correct). D5 one-tap trackers stored extra instances. D11 header controls sometimes under the status bar. D12 "Backup not saved anywhere" after My Files saved it. Save-on-tap switch did not move. A square showed over the app on the first launch. D8, D17, D19 not run. Fixed or investigated in 6.8.0-android.2 (see §6) |
| 2026-11-25 | 6.8.0-android.2-preview | OPPO X8 Ultra / Android 17 | Update over preview 1 kept all data; all round 2 issues resolved | Remaining: tracker saving still felt slower than wanted; Track tabs slow to switch and inconsistent when swiping; the first-start square again (screenshot: white bar with "Nomi…" and squashed blue marks). Addressed in 6.8.0-android.3 (§7) |
| 2026-11-25 | 6.8.0-android.3-preview | OPPO X8 Ultra / Android 17 | Launch, icon, tabs, swipes fine | **Saving a tracker took 2-3 s from tap to "Saved"** (the original web app saves at once). Cause: Location Lookup (on by default) waited for the WebView's geolocation, which waits for a brand new fix every time. Fixed in 6.8.0-android.4 (§8) |
| 2026-11-25 | 6.8.0-android.4-preview | OPPO X8 Ultra / Android 17 | Saving is instant | — |
| | 6.8.0-android.5-preview | | | |
| | 6.8.0-android.6-preview | | | |
| | 6.8.0-android.7-preview | | | |
| | 6.8.0-android.8-preview | | | |
| 2026-11-26 | 6.8.0-android.9-preview | OPPO X8 Ultra / Android 17 | Owner: "Preview 9 looks good" | — |
| | 6.8.0-android.10-preview | | | |
| | 6.8.0-android.11-preview | | | |
| | 6.8.0-android.12-preview | | | |
| | 6.8.0-android.13-preview | | | |
| | 6.8.0-android.14-preview | | | |
| | 6.8.0-android.15-preview | | | |
| | 6.8.0-android.16-preview | | | |
| | 6.8.0-android.17-preview | | | |

## 6. Round 2 checklist (6.8.0-android.2)

Install the new preview APK **over** the existing preview app (`adb install -r`, or open the file). Do not uninstall. Make an off-device backup first.

| # | Check | Pass when |
|---|---|---|
| R1 | Update | The installed preview app updates without uninstalling; all imported data is there; Settings → About shows 6.8.0-android.2 |
| R2 | D5 again | A Save-on-tap tracker tapped 10 times quickly gives exactly 10 entries, each with one instance (and its "Also include" tags once). A tracker without Save on tap still only adds to the capture box |
| R3 | D2/D3 again | Change an entry's hour; its date within the same week; move one to another month; move a new entry to 2025; move one to tomorrow. Each time the Timeline shows it at once in the right place (or, for 2025, it disappears from the top and is at the bottom when scrolled), with no copy left behind |
| R4 | Status bar | Normal mode: open the tracker editor, Timeline, Settings, a pop-up menu, the capture box with the keyboard open: nothing under the status bar or camera cutout, and nothing hidden behind the gesture bar |
| R5 | Full screen | Settings → Full screen on: the status bar disappears; a swipe down from the top shows it briefly over the app; the setting survives closing and reopening Nomie; off brings the bar back |
| R6 | Save-on-tap switch | In the tracker editor, tap only the switch: it moves at once. Save, reopen: it is in the new position |
| R7 | Backup to a folder | Backup Data → Save to a folder → pick Downloads → "Backup saved" with the file name; the file opens. Cancel the picker: "No folder chosen" |
| R8 | Backup by share | Backup Data → Share with an app → My Files → save → back in Nomie: asked "Did the app save the backup?" (no failure message) |
| R9 | Responsiveness | Tap a Save-on-tap tracker 20+ times over a few minutes (normal use). Then Settings → Data → Save timings: note the median and 95th percentile of "tap to Saved on screen" |
| R10 | Large data | With your stress data: open Timeline and Track; note roughly how long each takes. A day with more than 50 entries shows 50 and a "Show N more" button |
| R11 | First launch square | After installing the update, watch the first launch. If the square shows, take a screenshot and note how long it stays |
| R12 | Regression | Import, dashboard, ordinary saves with the "What's up?" box, edit, delete, offline, back button, restart: all as in round 1 |

## 5b. Measured in round 2 (sandbox, not on a device)

Desktop Chromium, 4x CPU throttle unless noted. "Before" is the exact code of the first preview APK (f79b8d96).

| | Before | After |
|---|---|---|
| 10 rapid taps on a Save-on-tap tracker: instances stored | 55 | 10 |
| Tap → "Saved" shown, median / p95 (15 taps) | 532 / 644 ms | 222 / 361 ms |
| Tap → write done, median / p95 | 486 / 580 ms | 162 / 312 ms |
| Open Timeline, clean 3-year data (median of 6) | 3,480 ms | 701 ms |
| Open Track, clean data (median of 6) | 451 ms | 213 ms |
| Open Timeline, D5-inflated data, no throttle | 55.7 s | 3.4 s |
| Open Track, D5-inflated data, no throttle | 6.4 s | 1.5 s |
| Layout check findings (controls under the status bar), per mode | 7 | 0 |

Run-to-run variation in this sandbox is up to about 1.5x. The phone numbers come from Settings → Data → Save timings and R9/R10.

## 5. Measured so far (in the sandbox, not on a device)

10,950 seeded logs, headless Chromium, 4× CPU throttling, median of 3 runs. Baseline is `master` at `5c493fbf`.

| | Baseline | This branch |
|---|---|---|
| Boot (splash gone) | 2,978 ms | 1,874 ms |
| Usable (capture box) | 3,152 ms | 2,010 ms |
| JS heap after boot | 42.6 MB | 29.8 MB |
| Long tasks during boot | 1,583 ms | 1,023 ms |
| Save one log | 474 ms | 361 ms |
| First start after update: boot | 18,505 ms | 1,915 ms |
| First start after update: save | > 30 s (timed out) | 416 ms |
| Start-up JS chunk | 7,411 kB | 2,656 kB |
| `ledgerTools.query`, 18,250 logs (Node) | 1,027 ms | 82 ms |

These are desktop-Chromium numbers for comparing builds. They do not replace D18 and D19 on the phone.

## 7. Round 3 checklist (6.8.0-android.3): only the new changes

Install over Preview 2 (open the APK or `adb install -r`). Do not uninstall. Make an off-device backup first.

| # | Check | Pass when |
|---|---|---|
| T1 | Update | Installs over Preview 2; all data there; Settings → About shows 6.8.0-android.3 |
| T2 | Launch screen | First start after installing: Nomie elephant on blue, then the Track screen in one step. **No white bar, no square, no "Nomi…"**, no blank white screen. Then close Nomie (swipe it away in Recents) and start it again: the same |
| T3 | Icon | The launcher shows the Nomie elephant (a launcher restart may be needed) |
| T4 | Save feedback | Tap a Save-on-tap tracker: "+1" appears on the button at once, turns into ✓, then the value updates and "Saved" shows. Tap 10 times fast: the badge counts up, ends on ✓; exactly 10 entries |
| T5 | Save timings | After normal use, Settings → Data → Save timings: note "tap to Saved" median/p95 and the step lines (input, read, write, paint) |
| T6 | Tab taps | Tap each tab title: buttons appear at once; going back to a visited tab is instant |
| T7 | Swipes | Swipe left/right starting on a tracker button: exactly one tab per swipe; the highlighted title always matches; quick swipes 3× in a row land 3 tabs further and stay; the selected title is always visible in the strip |
| T8 | No accidents | Swiping never saves an entry, never opens the long-press "Save Note?" dialog; vertical scrolling never changes tab; long press on a tracker still works |
| T9 | Long session | After 30+ saves over the day, tapping still feels the same as at the start |

## 7b. Measured in round 3 (sandbox, desktop Chromium, not on a device)

**Note (round 4):** the save numbers below were measured with Location Lookup off ("simple", "complex") or with Chromium's instant location ("location"). On the phone, Location Lookup (on by default) added 2-3 s to every save; see §8b.

4x CPU throttle unless noted. "Before" = Preview 2 (cf281c91) with the same scripts.

| | Preview 2 | Preview 3 |
|---|---|---|
| Tap → "+1" badge painted, median / p95 (simple, complex, location trackers) | no feedback before the save | 53 / 73, 52 / 84, 55 / 83 ms |
| Tap → "Saved" painted, median / p95: simple, complex, location | 157 / 191, 150 / 217, 153 / 251 ms | 129 / 224, 141 / 249, 134 / 190 ms |
| App step times (simple), median: input / read / write / paint | (not measured) | 24 / 15 / 12 / 42 ms; everything else ≤ 7 ms |
| Main-thread work in 5 idle s while a toast is up | 283 ms | 4 ms |
| Same after a 72-save session | 727 ms | 3 ms |
| 8 taps, main-thread task time / layouts (trace) | 7.4 s / 1,129 | 3.2 s / 172 (after the toast fix) |
| Tab tap → buttons painted, median: first visit / revisit | 359 / 355 ms | 183 / 173 ms |
| track-tabs-check | 8 / 12 | 12 / 12 |
| 10 rapid taps: entries / instances | 10 / 10 | 10 / 10 |

"location" uses Chromium's instant fake position: the phone's GPS wait (up to 3 s when the last position is older than 2 minutes) is not in these numbers. It is still in the write path; the badge shows at once regardless.

## 8. Round 4 checklist (6.8.0-android.4): only the new changes

Install over Preview 3 (open the APK or `adb install -r`). Do not uninstall.

| # | Check | Pass when |
|---|---|---|
| L1 | Update | Installs over Preview 3; all data there; Settings → About shows 6.8.0-android.4 |
| L2 | Saving speed | With Location Lookup on (Settings → Features), tap Save-on-tap trackers through the day, also after the phone was locked for a while and indoors: "+1", ✓ and "Saved" come at once every time |
| L3 | Positions | Open a few of those entries (Timeline → entry): they have a position. An entry saved right after opening Nomie may get its position a few seconds after "Saved" (the timeline updates by itself) |
| L4 | Save timings | Settings → Data → Save timings: "tap to Saved" in tens of ms, the **locate** step under 20 ms, and the new line "location: added at once …, added after saving …" |
| L5 | Permission | If Android asks for location on the first start, allowing "While using the app" (precise or approximate) is enough. Denying it: saving is still instant, entries without a position |

## 8b. Measured in round 4 (sandbox, desktop Chromium, not on a device)

4x CPU throttle, 10 timed taps per run, Location Lookup on (the app default). The Android WebView's location behaviour is emulated with `--geo-delay` (a new fix after N ms, or a timeout error); `--geo-cold` = no position from the last 2 minutes, like the first save after a while.

| Tap → "Saved", median / p95 | Preview 3 | Preview 4 |
|---|---|---|
| Simple tracker, fix takes 2.5 s, no recent position | 2,622 / 2,744 ms (locate step 2,503) | 130 / 206 ms (locate 7) |
| Simple tracker, no fix within 3 s | 3,101 / 3,189 ms (locate 3,002) | 130 / 197 ms (locate 8) |
| Complex tracker, fix takes 2.5 s, no recent position | 2,600 / 2,730 ms | 155 / 230 ms |
| Simple tracker, Location Lookup off (control) | 129 / 185 ms | 131 / 241 ms |
| New entries stored with a position (2.5 s fix / no fix within 3 s / 5 s fix) | 10 of 10 / 0 of 10 | 10 of 10 / 10 of 10 |
| 10 rapid taps: entries / instances | 10 / 10 | 10 / 10 |

Preview 3 reproduced the phone's 2-3 s exactly; the app's own step timings put it all in `locate`. Earlier rounds measured "simple" and "complex" with Location Lookup off and with Chromium's instant location, so they could not show it.

## 9. Round 5 checklist (6.8.0-android.5): colour schemes

Install over Preview 4. Do not uninstall.

| # | Check | Pass when |
|---|---|---|
| C1 | Update | Installs over Preview 4; data there; the app looks exactly as before (Nomie Blue is the default) |
| C2 | Picker | Settings → Features → Color scheme: six choices (seven with Wallpaper), each with a light and a dark preview; tapping one recolours the app at once |
| C3 | Everywhere | With a scheme chosen, look at Track (tabs, buttons, capture box), Timeline, Dashboard, Goals, a tracker's input dialog, Settings toggles: accents and panels in the scheme, nothing left in Nomie blue except tracker colours |
| C4 | Light/Dark | Switch Theme Light ↔ Dark ↔ Auto: the scheme stays; switch the scheme: the theme stays. Text readable in every combination |
| C5 | Restart | Swipe Nomie away and reopen: same scheme and theme, no flash of blue while starting (the Android launch screen itself stays Nomie blue) |
| C6 | Wallpaper | If "Wallpaper" is offered: choose it, change the phone's wallpaper, come back to Nomie: the colours follow. If ColorOS does not provide Material You colours, the choice may look like a default blue |

## 10. Round 6 checklist (6.8.0-android.6): Plan

Install over Preview 5 (or 4). Do not uninstall.

| # | Check | Pass when |
|---|---|---|
| P1 | Update | Installs over the previous preview; trackers, logs, colour scheme there; the bottom bar shows Timeline, Dash, Track, Goals, Plan, More, all labels readable |
| P2 | Navigation | Settings → Features → Bottom navigation: switch Plan (and one other) off and on; the tab disappears and returns; a hidden section is listed at the top of More and opens; More cannot be switched off |
| P3 | First plan | Plan → +: choose a tracker, a time, a duration, Mon–Fri; Save. It appears on today (if a weekday) and on the other weekdays in the strip, not on Saturday/Sunday |
| P4 | Your week | Gym Mon/Wed/Fri, Reading every day, Shopping Saturday, Work Mon–Fri: each day in the strip shows exactly its activities; dots mark days with a plan |
| P5 | Now | On today the line with the time is visible on opening; it moves on after a few minutes; it is not on other days; cards under it can be tapped |
| P6 | Record a tick | The round ✓ on a tick tracker's card: Nomie's usual "Saved", the card turns done; the log is in Timeline once (not twice) |
| P7 | Record a value / range / note / picker | The tracker's own input opens; Save → done and one log; closing the input without saving → not done, nothing logged |
| P8 | Timer | ▶ opens the timer; Start; the card shows "Timer running"; later the ■ button, Stop, Save → done with the measured time |
| P9 | One day / schedule | On a card: Change time or days → "Only on …": move it 15 min; other days keep the old time. Then "The schedule": change days; Remove → "Only on …" removes one day; "The whole schedule" removes it everywhere (logs stay) |
| P10 | Overlap and free time | Two overlapping activities sit side by side and keep their times; long free gaps are short rows with their length; tapping one plans there |
| P11 | Rename / delete tracker | Rename a planned tracker: the card shows the new name. Delete one: its card says unavailable; nothing crashes |
| P12 | Restart and backup | Swipe Nomie away and reopen: plan and done marks still there. Make a backup, look that it saves; (optional) restore it: the plan is kept |
| P13 | Speed | Switching days and scrolling a busy day feel instant |

## 10b. Measured in round 6 (sandbox, desktop Chromium, not on a device)

- 300 extra activities on one day (308 cards): switching days median 96 ms, max 153 ms (two animation frames included), desktop Chromium, no CPU throttling. Layout of 400 activities x 7 days in Node: under 500 ms (test limit). Phone numbers unknown until P13.

## 11. Round 7 checklist (6.8.0-android.7): Exercise and workouts

Install over Preview 6 (or earlier). Do not uninstall.

| # | Check | Pass when |
|---|---|---|
| E1 | Update | Installs over the previous preview; trackers, logs, plan, colour scheme still there; normal trackers tap and save as before |
| E2 | Create Curls | New tracker → type Exercise → Weights, kg, defaults 3 sets × 12 reps, 10 kg → Save. Also Push-ups (Bodyweight), Plank (Timed), Running (Distance) |
| E3 | Log Curls | Tap Curls on Track: 3 rows with your defaults. Change set 2 to 12.5 kg, + Add set, Save: "Saved" at once; the Timeline entry shows each set |
| E4 | Next session | Tap Curls again: the rows are last time's values ("Last time …"). Change one rep, Save. "Start from my defaults" resets |
| E5 | Plank / Push-ups | Only time (plank) or only reps (push-ups) are asked; no weight, no volume |
| E6 | Running | One activity: distance and time, pace shown; the Timeline note reads "5.2 km in 28:30, 5:29 per km" |
| E7 | Workout | More → Workout → Start. Add Curls and Push-ups from there (the logger says "Add to the current workout"). The list shows both |
| E8 | Background / kill | With a workout running: switch apps for a few minutes, then swipe Nomie away and reopen. The timer pill and the Workout screen show the right time |
| E9 | Pause | Pause 2 minutes, Resume: the time did not count the pause |
| E10 | Time tracker | Create a Timer tracker "Workout time"; on the Workout screen choose it. Finish: one "Workout time" entry with the workout's length in Timeline, nothing else changed on that tracker. Not chosen: no entry |
| E11 | Stats | Curls → ⋮ → Stats: sessions, sets, reps, volume, top weight, Progress chart (switch metrics), Personal records |
| E12 | Change sets | Timeline → an exercise entry → Change sets: edit, Save; the entry updates, stays at its time, your own note text stays |
| E13 | Backup | Make a backup and check that it saves (it contains the sets and workouts) |
| E14 | Feel | The logger opens at once; steppers and typing numbers are comfortable; Light and Dark readable |

## 11b. Measured in round 7 (sandbox, not on a device)

- Analytics for 650 sessions × 5 sets: under 250 ms in Node (test limit). Phone numbers unknown until E11/E14.

## 12. Round 8 checklist (6.8.0-android.8): speed, routines, live timer, widgets

Install over Preview 7 (or earlier). Do not uninstall.

| # | Check | Pass when |
|---|---|---|
| R1 | Update | Installs over the previous preview; trackers, logs, plan, workouts still there. The bottom bar has Workout after Plan (Settings → Features → Bottom navigation can hide it) |
| R2 | Dash | Open Dash: every widget shows its content almost at once (no long row of spinners). Switch away and back: same |
| R3 | Goals | Open Goals: the goals show at once (no 1 s wait) |
| R4 | Plank | A Timed exercise (old or new): log 1:10 → its button shows 1m 10s, not 70 |
| R5 | Stopwatch | Plank → ▶ next to a set's time, hold the plank, ■: the time is in the set. Same for Running's time |
| R6 | Nomie timer | Any normal Timer tracker: tap, Start, wait a minute, tap, Stop: it shows the time (it used to show 00:00:00) → Save records it |
| R7 | Routine | Workout → + New routine → name "Upper body", pick curls and push-ups → Save (Nomie may ask to add the new tracker to your board). It appears under Routines; a Timer tracker "Upper body" exists |
| R8 | Start | ▶ on Upper body: the timer runs; its exercises are listed in order. On Track, the Upper body button counts |
| R9 | Log | Tap Curls in the list: the logger (last session filled in, "Add to the current workout" on), Save → ticked with what you did |
| R10 | Lock / kill | Lock the phone a few minutes; swipe Nomie away and reopen: the workout and the Upper body button still show the right time |
| R11 | Pause | Pause 2 min: the Upper body button stops; Resume: it continues; the workout time leaves the pause out |
| R12 | Finish | Finish: one "Upper body" entry with the workout's time in Timeline; the button is back to zero |
| R13 | Stop from the board | Start the routine again, then on Track tap the Upper body button → Stop → Save: the Workout screen shows nothing running, the past workout has that time, and there is only one entry |
| R14 | Widgets | Dash → Add widget → Display Value on Curls → Show: Top weight. Also a Bar Chart → Volume, and a Workouts widget (all, or Upper body) |
| R15 | Backup | Make a backup; it saves (routines are in it) |

## 12b. Measured in round 8 (sandbox, desktop Chromium with CPU 4× slower, not on a device)

| What | Before (android.7 build) | After |
|---|---|---|
| Open Dash, 12 widgets, 8,760 logs: every widget drawn | 4,986 ms (reopened: 10,521 ms), main thread busy almost all of it | 806 ms (reopened: 979 ms) |
| Open Goals, 8 goals | 1,140 ms (a fixed 1 s wait) | 116 ms |

Phone numbers unknown until R2/R3.

## 13. Round 9 checklist (6.8.0-android.9): polish, no new features

Install over Preview 8. Do not uninstall. Each check in Light and in Dark where it is about looks.

| # | Check | Pass when |
|---|---|---|
| P1 | Track tabs | Swipe between tabs slowly and quickly: the highlighted title changes as the next tab passes the middle, not after it has landed. Drag halfway and back: nothing changes |
| P2 | Tap feedback | Tap the round ▾ button top left on Track, tab titles, tracker buttons, Plan/Workout buttons, dialog buttons, menu rows: no blue rectangle anywhere; each gives its own press (shrinks or darkens); nothing stays grey or ringed after the finger lifts |
| P3 | Loaders | Open Timeline, Dash, Goals, Plan, Workout: content appears without the blue loader when it is quick; when the loader shows it fades in and turns calmly (1.5 s per cycle, not hurried). In another colour scheme it has the scheme's colours |
| P4 | Headers | Goals, Plan and Workout have the same kind of header (title centred; Plan: + left, Now/Today right) |
| P5 | Popups | A Number tracker's input and an Exercise tracker's logger look alike (title centred with ⋮, Close left, Save centred). Plan and routine editors: Cancel · title · Save at the top, like the widget and goal editors |
| P6 | Gesture bar | Every popup that rises from the bottom ends above the gesture bar / navigation buttons |
| P7 | Add menu | Track → ▾: every item down to Search Nomie is visible; nothing cut in half |
| P8 | Workout pill | Start a routine, go to Track: the running time pill sits above the note box and opens Workout when tapped |
| P9 | Dialogs | Track → ▾ → Add New Tab → type a name → Cancel: no tab is created. Workout → Finish → Android back: the dialog closes and the buttons still work. Any confirm: Cancel grey, the action blue |
| P10 | Back with a menu open | Open the ▾ menu (or a widget's ⋮) and press back: only the menu closes |
| P11 | Timer and workout | During a routine, save a note "after #<timer tag>" (no value): the workout keeps running. Open the routine's Timer from its button: a line says it runs the workout and there is no Insert |
| P12 | Exercise everywhere | Long-press an Exercise tracker: its logger opens. Log an exercise from its Streak or Calendar ("track on this day"): its sets show in Timeline and in its Stats |
| P13 | Restore | Settings → restore a backup made before you added a routine or a plan activity, answer "Keep this device": the backup's routines, past workouts and plan activities are back; yours unchanged |
| P14 | Emoji | Tracker editor → its look → tap the big emoji: Nomie's own dialog, not a system one |

## 13b. Measured in round 9 (sandbox, desktop Chromium, not on a device)

| What | Preview 8 | Now |
|---|---|---|
| Track swipe: next tab half in view → its title selected | 610–635 ms later (after the snap animation; the same with or without CPU throttling) | the same frame |
| Bottom sheets with a 24 px gesture bar (905 px screen) | end at 887 px (inside the bar) | end at 863 px |
| Running-workout pill on Track | behind the note box (not tappable) | above it |
| Track ▾ menu | capped at 445 px: last item cut, Search hidden | all items |
| Tab labels at 360 px wide | "Timeline" cut at the edge | fit |

## 14. Round 10 checklist (6.8.0-android.10): screen off, background, energy; leftovers

Install over Preview 9. Do not uninstall. Energy is judged over days in Android's own battery screen (Settings → Battery → app usage), not in one check.

| # | Check | Pass when |
|---|---|---|
| E1 | Running timer, screen off | Start a Timer tracker, turn the screen off for 10 minutes, turn it on: the timer shows the right time at once (counted from its start, not from ticks) and Stop records the whole time |
| E2 | Workout, screen off | Start a routine, lock the phone for a few minutes, unlock: the workout clock and pill are right at once; Finish records the whole time |
| E3 | Indicators settle | With a Timer running, the red dot on Track's tab and the alarm icon pulse three times, then stay red and still. With AI on: the eye in the note bar ripples twice, then rests. A tracker in the note box: its ring pulses, then stays |
| E4 | Reminders | An overdue reminder still asks within about 10 s with Nomie open, and at once when you come back to the app. "Later": not asked again for 2 hours |
| E5 | Plan clock | Leave Plan open, lock for a while, unlock: the "now" line is at the right time at once |
| E6 | Battery over days | Settings → Battery → Nomie: background use after a normal day is small (compare with Preview 9 if you noted it). Nomie is not flagged for high background activity |
| E7 | Offline start | Airplane mode, start Nomie: everything works; no waiting. (With a Nomie Blockly automation saved, Blockly still runs when online) |
| E8 | Location on return | With Location Lookup on: come back to the app and save an entry: it gets a position as before |
| L1 | Prompts | Track → ▾ → Add New Tab: the field is ready to type in (keyboard up, or one tap) and the button says Done |
| L2 | Tap outside | Open a backup ("Backup Data" on Android), when "Save to a folder / Share" shows, tap outside it: it closes; nothing else stays busy |
| L3 | Log editor | Edit an exercise entry from Timeline (⋮ → Edit Note): its sets show with Change sets; Change sets opens the sets editor; saving there changes the entry |
| L4 | Weight-only exercise | Log a weight-only exercise twice in a day at 80 kg: its button shows 80 kg, not 160 |
| L5 | Deleted routine | Make a backup, delete a routine, restore the backup with "Use backup version": the routine stays deleted |
| L6 | Landscape | Turn the phone sideways (wide layout): the side navigation has Workout, and the sections hidden in Settings are hidden there too |
| L7 | Plan empty day | A day with nothing planned shows Nomie's empty page (Plan icon, title, "Plan an activity →") |

## 14b. Measured in round 10 (sandbox, desktop Chromium, not on a device)

`scripts/idle-energy.mjs`, 20 s per screen on screen, 60 s hidden; per minute. Main page only: Preview 9's hidden Blockly frame ran in its own process and is not in these numbers.

| What | Preview 9 | Now |
|---|---|---|
| Hidden (screen off), nothing running: timer wakeups | 66 | 0 |
| Hidden, a Timer + a workout running: wakeups / script ms / style recalcs / layouts | 308 / 50 / 638 / 241 | 0 / 0 / 17 / 1 |
| On screen idle, nothing running (Track, Timeline, Dash, Goals, Plan) | 66 | 6 (the reminder check) |
| On screen idle, Workout screen, nothing running | 126 | 6 |
| On screen idle, Track, a Timer + a workout running | 306 | 66 (one shared clock) |
| Endless animations on screen with a Timer running and AI on | 4–5 on every screen | 0 |
| Requests off the device at start (no plugin installed) | 4 hosts (dailynomie.github.io, cdn.jsdelivr.net, plugins.nomie.app, 1.www.s81c.com): about 2 MB of Blockly plugin | none |
| Coming back to the app (5 s): script ms | 0–5 | 0–4 |

Speed unchanged (alternating builds, 4× CPU, medians): Dash first open 818 → 797 ms, reopened 791 → 790 ms, Goals 132 → 127 ms; Timeline 238–267 → 235–247 ms, Track 74–78 → 73–74 ms; tap → feedback 34 → 34 ms, tap → Saved 86 → 79 ms, 10 rapid taps = 10 entries (both).

## 15. Round 11 checklist (6.8.0-android.11): one-time tasks

Install over Preview 10. Do not uninstall. Look in Light and Dark where it is about looks.

| # | Check | Pass when |
|---|---|---|
| T1 | Add from Track | Track → ▾ → Add New Task: the text field is ready (keyboard up, or one tap). Type "Call @mom", Save: you stay on Track, a message says "Task added: Call @mom · Today". Nothing new shows on Track |
| T2 | Add from Plan | Plan → +: it asks Task or Activity. Task → "Dentist ^health", At a time 15:00, 1 h → Save: the card is on the timeline at 15:00. Tap empty time on the timeline: it asks too |
| T3 | Suggestions | In the task text, type # or @: the same suggestions as the note box. Choosing a tracker only puts its tag in (no value screen) |
| T4 | Done | Tap the round ✓ on "Call @mom": Nomie's usual "Saved: Call @mom" message with Undo, exactly as when tracking. Timeline has the note; Mom's page counts it. The card shows ✓ and "Done at …" |
| T5 | Undo | Do T4 again on another task and tap Undo: the note leaves Timeline and the task is open again |
| T6 | Done, with a note | A task's menu → Done, with a note…: the text can be edited (add "2 fillings"); Save: that text is in Timeline |
| T7 | Delay | Menu → Delay 1 hour: the task moves to about an hour from now; 1 day: tomorrow; Custom: pick a day/time. The card and menu show "delayed 3×". Nothing appears in Timeline |
| T8 | Didn't do | Menu → Didn't do on a task with #, @ or +: Timeline shows "✗ Didn't do: …" with those as plain words; no tracker, person or context counts it. A ^pointer stays |
| T9 | Next day | Leave a task open until tomorrow: Plan's tab has a small still red dot; Plan's Anytime row shows it with a red outline and "from <day>", whatever its time was. Today puts it back on today (dot gone); ✗ records "Didn't do … (planned …)" |
| T10 | Delete | Menu → Edit… → Delete task → Delete: it is gone, and Timeline has nothing new |
| T11 | Tracker task | + → Task → Record with a tracker instead… → a tracker → Save. Its ✓ opens that tracker's usual input; Save records it |
| T12 | Reopen | A finished task → Reopen…: it asks, then removes its note from Timeline and the task is open again |
| T13 | Pointers | Settings → Pointers → a pointer: no reminder switch, "Plan a task with ^name…" opens the task editor with ^name. (A pointer that still had a reminder shows it, with Move to Plan: the task appears on that day and the reminder is off; the pointer keeps its name and description) |
| T14 | Backup | Make a backup with tasks, restore it on top ("Use backup version" and "Keep this device"): no task doubled, finished ones stay finished, deleted ones stay deleted |
| T15 | Battery | Unchanged from Preview 10: nothing new runs with the screen off (the dot is worked out on open, at midnight while open and on return) |

## 15b. Measured in round 11 (sandbox, desktop Chromium, not on a device)

| What | Preview 10 | Now |
|---|---|---|
| Start-up, 3 years of logs (boot / usable / heap) | 1,081–1,141 / 1,143–1,207 ms / 22 MB | 1,101–1,113 / 1,146–1,177 ms / 22 MB |
| Plan, 60 activities, no tasks (CPU 4×): open / switch day | 411–426 / 128–144 ms | 364–400 / 128–132 ms |
| Plan, 60 activities + 20 tasks (about 10 open on the day): open / switch day | 301–340 / 129–143 ms (tasks not shown) | 378–383 / 144–145 ms |
| Plan, 60 activities + 120 tasks (about 60 overdue on the day) | 292–347 / 128–129 ms (tasks not shown) | 543–597 / 158–161 ms |
| Tap → Saved / feedback painted (CPU 4×, medians) | 93 / 35–37 ms | 90–91 / 34–35 ms |
| Timeline / Track opening (medians of 3 runs) | 258–308 / 77–113 ms | 239–292 / 80–82 ms |
| Dash / Goals (CPU 4×) | 998 / 187 ms | 974 / 211 ms |
| Screen off: wakeups; idle on screen; endless animations; requests off the device | 0; 6/min; 0; none | 0; 6/min; 0; none |

Task cards cost layout and paint in proportion to how many are on the day (no script hot spot in a CPU profile); a plan without tasks is as fast as before.

## 16. Round 12 checklist (6.8.0-android.12): task look, day strip, fixes

Install over Preview 11. Do not uninstall.

| # | Check | Pass when |
|---|---|---|
| U1 | No ring | Plan: no task card has an empty circle on its left; each starts with an emoji (or a tracker's, or initials). The only round button is ✓ on the right |
| U2 | New task look | Track → ▾ → Add New Task: the square left of the text shows a random emoji on a colour, as a new tracker does. Save: the card shows that emoji, its stripe that colour |
| U3 | Pick an emoji | A task → Edit… → tap the square: Nomie's emoji picker (Emoji, Color; no Image). Pick one, ← back, Save: the card shows it. Tap the big preview emoji in the picker: type two emojis → they are kept |
| U4 | Pointer task | Settings → Pointers → a pointer with an emoji → Plan a task with ^name…: the square shows the pointer's emoji |
| U5 | Old tasks | Tasks made in Preview 11 show their #tracker's emoji or initials (readable in Light and Dark), and can get an emoji with Edit |
| U6 | Arrows | Plan on a Sunday: → shows Monday (tomorrow) in the next week; ← from that Monday shows Sunday. From a Wednesday, → is next Monday, ← the Sunday before |
| U7 | Undo | Done on a task, Undo at once: the task is open again (also when tapped very quickly) |
| U8 | Moved note | Done on a task; in Timeline change that note's date to yesterday: the task stays done ("Done at" shows the note's time); Reopen removes that note |
| U9 | Done with a note, offline storage error | Rare; nothing to provoke. If a note could not be saved, the sheet comes back with what you typed |

## 16b. Measured in round 12 (sandbox, desktop Chromium, not on a device)

| What | Preview 11 | Now |
|---|---|---|
| Start-up, 3 years of logs (boot / usable, medians of 3, order alternated) | 1,034–1,123 / 1,081–1,161 ms | 1,047–1,126 / 1,085–1,175 ms (same; the first series ran Preview 11 first each time and looked 25 ms slower, the reversed series 20 ms faster) |
| Tap → Saved / feedback painted (CPU 4×) | 86–97 / 34–36 ms | 83–99 / 35–36 ms |
| Plan, 60 activities, no tasks: open / switch day | 319–362 / 127–128 ms | 339–354 / 128–144 ms |
| Plan, 20 tasks: open (10 runs each) / switch | median 386 (370–510) / 128–145 ms | median 399 (361–428) / 128–148 ms (overlapping ranges) |
| Plan, 120 tasks: open / switch | 623–648 / 177 ms | 525–695 (median 569) / 161–176 ms |
| Plan, 2,000 finished tasks + 20: open / Done tap | 414–447 / 220–253 ms | 435–474 / 201–295 ms (no hot spot in a CPU profile: storage waits) |
| Task functions alone, Node (2,000 / 5,000 tasks): a change + first render's lookups | 8.4 / 24.5 ms | 1.4 / 3.7 ms |
| Screen off; idle; animations; requests | 0 wakeups; 6/min quiet, 66/min busy; 0; none | same |

## 17. Round 13 checklist (6.8.0-android.13): the day changing while Nomie is open

Install over Preview 12. If Preview 12 is stuck on the spinner now: swipe Nomie away in recent apps and open it again (nothing is lost; a typed note comes back).

| # | Check | Pass when |
|---|---|---|
| N1 | Screen off over midnight | Before midnight open Nomie, type a few words in the note box (don't save), screen off. After midnight screen on: "It's Monday!" (the day's name), then Track as usual, the words still in the box. Save: one note (dated when you started typing, as Nomie always did) |
| N2 | A tap after midnight | Tap a tracker: saved for the new day (Timeline shows it under today) |
| N3 | Other screens | Timeline, Dash, Goals and Plan show the new day; Plan's tab dot appears if a task was left open |
| N4 | On screen | Leave Nomie open on screen across midnight (or within 2 minutes after): the same as N1, no blank page |
| N5 | Month change | The night of 30 Nov → 1 Dec (or any month end): as N1–N2 |

## 18. Round 14 checklist (6.8.0-android.14): templates

Install over Preview 13. Templates are under More → Templates. Installing one only adds; nothing you have changes.

| # | Check | Pass when |
|---|---|---|
| P1 | Available | Body / Mind / Life, each template with a line of description; Dark readable |
| P2 | Push · Pull · Legs | Preview lists three routines with their exercises. Use this Template: three new routines on the Workout page; start Push day: its five exercises; Finish: the time is on Push day |
| P3 | Install twice | Use it again: "Already on this phone…", nothing doubled (Track tabs, Dash, Goals, Workout) |
| P4 | Buttons add up | Sleep & caffeine lab: tap Espresso twice → Goals shows Caffeine 126 / 400 mg; the dashboard's second Caffeine card says "… minutes ago" |
| P5 | Spending | Takeaway, Save at 12 → the Timeline note reads `#takeaway(12) #spent(12)` |
| P6 | Picker | Headache detective → Possible trigger: switch two on, Save: both appear as contexts on the note |
| P7 | When did I last…? | Tap two buttons, open its dashboard: "x minutes ago" for those, "Unknown" for the rest; the dashboard keeps responding |
| P8 | Save as template | Workout → tap a routine's name → Save as template: the editor shows the routine; Save; Build lists it; Download gives a `.json` |
| P9 | Copy to Build | A built-in's preview → Copy to Build: it is in Build and can be edited |
| P10 | Weekly goal | A weekly goal over this week (Mon 30 Nov – Sun 6 Dec crosses into December) counts all days |

## 18b. Round 14 numbers (desktop Chromium, not phone numbers; measured, alternating order)

| | Preview 13 | Preview 14 |
|---|---|---|
| Start-up, 3 years of data (boot / interactive, ms, two runs) | 1022 / 1063, 1097 / 1149 | 1010 / 1068, 1063 / 1120 |
| Tap → Saved, 4× CPU throttle (median ms, two runs) | 93, 94 | 89, 102 |
| Main bundle | 2,850,786 B | 2,863,172 B (+12 KB) |
| Energy, quiet: hidden | — | 0 wake-ups/min, 0 script ms/min |

The template files (3–13 KB each) are read only when a template is opened.

## 19. Round 15 checklist (6.8.0-android.15): sync core, nothing visible

Install over Preview 14. Sync can't be switched on yet; this round only changed what happens around every save, so check that nothing else changed:

| # | Check | Pass when |
|---|---|---|
| S1 | Tap a few trackers, type a note, edit one entry, delete one | All as before; Timeline right after a restart |
| S2 | Settings → Backup → On-device snapshots → make one; Backup Data → save | Both work as before |
| S3 | Tracker, tab, dashboard, goal, Plan task, a workout | Change one of each: saved as before |
| S4 | Leave Nomie open with the screen off for a while | Comes back as before, no lag |

## 19b. Round 15 numbers (desktop Chromium, not phone numbers; measured, alternating order)

| | Preview 14 | Preview 15 |
|---|---|---|
| Tap → Saved, 4× throttle (median ms, two runs) | 96, 106 | 97, 104 |
| Start-up, 3 years of data, boot ms (three runs of 5) | 1197, 1145, 1095 | 1120, 1190, 1153 (no measurable difference; the noise is ±60 ms) |
| Main bundle | 2,863,172 B | 2,864,857 B (+1.7 KB: hooks and store methods; the engine is not bundled) |
| Energy, quiet: hidden | 0 wake-ups/min | 0 wake-ups/min, 0 script ms/min |
| Sync core (not running in the app yet) | — | 3–4 ms to check a 300-entry book; 0.4 s first scan of 32,400 entries |

## 20. Round 16 checklist (6.8.0-android.17; 16 was the first build): sync between your devices

Needs a relay first: `docs/sync/CLOUDFLARE.md` (or `HOME_SERVER.md`). Install Preview 16 over 15 on the phone; on the tablet too (same file).

| # | Check | Pass when |
|---|---|---|
| Y1 | Settings → Data: the **Sync** row says "Off". Use Nomie a while | Everything as in Preview 15; nothing is sent anywhere |
| Y2 | Phone: Sync → Set up on this device → your relay address → Set up sync | "Up to date" within a minute (3 years of entries: the first upload takes longest) |
| Y3 | Phone: Add a device. Tablet: scan the QR code with its camera app → Open in the Nomie app | Nomie opens on the tablet's Join screen with the address and code filled in; Join → your phone's data appears |
| Y4 | Desktop: open the relay address in Chrome → Settings → Sync → Join with a code (address filled in) → type the code | Your data appears in the browser |
| Y5 | Tap a tracker on the phone with the tablet open | It appears on the tablet within a few seconds, without touching it |
| Y6 | Tablet screen off (or Nomie in the background); log on the phone; turn the tablet on | The entry arrives right after the tablet comes back |
| Y7 | Phone in flight mode: log two entries; tablet: log one; flight mode off | All three on both, nothing twice |
| Y8 | Edit the same entry on two devices while one is offline, then sync | The later edit wins on both; the other is under Sync → Kept copies, and Restore brings it back on both |
| Y9 | Delete an entry on one device | Gone on the others, and it stays gone after restarting all of them |
| Y10 | Sync → Devices on each | All devices by name, with "last seen" |
| Y11 | Leave the phone overnight with Nomie open, screen off (your usual) | Battery as before; in the morning it catches up in seconds |
| Y12 | Settings → Backup → make a backup and a snapshot | Work as before; restoring a backup on another device doesn't change its sync settings |
| Y13 | Tablet: Sync → Turn off on this device | Its data stays; changes no longer go either way |
| Y14 | Finish a Plan task by logging a note on the phone; on the tablet, change that note's day | The task stays done on both |
| Y15 | Delete 25+ entries at once on one device | The other asks first (Delete here too / Keep them); Delete here too makes a snapshot first (Settings → Backup → On-device snapshots shows "pre-sync-delete") |

## 20c. Round 18 checklist (6.8.0-android.18): tabs and settings sync; joining replaces

**Order matters:**
1. Install Preview 18 on the **phone first** and open it once with the network on. It sends its tabs and settings; the desktop (the web version is already updated) then takes them.
2. On the tablet: install Preview 18 too.

Until a device is updated, it stops with "update Nomie" once the phone has sent its tabs. Nothing is lost.

| # | Check | Pass when |
|---|---|---|
| Z1 | Phone: open Preview 18, wait for "Up to date". Desktop: reload the web version, open the Track screen | The desktop shows exactly the phone's tabs: names, order, the trackers in each in the same order. Its old one-big-Main layout is gone (under Sync → Kept copies there) |
| Z2 | Tablet (Preview 18): Sync → Turn off on this device → Join with a code (scan the phone's QR again) | It first says "This device already has … trackers, … entries, … tabs" with **Back up and replace** / Cancel |
| Z3 | Cancel, then Join again → Back up and replace | Cancel changes nothing. Replace: Settings → Backup → On-device snapshots lists a "pre-sync-join" snapshot; the tablet then shows exactly the phone's trackers, tabs and entries; none of its old template trackers or tabs |
| Z4 | Phone: check that nothing of the tablet's old data came back | No template tabs; the phone's tabs unchanged |
| Z5 | Phone: delete the tablet's leftover template trackers (they arrived on 30 Nov, before this build) | Gone on all three devices, and out of every tab |
| Z6 | Phone: make a tab (e.g. Food), add trackers, reorder the tabs | Within seconds it appears on the tablet and desktop, same place and order |
| Z7 | Tablet: move a tracker from one tab to another | The phone shows the same |
| Z8 | Phone: create a tracker in a tab | On the others it is in that tab, and in Main only if it is in Main on the phone |
| Z9 | Change a tracker's chart (Analytics: bar/line, average) on the phone | The same on the tablet |
| Z10 | A fresh install somewhere (or the desktop in a private window): Join | No question; everything arrives |
| Z11 | Overnight with Nomie open, screen off | Battery as before (nothing runs while hidden) |

## 20d. Round 19 checklist (6.8.0-android.19): sync hardening, nothing new to see

Install over 18 on the phone and tablet (any order). The desktop's web version is already updated.

| # | Check | Pass when |
|---|---|---|
| H1 | Use Nomie as usual on all three for a day | Everything as in Preview 18 |
| H2 | Phone and tablet both open on Track: on the phone add a tracker to a tab; at the same moment on the tablet make a new tab | Both changes end up on both devices |
| H3 | Reorder the tabs on the tablet right after a new tab arrived from the phone | The new order is kept and the arrived tab is still there (Preview 18 silently ignored the reorder) |
| H4 | Dash: edit a widget on the phone while the desktop adds a dashboard | Both stay everywhere |
| H5 | (Optional) A device whose date is set a year ahead: change something there, then set the date back | The other devices keep normal times; an edit of that item elsewhere still wins |

## 20e. Round 20 checklist (6.8.0-android.20): Also Include 2 and quick amounts

**Install on the phone and the tablet before using sync.** A device still on 19 stops with "update Nomie" once the other has 20. The desktop's web version is already updated.

| # | Check | Pass when |
|---|---|---|
| F1 | Tap your existing foods (egg etc.) | The timeline notes look exactly as before |
| F2 | Open Egg's editor → Also Include | "A tap records: #egg #protein(6) …" is shown under the buttons |
| F3 | Make a Breakfast tracker (Save on tap) with Also Include `#egg(2) #toast(1)` | The editor says Egg's amounts are fixed; **Make Egg per item** fixes it, and the preview then counts both eggs |
| F4 | Tap Breakfast | The timeline note holds the foods and each nutrient once, totalled (`#breakfast #egg(2) #toast(1) #protein(…) #calories(…)`). Nutrition tab totals go up by the same amounts |
| F5 | A food by weight: a Value tracker in grams, then + Tracker → Protein → Per 100 g → 2.7 → Insert (and the same for calories) | The include reads `#protein({value}/100*2.7)`; the preview shows the result for the last amount |
| F6 | In that tracker, add a quick amount "My bowl" = 180, Save, then tap the tracker | "My bowl · 180 g" shows above the keypad; tapping it then Save records `…(180)` with the nutrients as plain numbers |
| F7 | Tap the same food again | The keypad starts at 180; the first digit typed replaces it |
| F8 | Type a typo (`#protien(3)`) in an Also Include box | The preview says it isn't one of your trackers |
| F9 | Make two trackers include each other, Save | Save refuses with a message |
| F10 | Light and Dark: the Also Include box, the amount sheet, the quick amount buttons | Readable, nothing cut off |
| F11 | Tap a food on the tablet | The phone shows the same note after syncing |

## 20f. Round 20 numbers (desktop Chromium, not phone numbers; measured, alternating order)

| | Preview 19 | Preview 20 |
|---|---|---|
| Tap → Saved, complex Save-on-tap tracker, 4× throttle (median of 20 taps, 5 runs each) | 91, 101, 101, 97, 88 ms (median 97) | 97, 107, 107, 98, 85 ms (median 98); the "input" step holding Also Include is 22 ms in both |
| Start-up, 3 years of data, 4× throttle, boot ms (median of 3, two runs) | 1051, 1062 | 1048, 1102 (no difference) |
| Energy, quiet, sync on: hidden | 0 wake-ups/min | 0 wake-ups/min, 0 relay messages |
| Unit tests | 880 | 919 (12 of the new ones fail on Preview 19; the others are guards) |
| `include-check.mjs` | fails at the meal (saves `#breakfast #egg(2) #toast(1)` only), no quick amounts | 27/27 |
| Other browser checks | | template, exercise 50/50, plan, task 58/58, tabs, new day 14/14, sync 42/42 local, 41/41 Cloudflare; relay checks 11/11 |

## 20g. Round 21 checklist (6.8.0-android.21): sync no longer stuck after updating

**What happened in 20:** a device still on 19 stopped at the first batch from 20 ("Another device uses a newer Nomie"), as designed, but kept that stop in its sync state. Every later sync returned "blocked" before even fetching, so updating didn't help. Nothing was lost: a stopped device still sends its own changes, and nothing after the stop was applied, so the fixed app applies from there. The tests checked that a device stops, never that it recovers after updating; `scripts/update-check.mjs` now covers that.

| # | Check | Pass when |
|---|---|---|
| U1 | Install 21 on the tablet (and the phone). On the desktop, accept the update prompt (or reload) | |
| U2 | Open Settings → Sync on each | "Up to date" within a few seconds; "Needs attention" is gone |
| U3 | Entries saved on the phone while the others were stuck | Now on the tablet and the desktop |
| U4 | Kept copies | Only if the same item was changed on two devices meanwhile: the older version is there |
| U5 | Save an entry on each device | It shows up on the other two |

Automated (desktop Chromium): `update-check.mjs /tmp/d19 <released 20>` fails (2 of 9: still "Needs attention", entry missing); `update-check.mjs /tmp/d19 dist --via <released 20>` (your route 19 → 20 → 21) 9/9. Unit tests 921 (the new recovery test fails on 20). sync-check 42/42 locally, 41/41 on Cloudflare; relay checks 11/11; include-check passes.

## 20h. Round 22 checklist (6.8.0-android.22): fixed food amounts count per item; positivity no longer turns Awful

| # | Check | Pass when |
|---|---|---|
| P1 | Tap a meal that includes a fixed food with a count (Breakfast `#egg(2) #toast(1)`, Egg `#protein(6) #calories(78)`) | The note counts both eggs: `#protein(15) #calories(236)` with the owner's toast |
| P2 | Tap Egg on its own | `#egg #protein(6) #calories(78)`, as always |
| P3 | Open Egg's and Breakfast's editors | No "fixed" warning, no Make … per item button; the preview counts both eggs |
| P4 | In a tick's editor: + Tracker → Protein | The sheet offers only "Per 1 …" and "No value" |
| P5 | A value tracker in grams with a fixed `#protein(5)`, included as `#oats(50)` in a meal | The meal's preview says Oats' amounts are fixed and how to make them grow; the note adds `#protein(5)` once |
| P6 | Open a tracker you never gave a positivity (an old or imported one), Save without touching Positivity | Positivity shows Neutral; the tracker's entries don't turn red/Awful afterwards |
| P7 | Pick Good in Positivity, Save, reopen | Good is kept |

Automated (desktop Chromium, measured): unit tests 927 (4 new ones fail on 21; the others are guards). `include-check.mjs` 31/31 on this build, 12 failing on 21, including "saving the editor leaves an unset positivity unset" (21 stored `-2`). Template, exercise 50/50, task 58/58, new day 14/14 pass; none of the 185 template trackers is affected (no template includes a tracker with an amount that has its own include). Tap → Saved (complex Save-on-tap tracker, 4× throttle, median of 20 taps, alternating): 21: 83, 85, 83, 85 ms; 22: 87, 77, 88, 79 ms. Boot (3 years of data, median of 3): 21: 1035, 1051 ms; 22: 1066, 1047 ms. Hidden: 0 wake-ups. No sync format change (nothing new is stored).

## 20i. Ready build (6.8.0-android.23 for testing; the renamed final build follows): review fixes

Five read-only reviews covered the whole port (data path, feature logic, trackers and numbers, app life cycle, consistency). Every finding was checked in the code before being fixed; most were reproduced in the released Preview 22 by a browser check that fails there and passes now.

| # | Check on the phone | Pass when |
|---|---|---|
| R1 | Tap the note box, type a word, wait 5+ minutes (or start before midnight, save after), press Save | A menu: "You started this note at …" with **Now: …** and **When you started: …**; each saves once with that time |
| R2 | Same, then close the menu (tap outside or Back) | Nothing saved, the text is still in the box; Save asks again |
| R3 | Type and save within a few minutes | No menu, saved at once |
| R4 | Pick yesterday in the note box's date picker (or change the time), wait 5+ minutes, Save | No menu; saved at the day/time you picked |
| R5 | Type a note on Track, go to Timeline and back, tap the box, wait 5+ minutes, Save | The note is still there and Save asks (with the time you started) |
| R6 | Type a note on Track (don't save), go to Plan and mark a task Done | Back on Track, the note is still in the box |
| R7 | Double-tap Save on a note | One entry |
| R8 | Leave Nomie open on Track overnight; in the morning tap a tracker | The entry is on today |
| R9 | Keypad: 3 + 1.5, Save | 4.5 |
| R10 | Quick amount "My bowl", then type 90 | 90 (not 18090) |
| R11 | Long press a food without a default (Egg) | "Save Note?" shows its nutrients too |
| R12 | A combo ("eat…"): type 0 in one field | `#…(0)` is saved |
| R13 | Open a habit's More Options, Save | Its default stays "No default" |
| R14 | Edit a past note from the Timeline while text waits in the note box | The text stays |
| R15 | Open Templates, a template's preview, Search, Sync | Their bottom edge stays above the gesture bar |
| R16 | (Only without a #water tracker) install Self Care | Water is in ml (250 ml, goal 1500 ml a day) |
| R17 | Switch-over: Settings → Destroy all Data, then Settings → Import Data → your original Nomie backup | No "Items already on this device" question (nothing overlaps on an empty phone); after the restart Main has only what it had in the original Nomie |
| R18 | Plan: swipe the day left and right (anywhere below the day strip, also on an empty day); scroll up and down; swipe over a card | Next day / day before (the strip follows into other weeks); scrolling never changes the day; a swipe over a card opens nothing; a tap still opens it |
| R19 | Log an exercise twice (different weights), Undo the second, log it again | The logger starts from the first session's values, not the defaults |
| R20 | A tracker task: tap it, and while its input is open (or right after Save) choose Didn't do from its menu | One note, the task Done |

Automated (desktop Chromium; measured):

| | Preview 22 | This build |
|---|---|---|
| Unit tests | 927 | 975 (every new test fails on the code before its fix) |
| `input-check.mjs` (new: keypad, quick amount, range 0, `{value}ml`, combo 0, long press, habit default, no trackers.json rewrite) | 1 of 11 | 11/11 |
| `plan-swipe-check.mjs` (new: real touch input; swipes, flick, snap back, scroll, card under the finger, mouse, empty day) | 6 of 17 fail (no swiping) | 17/17 |
| `restore-check.mjs` (new: an original-format backup restored on a fresh install via Settings) | Main gets 4 extra trackers; asks needlessly | 9/9 |
| `note-time-check.mjs` (double tap, midnight tap, box re-created) | 2 copies on a double tap; a tap after midnight dated 23:50 | 19/19 |
| `idle-energy.mjs --sync` (now with a network change while hidden) | fetches from the relay while hidden | 0 relay traffic, 0 wake-ups |
| Other checks | | include 31/31, template 30/30, exercise 50/50, plan 32/32, task 58/58, tabs 16/16, new day 16/16 (answers the time question), sync 42/42; UI sweep with a 24 px gesture bar, Light and Dark: no problems |
| Tap → Saved (complex Save-on-tap tracker, 4× throttle, median of 20, alternating) | 114, 107, 102 ms | 109, 96, 102 ms |
| Start-up (3 years of data, median of 3, alternating) | 1280, 1221 ms | 1131, 1141 ms |
| Sync format | | unchanged: devices on 22 keep syncing with this build |

**Documented, not changed** (each needs a design change or a very rare trigger):
- A store reload at midnight (`bootCoreComponents`) could, in a window of milliseconds, race an edit to the same file.
- Restore writes books outside the ledger lock (matters only if something saves during the restore itself).
- Restore without wiping first: "Use backup version" unions lists (a pick removed later returns), and a note moved to another book after the backup gets its old copy back. Wiping first avoids both.
- Notes created in the full editor (capture expand, journal, calendar "add note") get no computed score or "Saved / Undo" toast; editing a note's time doesn't move its start.
- `{#x.last}` and the last-amount prefill use the last occurrence of a tag in a note, not the total.

## 20l. Gnomon 1.0.1 (build 26): timers on the Track tab

Owner report on 1.0.0 (after a few days of use): a started timer appeared under running timers (the alarm icon) but its button showed no running time until the app restarted; after Stop and Save the button kept counting. Tapping a running timer also offered Start instead of Stop, and Start restarted the clock, losing the time.

**Cause.** `getTrackablesFromStorage` fills `MasterTrackables` in place and returns that same object, and `InitTrackableStore` put it in the store unchanged. Since Preview 3 each Track tab caches its button list while the trackables object is the same (`board-trackables.ts`), so after a timer started or stopped the tab kept its old buttons, with the old `started`. **Fix:** the store gets a copy every time (CLAUDE.md I46). No data or storage change.

| # | Check on the phone | Pass when |
|---|---|---|
| T1 | Install over 1.0.0 | All data there |
| T2 | Tap a Timer tracker → Start | Its button shows the running time at once (no restart) |
| T3 | Tap the running button | The input shows the red Stop button, not Start |
| T4 | Stop → Save | The entry has the time; the button stops counting at once |
| T5 | Start a timer, switch tabs and back, lock and unlock the phone | The button still shows the right running time |

Automated (desktop Chromium, measured): new `board-timer-refresh.spec.ts` (real stores and the real tab cache; 3/3 fail on 1.0.0's code); new `scripts/timer-check.mjs` through the screens, reading what was stored: 11/11, 1.0.0 fails 5. Unit 990/990 (also under TZ=UTC). Smoke, track tabs, exercise 50/50, input, template, include, plan swipe 17/17: all pass. Alternating 1.0.0 / 1.0.1: start-up 1156, 1181 / 1194, 1139 ms (median of 5); tap → Saved 104, 100 / 98, 110 ms; tap → feedback 38, 37 / 38, 38 ms (median of 20). Not checked by automation: the phone (T1–T5).

## 20k. Gnomon 1.0.0 (build 25): the refined logo, the home-screen icon, a tidy version

Replaces build 24 as the final build. Installs over 23 or 24 (same app ID and key); no data or sync format change. Everything in 20j still applies; these are new or changed.

| # | Check on the phone | Pass when |
|---|---|---|
| H1 | Install over 24 (or 23) | The app opens with all data. **The home screen and the app drawer show the new icon** (navy sky, horizon, sun on the left, the gnomon with its one shadow to the right). If your old home-screen icon disappeared, that is expected once: add Gnomon to the home screen again from the app drawer |
| H2 | Look at the icon closely | One shadow only, falling to the right from the gnomon's foot; no dark blob under it, no dark strip down its edge |
| H3 | Themed icons on (Android 13+) | The one-colour gnomon, sun, faint ground and shadow |
| H4 | Settings → Apps → Gnomon (App info) | Version **1.0.0**, no "preview" |
| H5 | In the app: Settings, bottom | "Gnomon · Version 1.0.0 (25)" and "Based on Nomie dn6.8.0… by Happy Data and DailyNomie" |
| H6 | Start the app | The navy launch screen with the new mark (ground on the disc), then the same mark with "gnomon": no jump |
| H7 | Timeline: an entry with `@someone` who has no photo | The chip shows their initials in a coloured circle, not an empty space |
| H8 | Dark theme: a tracker's ⋮ → Stats | The dates under the name ("Nov 1, 2026 - Dec 1, 2026") are readable |
| H9 | A sync join link (relay /join page, "Open in the app") | Still opens Gnomon's pairing |

Automated (desktop Chromium unless noted, measured): unit tests all pass, including the new `android-launch.spec.ts` launcher test (fails on build 24's manifest), `trackable-avatar.spec.ts` (2 of 3 fail on the old component) and `date-range-controller.spec.ts` (1 of 2 fails on the old one); `apk-check.mjs` on the APK 15/15 (build 24: 9 fail); `brand-check.mjs` 21/21 (Preview 23 fails the version lines too); restore, include, input, note time, plan swipe 17/17, template, exercise 50/50, task 58/58, plan, tabs, new day 16/16: all pass; layout sweep with a 24 px gesture bar, Light and Dark: no problems. Start-up (3 years of data, median of 3, alternating): 23: 1095, 1085 ms; 25: 1066, 1046 ms. Tap → Saved (complex Save-on-tap tracker, median of 20, alternating): 23: 92, 82 ms; 25: 87, 82 ms. Not checked by automation: the real launcher's icon cache, themed icons, Android's splash (phone only).

## 20j. Final ready build: Gnomon (6.8.0-android.24)

Everything from 20i, plus R17 fixed on a wiped phone, the exercise prefill after Undo, one Plan task finished once, swiping between days in Plan, and the name and logo. Installs over Preview 23 (same app ID and key); no data or sync format change.

| # | Check on the phone | Pass when |
|---|---|---|
| G1 | Install over Preview 23 | The launcher shows **Gnomon** with the new icon (navy, blue gnomon with an eye, sun); all data is there |
| G2 | Long-press Home → Wallpaper & style → Themed icons on (Android 13+) | Gnomon's icon follows the theme colours (one-colour gnomon, sun and shadow), not a blank or squared icon |
| G3 | Different launcher icon shapes (if your launcher offers them) | The sun and shadow stay inside every shape |
| G4 | Start the app | Navy launch screen with the mark on a lighter disc, then the same mark with "gnomon" under it, then the app: no white or blue flash, no jump |
| G5 | Track with only one tab | "gnomon" in the header where "nomie" was |
| G6 | Settings, bottom | "Gnomon · Version …" and "Based on Nomie by Happy Data and DailyNomie" |
| G7 | Recent apps screen | Label and icon say Gnomon |
| G8 | The web version (relay address) in a browser | Tab title "Gnomon", the new favicon; "Add to Home screen" uses the new icon |
| G9 | Switch-over (R17): Settings → Destroy all Data, Import your original Nomie backup | No "Items already on this device" question; your old awards and plugins come back |
| G10 | R18–R20 (swipe days in Plan, exercise after Undo, a task finished twice) | As in 20i |

Automated (desktop Chromium, measured): unit tests 978 (all pass); `brand-check.mjs` 19/19 (Preview 23: 18 fail); restore 11/11 (now starting with Destroy all Data; Preview 23 fails "asked about items on both sides"); plan-swipe 17/17; include 31/31, input 11/11, note time 19/19, template 30/30, exercise 50/50, plan 32/32, task 58/58, tabs 16/16, new day 16/16, sync 42/42; update-check 23 → 24: entries flow both ways once (the two "old device stops" checks only apply when the sync format changes, which it didn't); UI sweep with a 24 px gesture bar, Light and Dark: no problems. Tap → Saved (complex Save-on-tap tracker, 4× throttle, median of 20, alternating): 23: 85, 93 ms; 24: 88, 92 ms. Start-up (3 years of data, median of 3, alternating): 23: 1032, 1074 ms; 24: 1099, 1057 ms (within run-to-run spread). Not checked by automation: the real launcher, themed icons and Android's own splash rendering (phone only).

## 20b. Round 16 numbers (desktop Chromium, not phone numbers; measured, alternating order)

| | Preview 15 | Preview 16 |
|---|---|---|
| Start-up, 3 years of data, boot ms, sync off (three runs of 5) | 1083, 1095, 1104 | 1101, 1089, 1083 (no difference) |
| Tap → Saved, 4× throttle, sync off (median ms, two runs) | 102, 100 | 107, 99 |
| Main bundle | 2,864,857 B | 2,873,099 B (+8 KB: Settings row, status, boot, early hooks). Engine 33 KB, screen 14 KB, crypto 4 KB: separate chunks, loaded only with sync on |
| Energy, quiet, sync off: hidden | 0 wake-ups/min | 0 wake-ups/min |
| Energy, quiet, **sync on**: hidden | — | 0 wake-ups/min, 0 relay messages; on resume one fetch + the live connection |
| UI sweep (light, dark) | templates, template-preview, template-from-routine sheets end 5 px into the bottom inset | the same (not changed by this round; open) |
| On screen idle, sync on vs off | — | 8 vs 8 wake-ups/min (all from an existing 10 s app timer); the live connection's keep-alive is every 45 s |
| An entry on one device to the other (on screen, local relay) | — | 0.26 s |
| The same through the owner's Cloudflare relay (2026-11-30, desktop Chromium; `sync-check.mjs --relay <url>`: 24/24, conformance 11/11) | — | 0.52 s |

**Round 18 (Preview 17 → 18; desktop Chromium, not phone numbers; measured, alternating order):**

| | Preview 17 | Preview 18 |
|---|---|---|
| Start-up, 3 years of data, 4× throttle, boot ms (median of 3, two runs) | 1145, 1030 | 1057, 1050 (no difference) |
| Tap → Saved (median ms, two runs) | 144, 158 | 150, 105 |
| Energy, quiet, sync on: hidden | 0 wake-ups/min, 0 relay messages | 0 wake-ups/min, 0 relay messages |
| A new tab on the phone on the desktop's Track screen | — (tabs didn't sync) | 0.76 s local relay, 1.0 s through the owner's Cloudflare relay |
| `sync-check.mjs` | 24/24 | 39/39 on the APK's files (local relay); 38/38 through Cloudflare (the relay-disk check runs only locally); conformance 11/11 |

**Round 19 (Preview 18 → 19; desktop Chromium, not phone numbers; measured, alternating order):**

| | Preview 18 | Preview 19 |
|---|---|---|
| Start-up, 3 years of data, 4× throttle, boot ms (median of 3, two runs) | 1142, 1164 | 1168, 1140 (no difference) |
| Energy, quiet, sync on: hidden | 0 wake-ups/min | 0 wake-ups/min, 0 relay messages |
| `sync-check.mjs` | 40/42 with the round-19 checks (the interrupted join stays half done) | 42/42 local relay; 41/41 through Cloudflare; conformance 11/11 |
| Unit tests / long simulation | 871 | 880; `SYNC_SEEDS=1000 SYNC_STEPS=800` passes |
| Tap → Saved | not re-measured: the save path is not touched by this round | |
