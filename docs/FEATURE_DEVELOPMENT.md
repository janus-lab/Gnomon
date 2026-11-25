# Adding features without breaking Nomie

## Workflow

1. **Start from a stable base:** `git switch android/capacitor-port && git switch -c feature/<short-name>`.
2. **Write down the change** in the first commit or the conversation: what the user sees, which files change, and whether stored data is touched.
3. **Classify the change:**
   - **UI only** (no stored data): normal care.
   - **Reads stored data:** check large histories (performance, §Performance).
   - **Writes stored data, or changes a format:** follow §Data changes. Ask the owner first if a field, path or format changes meaning.
   - **Engine, origin, app id, sync, migration:** stop, and ask the owner for approval with a written plan.
4. **Tests first for data changes:** a test that fails without the change.
5. **Implement in small commits**, each building and passing `npm test`.
6. **Check:** `npm test`, `npm run build:native`, `node scripts/smoke-web.mjs dist`. For performance-sensitive changes, `npm run bench` or `scripts/profile-startup.mjs` before and after.
7. **Device check** of the affected flows on the preview build (docs/TESTING.md). Then raise `versionCode` and build the release.
8. **Merge** into `android/capacitor-port` only when everything above is green. Keep the branch history readable.

## Data changes

- Store new data in a new path or a new field. Never repurpose an existing one.
- New persisted collections use `createKVStore` / `createArrayStore` (`src/store/`), get a path in `src/paths.ts`, and get a backup round-trip test.
- New log fields: plain JSON values. The `NLog` constructor keeps unknown fields, so older app versions keep them too. If the app should *read* the field, add it to the class and to `HANDLED_KEYS` only if it needs a default; otherwise leave it as an extra field.
- Anything that rewrites many logs (bulk edit, cleanup, merge): run each book inside `LedgerStore.exclusive`, take `safetySnapshot('pre-…')` first on Android, and report per-book failures.
- Never delete data as a side effect. Deleting is always an explicit user action with confirmation.
- Never change how dates map to books (`getBookIdFromDate`), the `data/` root, or storage keys.

## Performance

- Never load all logs at start. Query a date range (`LedgerStore.query({ start, end })`).
- Avoid `array.find` / `filter` inside loops over logs: use a `Map` or `Set`.
- Heavy libraries belong in lazily loaded routes or components (see Analytics in `routes.svelte`).
- Measure with `scripts/profile-startup.mjs` (3 years seeded) before and after. Regressions over about 10% in boot or save time need a reason.

## Android specifics

- Use `isNative()` from `src/modules/native/native.ts` to branch. The web app must keep working.
- Files: `getDataStore()` (private, kept) or `getCacheStore()` (temporary, for sharing). Write important files with `writeVerified`.
- Downloads: use `modules/download/download.ts`, which already uses the share sheet on Android.
- Anything kept in memory that the user typed must survive the app being killed: save it on change or on `pause` (see `capture-draft.ts`, `lifecycle.ts`).
- New permissions go in `android/app/src/main/AndroidManifest.xml` with a comment saying why. Ask the owner before adding any.

## Review checklist

- [ ] No invariant in CLAUDE.md broken
- [ ] `npm test` green; new tests for new behaviour; no test weakened
- [ ] Build and smoke test green
- [ ] Performance measured if relevant
- [ ] Device-tested flows listed in the final message, and untested ones named
- [ ] Docs updated if architecture, storage or build changed
