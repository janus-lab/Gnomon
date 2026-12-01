/**
 * One device's sync engine (docs/specs/SYNC.md §5–§8).
 *
 * Everything it touches is passed in (SyncIO, RelayConnector), so the same code runs in the
 * app and in the two-device simulation (sync-simulation.spec.ts).
 *
 * - Local changes: after a synced path is written, `detect` splits the stored file into items,
 *   compares their hashes with the path's index (`sync/idx/<path>`) and appends every
 *   difference to the outbox (`sync/out/<n>`) with a clock. A path is marked dirty before its
 *   write and cleared after its index is saved, so a crash in between is caught at start.
 * - Sending: outbox entries go to the relay as batches whose id is fixed (`<device>:<n>`), so a
 *   retry never makes a duplicate. Entries are removed only after the relay confirmed them.
 * - Receiving: per item, the newest change wins. A local version that the other device had not
 *   seen is kept in Kept copies before it is replaced. A delete leaves a delete record in the
 *   index, so the item can't come back. Changes are applied through the owning store (io.apply),
 *   then the index is updated; the detector then finds nothing new (no echo).
 * - Held: a batch that would delete many items waits for the owner (§8).
 * - Levels (§24.6): a file that starts syncing in an update is taken up from the group's first
 *   device. Until its marker batch (`seeded`) arrives, a device doesn't send those files, and
 *   what arrives for them replaces its own (kept copies); then its own leftovers are removed.
 *
 * All work on stored data runs on one queue, so detection and applying never interleave.
 */
import { HybridClock, MAX_AHEAD_MS, compareClocks, parseClock, type ClockValue } from './sync-clock'
import { itemHash, jsonCopy } from './sync-hash'
import { ORDER, applyToFile, isStructuralKey, splitFile } from './sync-items'
import { SYNC_LEVEL, deleteGroupOf, isBookSyncPath, isSyncedPath, syncKind, syncLevelOf } from './sync-paths'

/**
 * Batch format. 2 (round 20, Also Include 2): trackers can hold formulas, chains and quick
 * amounts that Preview 19 and earlier would save unworked or drop when editing a tracker, so
 * those devices stop with "update Nomie" instead. Format 1 batches are still applied.
 */
export const SYNC_FORMAT = 2

/** One item change. p = path, k = item key, c = clock, b = the clock of the version it replaced */
export type Change = { p: string; k: string; c: ClockValue; b?: ClockValue | null; v?: any; d?: 1 }
/** seeded: the sender has taken up this level, and sent its files of it before this batch (§24.6) */
export type BatchData = { v: number; dev: string; changes: Array<Change>; name?: string; at?: number; seeded?: number }
export type RelayBatch = { seq: number; id: string; data: any }

export interface RelayConnector {
  /** Append batches; returns their numbers. Must be idempotent by batch id. */
  push(batches: Array<{ id: string; data: BatchData }>): Promise<Array<number>>
  /** Batches with a number above `after`, oldest first */
  pull(after: number, limit: number): Promise<{ batches: Array<RelayBatch>; more: boolean }>
}

export interface SyncMeta {
  get(key: string): Promise<any>
  put(key: string, value: any): Promise<void>
  delete(key: string): Promise<void>
  list(prefix: string): Promise<Array<string>>
}

export interface SyncDirty {
  add(path: string): void
  remove(path: string): void
  all(): Array<string>
}

export type ApplySummary = { paths: Array<{ path: string; puts: Array<string>; deletes: Array<string> }> }

export interface SyncIO {
  /** The stored value (null when missing). Must throw when it can't be read. */
  read(path: string): Promise<any>
  /** Every stored path */
  list(): Promise<Array<string>>
  /**
   * Change a file through the store that owns it. `change` gets the current value and returns
   * the next one (the same object when nothing changes). Must throw if the write failed.
   */
  apply(path: string, change: (current: any) => any): Promise<void>
  /** After incoming changes were applied: refresh what depends on them (views, usage) */
  afterApply?(summary: ApplySummary): Promise<void>
  meta: SyncMeta
  dirty: SyncDirty
  now?(): number
}

export type IndexEntry = [string | null, ClockValue]
export type PathIndex = { [key: string]: IndexEntry }

export type KeptCopy = { path: string; key: string; value: any; at: number; replacedBy: ClockValue; deleted?: boolean }

export type HeldBatch = { toSeq: number; changes: Array<Change>; deletes: { [group: string]: number } }

export type SyncState = {
  deviceId: string
  lastSeq: number
  outSeq: number
  clock: ClockValue | null
  joined: boolean
  held?: { toSeq: number; deletes: { [group: string]: number } } | null
  /** A batch in a newer format than this app reads: nothing after it is applied (§10) */
  blockedAt?: { seq: number; version: number } | null
  /** Other devices of the group, from inside their batches (the relay never sees names) */
  devices?: { [deviceId: string]: { name: string; seen: number } }
  /** When this device last told the others it's still here */
  announcedAt?: number
  /** The level of files this device syncs (absent: 1, the round-15 files) (§24.6) */
  level?: number
  /** The highest level the group has seeded, as far as this device has seen */
  groupLevel?: number
  /** The sender of the group's batch 1: the device a new level is taken up from */
  firstDev?: string
}

export type SyncOptions = {
  /** Hold incoming deletes: more than `max` in a group, or at least `floor` and more than `pct`% */
  hold?: { max: number; floor: number; pct: number }
  maxChangesPerEntry?: number
  pushLimit?: number
  pullLimit?: number
  maxKept?: number
  /** Most bytes of changes (as JSON) per outbox entry: one batch stays far below the relay's limit */
  maxEntryBytes?: number
  /** This device's name, sent inside its batches */
  deviceName?: string
  /** Called after local changes were queued (the runner sends them shortly after) */
  onOutbox?: () => void
  /** The highest level this app syncs (tests open older devices with a lower one) */
  level?: number
}

const STATE = 'sync/state'
const HELD = 'sync/held'
const KEPT = 'sync/kept'
const OUT = 'sync/out/'
const IDX = 'sync/idx/'
/** An apply in progress: the index entries it will record, finished at the next start after a crash */
const APPLYING = 'sync/applying'

/** An item's hash, or null when it is not there */
const hashOf = (item: any): string | null => (item === undefined ? null : itemHash(item))

export const idxKey = (path: string) => `${IDX}${path}`
const outKey = (n: number) => `${OUT}${String(n).padStart(10, '0')}`

export const randomDeviceId = (): string => {
  const a = new Uint8Array(8)
  globalThis.crypto.getRandomValues(a)
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')
}

export class SyncDevice {
  readonly opts: Required<Omit<SyncOptions, 'deviceName' | 'onOutbox'>> & Pick<SyncOptions, 'deviceName' | 'onOutbox'>
  /** The group's first device was looked up on the relay (once per engine, when it wasn't known) */
  private firstLookedUp = false
  state: SyncState
  clock: HybridClock
  lastError: string | null = null
  /** False while a joining device takes in the group's data (its own data is scanned after) */
  private detecting = true
  private queue: Promise<any> = Promise.resolve()
  private scheduled = new Set<string>()
  private gen = new Map<string, number>()
  private pushing: Promise<number> | null = null
  /**
   * The indexes as this engine knows them. Updated only after the changes they record are safely
   * in the outbox (or applied), and kept even if saving the index fails: a failed index write must
   * not make a later change of the same item (a delete) invisible. The path then stays dirty, so
   * the index is saved again with the next check.
   */
  private idxCache = new Map<string, PathIndex>()
  /** Paths whose index in memory is newer than the stored one (its last save failed) */
  private idxUnsaved = new Set<string>()
  private pulling: Promise<string> | null = null
  /** Writes started and not finished, per path: a path is clean only when none is in flight */
  private inflight = new Map<string, number>()
  /** Closed engines take no new work (a new engine for the same storage may be starting) */
  private closed = false

  private constructor(public io: SyncIO, public relay: RelayConnector, state: SyncState, opts: SyncOptions = {}) {
    this.opts = {
      hold: opts.hold || { max: 20, floor: 5, pct: 5 },
      maxChangesPerEntry: opts.maxChangesPerEntry || 500,
      pushLimit: opts.pushLimit || 20,
      pullLimit: opts.pullLimit || 100,
      maxKept: opts.maxKept || 1000,
      maxEntryBytes: opts.maxEntryBytes || 300_000,
      deviceName: opts.deviceName,
      onOutbox: opts.onOutbox,
      level: Math.min(opts.level || SYNC_LEVEL, SYNC_LEVEL),
    }
    this.state = state
    this.clock = new HybridClock(state.deviceId, state.clock)
    this.detecting = state.joined
  }

  /** Load (or start) this device's sync state and catch up on paths a crash left unchecked */
  static async open(io: SyncIO, relay: RelayConnector, opts: SyncOptions & { deviceId?: string } = {}): Promise<SyncDevice> {
    let state: SyncState = await io.meta.get(STATE)
    if (!state || !state.deviceId) {
      state = { deviceId: opts.deviceId || randomDeviceId(), lastSeq: 0, outSeq: 0, clock: null, joined: false }
      await io.meta.put(STATE, state)
    }
    // A stop at a batch an older version of this app couldn't read: this version may read it
    // (the device was updated), so the next pull looks at that batch again and stops again only
    // if it is still too new. Nothing after the stop was applied (lastSeq is before it)
    if (state.blockedAt) state.blockedAt = null
    const device = new SyncDevice(io, relay, state, opts)
    // An apply a crash interrupted is finished first, before any check could take its writes
    // for local changes (and send them again with new clocks)
    device.run(() => device.recoverApplying()).catch(() => undefined)
    if (state.joined) for (const p of io.dirty.all()) device.schedule(p)
    return device
  }

  private now() {
    return this.io.now ? this.io.now() : Date.now()
  }

  /** The level this device syncs now */
  get level(): number {
    return Math.min(this.state.level || 1, this.opts.level)
  }

  /** Whether this device checks and sends a path (its level is taken up) */
  isActive(path: string): boolean {
    const l = syncLevelOf(path)
    return l > 0 && l <= this.level
  }

  /**
   * Waiting for the group's first device to send the files of a newer level: who that is
   * (its name, as far as known), or null when nothing waits.
   */
  waitingFor(): { level: number; deviceId: string | null; name: string } | null {
    if (!this.state.joined || this.level >= this.opts.level) return null
    const id = this.state.firstDev || null
    return { level: this.opts.level, deviceId: id, name: (id && this.state.devices?.[id]?.name) || '' }
  }

  private async saveState() {
    this.state.clock = this.clock.current()
    await this.syncOutSeq()
    await this.io.meta.put(STATE, this.state)
  }

  /**
   * The outbox number never goes back: if storage already holds a higher one (another engine on
   * the same storage got further), take it. A reused number is a reused batch id, which the
   * relay ignores as already stored.
   */
  private async syncOutSeq() {
    const stored: SyncState | null = await this.io.meta.get(STATE)
    if (stored && stored.deviceId === this.state.deviceId && typeof stored.outSeq === 'number' && stored.outSeq > this.state.outSeq)
      this.state.outSeq = stored.outSeq
  }

  /** A clock for a new local version: always later than the version it replaces */
  private tickAfter(prev: ClockValue | null | undefined): ClockValue {
    let c = this.clock.tick(this.now())
    if (prev && compareClocks(c, prev) <= 0) {
      // A version from a device whose date is far ahead: just after it, this clock stays (§25)
      if (parseClock(prev).wall > this.now() + MAX_AHEAD_MS) return this.clock.clockAfter(prev)
      this.clock.observe(prev, this.now())
      c = this.clock.tick(this.now())
    }
    return c
  }

  /**
   * Stop taking work. What is running finishes (await idle()); nothing new starts. Used before
   * another engine opens the same storage, so two never write the outbox numbers at once.
   */
  close() {
    this.closed = true
  }

  get isClosed() {
    return this.closed
  }

  /** Run on the queue. Errors are recorded and passed on to the caller. */
  private run<T>(task: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('sync: this engine was closed'))
    const result = this.queue.then(task, task)
    this.queue = result.then(
      () => undefined,
      (e) => {
        this.lastError = e?.message || String(e)
        console.error('sync:', e)
      }
    )
    return result
  }

  /** Resolves when the queue is empty */
  async idle(): Promise<void> {
    let q: Promise<any>
    do {
      q = this.queue
      await q
    } while (q !== this.queue)
  }

  // ---------------------------------------------------------------- hooks (from Storage)

  willWrite(path: string) {
    if (!isSyncedPath(path) || this.closed) return
    this.gen.set(path, (this.gen.get(path) || 0) + 1)
    this.inflight.set(path, (this.inflight.get(path) || 0) + 1)
    this.io.dirty.add(path)
  }

  didWrite(path: string) {
    if (!isSyncedPath(path) || this.closed) return
    const n = (this.inflight.get(path) || 0) - 1
    if (n > 0) this.inflight.set(path, n)
    else this.inflight.delete(path)
    this.schedule(path)
  }

  private schedule(path: string) {
    if (this.scheduled.has(path) || this.closed) return
    this.scheduled.add(path)
    this.run(async () => {
      this.scheduled.delete(path)
      await this.detect(path)
    }).catch(() => undefined)
  }

  // ---------------------------------------------------------------- local changes

  /** A copy of the path's index (entries are replaced, never changed in place) */
  private async loadIndex(path: string): Promise<PathIndex> {
    let idx = this.idxCache.get(path)
    if (!idx) {
      idx = (await this.io.meta.get(idxKey(path))) || {}
      this.idxCache.set(path, idx)
    }
    return { ...idx }
  }

  private async saveIndex(path: string, idx: PathIndex) {
    this.idxCache.set(path, idx)
    try {
      await this.io.meta.put(idxKey(path), idx)
      this.idxUnsaved.delete(path)
    } catch (e) {
      this.idxUnsaved.add(path)
      throw e
    }
  }

  /** Compare a stored file with its index; record every difference as a change */
  private async detect(path: string): Promise<number> {
    if (!this.detecting) return 0
    const kind = syncKind(path)
    if (!kind) return 0
    // A file of a level not taken up yet: never sent from here (it is checked when it is)
    if (!this.isActive(path)) {
      this.io.dirty.remove(path)
      return 0
    }
    const generation = this.gen.get(path) || 0
    const value = await this.io.read(path)
    const items = splitFile(kind, value)
    const idx = await this.loadIndex(path)
    const changes: Array<Change> = []
    for (const [k, item] of items) {
      const h = itemHash(item)
      const e = idx[k]
      if (e && e[0] === h) continue
      const c = this.tickAfter(e ? e[1] : null)
      changes.push({ p: path, k, c, b: e ? e[1] : null, v: jsonCopy(item) })
      idx[k] = [h, c]
    }
    for (const k of Object.keys(idx)) {
      if (idx[k][0] === null || items.has(k) || isStructuralKey(k)) continue
      const c = this.tickAfter(idx[k][1])
      changes.push({ p: path, k, c, b: idx[k][1], d: 1 })
      idx[k] = [null, c]
    }
    // Outbox first: if that fails, the index is left as it was and the changes are found again
    if (changes.length) await this.appendOutbox(changes)
    // The index is saved when it changed, or when its last save failed. Until it is stored, the
    // path stays dirty: after a crash it is checked again against the stored (older) index.
    if (changes.length || this.idxUnsaved.has(path)) await this.saveIndex(path, idx)
    // Clean only when no write came in since the check began and none is still in flight (a
    // write in flight may not be stored yet: what was read may not include it)
    if ((this.gen.get(path) || 0) === generation && !this.inflight.get(path)) this.io.dirty.remove(path)
    return changes.length
  }

  private async appendOutbox(changes: Array<Change>, seeded?: number) {
    // Entries of at most maxChangesPerEntry changes and maxEntryBytes of JSON (a single larger
    // change gets an entry of its own)
    const entries: Array<Array<Change>> = []
    let cur: Array<Change> = []
    let bytes = 0
    for (const c of changes) {
      const size = JSON.stringify(c).length
      if (cur.length && (cur.length >= this.opts.maxChangesPerEntry || bytes + size > this.opts.maxEntryBytes)) {
        entries.push(cur)
        cur = []
        bytes = 0
      }
      cur.push(c)
      bytes += size
    }
    if (cur.length || !changes.length) entries.push(cur)
    for (const entry of entries) {
      // The number is reserved (state saved) before the entry is written: a crash leaves a gap, never two entries with one number
      await this.syncOutSeq()
      this.state.outSeq++
      const n = this.state.outSeq
      await this.saveState()
      await this.io.meta.put(outKey(n), seeded ? { changes: entry, seeded } : { changes: entry })
    }
    if (this.opts.onOutbox) {
      try {
        this.opts.onOutbox()
      } catch (e) {}
    }
  }

  /** Tell the other devices this one is here, and its name (an empty batch) */
  announce(): Promise<void> {
    return this.run(async () => {
      this.state.announcedAt = this.now()
      await this.appendOutbox([])
    })
  }

  setDeviceName(name: string) {
    this.opts.deviceName = name
  }

  /** Check every synced file (first device, or a joining device after taking in the group) */
  scanAll(): Promise<number> {
    return this.run(async () => {
      const stored = ((await this.io.list()) || []).filter(isSyncedPath)
      const indexed = (await this.io.meta.list(IDX)).map((k) => k.slice(IDX.length)).filter(isSyncedPath)
      let count = 0
      for (const p of Array.from(new Set([...stored, ...indexed])).sort()) count += await this.detect(p)
      return count
    })
  }

  /** The first device of a group: everything here becomes the group's starting point */
  async create(): Promise<void> {
    this.state.joined = true
    this.state.level = this.opts.level
    this.state.groupLevel = this.opts.level
    this.state.firstDev = this.state.deviceId
    this.detecting = true
    await this.run(() => this.saveState())
    await this.scanAll()
    // After everything was checked: the files of every level are in the outbox before the marker
    await this.run(() => this.appendOutbox([], this.opts.level))
  }

  /**
   * Join a group: take in what the group has first (where both have an item, the group's
   * version wins and this device's is kept), then add this device's own data.
   */
  async join(): Promise<string> {
    this.detecting = false
    const result = await this.pullAll()
    if (result === 'held' || result === 'blocked') return result
    this.state.joined = true
    // The group's level: what its devices have seeded (a group from before levels: 1)
    this.state.level = Math.min(this.opts.level, this.state.groupLevel || 1)
    this.detecting = true
    await this.run(() => this.saveState())
    await this.scanAll()
    return 'joined'
  }

  /**
   * Take up the newest level from this device: its files of that level become the group's
   * (the owner chose this device, or it is the group's first device). The files are checked
   * and sent first, then the marker.
   */
  seedFromHere(): Promise<void> {
    return this.run(async () => {
      if (!this.state.joined || this.level >= this.opts.level) return
      this.state.level = this.opts.level
      this.state.groupLevel = Math.max(this.state.groupLevel || 1, this.opts.level)
      await this.saveState()
      const paths = await this.pathsAbove(1)
      for (const p of paths) await this.detect(p)
      await this.appendOutbox([], this.opts.level)
    })
  }

  /** Stored or indexed paths of a level above `level` (up to this app's) */
  private async pathsAbove(level: number): Promise<Array<string>> {
    const stored = ((await this.io.list()) || []).filter(isSyncedPath)
    const indexed = (await this.io.meta.list(IDX)).map((k) => k.slice(IDX.length)).filter(isSyncedPath)
    return Array.from(new Set([...stored, ...indexed]))
      .filter((p) => syncLevelOf(p) > level && syncLevelOf(p) <= this.opts.level)
      .sort()
  }

  /**
   * The group seeded a level this device hadn't taken up: what arrived for those files is the
   * group's; this device's own items the group doesn't have are removed (to Kept copies), never
   * sent. Then the level is taken up.
   */
  private async adoptLevel(level: number, summary: ApplySummary) {
    const kept: Array<KeptCopy> = []
    for (const path of await this.pathsAbove(this.level)) {
      if (syncLevelOf(path) > level) continue
      const kind = syncKind(path)!
      const idx = await this.loadIndex(path)
      const own = (items: Map<string, any>) => [...items.keys()].filter((k) => !isStructuralKey(k) && !(idx[k] && idx[k][0] !== null))
      const before = splitFile(kind, await this.io.read(path))
      const extra = own(before)
      if (!extra.length) continue
      for (const k of extra) kept.push({ path, key: k, value: jsonCopy(before.get(k)), at: this.now(), replacedBy: this.clock.tick(this.now()), deleted: true })
      if (kept.length) await this.addKept(kept.splice(0))
      const removed: Array<string> = []
      await this.io.apply(path, (current: any) => {
        removed.length = 0
        const items = splitFile(kind, current)
        const dels = new Set(own(items))
        if (!dels.size) return current
        removed.push(...dels)
        return applyToFile(kind, current, new Map(), dels)
      })
      if (removed.length) summary.paths.push({ path, puts: [], deletes: [...removed] })
    }
    this.state.level = Math.min(level, this.opts.level)
    await this.saveState()
  }

  /**
   * An updated device that isn't sure who seeds: find the group's first device (batch 1) once,
   * and seed if that is this device.
   */
  private async seedIfFirst(): Promise<void> {
    if (!this.state.joined || this.level >= this.opts.level || this.closed) return
    if ((this.state.groupLevel || 1) >= this.opts.level) return
    if (!this.state.firstDev && !this.firstLookedUp) {
      this.firstLookedUp = true
      const res = await this.relay.pull(0, 1)
      const first = res.batches[0]
      if (first && first.data && typeof first.data.dev === 'string') {
        this.state.firstDev = first.data.dev
        await this.run(() => this.saveState())
      }
    }
    if (this.state.firstDev === this.state.deviceId) await this.seedFromHere()
  }

  // ---------------------------------------------------------------- sending

  async outboxSize(): Promise<number> {
    return (await this.io.meta.list(OUT)).length
  }

  /** Send the outbox. Resolves with the number of batches the relay confirmed. */
  push(): Promise<number> {
    if (this.pushing) return this.pushing
    this.pushing = (async () => {
      // Never finish before `this.pushing` is set: the finally below must clear the right promise
      await null
      let sent = 0
      try {
        while (!this.closed) {
          const keys = (await this.io.meta.list(OUT)).sort().slice(0, this.opts.pushLimit)
          if (!keys.length) break
          const entries = await Promise.all(keys.map((k) => this.io.meta.get(k)))
          const batches = keys
            .map((k, i) => ({ k, entry: entries[i] }))
            .filter((x) => x.entry && Array.isArray(x.entry.changes))
            .map((x) => ({
              id: `${this.state.deviceId}:${x.k.slice(OUT.length)}`,
              data: {
                v: SYNC_FORMAT,
                dev: this.state.deviceId,
                changes: x.entry.changes,
                ...(typeof x.entry.seeded === 'number' ? { seeded: x.entry.seeded } : {}),
                ...(this.opts.deviceName ? { name: this.opts.deviceName } : {}),
                at: this.now(),
              } as BatchData,
            }))
          if (batches.length) await this.relay.push(batches)
          for (const k of keys) await this.io.meta.delete(k)
          sent += batches.length
        }
      } finally {
        this.pushing = null
      }
      return sent
    })()
    return this.pushing
  }

  // ---------------------------------------------------------------- receiving

  /** Fetch and apply until the relay has nothing new. 'done' | 'held' | 'blocked' */
  pullAll(): Promise<string> {
    if (this.pulling) return this.pulling
    this.pulling = (async () => {
      // Never finish before `this.pulling` is set (an early return would leave it set for good)
      await null
      try {
        while (true) {
          if (this.closed) return 'closed'
          if (this.state.held) return 'held'
          if (this.state.blockedAt) return 'blocked'
          const before = this.state.lastSeq
          const res = await this.relay.pull(before, this.opts.pullLimit)
          if (!res.batches.length) break
          const outcome = await this.run(() => this.applyBatches(res.batches))
          if (outcome !== 'done') return outcome
          if (!res.more || this.state.lastSeq === before) break
        }
        await this.seedIfFirst()
        return 'done'
      } finally {
        this.pulling = null
      }
    })()
    return this.pulling
  }

  /** Send, fetch, and send what applying produced */
  async syncNow(): Promise<string> {
    await this.idle()
    await this.push()
    const result = await this.pullAll()
    await this.idle()
    await this.push()
    return result
  }

  private async applyBatches(batches: Array<RelayBatch>): Promise<string> {
    const changes: Array<Change> = []
    let toSeq = this.state.lastSeq
    let blocked: { seq: number; version: number } | null = null
    for (const b of batches) {
      if (b.seq <= this.state.lastSeq) continue
      const d = b.data
      if (d && typeof d.v === 'number' && d.v > SYNC_FORMAT) {
        blocked = { seq: b.seq, version: d.v }
        break
      }
      // A file this app doesn't know: only a newer Nomie sends one. Skipping it would lose those
      // changes here for good, so stop as for a newer format (nothing after it is applied)
      if (d && d.dev !== this.state.deviceId && Array.isArray(d.changes) && d.changes.some((c: any) => c && typeof c.p === 'string' && !syncKind(c.p))) {
        blocked = { seq: b.seq, version: typeof d.v === 'number' ? d.v : SYNC_FORMAT }
        break
      }
      toSeq = b.seq
      if (b.seq === 1 && d && typeof d.dev === 'string' && d.dev && !this.state.firstDev) this.state.firstDev = d.dev
      if (!d || d.dev === this.state.deviceId || !Array.isArray(d.changes)) continue
      if (typeof d.seeded === 'number' && d.seeded > (this.state.groupLevel || 1)) this.state.groupLevel = Math.min(d.seeded, SYNC_LEVEL)
      if (typeof d.dev === 'string' && d.dev) {
        const devices = (this.state.devices = this.state.devices || {})
        const seen = typeof d.at === 'number' ? d.at : this.now()
        if (!devices[d.dev] || devices[d.dev].seen <= seen)
          devices[d.dev] = { name: typeof d.name === 'string' ? d.name.slice(0, 60) : devices[d.dev]?.name || '', seen }
      }
      for (const c of d.changes) if (c && typeof c.p === 'string' && typeof c.k === 'string' && typeof c.c === 'string') changes.push(c)
    }
    if (changes.length) {
      const deletes = await this.countDeletes(changes)
      if (deletes) {
        await this.io.meta.put(HELD, { toSeq, changes, deletes } as HeldBatch)
        this.state.held = { toSeq, deletes }
        await this.saveState()
        return 'held'
      }
      await this.applyChanges(changes)
    }
    // A level the group seeded in these batches (its files were applied above, they came first)
    if (this.state.joined && this.level < Math.min(this.state.groupLevel || 1, this.opts.level)) {
      const summary: ApplySummary = { paths: [] }
      await this.adoptLevel(Math.min(this.state.groupLevel || 1, this.opts.level), summary)
      if (summary.paths.length && this.io.afterApply) {
        try {
          await this.io.afterApply(summary)
        } catch (e) {
          console.error('sync: refreshing after taking up a level failed', e)
        }
      }
    }
    this.state.lastSeq = toSeq
    if (blocked) this.state.blockedAt = blocked
    await this.saveState()
    return blocked ? 'blocked' : 'done'
  }

  /** The newest change per path and key */
  private newestByPath(changes: Array<Change>): Map<string, Map<string, Change>> {
    const byPath = new Map<string, Map<string, Change>>()
    for (const c of changes) {
      if (!syncKind(c.p)) continue
      let m = byPath.get(c.p)
      if (!m) byPath.set(c.p, (m = new Map()))
      const prev = m.get(c.k)
      if (!prev || compareClocks(c.c, prev.c) > 0) m.set(c.k, c)
    }
    return byPath
  }

  /**
   * Deletes that would remove items this device has, per group (all logs count as one group).
   * A log moved to another day (deleted in one book, added in another) is not a delete.
   * Returns the groups over the limit, or null.
   */
  private async countDeletes(changes: Array<Change>): Promise<{ [group: string]: number } | null> {
    // A joining device: the group's deletes only remove what the group itself sent earlier in
    // this join (its own data isn't indexed yet), so nothing is held: a held join would never finish
    if (!this.state.joined) return null
    const byPath = this.newestByPath(changes)
    const putLogIds = new Set<string>()
    for (const [p, m] of byPath) if (isBookSyncPath(p)) for (const [k, c] of m) if (!c.d) putLogIds.add(k)
    const counts: { [group: string]: number } = {}
    for (const [p, m] of byPath) {
      const idx = await this.loadIndex(p)
      for (const [k, c] of m) {
        if (!c.d || isStructuralKey(k)) continue
        const e = idx[k]
        if (!e || e[0] === null || compareClocks(c.c, e[1]) <= 0) continue
        if (isBookSyncPath(p) && putLogIds.has(k)) continue
        const g = deleteGroupOf(p)
        counts[g] = (counts[g] || 0) + 1
      }
    }
    const { max, floor, pct } = this.opts.hold
    const over: { [group: string]: number } = {}
    for (const g of Object.keys(counts)) {
      const n = counts[g]
      let hold = n > max
      if (!hold && n >= floor) hold = n > ((await this.countItems(g)) * pct) / 100
      if (hold) over[g] = n
    }
    return Object.keys(over).length ? over : null
  }

  /** How many live items this device has in a group (from the indexes) */
  private async countItems(group: string): Promise<number> {
    const paths =
      group === 'logs'
        ? (await this.io.meta.list(`${IDX}data/books/`)).map((k) => k.slice(IDX.length))
        : [group]
    let n = 0
    for (const p of paths) {
      const idx = await this.loadIndex(p)
      for (const k of Object.keys(idx)) if (idx[k][0] !== null && !isStructuralKey(k)) n++
    }
    return n
  }

  private async applyChanges(changes: Array<Change>) {
    const byPath = this.newestByPath(changes)
    // Local edits not checked yet get their clocks first, so they compete fairly
    if (this.detecting) {
      const dirty = new Set(this.io.dirty.all())
      for (const p of byPath.keys()) if (dirty.has(p) || this.scheduled.has(p)) await this.detect(p)
    }
    for (const c of changes) this.clock.observe(c.c, this.now())
    // The clock is stored before anything is applied: after a crash, a local edit of an applied
    // item still gets a later clock than the applied one
    await this.saveState()
    const summary: ApplySummary = { paths: [] }
    for (const [p, m] of byPath) await this.applyPath(p, m, summary)
    await this.saveState()
    if (summary.paths.length && this.io.afterApply) {
      try {
        await this.io.afterApply(summary)
      } catch (e) {
        console.error('sync: refreshing after applying failed', e)
      }
    }
  }

  /**
   * Apply the incoming changes of one path:
   * 1. Decide on what is stored now: per item the newer clock wins. An item that differs from
   *    the index is a local change not checked yet (a write while applying): it is left alone
   *    here; its check gives it a newer clock and sends it, as if it had been checked first.
   *    (A joining device has no index yet: there the group's version wins and its own is kept.)
   * 2. Before writing: the kept copies, and a journal of the index entries this will record.
   * 3. The write, through the owning store, re-checking every item against what step 1 read.
   * 4. The index, then the journal is removed. After a crash between 3 and 4 the journal is
   *    finished at the next start (recoverApplying), so the applied values are never taken for
   *    local edits and sent again with new clocks.
   */
  private async applyPath(path: string, incoming: Map<string, Change>, summary: ApplySummary) {
    const kind = syncKind(path)
    const idx = await this.loadIndex(path)
    const before = splitFile(kind, await this.io.read(path))
    const decided = new Map<string, Change>()
    const kept: Array<KeptCopy> = []
    for (const [k, c] of incoming) {
      const e = idx[k]
      if (e && compareClocks(c.c, e[1]) <= 0) continue
      const cur = before.get(k)
      // (A file of a level not taken up yet: what arrives is the group's and replaces this device's)
      if (this.detecting && this.isActive(path) && hashOf(cur) !== (e ? e[0] : null)) continue
      if (cur !== undefined && k !== ORDER) {
        const sawOurs = !!e && c.b === e[1]
        if (!sawOurs && itemHash(cur) !== (c.d ? null : itemHash(c.v))) {
          kept.push({ path, key: k, value: jsonCopy(cur), at: this.now(), replacedBy: c.c, ...(c.d ? { deleted: true } : {}) })
        }
      }
      decided.set(k, c)
    }
    if (!decided.size) return
    const entries: { [key: string]: IndexEntry } = {}
    for (const [k, c] of decided) entries[k] = [c.d ? null : itemHash(c.v), c.c]
    if (kept.length) await this.addKept(kept)
    await this.io.meta.put(APPLYING, { path, entries })
    const applied = new Map<string, Change>()
    const puts = new Map<string, any>()
    const dels = new Set<string>()
    await this.io.apply(path, (current: any) => {
      applied.clear()
      puts.clear()
      dels.clear()
      // A file that is not the expected shape throws here: it is never overwritten
      const items = splitFile(kind, current)
      for (const [k, c] of decided) {
        // Changed since step 1 (a local write meanwhile): that write wins, as above
        if (hashOf(items.get(k)) !== hashOf(before.get(k))) continue
        applied.set(k, c)
        if (c.d) {
          if (!isStructuralKey(k)) dels.add(k)
        } else puts.set(k, c.v)
      }
      if (!puts.size && !dels.size) return current
      return applyToFile(kind, current, puts, dels)
    })
    // The index takes the incoming versions: the detector then sees no difference (no echo)
    for (const [k, c] of applied) idx[k] = [c.d ? null : itemHash(c.v), c.c]
    if (applied.size) await this.saveIndex(path, idx)
    await this.io.meta.delete(APPLYING)
    if (puts.size || dels.size) summary.paths.push({ path, puts: [...puts.keys()], deletes: [...dels] })
  }

  /** Finish an apply a crash interrupted: record the entries whose values did reach the file */
  private async recoverApplying() {
    const j = await this.io.meta.get(APPLYING)
    if (!j || typeof j.path !== 'string' || !j.entries) return
    const kind = syncKind(j.path)
    if (kind) {
      const items = splitFile(kind, await this.io.read(j.path))
      const idx = await this.loadIndex(j.path)
      let changed = false
      for (const k of Object.keys(j.entries)) {
        const [h, c] = j.entries[k] as IndexEntry
        if (hashOf(items.get(k)) !== h) continue // that value never reached the file
        if (idx[k] && compareClocks(c, idx[k][1]) <= 0) continue
        this.clock.observe(c, this.now())
        idx[k] = [h, c]
        changed = true
      }
      if (changed) await this.saveIndex(j.path, idx)
    }
    await this.io.meta.delete(APPLYING)
  }

  // ---------------------------------------------------------------- held deletes, kept copies

  async readHeld(): Promise<HeldBatch | null> {
    return this.state.held ? await this.io.meta.get(HELD) : null
  }

  /** The owner said Apply: apply the held batch and carry on */
  async applyHeld(): Promise<string> {
    await this.run(async () => {
      const held: HeldBatch = await this.io.meta.get(HELD)
      if (!this.state.held || !held) return
      await this.applyChanges(held.changes)
      this.state.lastSeq = Math.max(this.state.lastSeq, held.toSeq)
      this.state.held = null
      await this.saveState()
      await this.io.meta.delete(HELD)
    })
    return this.pullAll()
  }

  /**
   * The owner said Keep them: apply the held batch except its deletes of items this device has,
   * and send those items again, newer than the deletes, so they come back on the other devices.
   * A log moved to another day is a move, not a delete: it is applied as usual.
   */
  async keepHeld(): Promise<string> {
    await this.run(async () => {
      const held: HeldBatch = await this.io.meta.get(HELD)
      if (!this.state.held || !held) return
      const byPath = this.newestByPath(held.changes)
      const putLogIds = new Set<string>()
      for (const [p, m] of byPath) if (isBookSyncPath(p)) for (const [k, c] of m) if (!c.d) putLogIds.add(k)
      const refused = new Map<string, Array<Change>>()
      for (const [p, m] of byPath) {
        for (const [k, c] of m) {
          if (!c.d || isStructuralKey(k) || (isBookSyncPath(p) && putLogIds.has(k))) continue
          const list = refused.get(p) || []
          list.push(c)
          refused.set(p, list)
        }
      }
      const isRefused = (c: Change) => !!refused.get(c.p)?.some((r) => r.k === c.k)
      for (const c of held.changes) this.clock.observe(c.c, this.now())
      await this.applyChanges(held.changes.filter((c) => !isRefused(c)))
      const out: Array<Change> = []
      const indexes = new Map<string, PathIndex>()
      for (const [p, list] of refused) {
        const items = splitFile(syncKind(p), await this.io.read(p))
        const idx = { ...(await this.loadIndex(p)) }
        for (const r of list) {
          const cur = items.get(r.k)
          if (cur === undefined) continue
          const clock = this.clock.tick(this.now())
          out.push({ p, k: r.k, c: clock, b: r.c, v: jsonCopy(cur) })
          idx[r.k] = [itemHash(cur), clock]
        }
        indexes.set(p, idx)
      }
      if (out.length) await this.appendOutbox(out)
      for (const [p, idx] of indexes) await this.saveIndex(p, idx)
      this.state.lastSeq = Math.max(this.state.lastSeq, held.toSeq)
      this.state.held = null
      await this.saveState()
      await this.io.meta.delete(HELD)
    })
    return this.pullAll()
  }

  private async addKept(copies: Array<KeptCopy>) {
    const list: Array<KeptCopy> = (await this.io.meta.get(KEPT)) || []
    // The same copy again (an apply repeated after a crash) is kept once
    const have = new Set(list.map((c) => `${c.path}\u0000${c.key}\u0000${c.replacedBy}`))
    copies = copies.filter((c) => !have.has(`${c.path}\u0000${c.key}\u0000${c.replacedBy}`))
    if (!copies.length) return
    list.push(...copies)
    await this.io.meta.put(KEPT, list.slice(-this.opts.maxKept))
  }

  async readKept(): Promise<Array<KeptCopy>> {
    return (await this.io.meta.get(KEPT)) || []
  }

  /** Put a kept copy back. It becomes a normal local change, sent to the other devices. */
  async restoreKept(index: number): Promise<void> {
    await this.run(async () => {
      const list: Array<KeptCopy> = (await this.io.meta.get(KEPT)) || []
      const copy = list[index]
      if (!copy) return
      const kind = syncKind(copy.path)
      await this.io.apply(copy.path, (current: any) => applyToFile(kind, current, new Map([[copy.key, copy.value]]), new Set()))
      list.splice(index, 1)
      await this.io.meta.put(KEPT, list)
    })
    await this.idle()
  }

  async status() {
    return {
      deviceId: this.state.deviceId,
      joined: this.state.joined,
      lastSeq: this.state.lastSeq,
      waiting: await this.outboxSize(),
      held: this.state.held || null,
      blockedAt: this.state.blockedAt || null,
      lastError: this.lastError,
    }
  }
}
