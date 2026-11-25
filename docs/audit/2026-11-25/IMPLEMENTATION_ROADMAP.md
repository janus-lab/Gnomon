# Nomie 6 Android Port: Implementation Roadmap and Recommendation

Labels: **[VERIFIED]** · **[ASSUMPTION]** · **[PROPOSED]**. **No implementation has started. This roadmap waits for your approval.**

---

## 1. Recommendation

1. **Base:** `dailynomie/nomie6-oss` master `5c493fbf`. Work on the branch `android/capacitor-port` and one sub-branch per phase. Upstream `open-nomie` adds nothing.
2. **Shell:** **Capacitor 8.6.x**, packaging the existing Svelte 5 + Vite 5 build with no framework rewrite. No major app-dependency upgrades. The only toolchain change is Node 20 → 22, which Capacitor 8 requires.
3. **Storage:** **Approach C (hybrid, phased).**
   - Keep the LocalForage engine as is for the first Android release (zero migration).
   - Keep PouchDB **only** for CouchDB sync, and load it lazily.
   - Fix the application-level data-loss bugs first. They are the confirmed causes of loss, and no engine swap would fix them.
   - Add automatic native snapshots outside WebView storage.
   - **Then** decide on a native-SQLite key-value engine behind the existing `IStorage` interface (same paths, same JSON). It is justified for durability on Android, not for speed, and it is gated on review.
4. **Do not** replace PouchDB, redesign the data model as relational tables, or migrate anything before the Phase 3 plan has been reviewed.

## 2. Phases

### Phase 0: Hardening on the web, before any Android work (5–8 days)

All of this ships to the PWA too, so it benefits existing users.

| # | Task | Fixes | Files |
|---|---|---|---|
| 0.1 | Cherry-pick the PouchDB put fix `9eda5cf8`; side store without localStorage `5c920f50`; e2e harness `1b2f4c20`, `5b9d970a` | DL-12, test base | `engine.pouchdb.ts`, `side-storage.ts`, `e2e/*` |
| 0.2 | Vitest in CI; fix the date-dependent goals test; remove the broken Jest script | — | `.github/workflows`, `package.json` scripts |
| 0.3 | Write queue in the `Storage` facade (per path plus multi-file); ledger RMW inside the queue | DL-01, DL-08 (partial) | `domains/storage/storage.ts`, `LedgerStore.ts` |
| 0.4 | `deleteLogs` awaits its writes; `_last` write queued | DL-02, DL-23 | `LedgerStore.ts:441-490, 372` |
| 0.5 | `saveLog` result contract; capture keeps the note on failure; draft saved | DL-03 | `LedgerStore.ts:616`, `capture-log.svelte:239-250`, `CaptureLogStore.ts` |
| 0.6 | Guards: `getHash` initial value, `books[id]?.length` | DL-04, DL-05 | `LedgerStore.ts:353, 425` |
| 0.7 | `getBook` no longer filters on the write path; preserve unknown fields and `offset: 0`; persist `toObject()` | DL-06, DL-07, perf #8 | `ledger-tools.ts:186-195`, `nomie-log.ts` |
| 0.8 | PouchDB `get` throws on non-404; lazy PouchDB construction | DL-11, perf #12 | `engine.pouchdb.ts` |
| 0.9 | Empty-overwrite guard; mark stores whose load failed and block writes to them; await boot inits | DL-10 | `storage.ts`, `KVStore.ts`, `ArrayStore.ts`, `BootStore.ts` |
| 0.10 | Restore: pre-restore snapshot (adapt reverted `03f7ede4`); cancel handling | DL-17, DL-22 | `import-export.ts`, `download.ts` |
| 0.11 | "Restart with Local Storage" dialog explains the consequences and offers an export first | DL-19 | `storage.ts` `init` |
| 0.12 | Unit specs for every item above (the probe file is the seed) | — | `domains/ledger/*.spec.ts`, `domains/storage/*.spec.ts` |

**Risk:** medium, because these are central write paths. Mitigation: tests first, one PR per item, and the e2e backup round trip has to pass.

### Phase 1: Capacitor shell, existing storage (5–8 days)

| # | Task |
|---|---|
| 1.1 | Add Capacitor 8.6 (`core`, `cli`, `android`, `app`, `filesystem`, `share`, `preferences`, `browser`); `capacitor.config.ts` with **frozen** `androidScheme: 'https'` and `hostname: 'localhost'`; appId decided once |
| 1.2 | `vite build --mode native`: PWA plugin disabled, no `sw.js`, `pwService` guarded, `_headers` and `system` excluded, heap setting |
| 1.3 | Native backup: archive → `Directory.Cache` → Share sheet, plus a copy in `Directory.Data/backups`; confirm only after a read-back check (DL-13). Same for CSV. |
| 1.4 | Engine and onboarding state mirrored into native Preferences; boot refuses onboarding when data exists (DL-15) |
| 1.5 | Back button (modal → history → minimize); `pause`/`resume` handlers (flush, rollover, sync pause) (DL-09) |
| 1.6 | Safe-area CSS variables (`var(--safe-area-inset-*, env(...))`), keyboard check, external links via Browser, print hidden on native, share via the plugin |
| 1.7 | Location: permissions in the manifest, request on first use, **save without waiting for GPS** (perf #6) |
| 1.8 | Explicit Android backup rules (`data_extraction_rules.xml`) (DL-20) |
| 1.9 | Debug and release signing, `versionCode` scheme, first APK, device QA matrix (TEST matrix §3.4) |
| 1.10 | "Coming from the web app?" import path for PWA users (different origin) |

**Risk:** medium, because WebView and OEM behaviour varies. **Exit criteria:** release gate in TEST_AND_DATA_LOSS_MATRIX §4.

### Phase 2: Native durability layer (3–5 days)

| # | Task |
|---|---|
| 2.1 | Automatic rolling snapshots in `Directory.Data/backups/` (daily, after N writes, before restore or migration), keeping the last 7, with verification (count + SHA-256) |
| 2.2 | Boot integrity check: if the WebView store is empty or much smaller than the latest snapshot → **offer to restore**, and never take a snapshot of the degraded state over a good one (DL-14) |
| 2.3 | Settings: "On-device backups" list with restore and share |

**Risk:** low to medium (storage space, large archives). This phase gives most of SQLite's durability benefit with no migration.

### Phase 3 (gated): native SQLite key-value engine (6–10 days + QA)

Starts only after Phases 0–2 pass the matrix and you approve the plan in **STORAGE_AUDIT §9**.

| # | Task |
|---|---|
| 3.1 | `@capacitor-community/sqlite` 8.1.x; `SQLiteEngine implements IStorage`; WAL + `synchronous=FULL`; `putMany` transactions used by `updateLog` and restore |
| 3.2 | Engine-contract spec shared with LocalForage |
| 3.3 | Migration state machine: snapshot → raw copy → SHA verify → flip, with LocalForage kept for 2 or more releases plus a revert path |
| 3.4 | Kill-during-migration tests, a 110k-log fixture, APK size and SQLCipher export-compliance note |

**Risk:** medium. Mitigation: no bytes are transformed, the old store is kept, and every step can be reverted.

### Phase 4: Performance (4–6 days, can run in parallel with Phase 1 after Phase 0)

Code-split Plotly and the heavy routes; O(n) dedup in query, timeline and import; LRU book cache with write invalidation; incremental usage rebuild; drop unused dependencies (`pocketbase`, `plotly.js`); fix the `$effect` re-run; profile on a device. See PERFORMANCE_AUDIT §2–3.

## 3. Summary of effort and risk

| Phase | Effort (dev-days) | Risk | Depends on |
|---|---|---|---|
| 0 Hardening | 5–8 | Medium | — |
| 1 Capacitor shell | 5–8 | Medium | 0 |
| 2 Native snapshots | 3–5 | Low–Medium | 1 |
| 3 SQLite engine (gated) | 6–10 + QA | Medium | 0–2, approval |
| 4 Performance | 4–6 | Low–Medium | 0 |
| Device QA across phases | 4–6 | — | — |
| **Total without Phase 3** | **about 21–33** | | |
| **Total with Phase 3** | **about 27–43** | | |

These estimates assume one developer who knows Svelte and has basic Android experience **[ASSUMPTION]**.

## 4. Open questions for you

1. Should Phase 0 also be offered upstream to the fork maintainer as PRs? It fixes the PWA too, and the maintainer reverted #133, so coordination matters.
2. Final `appId` (for example `com.dailynomie.nomie`) and the signing and distribution channel (Play Store, F-Droid or sideload). F-Droid would affect the SQLCipher and plugin choices.
3. Android Auto Backup: include the app data in Google's cloud backup, or exclude it and rely on Nomie's own snapshots?
4. Must the CouchDB sync engine be supported in the first APK, or can it be hidden until Phase 3?
5. Minimum Android version to support (Capacitor allows API 24; I suggest testing from API 29).

## 5. What happened during this audit

- Cloned both repositories over HTTPS. Added a read-only `upstream` remote to the fork clone for the comparison. Created a detached worktree `fork-build` for `npm ci`, the build, the tests and untracked probe specs. Created a separate `cap-probe` scratch project.
- **No repository files were modified, nothing was committed, PouchDB and LocalForage were not touched, no user data was involved, and no migration was implemented.**
