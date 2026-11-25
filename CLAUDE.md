# CLAUDE.md: instructions for developing this Nomie fork

This repository is a **personal Android build of Nomie 6** (fork of `dailynomie/nomie6-oss`), installed by sideloading on the owner's phone. It is also still a working web/PWA app. The owner's priorities, in order:

1. Data integrity: never lose or corrupt a log.
2. Android stability.
3. Smooth performance.
4. Reliable local backup and recovery.
5. Maintainable code that can be extended safely.

Read `docs/STORAGE_ARCHITECTURE.md` before touching anything that reads or writes data, and `docs/FEATURE_DEVELOPMENT.md` before starting a feature.

## Ground rules

- **Work on a feature branch** (`feature/<name>`, `fix/<name>`) from `android/capacitor-port`. Keep commits small and explain *why* in the message.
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

## Where things are

| Area | Files |
|---|---|
| Boot | `src/main.ts`, `src/App.svelte`, `src/BootStore.ts` |
| Storage facade (persistence boundary) | `src/domains/storage/storage.ts`, engines in `src/domains/storage/engines/` (LocalForage is the one in use) |
| Logs (the ledger) | `src/domains/ledger/LedgerStore.ts` (save/update/delete/query), `ledger-tools.ts`, `ledger-importer.ts`, `ledger-books-to-get.ts` |
| Log model | `src/domains/nomie-log/nomie-log.ts` (`NLog`) |
| Trackers, people, context, pointers | `src/domains/trackable/TrackableStore.ts`, `src/domains/tracker/TrackerStore.ts`, `src/store/KVStore.ts`, `src/store/ArrayStore.ts` |
| Capture box | `src/domains/capture-log/` (`capture-log.svelte`, `CaptureLogStore.ts`, `capture-save.ts`, `capture-draft.ts`) |
| Backup, restore, import | `src/domains/storage/import-export.ts`, `smart-merge.ts`, `src/domains/backup/` |
| Android only | `src/modules/native/` (files, share, lifecycle, service-worker removal), `src/domains/backup/snapshot*.ts`, `android/`, `capacitor.config.ts` |
| Preferences | `src/domains/preferences/Preferences.ts` (localStorage `data/localDB/preferences`) |
| Routes | `src/routes/routes.svelte` (Analytics is lazy-loaded) |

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
PLAYWRIGHT_BROWSERS_PATH=… node scripts/profile-tap.mjs dist      # tracker tap timing + rapid-tap duplicate check
PLAYWRIGHT_BROWSERS_PATH=… node scripts/profile-views.mjs dist --dataset clean|inflated  # Timeline/Track opening
```

The Vite build needs about 3 GB of heap (`build:native` sets it). Run builds one at a time on small machines.

## Before you say a change is done

1. `npm test` passes, with no test removed or weakened.
2. For data changes: a regression test that fails on the old code and passes on the new code.
3. `npm run build:native` succeeds, `scripts/smoke-web.mjs dist` reports no page errors, and for layout changes `scripts/layout-check.mjs dist` has no findings.
4. For performance claims: before and after numbers from `npm run bench` or `scripts/profile-startup.mjs`.
5. Say exactly what was and was not tested. Never claim device validation that did not happen.
