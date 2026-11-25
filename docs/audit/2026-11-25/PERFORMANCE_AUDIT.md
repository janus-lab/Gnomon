# Nomie 6: Performance and Reliability Audit

Labels: **[VERIFIED]** · **[ASSUMPTION]** · **[PROPOSED]**. Each item names the code involved. I did not add any optimization that lacks an identified cause. On-device timings are **not yet measured** (no device or SDK in the sandbox). The numbers below come from the build output and x86 Node probes.

---

## 1. Ranked findings

| Rank | Area | Finding | Evidence | Impact on Android |
|---|---|---|---|---|
| 1 | **Safe persistence** | Lost updates, unawaited deletes, failed saves that clear the input, silent row filtering | STORAGE_AUDIT §3, §6 (probes P1–P5) | Data loss. Fix before any optimization. |
| 2 | **Startup** | A single 7.41 MB JS chunk (2.29 MB gzip). Plotly (4.56 MB) and every route are statically imported. | Build output; `routes/routes.svelte:4-30`; `domains/analytics/analytics-view.svelte:10` | The WebView parses and compiles about 7 MB on every cold start. **[ASSUMPTION]** On mid-range phones this costs seconds before the first paint. V8 code caching helps warm starts only. |
| 3 | **Log query** | `ledgerTools.query` dedupes with `rows.find(...)` for each row, which is **O(n²)** | `ledger-tools.ts:401`; P6: 3,650 logs → 109 ms, 7,300 → 513 ms (x86) | Year-scale views and the 5-year usage rebuild. 36,500 logs would be about 25× the 7,300 case. |
| 4 | **Repeated reads** | `query()` defaults to `fresh: true`, so every call re-reads **and re-parses every book** in range from IndexedDB, then re-creates `NLog` objects. `state.books` is used as a cache only when `fresh:false`. | `ledger-tools.ts:359`, `get_batch` | Each dashboard, stats, timeline step, goals check and so on pays the full IDB read and JSON parse cost |
| 5 | **Memory** | `state.books` grows without limit: every fresh query merges its books into the store (`LedgerStore.ts` `query`) and nothing evicts them. The usage rebuild loads **5 years** (`usage-rebuild-on-upgrade.ts:6`) on the first launch of each app version. | Code | High memory use after rebuilds, history and search. Android kills background WebViews under pressure, and a kill during an unawaited write is a data-loss window (see #1). |
| 6 | **Blocking save** | `prepareLog` awaits `logAppendLocationIfNeeded`, which calls `locate()` with a 3 s timeout, **on every save**. `alwaysLocate` defaults to `true`. | `LedgerStore.ts` `prepareLog`; `ledger-add-location.ts`; `modules/locate/locate.ts` | Cold GPS or denied permission → up to 3 s per save. Users tap again and create concurrent saves (#1). |
| 7 | **Per-save overhead** | `updateLastUsed` → `await UsageStore.init()` **re-reads `trackable-usage.json`** on every save | `domains/usage/UsageStore.ts:100-105` | One extra IDB read and parse per save. It grows with the number of trackers. |
| 8 | **Storage bloat** | `getMeta()` attaches tokens and dayjs objects that are then persisted; `_dirty` is persisted too | `nomie-log.ts:264-275`; P5 (507-byte record) | Larger books → slower parse in #4 and bigger backups |
| 9 | **Timeline merge** | `logs = [...queryLogs, ...logs.filter(l => !queryLogs.find(...))]` is O(n·m) for each window, plus a full re-sort | `domains/timeline/timeline-loader.svelte` `sequentialLogLoad` | Quadratic growth while scrolling far back. The list itself **is virtualized** (`nvirtual-list`), so DOM cost is fine. |
| 10 | **Effect re-runs** | `App.svelte:155` `$effect` reads `$Prefs` and calls `Storage.init()` and `locate()` again after any change to preferences | Code and Svelte 5 store semantics | Extra GPS requests (battery). With PouchDB, duplicate live syncs (assumption). |
| 11 | **Fire-and-forget boot** | `bootCoreComponents` starts about 10 store inits without awaiting them (`BootStore.ts:59-73`) | Code | Unhandled failures leave stores empty. A later `upsert` then writes an almost empty file over real data (reliability rather than speed). |
| 12 | **Eager PouchDB** | `new PouchDB('nomie6-pouch')` runs at import for everyone (`engine.pouchdb.ts:35`) | Code | Opens an IDB database at every start for nothing |
| 13 | **Import dedup** | `existingRows.findIndex(e => e.hash() == log.hash())` for each row | `ledger-importer.ts` | Restores and CSV imports into large books are quadratic. `hash()` is recomputed every time. |
| 14 | **Broken feature** | `log.getMeta().pointer` should be `pointers` | `domains/pointers/pointer-store.ts:35` | "Find pointers" throws (functional, minor) |

Not a bottleneck **[VERIFIED]**: `getHash()` (a sum over book lengths), LocalForage per-key writes, KV/Array stores (small files), chart rendering (Chart.js, only data that is on screen).

## 2. Startup budget [PROPOSED]

1. **Code-split the heavy routes:** `Analytics` (Plotly + pivot table), `AfterNomie`, `NomieBlockly`, `Tests`, `TestAi`, `Uoms`, `Awards`, `Export/Csv`, `faq`. Load them with `import()` inside `routes.svelte`. Expected main chunk: about 2.5–3 MB (the 4.56 MB Plotly file moves out). Measure with `rollup-plugin-visualizer`, which is already a dependency.
2. Drop the unused `pocketbase` and `plotly.js` packages, as done in the reverted `7ca9c746`, and the dead `ledger-cache` write paths.
3. Lazy-load PouchDB only when `storageType === 'pouchdb'`.
4. Make the usage rebuild **incremental**: process books in idle chunks with `requestIdleCallback`/`setTimeout`, release each book after use, and run it only after the first interaction.
5. Target, to confirm on device: first meaningful paint under 2 s on a mid-range device (for example a Pixel 6a or Galaxy A54) with 3 years of data.

## 3. Query engine [PROPOSED]

- Replace the O(n²) dedup with a `Set` or `Map` of `_id`s (same output, O(n)). Apply the same change to the timeline merge and to `ledger-importer`, and cache `hash()` there.
- Add a **book cache with an LRU limit** (for example the 60 most recent books) keyed by `bookId`. Invalidate it on every write through the facade. Then `fresh:true` reads come from memory when the book has not changed. Nomie writes all data itself, so invalidation is exact, except for PouchDB sync pull events, which already arrive through `changeListeners` and must also invalidate.
- Stop persisting derived fields: serialize with `NLog.toObject()` and keep unknown fields from the stored source (STORAGE_AUDIT P5).
- Optional, later: a per-book summary index (tracker tags → count) for usage and streak rebuilds. **Do not do this before** the hardening and measurement steps.

## 4. Persistence and recovery (reliability work, ordered)

1. **Serialized write queue in the storage facade** (`storage.ts`): one promise chain per path, plus a global queue for multi-file operations. Ledger operations become *read latest → modify → write* **inside** the queued task. This fixes P2, the cross-book `updateLog` and the save/delete races.
2. **Fix `deleteLogs`** so it collects promises with `for … of` / `Promise.all` and awaits the writes before running hooks (P1).
3. **Failure-safe capture:** `saveLog` must either return a result or throw. `capture-log.svelte` keeps the note when the save fails. Persist the **capture draft** (`ActiveLogStore`) to storage on change (debounced) and on `pause`.
4. **Fix the guards:** `getHash` gets an initial value of `0`. `_saveLog` uses `currentState.books[bookDateId]?.length` (P3, P3b).
5. **No silent filtering:** `getBook` keeps invalid rows for writes. Filter them only in view queries (P4).
6. **Preserve unknown fields and `offset: 0`** (P5).
7. **Empty-overwrite guard** in the facade: refuse to replace a non-empty book or KV file with an empty one unless the caller passes `{allowEmpty:true}` (for example an explicit "delete all"). Log and alert when it refuses. This is the class of bug that caused data loss in Super Productivity.
8. **Await boot inits** and mark a store as "load failed" so that later writes to it are blocked (no writes on top of a failed read).
9. **Lifecycle flush** on `pause` and `visibilitychange`, through `@capacitor/app` and the DOM event. Await the queue to drain (best effort: Android gives a few hundred ms).
10. **Native rolling snapshots** (Phase 2): after N writes or every 24 h, and before restore or migration, write the full archive to `Directory.Data/backups/` and keep the last 7. Never overwrite a snapshot with one that has fewer logs without a warning.

## 5. Large data sets and pagination

- **[VERIFIED]** Books are about 10-day chunks, which is good for bounded reads. The timeline loads in windows (`daysToLoad`) and stops after `maxEmptyCalls`. History loads by day.
- **[VERIFIED]** Unbounded consumers: the usage rebuild (5 years), on-this-day memories (one day per year, which is fine), the AI context builder (ranges chosen by the user, default 30 days), `searchForContext`/`searchForPointer` (6 months, behind a blocker), analytics (the range the user picks).
- **[PROPOSED]** Put a soft cap (for example 2 years) on interactive analytics, with a warning. Use streaming rebuilds (book by book) for the usage rebuild.

## 6. Rendering

- Timeline and goal week and month views use `nvirtual-list`. The streak modal and `log-list-scroller` use `@sveltejs/svelte-virtual-list` **[VERIFIED]**.
- `timeline-view.svelte:149` filters `item.logs` inside the template on every render **[VERIFIED]**. It is cheap per item, but it re-runs on each scroll update, so a `$derived` would be better (low priority).
- Muuri (board grid) and sortablejs: measure on a device with more than 100 trackers before changing anything **[ASSUMPTION]**.

## 7. Android background and foreground

- **[VERIFIED]** There are no lifecycle hooks today. Timers (`setInterval` for day rollover, PWA update checks, PouchDB live sync) keep running until the OS freezes the WebView.
- **[PROPOSED]** On `pause`: flush the queues, pause PouchDB sync, and stop the PWA timers (native has no service worker anyway). On `resume`: day-rollover check, `loadToday`, optional PIN relock, and restart sync.
- **[ASSUMPTION]** Android may kill the process while it is in the background without any JS callback. This is why each write must be complete and self-contained when its promise resolves, which is the queue design, and why drafts must be saved continuously.

## 8. Offline operation

- **[VERIFIED]** The core works offline (local engine, bundled templates and content). In the APK the assets are local, so no service worker is needed.
- Features that degrade offline and must fail gracefully: map tiles, geocoding, AI, remote plugins and templates, CouchDB. **[ASSUMPTION]** Their offline error handling was not tested. Add each to the device test pass.

## 9. Effort

| Work | Effort | Risk |
|---|---|---|
| Reliability items 1–8 + tests | 5–8 days | Medium (central code paths; covered by new tests) |
| Query dedup + LRU book cache + serialization fix | 2–3 days | Low–Medium (cache invalidation) |
| Code-splitting + lazy PouchDB + dependency cleanup | 1–2 days | Low |
| Incremental usage rebuild | 1–2 days | Low |
| Device profiling (Chrome remote DevTools on the WebView) | 1–2 days | — |
