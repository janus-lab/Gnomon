# Nomie 6: Storage, Data Flow and Storage Architecture Audit

Labels: **[VERIFIED]** seen in code, a run or a probe · **[ASSUMPTION]** not yet confirmed on a device · **[PROPOSED]** recommendation only. Paths are relative to `src/` in `dailynomie/nomie6-oss@5c493fbf` unless stated otherwise.

---

## 0. Summary

1. **[VERIFIED]** The default data store is **not PouchDB**. The `local` engine, which is the default and the only one most users have, is **LocalForage → IndexedDB**. Each logical file, such as `trackers.json` or `data/books/2026-11-2`, is stored as one `JSON.stringify`'d string. PouchDB is only the backend of the optional "CouchDB sync" engine.
2. **[VERIFIED]** Even so, **every user creates a PouchDB database at module import**. The object literal in `domains/storage/engines/pouchdb/engine.pouchdb.ts:35` runs `new PouchDB('nomie6-pouch', …)`, and `storage.ts` imports that module for everyone.
3. **[VERIFIED]** The worst data-loss risks are **in the application logic, not the storage engine**. Whole-file read-modify-write happens with no lock (lost updates, confirmed by probe P2). `deleteLogs` does not await its writes (P1). A backdated save into an unloaded period throws (P3b). A failed save still clears the user's typed note (code path). Rewrites silently drop logs with an empty note and any fields the app does not know about (P4, P5). **Replacing the engine would fix none of these.**
4. **[VERIFIED + ASSUMPTION]** On Android the engine-level risks are: (a) WebView storage can be evicted or cleared, and `navigator.storage.persist()` is often a no-op in a WebView; (b) IndexedDB defaults to `relaxed` durability since Chromium 121; (c) a change of origin (scheme or hostname) makes all data invisible. The current backup is a browser download, which **does nothing inside a Capacitor WebView**, yet the app still records the backup as done.
5. **Recommendation:** **Approach C, hybrid and phased.** Harden the logic first. Ship Android on the existing LocalForage engine unchanged. Add automatic native snapshots outside WebView storage. Then, behind a decision gate, add a **native-SQLite key-value engine that implements the existing `IStorage` interface**. It keeps the same paths and JSON documents, so the data model does not change. PouchDB stays, only for CouchDB sync. Native SQLite **is technically justified** on Android, but as a durable home for the existing documents. It is not a relational redesign, and it is not the first step.

---

## 1. Complete data-flow map

```
                               ┌──────────────────────────── UI (Svelte) ───────────────────────────┐
                               │ capture-log.svelte  board buttons  timeline  history  dashboard   │
                               │ stats/stats2  analytics(Plotly)  goals  settings  plugins(iframes) │
                               └──────┬───────────────┬────────────────┬───────────────┬───────────┘
                                      │saveLog/update │query(...)      │upsert/remove  │localStorage
                                      ▼               ▼                ▼               ▼
  ┌──────────────── LedgerStore (domains/ledger/LedgerStore.ts) ───────┐  ┌── KV/Array stores ───────┐ ┌─ LS stores ──────────────┐
  │ in-memory state.books {bookId: NLog[]} (grows, never evicted)      │  │ store/KVStore.ts         │ │ store/LSStore.ts         │
  │ _saveLog: getBookWithSync → push → Storage.put(book)               │  │ store/ArrayStore.ts      │ │ SideStore (Preferences)  │
  │           setTimeout(1ms) Storage.put(book_last)  (not awaited)    │  │ whole-file rewrite on    │ │ BackupStore, LaunchCount │
  │ updateLog: getBook(new)+getBook(prev) → putBook×2 (Promise.all)    │  │ every upsert/remove      │ │ locate cache, PWA state  │
  │ deleteLogs: update(forEach(async…)) → NOT awaited                  │  └───────────┬──────────────┘ └──────────┬───────────────┘
  │ query: ledgerTools.query → getBook per bookId (fresh) → merge      │              │                           │
  │ import: LedgerImporter → getBook/saveBook per book                 │              │                           │
  └───────────────────────┬────────────────────────────────────────────┘              │                           │
                          │ ledgerTools (ledger-tools.ts)                             │                           │
                          ▼                                                           ▼                           ▼
              ┌──────────────── Storage facade (domains/storage/storage.ts) ──────────────────┐        window.localStorage
              │ get/getStrict/put/delete/list/convertPath  → getEngine() by Prefs.storageType │   (origin https://localhost
              │ Storage.local.* → localStorage['storage/*']                                   │    on Capacitor Android)
              └────────┬───────────────────────────┬────────────────────────────┬─────────────┘
                       ▼                           ▼                            ▼
       LocalForageEngine ('local')       PouchDBEngine ('pouchdb')     NomieServierStorage ('nomie-server')
       localforage default instance      db 'nomie6-pouch' (opened      REST fetch to user server;
       IndexedDB db 'localforage',       for EVERYONE at import),       disabled in selector
       store 'keyvaluepairs',            docs {_id: path, data},
       value = JSON string               live sync → CouchDB (opt.)
                       │
                       └── separate: localforage.createInstance({name:'log-cache'}) — legacy log cache (read/clear only)

  Side channels:  export (import-export.ts buildStorageArchive → download.json → js-file-download blob/anchor)
                  restore (selectFile <input type=file> → importStorageArchive → writeStorageArchive → Storage.put)
                  CSV export (Web Worker), CSV import, legacy N1–N5 importers (modules/import/*)
                  plugins: iframe postMessage → Storage.get/put('plugins/<id>/<key>.json'), createNote → saveLog
                  network: ArcGIS geocode, OSM tiles, AI providers, plugin iframes, template URLs, CouchDB, Nomie API
```

### 1.1 Boot sequence [VERIFIED]

1. `main.ts` calls `pwService.initialize()`, which registers the service worker in production builds. It then creates `App`.
2. `App.svelte` `onMount` → `boot()` → `bootNomie($Prefs)` (`BootStore.ts`) → `Storage.onReady` → PIN lock (if set) → `LedgerStore.init()` (a no-op) → `InitTrackableStore()`. That reads people, trackers, context and pointers in parallel and runs **startup repairs that write back** (`repairPrefixedTrackerKeys`, `normalizePersonKeys`, `repairPrefixedPointerTags`, and the array→map context migration with an `upsert` per item).
3. `bootCoreComponents` **fires without awaiting** `loadToday`, `initUniboardStore`, `LocationStore`, `TemplateStore`, `UsageStore`, `GoalStore`, `PivotStore`, `SearchStore`, `WritingPromptStore` and `initAwardStore`.
4. `rebuildUsageOnNewVersion` runs once for each app version. It **queries 5 years of logs** (`usage-rebuild-on-upgrade.ts:6`, `DAYS_BACK = 365*5`) and keeps all of them in `state.books`.
5. A separate `$effect` (`App.svelte:155-191`) calls `Storage.init()` (LocalForage: `navigator.storage.persist()`) and `locate()`. The effect reads `$Prefs`, so in runes mode **it re-runs on every Prefs change**. That is verified from the code and Svelte 5 semantics, not observed at runtime. With the PouchDB engine, each re-run would call `startSync` again.
6. `PluginStore.init`, built-in plugins, plugin preference listeners, `registerChartOptionsListener` and `autoCleanupPlugins` follow.
7. There is **no lifecycle handling**: no `visibilitychange`, `pagehide`, `freeze` or `resume` listeners anywhere. `PWAService` only listens for `beforeunload` to clear a timer. Day rollover is a 2-minute `setInterval` (`App.svelte`, `todayCheckPeriod`).

---

## 2. Storage instances

### 2.1 PouchDB [VERIFIED]

| Instance | Location | Notes |
|---|---|---|
| `new PouchDB('nomie6-pouch', {auto_compaction:true})` | `engines/pouchdb/engine.pouchdb.ts:35` | Created at module import for **all** users, which means an IndexedDB database `_pouch_nomie6-pouch` exists even for local-only users. |
| Re-created on IDB transaction error | `engine.pouchdb.ts:199` (`getFullDoc`) | Retries once, then returns `null` |
| Test connection | `engines/pouchdb/pouchdb.svelte:100` (`new PouchDB(connection, testOptions)`) | Remote URL only |
| Sync | `PouchDB.sync(dbKey, url, {live:true, retry:true, batch_size:10})` (`engine.pouchdb.ts` `startSync`) | Pull changes call per-path `changeListeners`. Credentials come from `Storage.local.get('pouchdb-remote')` and are stored in plain `localStorage`. |

**[VERIFIED]** Reachability: `switchStorage` (`settings-functions.ts`) only accepts `'local'` or `'firebase'`, and otherwise shows `alert("Error: … is not valid")`. The PouchDB engine is selectable during onboarding and in the storage menu (`advanced: true`). Users who chose it keep using it, because `storageType` is persisted in Prefs.

### 2.2 LocalForage [VERIFIED]

| Instance | Location | Stores |
|---|---|---|
| Default instance (db `localforage`, store `keyvaluepairs`) | `engines/localforage/engine.localforage.ts` | **All user data** for the `local` engine. Values are `JSON.stringify(content)` strings keyed by path (see §3). |
| `localforage.createInstance({name:'log-cache'})` | `domains/ledger/ledger-cache.ts:8` | Legacy cache of logs keyed `YYYY-MM-DD/<id>`. `saveLogToCache` is **imported but never called**, and `deleteLogFromCache` runs only when `storageType()=='firebase'`. It is read by `log-cache/log-cache-modal.svelte` and cleared by `deleteEverything`. **Effectively dead.** |
| Direct `localforage.clear()` | `settings/settings-functions.ts:118` | Part of "Delete everything" |

### 2.3 `localStorage` keys [VERIFIED] (origin-scoped)

| Key | Owner | Content | Backed up? |
|---|---|---|---|
| `data/localDB/preferences` | `SideStore` in `domains/preferences/Preferences.ts:55` | **All preferences**, including `storageType`, `onboarded`, `usePin` (plain text), AI service keys (encrypted only if a PIN is set), theme, `alwaysLocate` and more | Yes, through the allow-list. PIN, storage type and AI keys are excluded (`backup/local-settings.ts`). |
| `storage/pouchdb-remote`, `storage/firstBook`, `storage/*` | `Storage.local` (`storage.ts:193-203`) | CouchDB credentials, first-book cache | No |
| `/goal-status`, `timeline-settings` | `createLSStore` | Goal status, timeline options | Yes (allow-list) |
| `fontSize`, `n4-lang` | `store/lang.ts`, device store | Device settings | Yes (allow-list) |
| `last-backup-date` | `domains/backup/BackupStore.ts:9` | Timestamp of the last "successful" backup | No |
| `usage-rebuilt-version`, `launchCount`, `last-known-board`, `main-board-seen-trackers`, `last-dash-index`, `recent-emojis`, `loc-cache`, `last-plugin-cleanup-date`, `last-plugin-cleanup-log`, `nomie_pwa_update_state`, `nomie-server-url`, `nomie-server-token` | various | Device or session state. `nomie-server-token` is a credential. | No |

**[VERIFIED] Critical coupling:** the choice of engine (`Prefs.storageType`) and `onboarded` both live in `localStorage`. If `localStorage` is lost while IndexedDB survives, the user is sent back to onboarding with an empty-looking app. The data is still there but no longer reachable through the UI, and the user may start writing new data on top of it.

### 2.4 Logical files (paths) stored by the engine [VERIFIED] (`paths.ts`)

| Path | Shape | Writer |
|---|---|---|
| `data/books/YYYY-MM-D` (D = first digit of the day, so about 10-day books: `…-0` = days 01–09, `…-1` = 10–19, `…-2` = 20–29, `…-3` = 30–31) | `NLog[]` | LedgerStore, LedgerImporter, mass editor, restore |
| `data/books/YYYY-MM-D_last` | ISO string (last-update time) | `_saveLog` (fire-and-forget) |
| `trackers.json`, `people.json`, `context.json` | KV maps | `createKVStore` |
| `pointers.json`, `goals.json`, `templates.json`, `locations.json`, `plugins.json`, `pivots.json`, `csv-templates.json`, `writing-prompts.json` | arrays | `createArrayStore` |
| `trackable-usage.json` | KV map | `UsageStore` (`createKVStore`) |
| `uniboards.json`, `dashboards.json`, `awards.json`, `searches.json`, chart options | mixed | Direct `Storage.put` in their stores |
| `plugins/<pluginId>/<key>.json` | any | Plugin bridge (`plugin-loader.svelte:256-292`); `plugin-dedup.ts` can delete these |
| `uoms.json`, `backup-settings.json`, `last-usage.json` | mixed | UOM editor, legacy |

**[VERIFIED] The paths are a compatibility contract.** They appear in every backup archive (`N6StorageExport.files`), and CouchDB `_id`s equal the paths. The reverted guardrails say the same: never rename storage keys or databases. Any new engine must keep the same path namespace.

---

## 3. Read, write, update and delete operations

### 3.1 Engine-level semantics [VERIFIED]

| Operation | LocalForage engine | PouchDB engine |
|---|---|---|
| `get(path)` | `getItem` → `JSON.parse`. **Rejects** on an IDB error. A corrupt string throws a `JSON.parse` error. | `getFullDoc`. **Swallows every error and returns `null`** (`engine.pouchdb.ts:224` `catch (e) {console.log("get error")}`) |
| `getStrict(path)` | Falls back to `get` (no separate strict path) | Throws on anything other than 404 |
| `put(path, v)` | `setItem(path, JSON.stringify(v))`. One IDB `readwrite` transaction, which is atomic per key. | `getFullDoc`, then `db.put({...exists, _id, data})`. **The write is returned without await inside try/catch**, so the catch, which only shows an error, never runs (fixed in reverted `9eda5cf8`). A missing `_rev` (because `getFullDoc` returned `null`) leads to a 409 conflict reject. |
| `delete(path)` | `removeItem` | `getFullDoc` then `remove` |
| `list()` | `keys()` (every key) | `allDocs()` ids |
| Durability | IDB `relaxed` by default since Chromium 121 (Chrome blog). `complete` fires once the data reaches the OS buffer. | same (IDB underneath) |

### 3.2 Application-level writes and whether they are awaited [VERIFIED]

| Call site | Awaited? | Error handling | Concurrency |
|---|---|---|---|
| `LedgerStore._saveLog` → `Storage.put(book)` (`LedgerStore.ts:363`) | yes | Rethrown as `new Error(e.message)` | **No lock.** Read-modify-write of the whole book. Lost update confirmed (P2). |
| `_saveLog` → `Storage.put(book_last)` (`:372-377`) | **no** (`setTimeout` 1 ms) | none (unhandled rejection) | — |
| `saveLog()` wrapper (`:616-633`) | — | **Catches and shows `Interact.error`, then returns `undefined`. It never rethrows.** | — |
| `capture-log.svelte:243-246` `logSave` | yes | **Always clears the input after `saveLog` resolves, even when the save failed**, so the typed note is lost | — |
| `updateLog` (`:194-262`) | Returns `Promise.all` of 1–2 `putBook` calls | Rejection reaches the caller. **Not atomic across 2 books.** If the second write fails, the log is duplicated or lost. | No lock |
| `onLogNoteChange` (`:735-744`) | Debounced 200 ms | Earlier callers' promises never resolve | Changes made in the last 200 ms are lost if the WebView is killed |
| `deleteLogs` (`:441-490`) | **no**: `Object.keys(targets).forEach(async …)` inside `update()`; `promises` is still empty when `await Promise.all(promises)` runs | Write errors are unhandled. `onLogsDeleted` gets `[]`. | Races with any save that follows (confirmed by P1) |
| `LedgerImporter.import` (`ledger-importer.ts`) | yes, sequential per book | Per-book `.catch`, then `alert()` | Dedup by `hash()` in O(n·m) |
| `KVStore` / `ArrayStore` `_write` | yes | Rejects to the caller | Last-writer-wins on the whole file. Mostly safe because memory is the source of truth and IDB keeps transactions in creation order (an assumption about LocalForage ordering). |
| `KVStore._write` | — | — | **Mutates the in-memory store** with `itemSerializer` output (`store/KVStore.ts`, `_write`) |
| Startup repairs (`TrackableStore.ts:77-100`) | yes | Unhandled | A failed read that comes back as `null` would be "repaired" and written back as an empty or near-empty file. With the PouchDB engine, `get` returns `null` on IDB errors. |
| Plugin `setStorageItem` (`plugin-loader.svelte:281-292`) | yes | `console.error` only; the plugin is still told it succeeded | — |
| `deleteEverything` (`settings-functions.ts:91-130`) | yes | Shows an alert | Deletes all engine files, `localforage.clear()`, the log cache and **`localStorage.clear()`** |

### 3.3 Reads that silently change data [VERIFIED]

- `ledgerTools.getBook` (`ledger-tools.ts:186-195`) maps every row to `new NLog()` and **filters out `!isValid()`**, meaning logs with an empty note and no `lat`/`lng`. Any later rewrite of that book (`updateLog`, `deleteLogs`, import, mass edit) **permanently deletes** those rows (probe P4).
- The `NLog` constructor (`nomie-log.ts:60-95`) copies only known fields. **Unknown fields**, such as fields from plugins, the API or a future version, **are dropped when the book is rewritten** (P5). `offset: 0` (UTC users) is replaced by the device's offset (`:87`, `starter.offset || …`).
- `getMeta()` (`nomie-log.ts:264`) uses `Object.assign`s to attach `trackers/people/context/pointers/duration/startDate/endDate` to the instance. These fields **are then persisted** whenever a meta'd instance is saved, about 2–3× the JSON size (P5: a 507-byte record). `_dirty: true` is also persisted for rows that came from state.
- `ledgerTools.query` returns `undefined` when it catches an error (`ledger-tools.ts:460`). `LedgerStore.query` then reads `ledgerResults.books` and throws a `TypeError`.

### 3.4 Error-handling and retry inventory [VERIFIED]

- No retries anywhere except PouchDB sync (`retry: true`) and a single retry when PouchDB re-creates its IDB connection.
- No write queue, no mutex, no journal and no checksum.
- `Storage.init()` catches engine errors and offers "Restart with Local Storage", which **switches the engine and hides the old data**.
- `getHash()` (`LedgerStore.ts:425-431`) calls `.reduce((a,b)=>a+b)` without an initial value, so **every `_saveLog`, `query` merge and `updateLog` throws while `state.books` is empty** (P3). In normal use `loadToday` fills it first, but a very early save, a plugin `createNote` or an API call can hit this.

---

## 4. Export, backup, restore and import [VERIFIED]

| Mechanism | Code | Android (Capacitor) status |
|---|---|---|
| Full backup | `import-export.ts` `buildStorageArchive` reads `Storage.list()` → `getStrict` for each file → archive `{format:'nomie-storage-archive', schema:1, version, created, counts, files, local}` | The logic is fine. **The delivery is broken on Android:** `download.json` → `js-file-download` (blob URL plus `<a download>`) does nothing in Android WebView unless a native `DownloadListener` handles it. Capacitor does not handle blob downloads by default (an assumption, to confirm on a device). **`generateBackup` marks the backup as confirmed anyway** (`BackupStore.ts:36`), so the reminder stops while no file exists. |
| Restore | `importStorage` → `selectFile('.json,.csv')` (hidden `<input type=file>`) → shape detection → `importStorageArchive` → `writeStorageArchive` (merge or add-missing for each file through `smartMerge`/`addMissing`) | `<input type=file>` works in Capacitor's WebChromeClient (an assumption, to confirm). `selectFile` **never resolves if the user cancels**. Restore is **not transactional**: a partial failure leaves a mix of old and new data. That is reported, not rolled back. |
| Template install | `templates-svelte-helpers.ts:151` `importStorageArchive(backup,{silent:true, addMissingOnly:true})` | OK. Templates are bundled under `/templates/*.json`. |
| CSV export | `modules/export/csv.ts` + `csv-column-worker.ts` (Worker) | Has the same download problem |
| CSV import, N1–N5 legacy imports | `modules/import/*`, `domains/import/csv/*` | Go through `LedgerStore.import` and inherit the `getBook` filtering |
| Legacy JSON export | Removed in the reverted PR (`STO-12`). Not present on master. | — |
| Tests | `backup-roundtrip.spec.ts`, `smart-merge.spec.ts`, `storage.spec.ts` | Cover the archive logic using an in-memory fake engine. They do **not** cover the real engines, downloads or ledger writes. |

## 5. Migrations and compatibility [VERIFIED]

- **There is no schema version** in the stored data. Compatibility relies on shape detection and repair at startup:
  - KVStore array→map conversion on `init` (`store/KVStore.ts`, `init`), which writes back.
  - Context array→map (`TrackableStore.ts:86-100`), prefixed tracker keys, person keys, pointer tags (`TrackerStore.ts`, `PeopleStore.ts`, `pointer-store.ts`).
  - `normalizeContextFile` when restoring (`import-export.ts`).
  - Usage rebuild for each app version (5 years).
- Backup archive `schema: 1`. Archives made before Oct 2026 have no `format` field and are detected by shape.
- **Compatibility requirements for any new engine [PROPOSED as hard constraints]:** keep the same path keys and the same JSON value shapes. Keep exporting `nomie-storage-archive` schema 1, so a backup made on Android restores in the PWA and the reverse. Never rename `nomie6-pouch` or the `data/` root. Keep the `localforage` database untouched until a verified migration has happened, and keep it for N releases after that.

## 6. Probe results (untracked Vitest probes in the disposable worktree) [VERIFIED]

File: `fork-build/src/__audit_probes__/ledger-probes.spec.ts`. The `Storage` facade is replaced by an in-memory fake with optional write latency. Everything else is the real `LedgerStore` and `LedgerTools`.

| # | Scenario | Observed |
|---|---|---|
| P1 | `deleteLogs([log])` with 50 ms write latency | Resolves with `[]` **before any write**. The log is still in storage when the promise resolves, and the write lands later. |
| P2 | Two `saveLog` calls at the same time into the same book (30 ms latency) | Stored notes: `['existing', 'B']`. **Log "A" was lost** without any error. |
| P3 | `_saveLog` while `state.books` is empty | `TypeError: Reduce of empty array with no initial value`. Nothing is saved. |
| P3b | Backdated `_saveLog` into an empty book that is not loaded, while state holds other books | `TypeError: Cannot read properties of undefined (reading 'length')` (`LedgerStore.ts:353`). **Nothing is saved.** Through `saveLog` the error is swallowed, and the capture UI clears the input. |
| P4 | `updateLog` on a book that also holds an empty-note log | The empty-note log is **deleted** from storage |
| P5 | Rewriting a book that holds `{offset:0, customField:42}` after `getMeta()` | `customField` is dropped, `offset` becomes −120 (the device offset), and `trackers, people, context, pointers, duration, startDate, endDate` are persisted (507 bytes) |
| P6 | `ledgerTools.query` over 365 days | 3,650 logs take 109 ms; 7,300 logs take 513 ms (4.7× for 2× the data, which is quadratic). Measured on x86 desktop Node. A phone will be slower. |

## 7. Remote services and browser APIs that persistence depends on [VERIFIED]

- **PocketBase:** a dependency that is **never used**. It is not the "Nomie Server" engine, which is plain `fetch` to `${apiUrl}/api/*` with a token kept in `localStorage`.
- **CouchDB** (optional sync) and **Nomie Server** (disabled). No other remote persistence exists. The local engine works fully offline.
- **IndexedDB** (LocalForage and PouchDB), **localStorage** (preferences and device keys), `navigator.storage.persist()`, **service worker** caches (assets only; the Workbox `api-cache` pattern covers `api.*` and `localhost:` URLs).

---

## 8. Storage architecture comparison (Stage 4)

### 8.1 Facts that drive the decision

| Fact | Source |
|---|---|
| Capacitor's storage guide: localStorage *"must be considered transient… the OS will reclaim local storage from Web Views if a device is running low on space"*. On Android, persisted storage is available for IndexedDB. | capacitorjs.com/docs/guides/storage [VERIFIED doc] |
| `navigator.storage.persist()` is reported not to work in Capacitor Android | ionic-team/capacitor#7594 [ASSUMPTION: anecdotal] |
| A real Capacitor app lost its whole WebView IndexedDB on Android. Fixed by keeping backups in a separate native SQLite store and refusing to overwrite good data with empty state. | super-productivity #7892/#7901 [ASSUMPTION: a comparable case, not Nomie] |
| IDB default durability is `relaxed` from Chrome and WebView 121 | developer.chrome.com blog [VERIFIED doc] |
| Changing `androidScheme` or `hostname` changes the origin, and the web data becomes inaccessible | Ionic blog (Chrome 117), Capacitor config docs [VERIFIED doc] |
| `@capacitor-community/sqlite` **8.1.1**, peer `@capacitor/core >=8.0.0`, maintained by Robin Genz (Capawesome), updated 2026-11-23, about 263k downloads a week. Always ships **SQLCipher** (`net.zetetic:sqlcipher-android:4.17.0`), even for unencrypted databases, which carries an export-compliance note. It supports transactions (`beginTransaction`/`commit`/`rollback`) and Android minSdk 24. Its web build uses `jeep-sqlite` (sql.js stored in IndexedDB through localforage). | npm registry, the plugin's GitHub page, cap-probe `build.gradle` [VERIFIED] |
| The Nomie data model is a **document or key-value store of whole JSON files**. No query is pushed down to storage: every query loads whole books into JS. | §2–3 [VERIFIED] |

### 8.2 Options

**A. Capacitor + existing LocalForage/PouchDB, hardened**
- *Reliability:* the logic fixes (write queue, awaited deletes, failure-safe saves, no silent filtering) remove every confirmed loss path in §6.
- *Durability:* still WebView storage, so it can be evicted or cleared, has relaxed durability, and is tied to the origin. It can be mitigated with automatic native file snapshots (§9 Phase 2) and a working export.
- *Performance:* adequate for this model, because the bottlenecks are in JS (§ PERFORMANCE_AUDIT).
- *Migration complexity:* **none**.
- *Backup and restore:* unchanged format. It needs native file delivery.
- *Compatibility:* identical to the PWA.
- *Maintenance:* lowest.
- *Android:* depends on WebView behaviour, which varies by WebView version and OEM.

**B. Capacitor + native SQLite as the only engine**
- *Durability:* best. The database file is in app-private storage, is not subject to WebView eviction, and supports WAL plus `synchronous=FULL` plus real multi-statement transactions. `updateLog` across two books becomes atomic.
- *Performance:* similar or slightly slower per call because of bridge serialization (JSON strings cross the JS↔native bridge). Only faster if queries are pushed down, which would mean a relational redesign.
- *Migration:* every existing Android user starts empty (no Android users exist yet). PWA→APK users arrive through backup import in any case. A web build would need `jeep-sqlite`/sql.js. **Not recommended for the web**, because it is just another layer on top of IndexedDB.
- *Risk:* dropping LocalForage on native means one code path per platform. It also adds SQLCipher binary size (about 3–4 MB per ABI, an assumption) and the export-compliance obligation.
- **A generic SQLite plugin is not a drop-in replacement for PouchDB.** There are no `_rev`, no changes feed and no CouchDB replication. Option B can never support the CouchDB sync engine.

**C. Hybrid (recommended)**
- Keep **LocalForage** as the web engine and as the **initial** Android engine (Phase 1, zero migration).
- Keep **PouchDB** only for the CouchDB sync engine, and initialize it lazily, only when `storageType === 'pouchdb'`.
- Add a **native SQLite key-value engine** (`engines/sqlite/engine.sqlite.ts`) that implements `IStorage` with **the same paths and JSON values**: `CREATE TABLE kv(path TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER, sha TEXT)`, plus `meta` and `journal` tables. It is used only when `Capacitor.isNativePlatform()`, after a verified migration.
- Store the engine selection and the migration state **natively** (the SQLite `meta` table or `@capacitor/preferences`), not in WebView `localStorage`.
- *Reliability and durability:* the best available. *Migration:* bounded, because it is a copy of keys under the same paths, and it can be verified and reversed. *Backup:* unchanged format. *Maintenance:* moderate, one extra engine behind an interface that already exists.

### 8.3 Scorecard

| Criterion | A | B | C |
|---|---|---|---|
| Fixes confirmed app-logic loss paths | only with Phase 0 | only with Phase 0 | only with Phase 0 |
| Survives WebView storage eviction | ✗ (snapshots help) | ✓ | ✓ |
| Atomic multi-file writes | ✗ (a journal can emulate this) | ✓ | ✓ (native) |
| Migration risk | none | medium | low–medium (verified copy, old data kept) |
| Web/PWA parity | ✓ | ✗ (or sql.js) | ✓ |
| CouchDB sync kept | ✓ | ✗ | ✓ |
| Effort | S | L | M |
| Long-term maintenance | low | medium | medium |

### 8.4 Decision

**Native SQLite is technically justified on Android for durability, and only for that.** It does not fix the bugs in §6, and it brings no meaningful performance gain while the model stays whole-JSON-file. Doing it first would add migration risk before the higher-yield fixes are in. **Recommendation: C, phased.** Phase 0 hardening and Phase 1 shell on LocalForage are unconditional. Phase 3 (the SQLite engine) is gated on the Phase 0–2 test matrix passing, and on a decision once you have reviewed this plan.

---

## 9. Migration plan if the SQLite engine is approved [PROPOSED; no migration will be implemented before review]

**Preconditions:** Phase 0 is merged, with the write queue and journal in the facade. Phase 2 native snapshots are working. A device test matrix is in place.

1. **Engine:** `SQLiteEngine implements IStorage`: `get/getStrict/put/delete/list/convertPath`. Values are stored as JSON text **byte-for-byte equal** to what LocalForage stores (`JSON.stringify(content)`). Settings: `PRAGMA journal_mode=WAL; synchronous=FULL; foreign_keys=OFF`. Every `put` is one statement. `putMany(entries)` is a transaction, used by `updateLog` and restore.
2. **Selection:** `meta(key,value)` holds `engine`, `migration_state` (`none|copying|verifying|done|rolled_back`), `migrated_from`, `migrated_at`, `source_key_count` and `source_digest`. Native Preferences mirrors `engine`, so selection never depends on WebView `localStorage`.
3. **Migration, run once at boot before any store `init`:**
   1. Take an automatic snapshot: write a full `nomie-storage-archive` to app-private `Directory.Data/backups/pre-sqlite-<ts>.json` through `@capacitor/filesystem` and verify it by reading it back and checking key count and SHA-256.
   2. Set `migration_state=copying`. For each key in `localforage.keys()`, read the raw string and `INSERT OR REPLACE` it in batched transactions. **Never parse or re-serialize**, so the original bytes are preserved.
   3. Verify: same key set, and the SHA-256 of every value matches. On any mismatch, set `rolled_back`, stay on LocalForage and report the problem.
   4. Set `migration_state=done` and `engine=sqlite`.
   5. **Leave the LocalForage data untouched** for at least 2 releases. A "Revert to previous storage" debug action copies any keys changed since `migrated_at` back from SQLite to LocalForage, then flips `engine`.
4. **Rollback paths:** state `copying` or `verifying` at boot → discard the SQLite rows and restart from step 3.2. If `engine=sqlite` but the database fails to open → read-only fallback to LocalForage plus an alert, and **never** an automatic "start fresh".
5. **Tests:** unit tests for the engine contract against the LocalForage contract (the same spec runs against both), a migration test with an injected failure at each step, an Android instrumented test that kills the process during the copy, and a large-data test (10 years × 30 logs a day).
6. **Effort:** 6–10 developer-days plus device QA. **Risks:** bridge throughput for big books (mitigation: batching), SQLCipher size and export compliance (mitigation: document it, or evaluate another plugin), migration interrupted by the OS (mitigation: idempotent state machine).
