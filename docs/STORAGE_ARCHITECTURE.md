# Storage architecture

How Nomie stores data, the rules every change must keep, and where a future backend or sync would fit. The Nov 2026 audit is in `docs/audit/2026-11-25/STORAGE_AUDIT.md`.

## 1. Where data lives

| Data | Where | Notes |
|---|---|---|
| Logs, trackers, people, context, pointers, boards, dashboards, goals, templates, plugins, usage… | **IndexedDB**, database `localforage`, store `keyvaluepairs`, through the LocalForage engine | Each logical file is one key (its path) holding one `JSON.stringify`'d string |
| Preferences (theme, start page, PIN, storage type, onboarded…) | **localStorage** `data/localDB/preferences` | `SideStore` in `Preferences.ts` |
| Device settings (font size, language, timeline options, goal status, capture draft, launch count…) | localStorage, various keys | See audit §2.3 for the full list |
| On-device snapshots (Android) | App-private files folder, `nomie-snapshots/` | Outside WebView storage (§6) |
| Shared backup files (Android) | App cache `exports/`, then wherever the user saves them | |

On Android the WebView origin is `https://localhost`. **IndexedDB and localStorage belong to that origin**: changing `androidScheme` or `hostname` in `capacitor.config.ts`, or the app id, makes all data invisible. These values are frozen (CLAUDE.md I9). Data from a browser install of Nomie is in a different origin and moves only through a backup file (§5).

## 2. Data model

### Paths (a compatibility contract: never rename them)

| Path | Shape |
|---|---|
| `data/books/YYYY-MM-D` | `Array<log>`. One "book" per ~10 days: D is the first digit of the day (`-0` = 1st–9th, `-1` = 10th–19th, `-2` = 20th–29th, `-3` = 30th–31st). `getBookIdFromDate` |
| `data/books/YYYY-MM-D_last` | ISO time of the last save into that book (metadata) |
| `trackers.json`, `people.json`, `context.json`, `trackable-usage.json` | Key/value maps (`createKVStore`) |
| `pointers.json`, `goals.json`, `templates.json`, `locations.json`, `plugins.json`, `pivots.json`, `csv-templates.json`, `writing-prompts.json` | Arrays (`createArrayStore`) |
| `boards.json` (tabs), `dashboards.json`, `awards.json`, `searches.json`, `uoms.json` | Written by their own stores |
| `plan.json` | Day planner (`domains/plan/PlanStore.ts`): `{ schema, activities: { [id]: activity }, tasks?: { [id]: task } }`. `tasks` (round 11, additive): one-time tasks `{ id, text? \| trackerId?+trackerTag?, on, start?, duration?, delays?, emoji?, color?, result?: { kind, at, logId }, created, updated, deleted? }` (`emoji`/`color` from round 12, additive) (`plan-tasks.ts`); a finished task's outcome is an ordinary note in the ledger (`result.logId`), and the task reopens if that note is deleted. Files from before round 11 have no `tasks` |
| `templates.json` (round 14 field) | Your Build templates (array). A template may hold `routines: [{ id, timer: { trackerId, tag }, exercises: [{ trackerId, tag }] }]` (optional; older templates have none). Trackers in a template never hold `started`/`timeTracked` or an exercise's `since` (stripped when stored). Installing never writes `exercise.json` whole: routines are added through the exercise queue (I39) |
| `exercise.json` | Workouts and exercise settings (`domains/exercise/ExerciseStore.ts`): `{ schema, sessions: { [id]: { startedAt, pausedAt?, pausedMs, endedAt?, discardedAt?, routineId?, timer?: { trackerId, tag }, entries, time? } }, recent: { [trackerId]: { logId, at, first } }, settings: { timeTrackerId? }, routines: { [id]: { timer: { trackerId, tag }, exercises: [{ trackerId, tag }], created, updated } }, deletedRoutines?: { [id]: deletedAt } }`. Files from before routines have no `routines` (read as none). `deletedRoutines` (round 10): a deleted routine's id and time, so no restore brings it back; a routine listed there is dropped when the file is read unless saved after that time (I36) |
| `plugins/<pluginId>/<key>.json` | Plugin storage |

### A log (`NLog`, `src/domains/nomie-log/nomie-log.ts`)

Stored fields: `_id` (10 chars), `note`, `start`, `end` (Dates serialised as ISO strings, or ms numbers in old data), `score`, `lat`, `lng`, `location`, `offset` (timezone offset in minutes, 0 = UTC), `modified`, `source`, `pinned`, `exercise` (only on Exercise tracker entries: `{ v, trackerId, tag, measures, sets, units, items: [{ reps?, weight?, duration?, distance? }], workout? }`), **plus any other field found in storage**. The constructor keeps unknown fields. `toJSON()` writes them back.

Derived, never stored: `trackers`, `people`, `context`, `pointers` (tokens parsed from the note by `getMeta()`), `duration`, `startDate`, `endDate`, `_dirty`.

A log is "valid" (shown in views) when it has a note or a location. **Invalid logs stay stored.** Only `query()` hides them.

New logs created in the app go through `prepareLogForSave` → `NLog.fromKnownFields`, so UI state never reaches storage.

## 3. The persistence boundary

```
UI / stores ──► LedgerStore (logs)  ─┐
            ──► KV / Array stores   ─┼─► Storage facade (storage.ts, IStorage) ─► engine
            ──► other stores        ─┘        get / getStrict / put / delete / list
```

- **`Storage` (`src/domains/storage/storage.ts`)** is the only door to persisted data. It picks the engine from `Prefs.storageType` (`local` = LocalForage on Android). Any future backend implements `IStorage` with the same paths and the same JSON values. Then nothing above it changes, and backups stay compatible.
- **`LedgerStore`** owns logs. **All book writes run inside `ledgerLock`** (a mutex, `src/utils/mutex/mutex.ts`) and read the latest stored book inside the lock. Code outside LedgerStore that must rewrite a book uses `LedgerStore.exclusive(task)` (see the mass editor). Hooks and toasts run after the lock is released. Never call `exclusive` from inside a task that already holds the lock.
- **KV/Array stores** keep the whole file in memory and rewrite it on every change. If `init()` fails, writes are refused until a later `init()` succeeds.

## 4. Flows

| Flow | Path through the code | Guarantees |
|---|---|---|
| **Save** | `saveLog` → `prepareLog` (location, score) → `_saveLog`: lock → `getBookWithSync` (stored book, `[]` if new; a book missing from storage but in memory is rewritten from memory; a non-list is never overwritten) → push → `Storage.put` → state → release → `_last` queued → usage, toast, hooks | Overlapping saves keep every log. Works for any date. Resolves `undefined` on failure. The tracker button's badge shows "+N" while saves run and ✓/! only from this result (`pending-saves.ts`). The book is read again inside the lock on purpose (another writer may have changed it); measured at about a third of the write path, kept for safety. |
| **Tracker tap** | `onTrackerTap` → `takeAndSave` (capture box emptied synchronously, restored on failure) → `saveLog` | One tap = one log; a failed write keeps the text. Step timings: `modules/perf/save-timings.ts` |
| **Position added later** | When no position under 2 minutes old was known at save time: one new fix, then `LedgerStore.addLocation(book, ids, loc)`: lock → stored book → set `lat`/`lng`/`location` only on those ids that still exist and have no position → `Storage.put` → state → `onLogUpdate` | Never adds a deleted entry back, never replaces a position, never touches other entries. No fix: the entry stays as saved (as with the old 3 s timeout). |
| **Capture** | `capture-log.svelte` → `saveThenClear(saveLog, clear)` | Text cleared only after a successful save. The draft is kept in localStorage until then (`capture-draft.ts`). |
| **Update** | `updateLog(log, previousEnd)` in the lock: write the destination book, then remove the log from the previous book | A failed second write duplicates, never loses. |
| **Inline edit** | `onLogNoteChange` (per-log 200 ms debounce) → `updateLog`. `flushPendingNoteChanges()` on background | Edits of different logs never cancel each other. |
| **Delete** | `deleteLogs` in the lock, book by book, state updated after each successful write | Resolves after the writes. Rejects on failure. |
| **Import (logs)** | `LedgerStore.import` → `LedgerImporter` in the lock. Duplicates are detected by `hash()` (note + start + end + lat + lng) | Existing rows and fields are kept. |
| **Restore (backup archive)** | `importStorage` → `importStorageArchive` → (Android) safety snapshot → `writeStorageArchive` → per file `smartMerge` (use the backup version) or `addMissing` (keep this device, default) | Never drops data silently. Errors are reported per file. Not transactional across files, which is why the safety snapshot exists. |
| **Backup** | `exportStorage` → `buildStorageArchive` (`getStrict` for every path; failures reported) → web: download. Android: `deliverNativeBackup` → "Save to a folder" (`saveExportFileToDocument`: system picker, copy, read back, SHA-256) or "Share with an app" (`shareExportFile`) | Android: "saved" only when the copy in the chosen folder matches byte for byte; after sharing, Nomie asks, because Android cannot report whether the other app kept the file. |
| **Snapshots** | `snapshot-scheduler.ts` → `snapshots.create` → `writeVerified` | See §6. |

## 5. Backup format and moving data

- Format: `{ format: 'nomie-storage-archive', schema: 1, version, created, counts: { files, logs }, files: { <path>: <value> }, local: { allow-listed localStorage settings } }`. It is plain JSON with the same paths as storage. Detection is by shape (`isStorageArchive`), never by version string.
- Never included: the PIN, the storage type, AI keys, server tokens (`backup/local-settings.ts`).
- **From the browser version to Android:** in the browser, Settings → Backup Data saves `nomie-backup-….json`. Copy it to the phone. In the app, Settings → Import Data → pick the file → Restore. CSV and older Nomie formats go through the same Import Data screen.
- **Out of Nomie:** the same backup file, or Download CSV.

## 6. On-device snapshots (Android)

- **What:** complete backups in the standard format above, written automatically into the app's private files folder (`nomie-snapshots/`).
- **When:** at start and on resume when the newest is more than 20 h old. After 50 log changes, at most hourly. Before every restore and before "delete everything". On demand (Settings → Backup → On-device snapshots).
- **How it stays safe:** written as `.partial` in chunks, read back, SHA-256 checked, then renamed. The name carries time, reason, log and file counts, and the full hash, so there is no index file to damage. Leftover `.partial` files are deleted at start. A snapshot is refused if any stored file cannot be read. An empty Nomie is never snapshotted over snapshots that have logs.
- **Retention:** the newest 7, the newest of each of the last 8 weeks, the snapshot with the most logs (the "last known-good"), and the newest one.
- **Restore modes:** "Use backup version" merges deeply (`smartMerge`, via `mergeFile`: in `exercise.json` a routine and in `plan.json` a task on both sides is taken whole from the side saved last, so a routine's exercise list or a task's day and outcome are never merged). "Keep this device" (`add-missing`) adds what only the backup has: per key for most files, per item inside `plan.json` (activities, tasks) and `exercise.json` (sessions, routines, recent) with `addMissingFile`; an item on both sides stays the device's, whole. Unfinished workouts from a backup are not added.
- **Start-up check:** if Nomie has no books but a snapshot has logs, the app offers to restore the last known-good snapshot.
- **What snapshots protect against:** the WebView's IndexedDB or localStorage being evicted, cleared or damaged; a bad restore or import; an accidental "delete everything"; a bug that corrupts data (you can go back up to 8 weeks).
- **What they do NOT protect against:** uninstalling the app, Android Settings → Apps → Nomie → Clear storage/Clear data, a factory reset, a lost or broken phone. All of these delete the private folder together with the snapshots. **Only a backup file saved outside the app protects against these.** Use Backup Data and save to Files, a computer or cloud storage regularly. Android cloud backup is deliberately off (`allowBackup=false`), because a partial restore of WebView files can leave IndexedDB inconsistent.

## 7. Safe modification requirements

Before merging any change that touches storage:

1. Paths, field names and formats stay as they are (CLAUDE.md I4, I5, I7, I8). Add fields; don't rename or remove them.
2. Book writes go through `LedgerStore` or `LedgerStore.exclusive`.
3. A new persisted store uses `createKVStore` or `createArrayStore` (so it is in backups and has the load guard), and gets a backup round-trip test in `backup-roundtrip.spec.ts`.
4. A regression test fails on the old code and passes on the new code.
5. Anything that deletes or overwrites user data on purpose takes a safety snapshot first (`safetySnapshot`).
6. No change to the engine, database names or origin without the owner's approval and a reviewed migration plan (audit `STORAGE_AUDIT.md` §9 is the template).

## 8. Future: another backend, or sync

- **A new backend** (for example native SQLite, not approved): implement `IStorage` in `engines/<name>/`, keep paths and values byte-identical, run the same contract tests against both engines, and migrate with the verified-copy plan in the audit (§9). LocalForage stays untouched as the fallback.
- **Sync** (rounds 15–16, Settings → Data → Sync; spec `docs/specs/SYNC.md`, CLAUDE.md I40): an optional layer behind the Storage facade, as planned here. It never changes these paths or values. Its own keys, all additive and per device:

  | Key | Content |
  |---|---|
  | `sync/config` | `{ v: 1, relayUrl, secret, deviceName, since }`. **The group secret**: never in backups, snapshots or restores |
  | `sync/state` | `{ deviceId, lastSeq, outSeq, clock, joined, held?, blockedAt?, devices?, announcedAt? }` |
  | `sync/idx/<path>` | `{ itemKey: [hash \| null, clock] }` (null = deleted; kept so nothing comes back) |
  | `sync/out/<n>` | `{ changes: [{ p, k, c, b, v? , d? }] }` not yet confirmed by the relay |
  | `sync/applying` | The index entries of an apply in progress; finished at the next start after a crash |
  | `sync/held` | A held batch (many deletes) waiting for the owner |
  | `sync/kept` | Kept copies: versions replaced by another device's newer change |
  | localStorage `nomie-sync-dirty` | Paths written but not yet checked |
  | localStorage `nomie-sync-on` | `'1'` while sync is on: writes are marked from the first moment of start-up |

  **Relay protocol v1** (`relay/core/relay.mjs`; any host that passes `relay/conformance/suite.mjs` works):

  | Call | |
  |---|---|
  | `GET /v1/info` | `{ protocol: 1, live, maxBatchBytes, maxRequestBytes, maxPage, maxAppend, … }` |
  | `POST /v1/g/<group>` | Create (Bearer token; the relay keeps its SHA-256). Same token again: 200; another: 409 |
  | `GET` / `DELETE /v1/g/<group>` | Status `{ lastSeq, first, snapshot }` / delete the group |
  | `POST /v1/g/<group>/batches` | `{ batches: [{ id, data }] }` → `{ seqs }`. Idempotent by id |
  | `GET /v1/g/<group>/batches?after=n&limit=m` | `{ batches: [{ seq, id, data }], more, first }` |
  | `PUT` / `GET /v1/g/<group>/snapshot` | In parts (`?upTo&part&parts&upload`); visible when complete |
  | `GET /v1/g/<group>/live` | WebSocket, subprotocols `nomie-sync-v1` + `t.<token>`; messages `{ seq }`; `ping` → `pong` |
  | `GET /join` | The pairing page (reads `#<code>` in the browser) |

  Inside `data` (decrypted): `{ v: 1, dev, name?, at, changes: [{ p: path, k: item key, c: clock, b?: base clock, v?: value, d?: 1 }] }`. Envelope: `n1[z].<iv>.<ciphertext>` (base64url; `z` = deflate-raw first), AES-256-GCM, additional data `nomie-sync-v1|<group>|batch|<id>`. Keys: HKDF-SHA256 of the 16-byte secret, salt `nomie-sync-v1`, info `group` (128 bits, base32 lowercase), `token` (256 bits, base64url), `key`. Pairing code: the secret in Crockford base 32, 26 characters.

  `sync/…` is never in a backup or snapshot, and a restore never writes it. The old CouchDB and Nomie Server engines stay hidden and untouched.
- **The old engines:** the CouchDB engine (`engines/pouchdb/`) and the Nomie Server engine (`engines/nomie-server/`) are still in the code, isolated.
