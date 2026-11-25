# Nomie 6: Test Coverage and Data-Loss Matrix

Labels: **[VERIFIED]** · **[ASSUMPTION]** · **[PROPOSED]**.

## 1. Existing tests [VERIFIED]

- Runner: **Vitest** (`npx vitest run`): 56 files, 273 tests, **272 pass, 1 fails** (`domains/goals/goals.spec.ts:129`, date-dependent). `npm test` runs Jest, which is broken (no `ts-jest`). **CI does not run tests** on master.
- Tests that touch persistence:

| Spec | Covers | Does not cover |
|---|---|---|
| `domains/storage/backup-roundtrip.spec.ts` (407 lines) | Archive build with read failures, shape detection, merge and add-missing modes, local-settings allow-list, legacy importer hand-off. Uses an in-memory fake engine. | Real engines, the download path, large archives |
| `domains/storage/smart-merge.spec.ts` | `smartMerge`, `addMissing`, `mergeArray` | — |
| `domains/storage/storage.spec.ts` (24 lines) | Facade basics | Engine behaviour |
| `domains/ledger/ledger-tools.spec.ts` | `LedgerTools` with `DumbStorage`: query, book paths, trackables extraction | Concurrency, rewrites, invalid rows |
| `domains/ledger/ledger-cache.spec.ts`, `ledger-books-to-get.spec.ts`, `last-used-utils.spec.ts` | Helpers | — |
| *(none)* | — | `LedgerStore` save, update and delete, KV/Array stores, LocalForage and PouchDB engines, startup repairs, PIN, lifecycle, restore failure modes |

- The e2e smoke tests (Playwright via Vitest: note → Timeline, and a backup round trip) exist only in the **reverted** commit `1b2f4c20`.

## 2. Data-loss matrix

Status: **CONFIRMED** = reproduced by a probe or read unambiguously in code · **LIKELY** = code path is clear, not reproduced · **POSSIBLE** = depends on platform behaviour (assumption) · **OK** = already handled.

| ID | Scenario | Status | Where | Consequence | Fix [PROPOSED] | Test to add |
|---|---|---|---|---|---|---|
| DL-01 | Two saves into the same book overlap (double tap, a quick board-button tap while a capture is saving, a plugin `createNote`) | **CONFIRMED** (P2) | `LedgerStore._saveLog` read-modify-write | One log silently lost | Per-path write queue in the facade; read inside the task | Unit: N concurrent saves → N logs. Android: rapid-tap UI test. |
| DL-02 | Delete followed by an immediate save or app close | **CONFIRMED** (P1) | `deleteLogs` `forEach(async)` | Delete lost, or a save overwritten by a stale delete; errors unhandled | Await the writes | Unit: delete resolves only after the write; delete+save ordering |
| DL-03 | Save fails (any error) | **CONFIRMED** (code) | `saveLog` swallows; `capture-log.svelte:243-246` clears | Typed note gone | Throw or return a status; keep the note; persist the draft | Component: injected failure keeps the note |
| DL-04 | Backdated or future log into an empty, unloaded book | **CONFIRMED** (P3b) | `LedgerStore.ts:353` | Save fails, and with DL-03 the note is lost | Optional chaining | Unit |
| DL-05 | Save while `state.books` is empty (very early, plugin, API) | **CONFIRMED** (P3) | `getHash` reduce | Save fails | `reduce(…, 0)` | Unit |
| DL-06 | Edit, delete or import into a book that holds empty-note logs | **CONFIRMED** (P4) | `ledgerTools.getBook` filter | Those rows deleted permanently | Filter only for display | Unit |
| DL-07 | Rewrite of logs with unknown fields or `offset: 0` | **CONFIRMED** (P5) | `NLog` constructor | Fields dropped, timezone changed | Preserve the raw record and merge | Unit round trip |
| DL-08 | `updateLog` moves a log between books and the second write fails or the app dies | **LIKELY** | `updateLog` `Promise.all` | Duplicated or lost log | Queue + journal (Phase 0); SQLite transaction (Phase 3) | Unit with an injected failure |
| DL-09 | Note edits within 200 ms before the app goes to the background or is killed | **LIKELY** | `onLogNoteChange` debounce | Last edit lost | Flush on `pause` | Android lifecycle test |
| DL-10 | Store init fails, then the user edits (for example adds a tracker) | **LIKELY** | `KVStore.init` unhandled; `bootCoreComponents` not awaited | Near-empty file overwrites real data | Mark the store failed and block writes; empty-overwrite guard | Unit with an injected read failure |
| DL-11 | PouchDB `get` error returns `null` → treated as missing | **CONFIRMED** (code) | `engine.pouchdb.ts:224` | Same as DL-10 for PouchDB users | Throw on non-404 | Unit with a fake Pouch |
| DL-12 | PouchDB `put` rejection not surfaced | **CONFIRMED** (code; fixed in reverted `9eda5cf8`) | `engine.pouchdb.ts:178-189` | Caller believes the save worked | Cherry-pick | Unit |
| DL-13 | Backup on Android "succeeds" without a file | **LIKELY** (to confirm on device) | `download.ts` blob; `BackupStore.ts:36` | Backup reminder silenced, no backup exists | Native file + share + verification | Android instrumented |
| DL-14 | WebView storage evicted or cleared (low storage, OS cleanup, "Clear storage") | **POSSIBLE** | WebView IDB and localStorage | Total loss | Native rolling snapshots (Phase 2); SQLite engine (Phase 3) | Manual: clear WebView data → restore offered from a snapshot |
| DL-15 | `localStorage` lost while IndexedDB survives | **POSSIBLE** | `Prefs.storageType`/`onboarded` in localStorage | Onboarding again; data hidden; new data may be written to a different engine | Keep engine and onboarding state natively; on boot, detect existing data and refuse to onboard over it | Unit + manual |
| DL-16 | Origin changed (scheme or hostname) in a later build | **POSSIBLE** (doc-verified mechanism) | `capacitor.config` | All data invisible | Freeze the values; add a CI check | Config lint |
| DL-17 | Process killed during a restore | **LIKELY** | `writeStorageArchive` file by file | Half-restored mix | Pre-restore snapshot (reverted `03f7ede4`), then restore; resumable | Unit with injected failure; Android kill test |
| DL-18 | Relaxed IDB durability + sudden power loss | **POSSIBLE** | Chromium 121+ default | The last seconds of writes lost | Accept on web; SQLite `synchronous=FULL` on native (Phase 3) | — |
| DL-19 | "Storage engine error → Restart with Local Storage" | **CONFIRMED** (code) | `storage.ts` `init` catch → `switchToLocal` | User moves to an empty engine; old data hidden | Explain the consequence in the dialog; offer an export first | Manual |
| DL-20 | Android Auto Backup restores partial WebView files | **POSSIBLE** | `allowBackup=true` (generated manifest) | Inconsistent IDB | Explicit backup rules | Manual |
| DL-21 | Service worker serves a stale bundle after an APK update | **POSSIBLE** (documented in other apps) | `sw.js` shipped (cap-probe) | Old code running against new data | Worker off on native | Upgrade test |
| DL-22 | Restore cancelled | **CONFIRMED** (code) | `selectFile` never resolves | Leaked listener; UI may stay blocked | Handle cancel | Component |
| DL-23 | `_last` timestamp write fails | **CONFIRMED** (code) | `setTimeout` `Storage.put` | Unhandled rejection only (metadata) | Queue it | — |
| DL-24 | Backup and restore round trip (format compatibility) | **OK** | `import-export.ts` | — | Keep schema 1 | Keep and extend `backup-roundtrip.spec.ts`; add a real-engine variant |
| DL-25 | Template install over existing data | **OK** (`addMissingOnly`) | `templates-svelte-helpers.ts:151` | — | — | Existing |

## 3. Proposed test layers [PROPOSED]

1. **Unit (Vitest, CI on every PR):** fix the date-dependent goals test with fake timers. Add `LedgerStore` specs for DL-01…DL-12 using an in-memory engine with configurable latency and failure injection (the probe file is a starting point). Add an engine-contract spec that runs against LocalForage (`fake-indexeddb`) and, in Phase 3, against the SQLite engine (a Node SQLite adapter or the plugin's web build).
2. **Component:** capture keeps the note when a save fails; restore handles cancel; the backup confirmation only follows a verified file.
3. **E2E web (Playwright, from reverted `1b2f4c20`):** note → Timeline, backup round trip, restore into a fresh profile.
4. **Android instrumented / manual matrix:** API 29, 34 and 36; one phone and one tablet. Cases: kill during save, kill during restore, backgrounding during a note edit, back button with a modal open, a large backup (more than 20 MB) export and restore, location denied and slow, offline, APK upgrade from build N to N+1 keeps data, clearing WebView data → snapshot restore offered.
5. **Large-data fixture:** a generated archive covering 10 years × 30 logs a day (about 110k logs) for performance and rebuild tests.

## 4. Release gate for any Android build [PROPOSED]

The build does not ship while any DL item marked CONFIRMED or LIKELY is open. Those are DL-01 to DL-13, DL-17, DL-19 and DL-22. The release also needs: the backup round trip passing on a device, and an upgrade test (N → N+1) with no data lost.
