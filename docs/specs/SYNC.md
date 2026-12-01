# Sync between devices (specification)

Status: **approved** by the owner on 2026-11-30 (answers in §22). Built: round 15 the core (§4–§8); round 16 (with round 17's screen) the relays, encryption, the connection, Settings → Sync, pairing and the web version (§23). Round 18: fixes from use.

## 0. In one paragraph

You log something on the tablet, and it is on the phone the next time you open Nomie there (within a second or two), or at once if Nomie is already open. Neither device has to be open at the same time as the other. The devices talk through a small **relay** that only holds encrypted changes: it cannot read your data, and it never holds the only copy. The relay runs on a free Cloudflare account **or on your own home server**, from day one, speaking the same protocol, so moving between them means changing an address in Settings. Sync is off until you turn it on; without it Nomie is exactly today's offline app.

## 1. What you get

| Situation | What happens |
|---|---|
| Phone in the other room, you log `#coffee` on the tablet | The tablet sends the change to the relay at once. Phone off, asleep or offline doesn't matter |
| You pick up the phone and open Nomie (or turn the screen on with Nomie open) | It fetches what is waiting; the entry appears within a second or two |
| Both devices open | A change shows on the other in about a second |
| A device is offline when you log | Saved on that device as always; sent when it is back online |
| You log on both devices while they can't reach each other | Both sets of entries survive and merge |
| You delete an entry on one device | It is deleted on the other and never comes back |
| A desktop browser | The same app as a web page you install once; it joins like the tablet (§14) |

Not included: the phone updating while Nomie is completely closed (that needs Google's push service or waking the app every 15 minutes; you see nothing of it until you open the app anyway).

## 2. Rules this design keeps

1. **Data integrity first.** A sync can add, update or delete items, never whole files. When in doubt it keeps both versions ("duplicates, never loses", as `updateLog` already does).
2. **The storage format does not change.** All paths and values stay as they are; sync keeps its own bookkeeping under new keys (`sync/…`, §16). A device that never turns sync on runs no sync code.
3. **Writes go through the existing doors.** Incoming changes are applied through the stores that own the data (LedgerStore's lock, the plan and exercise queues, the KV/Array stores), never by writing storage behind their backs.
4. **Opt-in, and only while visible.** Nothing leaves the device until you pair it. Network activity happens only while Nomie is on screen (I35 stays true: nothing runs while hidden).
5. **The host is replaceable.** Nomie talks to a relay through one protocol (§10). Two relay hosts are built and tested in the first networked round: Cloudflare and a home server (§11). Moving = new address, the devices re-upload.
6. **Publishable.** No addresses, accounts or keys in the code; every user runs their own relay (§15).
7. **Never a false "synced".** "Up to date" only when the relay has confirmed every change.

## 3. How it fits together

```
 Store write ─► Storage.put(path) ─► engine (IndexedDB)       [unchanged]
                     │ after success
                     ▼
              change detector ─► item index (sync/idx/<path>) ─► outbox (sync/out/…)
                                                                     │ encrypt
                                                                     ▼
                                       relay (Cloudflare | home server): numbered encrypted batches
                                                                     │ decrypt
                                                                     ▼
              merge (per item, newest wins, deletes remembered) ─► appliers ─► the owning store ─► Storage.put
```

Because the detector sits behind `Storage.put` (the only door to persisted data, STORAGE_ARCHITECTURE §3), every existing feature syncs without being changed: taps, edits, the mass editor, imports, restores, templates, Plan, workouts.

## 4. What syncs, item by item

Nomie stores whole files (a 10-day book, `trackers.json`). Sync splits each file into **items** with a stable key, so two devices changing different items of the same file never overwrite each other.

| Path | Item key | Applied through |
|---|---|---|
| `data/books/YYYY-MM-D` | log `_id` | `LedgerStore.applyRemote(book, puts, deletes)` inside `ledgerLock`, reading the stored book |
| `trackers.json`, `people.json`, `context.json` | map key | the KV store (`createKVStore` gains `applyRemote`) |
| `goals.json`, `templates.json`, `locations.json`, `pivots.json`, `plugins.json`, `csv-templates.json` | `id` | the Array store (`createArrayStore` gains `applyRemote`) |
| `pointers.json` | `tag` | the Array store |
| `uniboards.json` (tabs), `dashboards.json` | `id`, plus an `@order` item for their order | `UniboardStore`, `DashStore` |
| `plan.json` | `activities.<id>`, `tasks.<id>`, plus `@rest` | Plan queue |
| `exercise.json` | `sessions.<id>`, `routines.<id>`, `recent.<trackerId>`, `deletedRoutines.<id>`, `settings` | `updateExercise` |

**Not synced:**
- `data/books/*_last` and `trackable-usage.json`: each device works these out itself, and usage is rebuilt for the days a sync touched.
- Snapshots, and `sync/…` itself.
- Everything in localStorage: theme, full screen, bottom tabs, font size, PIN, drafts. These are device settings (data only, §22).
- Not yet: awards, saved searches, custom units, writing prompts (no store-safe way to apply them yet; they stay on each device).
- Plugin storage, for now.

**An entry moved to another day** is removed from one book and added to another, so it syncs as one delete and one add. If the same entry is edited on the other device meanwhile, both copies survive: a duplicate, never a loss.

## 5. Noticing local changes

- After a successful `Storage.put(path, value)` of a synced path, the detector:
  1. splits the value into items;
  2. hashes each item (stable JSON, fast hash);
  3. compares the hashes with that path's index (`sync/idx/<path>`: `{ key: [hash, clock] }`);
  4. turns every difference into a change (`put` with the item, or `delete`);
  5. appends the changes to the outbox, then updates the index.
- **It runs off the critical path.** It is queued after the write and coalesced per path, so a tap → Saved does not wait for it (budget §17).
- **Crash safety:**
  - The path is marked dirty (in localStorage, synchronously) before the write and cleared after the index update. At start, dirty paths are checked again.
  - The outbox is written before the index, so a crash at worst sends a change twice. Applying is idempotent, so that is harmless.
- **Deletes:** an item that was in the index but is gone from the file becomes a **delete record** (a tombstone: key + time, no content). It is kept, so a device that was offline can never bring the item back.

## 6. Ordering and merging

- **Clock:** each change carries a hybrid logical clock (wall time, a counter and the device id). It orders changes correctly even when the two devices' clocks disagree by minutes.
- **Merge, per item:**

| Situation | Result |
|---|---|
| Changed on one device only | That change |
| Changed on both devices | The **newer** change wins. The other version is **kept** in Sync → Kept copies (§13), where you can restore it |
| Deleted on one, edited on the other | Newer wins. If the edit is newer the item stays; if the delete is newer the edit is kept in Kept copies |
| The same change arrives twice | Applied once (idempotent) |

- Logs have random ids, so the same log is only ever "changed on both" when you edit one entry on both devices before they sync. In practice conflicts are about settings: a tracker edited on both devices.

## 7. Applying incoming changes

- Incoming items are grouped per path and handed to that path's applier (§4). Each applier writes through its store and updates the store's memory, so a later local edit cannot overwrite the incoming change with a stale copy.
- **Order:** the data is written first, then the index. The detector is paused for that path while its own write happens. A crash in between makes the change look local on the next start, so it is sent again with the same content: an echo, which is harmless, never a revert.
- **Afterwards:**
  - Usage is rebuilt for the affected days.
  - Open screens refresh (the stores already notify them).
  - A day-dependent screen updates the same way a day change does (I38: never a boot).

## 8. Safeguards

| Risk | Safeguard |
|---|---|
| A bug or mistake deletes a lot on one device | An incoming batch that would delete more than 20 items, or 5% of a kind, is **held**: "The tablet deleted 340 entries. Apply / Not now". Nothing is applied until you choose |
| Something goes wrong in the first sync | On Android a safety snapshot is taken before joining, and before a held batch is applied |
| "Delete everything" on one device | It turns sync off on that device first, so the deletion never spreads |
| Restoring a backup | Spreads like any other change. Both restore modes only add or update (never delete), so a restore cannot remove data on the other devices |
| Two versions of one item | The losing version is kept (§6), never thrown away |
| The relay is wrong or tampered with | Every batch is authenticated by its encryption (§9). A batch that fails is refused and reported, never applied |
| Relay unreachable | Changes wait in the outbox (kept across restarts). The status says "3 changes waiting", never "up to date" |

## 9. Encryption, pairing, lost devices

- **The secret:** turning sync on creates a 128-bit secret on the device. Three values are derived from it (HKDF-SHA256):
  - the **group id**: public, part of the relay address;
  - an **access token**: the relay keeps only its hash;
  - an **encryption key**: AES-256-GCM, through the browser's built-in WebCrypto. Nothing homemade.
- **What the relay sees:** batch sizes and times. It cannot see contents, tracker names or device names.
- **Pairing a device**, on the first device under Settings → Sync → Add a device:
  - **QR code:** scan it with the tablet's normal camera app, which opens Nomie through a link. Nomie needs no camera permission.
  - **Pairing code** (26 characters, grouped like `ABCDE-FGHJK-…`), with the relay address, for typing on a desktop.
  - Treat both like a password.
- **Joining with data already there** (assumption, §21): the tablet's own entries are added to the group; nothing is replaced. Where both have the same item (e.g. a `#water` tracker set up differently), the group's version wins and the tablet's is kept in Kept copies.
- **A lost or sold device:** Settings → Sync → Start over with a new key, on a device you still have.
  - It creates a new secret, uploads everything and deletes the old group from the relay.
  - The other devices pair again.
  - The lost device keeps what it already had (the PIN protects it) but can read nothing new.
- **Turning sync off** on a device keeps all its data and stops syncing there.

## 10. The relay protocol (v1)

The relay is a mailbox: numbered encrypted batches, plus one encrypted snapshot for new devices. All logic (merge, encryption, clocks) is in the app, so any host that speaks these few calls works.

| Call | Purpose |
|---|---|
| `GET /v1/info` | `{ protocol: 1, live: true\|false, maxBatchBytes }`. Nomie checks this when you enter an address |
| `POST /v1/g/<group>` | Create the group (first use); the relay stores the token's hash |
| `POST /v1/g/<group>/batches` | Append batches `{ id, data }`. **Idempotent by batch id**: a retry after a lost reply never makes a duplicate. Returns their numbers |
| `GET /v1/g/<group>/batches?after=<n>` | Batches after number n, in order, paged |
| `PUT` / `GET /v1/g/<group>/snapshot` | Encrypted full state "up to batch n", in chunks. Used by new devices and to let the relay drop old batches |
| `GET /v1/g/<group>/live` (WebSocket) | Optional: "batch n arrived" pings. Without it, Nomie fetches on open, on resume and on a timer while on screen |
| `DELETE /v1/g/<group>` | Delete the group (start over) |

- **Rules:**
  - Every call except `info` needs the token (`Authorization: Bearer`).
  - CORS is open, because access is by token and there are no cookies.
  - JSON errors; size limits come from `info`.
- **Versioning:** the protocol number is part of the path, and every batch carries a format version inside the encryption. A newer app reads older batches. A batch from a newer format is held (not applied) with "Update Nomie on this device". The stop is stored (`blockedAt`), but each start of the engine clears it, so an updated app looks at that batch again and stops only if it is still too new (round 21: before that, an updated device stayed stopped for good). A stopped device still sends its own changes.
- **Retention:**
  - The relay keeps batches until a snapshot covers them, and for at least 30 days after.
  - A device away longer than that loads the snapshot instead and merges it by clock, so delete records are part of the snapshot.

## 11. Hosts, from the first networked round

The protocol logic is in one shared module (`relay/core/`) with a small storage interface. Every host is a thin wrapper, and **one conformance test suite runs against each host**. A host counts as supported only when it passes.

| Host | What it is | Setup | Notes |
|---|---|---|---|
| **Cloudflare** (`relay/cloudflare/`) | A Worker plus one SQLite Durable Object per group, using WebSocket hibernation | Free account → `npx wrangler login`, `npx wrangler deploy` (or I deploy with a token you store as a secure credential). About 15 min, once | Free plan: 100,000 requests a day, 1 GB per group, 5 GB per account (checked 2026-11-30). Personal use needs a few hundred requests a day |
| **Home server** (`relay/node/`) | One Node.js file, no database (append-only files with checksums, snapshots written then renamed), plus a Dockerfile | Raspberry Pi, NAS or any always-on computer: `node relay/node/server.mjs --data ./relay-data`, or `docker run` | Can also serve the web version (§14) |
| *Later:* storage you already have (WebDAV/Nextcloud, an S3 bucket) | A connector that stores batch files, with no server code | Address + password | No live pings: Nomie checks on open and resume |

**HTTPS is required.** Nomie runs as `https://localhost`, and Android blocks plain `http://` from such a page. For a home server, the guide offers:
- **Tailscale** (free for personal use; `tailscale serve` gives the Pi a real `https://…ts.net` address that only your devices reach; the tablet needs the Tailscale app). This is my recommendation.
- **Caddy** with your own domain (automatic certificates, a port opened on the router).
- **Cloudflare Tunnel** (the data stays on your server; Cloudflare only forwards it).

**Moving between hosts:** Settings → Sync → Change relay → new address. The device uploads a snapshot to the new relay, and the other devices change the address too, or pair again. Nothing is lost, because every device holds the full data.

## 12. When Nomie talks to the relay

| Moment | What happens |
|---|---|
| A local change | Sent about 0.5 s later, several changes in one batch |
| Nomie comes on screen (open, resume, screen on) | Fetches what is waiting, then listens on the live connection |
| Network comes back (`online`) | Sends and fetches |
| Nomie goes to the background | Tries to send what is waiting (briefly), closes the connection. **Nothing while hidden** |
| The relay is unreachable | Retries with growing gaps, only while on screen |

## 13. What you see

- **Settings → Data → Sync**, one row. Its subtitle reads "Off", "Up to date · 2 min ago", "3 changes waiting" or "Needs attention". There's no indicator anywhere else and no toasts. A held batch (§8) shows its question when you open the app.
- **The Sync screen:**
  - When off: a short explanation, **Set up on this device** (relay address → check → create) and **Join with a code**.
  - When on:
    - status and **Sync now**;
    - **Add a device** (QR code + pairing code);
    - **Devices**: names and last seen, from inside the encrypted batches, so the relay doesn't know them;
    - **Kept copies (n)**: view, or restore one;
    - **Change relay**, **Start over with a new key**, **Turn off on this device**.
- **Built from Nomie's existing parts:** lists (`.n-item`), buttons and alerts. No new visual language, and the `primary-700`/`gray-*` tokens for contrast.

## 14. The desktop (web) version

- **It is the web build of the same code** (`npm run build`, with the service worker so it works offline). It needs no build per platform: Windows, Mac and Linux get the same files.
- **Hosting:** it is static files. Where it can live:
  - in the Cloudflare relay's Worker (static files are free and unlimited), giving one address for both;
  - on the home server (`--web ./dist`);
  - on any static host.
- **Install:** open the address in Chrome or Edge and choose Install app. It runs in its own window from its own copy, and the host is only needed for installing and updating.
- **Joining:** Settings → Sync → Join with a code, then type the pairing code. Nomie asks the browser for persistent storage. If the browser ever clears it anyway, joining again downloads everything.
- **Phone-only features** (native snapshots, full screen) don't appear.

## 15. Ready to publish

- No relay address, account, key or token is in the code or the repository; each user enters their own.
- Each user deploys their own relay. A public repository would get a **Deploy to Cloudflare** button and the home-server guide.
- **Advised against:** a shared relay run for everyone (one free quota shared by all, abuse, responsibility for other people's data).
- The protocol and the batch format are documented in `STORAGE_ARCHITECTURE.md`, so others can write hosts and connectors; the conformance suite tells them when they are right.
- The docs state what the relay can see (sizes, times) and what it cannot (anything you wrote).
- Separate from sync, a public release needs its own app id and signing key (yours stay yours).

## 16. New storage (additive only)

| Key | Content |
|---|---|
| `sync/config` | Device id and name, relay address, group id, last batch number fetched. **The secret is stored here too, and is excluded from backups and snapshots** (like the PIN today) |
| `sync/idx/<path>` | Per synced path: `{ itemKey: [hash, clock] }`, and delete records `[null, clock]` |
| `sync/out/<n>` | Outbox: changes not yet confirmed by the relay |
| `sync/kept` | Kept copies (§6) |
| `sync/held` | A held batch waiting for your answer (§8) |
| localStorage `nomie-sync-dirty` | Paths being written (crash recovery, §5) |

Expected sizes for three years of entries: an index of about 1–2 MB, split per book. The relay: around 10 MB a year of encrypted changes, plus one snapshot of a few MB.

## 17. Performance budgets (measured against the previous release, as always)

- **Sync off:** no change at all. The sync code is a separate chunk that is never loaded.
- **Sync on:**
  - Tap → Saved unchanged (the detector runs after the write).
  - Detecting the changes in a book: ≤ 15 ms at 4× CPU throttle.
  - Start-up to interactive: at most +50 ms; the connection opens after interactive.
  - The first full upload of three years of data: under a minute, in the background, with progress shown.
- **Energy:** hidden = 0 network and 0 wake-ups (`idle-energy.mjs`). On screen, the live connection is idle between changes.

## 18. How it will be tested

- **Unit tests:**
  - splitting and joining every file type in §4;
  - hashing and the detector, including crash recovery through the dirty paths;
  - the clock and every merge row in §6;
  - delete records (no resurrection) and idempotent apply;
  - encryption round trip, and a tampered batch refused;
  - the held-batch rule, and Kept copies.
- **Two simulated devices** (in memory, with an in-memory relay):
  - random sequences of adds, edits, deletes, moves, going offline and conflicts;
  - afterwards both devices must hold exactly the same data, and no entry may be missing unless it was deleted.
  - This is the main proof, and the first networked round depends on it.
- **Relay conformance:** one suite run against the in-memory relay, the home-server relay and the Cloudflare relay (run locally with Wrangler). It covers idempotent append, paging, snapshots, auth, CORS and live pings.
- **Browser check `scripts/sync-check.mjs`:** two browser profiles and a local home-server relay. Every check reads what was stored.
  - A tap on A appears on B.
  - B is closed while A logs; B opens and has the entry.
  - Both offline, both edit; they merge.
  - A delete doesn't come back.
  - Joining with existing data.
  - The web build as a third device.
  - Sync off = no network at all.
- **Existing suites:** all unchanged, run with sync off and with sync on. Plus speed and energy against the previous release.
- **Your phone and tablet:** a checklist in TESTING.md with real relays (Cloudflare, and the home server if you set one up).

## 19. Rounds

| Round | Contents | You can try |
|---|---|---|
| 15: sync core, no network | Items, index, detector, clock, merge, appliers, delete records, safeguards, Kept copies, in-memory relay, the two-device simulation | Nothing visible: an APK that behaves exactly like 14 |
| 16: relays and transport | Protocol v1, `relay/core`, Cloudflare host, home-server host (+ Docker), conformance suite, encryption, the connector, the connection lifecycle, setup guides for both hosts | Deploying a relay (Cloudflare or home server); a hidden developer switch to sync two devices |
| 17: in the app | The Sync screen, pairing (QR via the camera app, code), Devices, held batches, the web version and its hosting, docs, APK | The real thing: phone + tablet (+ desktop) |
| 18 | Fixes from your use | |

Each round follows the usual workflow: branch, tests that fail on the old code, build, APK, docs, report.

## 20. Not included

- Real-time co-editing of the same note, and sharing with other people.
- Accounts, a shared public relay, any Nomie-run server.
- Syncing device settings or plugin storage (possible later).
- Background updates while Nomie is closed.
- Re-enabling the old CouchDB or Nomie Server engines (they stay hidden and untouched).

## 21. Questions for you (my assumption in brackets)

1. **Conflicts:** newer wins, and the other version is kept in Kept copies? (yes)
2. **The tablet has its own data when it joins:** add it to the group? (yes, nothing replaced)
3. **Held deletes:** more than 20 items, or 5% of a kind, asks you first? (yes)
4. **Pairing by QR** through the camera app, with no camera permission for Nomie, plus a typed code for the desktop? (yes)
5. **Devices list** with names and last seen? (yes; small, and helps when something looks wrong)
6. **Your setup:** an Android tablet; the desktop in any browser; data only, no device settings. (as stated)
7. **Which relay you'll use first** (both are built in round 16): Cloudflare or a home server? Do you already run something at home (Pi, NAS, Tailscale)?

## 22. Decided (2026-11-30) and what round 15 showed

- **Owner's answers:** §21 Q1–5 as proposed. Devices: an Android tablet and any desktop browser. Data only. First relay: Cloudflare; the home server is built alongside it in round 16.
- **Built in round 15** (`src/domains/sync/`; nothing in the app starts it yet):
  - `sync-hooks.ts`: the only always-loaded part. The Storage facade calls it before and after each put and delete.
  - `sync-items.ts` and `sync-paths.ts`: §4.
  - `sync-clock.ts` and `sync-hash.ts`: the clock and hashing.
  - `sync-device.ts`: the engine (§5–§8), with its storage and relay passed in.
  - `sync-app.ts`: the appliers, the refresh afterwards, and `startSync` / `stopSync`.
  - `memory-relay.ts`: the relay behaviour of §10 (idempotent by batch id, paged).
- **Store changes:**
  - `applyRemote` on the KV and Array stores. It loads the file first, and puts memory back on a failed write.
  - `LedgerStore.applyRemoteBook`: in the lock, reading the stored book, never overwriting a non-list.
  - `applyRemoteBoards` and `applyRemoteDashboards`.
- **The simulation found two real bugs, both fixed and covered by tests that fail without the fix:**
  1. A failed index write could hide a later delete of the same item, so the other devices kept it.
     - Fix: the index is kept in memory, and is updated only after its changes are in the outbox.
     - An index whose save failed is saved at the next check; until then the path stays dirty.
  2. An early return left a stale "held" answer for good. After a held batch, sync would have stopped for good.
- **Joining:** where both devices have an item, the group's version wins and the other is kept (§9). The joining device detects nothing until it has taken in the group, then scans its own data.
- **Measured** (desktop Chromium, not phone numbers):
  - Checking a 300-entry book: 3–4 ms.
  - The first scan of 3 years (32,400 entries): 0.4 s.
  - With sync off: tap → Saved and start-up unchanged against Preview 14; main bundle +1.7 KB.

## 23. What round 16 built (2026-11-30), and differences from the plan above

- **Relays** (`relay/`): `core/relay.mjs` (protocol v1 + the `/join` page), `node/server.mjs` + Dockerfile, `cloudflare/` (Worker, SQLite Durable Object per group, hibernating WebSockets, the web version as static assets). The conformance suite passes 11/11 on the memory core, the home server and Cloudflare (`wrangler dev`). Guides: `docs/sync/CLOUDFLARE.md`, `docs/sync/HOME_SERVER.md`.
- **In the app**: Settings → Data → Sync (§13), the runner (§12), encryption (§9), pairing by QR or code. The QR opens `<relay>/join#<code>`; that page hands the code to the app (`nomie6sync://join`, no permission) or opens the web version. The code never reaches a server (`#`).
- **Different from the plan:**
  - *Change relay* is part of *Start over with a new key*: a new group on the chosen relay, then the other devices join again with the new code. Same result, one path to test.
  - *Snapshots*: the relays store and serve them (tested), but the app doesn't write them yet. Without a snapshot no batch is ever removed, so a device away for a long time still catches up from the batches. At personal volumes (about 10 MB a year) that is fine for years; using snapshots to trim the relay is for later.
  - *Held mass deletes*: besides Apply ("Delete here too"), **Keep them** puts the items back on the other devices (sent again, newer than the deletes).
  - *Devices list*: a device appears once it has sent something (it announces itself at least every 12 hours while on screen).
- **Found and fixed while building:** `listBooks` matched sync's index keys (`sync/idx/data/books/…`); Delete everything switched sync off before its last "Cancel" chance; writes made during start-up, before the engine loaded, were not marked.
- **Re-review of round 15 (each with a test that fails on the round-15 engine):** a save landing while an incoming change was applied to the same file could be overwritten without a kept copy (R1); a crash right after an applied write made the next start send the applied value again with a new clock, beating a newer edit (R2), and lost the replaced version (R3); a write in flight when a check finished could be marked clean (R4); a delete left a duplicated id's second copy, which came back (R5). An engine being replaced now finishes before the next opens (R6). New key: `sync/applying` (the journal of an apply in progress).
- **The independent review's further findings (Preview 17; `sync-review.spec.ts`, all fail on the round-15 engine):** a join whose history held a mass delete never finished (a joining device no longer holds deletes); a crash after applying but before the clock was saved could make a later local edit lose (the clock is stored before applying, and a new local version is always later than the one it replaces); a batch naming a file this app doesn't sync was skipped for good (it now stops sync: "update Nomie"); a note moved to another day on another device reopened the task it finished (deletes are reported once per apply, without moves); Plan's and Workouts' other settings (`@rest`) now get kept copies; "Delete here too" makes an on-device snapshot first (§8).
- **Known and accepted for now:** kept copies are capped at 1000 (the oldest go); a store write failing while a local edit lands in between can drop that edit from memory (KV/Array rollback); tabs and dashboards have no write queue; a device whose clock is far in the future pushes every clock forward; restoring an old backup brings back entries deleted elsewhere, as new changes (by design, §8).

## 24. Round 18 (Preview 18): tabs, the rest of the data, and joining replaces

What the owner saw on the first real run (phone set up, tablet with old template data joined, desktop fresh): the trackers and entries arrived within a second, but every tab layout was lost, and every tracker landed in the Main tab. The tablet's own template trackers reached the phone.

**Causes (round 15 bugs):**
- **The tabs never synced.** They are stored in `boards.json`; the sync list (and the appliers, and the Kept-copies labels) named `uniboards.json`, an old name nothing writes.
- **Everything went into Main.** `UniboardStore` puts every tracker this device hasn't seen before into Main (localStorage `main-board-seen-trackers`), and a tracker that arrives by sync counts as new.
- **A tab could be stripped on arrival.** The same pass removes tab entries whose tracker isn't known. A tab that arrives before its trackers would lose them, and that change would be sent back.
- **Joining merged.** A joining device's own items went to the group (the group's version won where both had one).

**What changes:**
1. **Tabs sync:** `boards.json`, items by `id`, plus `@order`. That covers each tab's name, its trackers and their order, and the order of the tabs. Which tab is open, and the All, People and Context tab switches, stay per device (preferences). Two devices changing the same tab while both are offline: the newest change wins, and the other goes to Kept copies (owner, §24 Q4).
2. **Trackers from another device are placed by that device.** A tracker that arrives by sync is marked seen on arrival, so it's never added to Main. A tracker created on this device still goes to Main, as before.
3. **Tab entries are removed only for deleted trackers.** An entry is removed only when its tracker was seen here and is gone now. An entry whose tracker hasn't arrived yet stays (the Track screen already skips it).
4. **More data syncs** (the owner: everything you set up, unless the risk isn't worth it):
   - `chart-options.json`: chart settings per tracker (kv).
   - `writing-prompts.json`: your writing prompts (array by `id`).
   - `plugins/<id>/prefs.json`: plugin settings (kv); the installed plugins list already syncs.
   - **Still per device:**
     - Preferences: theme, font, start page, bottom tabs, PIN, AI keys (device settings, §22).
     - Plugins' own data files (`plugins/<id>/<key>.json`): any shape, written by third-party code.
     - Saved searches (search history in localStorage).
     - Awards and goal-status caches (worked out from the data).
     - Custom units: nothing in the app writes them.
5. **Joining a group replaces this device's data** (the owner, §24 Q1: "Combine" makes no sense).
   - **Warning first.** Before joining, the Sync screen counts what's here (trackers, people, entries, tabs, goals, dashboards, Plan and workout items). If there's anything, it shows: "This device already has … Joining replaces it with the data from your other devices. Nothing from this device is sent to them." The choices are **Back up and replace** and Cancel.
   - **Backup.** On Android, an on-device snapshot (reason `pre-sync-join`) is taken; if it fails, nothing changes. On the web, the backup file is downloaded; if that fails, nothing changes.
   - **Clearing.** Every synced file is emptied through its owning store (the same appliers as incoming changes). This happens before sync is switched on, so no delete is recorded or sent. `main-board-seen-trackers` is cleared too, so the group's tabs are taken as they are.
   - **Join.** Nothing of this device's old data is left to scan.
   - A device with no data (a fresh install) joins without a question.
6. **Data that starts syncing in an update comes from the group's first device.**
   - **Problem.** The phone, tablet and desktop each already have a `boards.json`, and whichever device updated first would win. The web version updates as soon as the relay is redeployed, so the desktop's Main-only layout would replace the phone's tabs.
   - **Levels.** Each synced file has a level (1: round 15's files; 2: this round's). A device stores the level it has taken up (`sync/state.level`, absent = 1).
   - **Who seeds.** The group's first device is the sender of batch 1 (fetched once from the relay). After the update it takes up level 2: it checks the new files and sends them, then a marker batch (`seeded: 2`).
   - **The other devices wait.** Until a device receives that marker, it doesn't send the new files. Incoming changes to them replace its own (its version goes to Kept copies). The Sync screen says: "Tabs and settings will come from Phone once it has this update."
   - **When the marker arrives.** The device's own items of those files that the group doesn't have are removed (to Kept copies), and it takes up level 2. That's replace semantics again, so the tablet's old template tabs never reach the phone.
   - **If the first device is gone.** "Use this device's tabs and settings" on any waiting device seeds from it instead (after a confirmation).
   - **New groups and late joiners.** A group created on Preview 18 starts at level 2. A device joining later takes the group's level.
   - **Older devices.** A Preview 17 device stops with "update Nomie" as soon as it sees a level-2 file (§23).
   - The same mechanism carries anything added to sync later.

**New storage:** `sync/state.level`, `sync/state.firstDev`; batch field `seeded`. Nothing in users' files changes.

**The owner's steps after updating:**
1. Update the phone first and open it once.
2. On the tablet: Sync → Turn off on this device → Join with a code → Back up and replace.
3. The desktop takes the phone's tabs by itself.
4. Delete the tablet's leftover template trackers on the phone (§24 Q2 unanswered: deleting them by hand; the deletes reach every device).

## 25. Round 19 (Preview 19): hardening, nothing visible

The limits accepted in §23 that mattered more once tabs synced. Each has a test that fails on Preview 18.

1. **Tabs and dashboards: one write queue each.**
   - **Problem:** each writer read `boards.json` / `dashboards.json` (or used the list on screen) and wrote it back later. A tap and a tab or dashboard arriving from another device could undo each other. `saveDashboards` didn't even wait for its write.
   - **Fix:** every write goes through `updateBoards(change)` / the dashboard queue. The change is applied to what is stored at that moment, and a failed read or write throws instead of writing an empty list.
   - **Reordering:** reordering tabs from a list shown before a tab arrived used to be refused silently. Now only the order is taken from the list (`saveBoardOrder`).
2. **A failed sync write keeps local edits.** `applyRemote` in the KV and Array stores used to put memory back to a copy taken before the write. That dropped a tap saved meanwhile, and the next save wrote it out of storage too. Now memory reloads the stored file once the writes in flight have landed.
3. **A device whose date is far ahead** (more than `MAX_AHEAD_MS`, 1 hour) no longer moves the other devices' clocks. Its changes still win or lose by their own clock. Editing such an item gives a clock just after it (`clockAfter`), so the edit still wins.
4. **An interrupted replacing join finishes at the next start.**
   - **Marker:** `sync/replacing` holds the relay, the secret and the device name. It is saved after the backup and before clearing, and removed once the sync settings are saved. From then on the runner finishes the join by itself, as before.
   - **Boot:** at start, the marker makes sync load and do the clearing again (the result is the same however far it got). It lives under `sync/`, so it is never in a backup.
5. **Not done (low priority):** the app still doesn't write relay snapshots, so the relay keeps every batch (about 10 MB a year at personal volumes).

**New storage:** `sync/replacing` (transient).
