# Testing

## 1. Commands

| Command | What it does | When |
|---|---|---|
| `npm test` | All Vitest unit and regression tests (62 files, 326 tests at the time of writing) | Every change; must pass |
| `npm run test:watch` | Vitest in watch mode | While developing |
| `npm run bench` | `ledger-query.bench.ts`: query time for 3,650 / 7,300 / 18,250 logs | Changes to `ledger-tools.ts`, `LedgerStore.query` |
| `node scripts/smoke-web.mjs dist` | Built bundle in headless Chromium: fresh install, boot, Analytics, Settings, Timeline, History. Fails on any page error | After every `npm run build:native` |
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
| | | | | |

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
