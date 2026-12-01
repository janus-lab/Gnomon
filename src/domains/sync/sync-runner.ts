/**
 * Sync while Nomie runs (docs/specs/SYNC.md §9, §12): set up, join, turn off, start over; when
 * to talk to the relay. A separate chunk, loaded only when sync is on or being set up.
 *
 *   A local change            → sent about 0.5 s later (several changes in one batch)
 *   Nomie comes on screen     → fetch what waits, then listen on the live connection
 *   Network back (`online`)   → send and fetch
 *   Nomie goes to background  → one last try to send, close the connection. Nothing while hidden (I35)
 *   Relay unreachable         → retries with growing gaps, only while on screen
 */
import Storage from '../storage/storage'
import { SyncDevice, type HeldBatch, type KeptCopy } from './sync-device'
import { clearSyncedData, createAppSyncIO, hasLocalData, localDataSummary, localDirty, startSync, stopSync, stopSyncAndWait, type LocalDataSummary } from './sync-app'
import { codeToSecret, deriveKeys, fromB64url, newSecret, pairingLink, secretToCode, toB64url, type SyncKeys } from './sync-crypto'
import { EncryptedRelay, HttpRelay, normaliseRelayUrl, openLive, RelayError } from './sync-http'
import { setSyncStopper, SYNC_DIRTY_KEY, SYNC_ON_KEY } from './sync-hooks'
import { SyncStatusStore, SYNC_OFF, type SyncStatus } from './sync-status'

export const SYNC_CONFIG = 'sync/config'
/**
 * A replacing join between "backed up" and "sync settings saved" (§25): if Nomie is killed
 * while this device's old data is being cleared, the next start finishes the clearing and
 * the join instead of leaving the device half cleared with sync off. Holds the group secret,
 * so it lives under sync/ (never in backups).
 */
export const SYNC_REPLACING = 'sync/replacing'
type ReplacingJob = { v: 1; relayUrl: string; secret: string; deviceName: string; at: number }
const isJob = (j: any): j is ReplacingJob => !!j && j.v === 1 && typeof j.secret === 'string' && typeof j.relayUrl === 'string'

export type SyncConfig = {
  v: 1
  relayUrl: string
  /** The group secret (base64url). Never in backups: everything under sync/ is excluded */
  secret: string
  deviceName: string
  since: number
}

/** Retry gaps while on screen, in seconds */
const BACKOFF = [3, 10, 30, 60, 120, 300]
/** Check the relay this often while on screen without a live connection (s) */
const POLL_NO_LIVE = 60
/** ...and this often with one, in case a ping was missed (s) */
const POLL_LIVE = 300
/** A live connection that closes this soon after opening counts as failed */
const LIVE_SHORT_MS = 10_000
/** After this many failed live connections in a row, only poll (POLL_NO_LIVE) until the app is shown again */
const LIVE_MAX_SHORT = 3
/** Tell the other devices this one is still here (devices list) at most this often */
const ANNOUNCE_MS = 12 * 3600 * 1000

export const defaultDeviceName = (): string => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const native = !!(globalThis as any).Capacitor?.isNativePlatform?.()
  if (/Android/i.test(ua)) return native ? (/Mobile/i.test(ua) ? 'Android phone' : 'Android tablet') : 'Android browser'
  if (/iPhone|iPad/i.test(ua)) return 'iOS browser'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

export const readConfig = async (): Promise<SyncConfig | null> => {
  const c = await Storage.getStrict(SYNC_CONFIG)
  return c && c.v === 1 && typeof c.secret === 'string' && typeof c.relayUrl === 'string' ? c : null
}

const setStatus = (patch: Partial<SyncStatus>) => SyncStatusStore.update((s) => ({ ...s, ...patch }))

const describeError = (e: any): { phase: SyncStatus['phase']; error: string } => {
  if (e instanceof RelayError) {
    if (e.kind === 'offline') return { phase: 'offline', error: 'The relay could not be reached' }
    return { phase: 'error', error: e.message }
  }
  return { phase: 'error', error: (e && e.message) || String(e) }
}

class Runner {
  device!: SyncDevice
  http!: HttpRelay
  keys!: SyncKeys
  config!: SyncConfig
  private live: { close(): void } | null = null
  private liveWanted = false
  /** When the live connection last opened, and how often in a row it closed within LIVE_SHORT_MS */
  private liveOpenedAt = 0
  private liveShortCloses = 0
  private timer: any = null
  private pushTimer: any = null
  private failures = 0
  private running: Promise<void> | null = null
  private again = false
  private stopped = false
  private listeners: Array<() => void> = []

  async start(config: SyncConfig): Promise<void> {
    this.config = config
    this.keys = await deriveKeys(fromB64url(config.secret))
    this.http = new HttpRelay(config.relayUrl, this.keys.groupId, this.keys.token)
    const relay = new EncryptedRelay(this.http, this.keys)
    const flagLost = typeof localStorage !== 'undefined' && localStorage.getItem(SYNC_ON_KEY) !== '1'
    this.device = await startSync(relay, { deviceName: config.deviceName, onOutbox: () => this.soon() } as any, createAppSyncIO())
    try {
      localStorage.setItem(SYNC_ON_KEY, '1')
    } catch (e) {}
    setSyncStopper(() => this.stop())
    // localStorage was cleared (the system may do that): writes made before the engine loaded
    // were not marked, so every file is checked once against what was last synced
    if (flagLost && this.device.state.joined) this.device.scanAll().catch(() => undefined)
    const on = (target: any, ev: string, fn: () => void) => {
      target.addEventListener(ev, fn)
      this.listeners.push(() => target.removeEventListener(ev, fn))
    }
    on(document, 'visibilitychange', () => (document.visibilityState === 'visible' ? this.onVisible() : this.onHidden()))
    // Back online: sync, but only on screen (the WebView keeps running JavaScript while the
    // screen is off, and a Wi-Fi/mobile switch then started a full sync in the background, I35)
    on(window, 'online', () => {
      if (this.visible()) this.kick()
    })
    on(window, 'pagehide', () => this.onHidden())
    setStatus({ phase: 'starting', error: null })
    if (document.visibilityState === 'visible') this.onVisible()
  }

  stop() {
    this.stopped = true
    for (const off of this.listeners) off()
    this.listeners = []
    this.closeLive()
    clearTimeout(this.timer)
    clearTimeout(this.pushTimer)
    stopSync()
    setSyncStopper(null)
    SyncStatusStore.set({ ...SYNC_OFF })
  }

  private visible() {
    return !this.stopped && document.visibilityState === 'visible'
  }

  private onVisible() {
    // shown again: the live connection gets a fresh try
    this.liveShortCloses = 0
    this.kick()
  }

  private onHidden() {
    clearTimeout(this.timer)
    clearTimeout(this.pushTimer)
    this.closeLive()
    // One last try to send what waits; the outbox is on disk, so nothing is lost if it can't finish
    if (!this.stopped) this.device.push().catch(() => undefined)
  }

  /** A local change was queued: send it shortly (only while on screen) */
  private soon() {
    if (!this.visible()) return
    clearTimeout(this.pushTimer)
    this.pushTimer = setTimeout(() => this.kick(true), 500)
  }

  /** Sync now (coalesced). `pushOnly` skips fetching when the live connection is open */
  kick(pushOnly = false): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      try {
        do {
          this.again = false
          await this.once(pushOnly && !!this.live)
          pushOnly = false
        } while (this.again && this.visible())
      } finally {
        this.running = null
      }
    })()
    return this.running
  }

  private async once(pushOnly: boolean) {
    clearTimeout(this.timer)
    setStatus({ phase: 'syncing', progress: null })
    try {
      if (!this.device.state.joined) {
        const r = await this.device.join()
        if (r !== 'joined') return this.report(r)
      }
      if (Date.now() - (this.device.state.announcedAt || 0) > ANNOUNCE_MS) await this.device.announce()
      let result = 'done'
      if (pushOnly) {
        await this.device.idle()
        await this.device.push()
      } else result = await this.device.syncNow()
      this.failures = 0
      await this.report(result)
      this.openLive()
      this.plan(this.live ? POLL_LIVE : POLL_NO_LIVE)
    } catch (e) {
      this.failures++
      const d = describeError(e)
      setStatus({ ...d, waiting: await this.device.outboxSize().catch(() => 0), progress: null })
      this.plan(BACKOFF[Math.min(this.failures - 1, BACKOFF.length - 1)])
    }
  }

  private async report(result: string) {
    const waiting = await this.device.outboxSize()
    if (result === 'held') return setStatus({ phase: 'held', waiting, error: 'Another device deleted many items: waiting for your answer', progress: null })
    if (result === 'blocked')
      return setStatus({ phase: 'blocked', waiting, error: 'Another device uses a newer Gnomon: update Gnomon on this device', progress: null })
    setStatus({ phase: 'ok', lastOk: Date.now(), waiting, error: null, progress: null })
  }

  private plan(seconds: number) {
    clearTimeout(this.timer)
    if (!this.visible()) return
    this.timer = setTimeout(() => this.kick(), seconds * 1000)
  }

  private openLive() {
    if (this.live || !this.visible() || this.http.info?.live === false) return
    // A relay whose live connection never holds (e.g. a proxy without WebSocket upgrade): poll
    // instead. Each sync reopened it and each close planned a sync in 3 s, forever
    if (this.liveShortCloses >= LIVE_MAX_SHORT) return
    this.liveWanted = true
    this.liveOpenedAt = Date.now()
    this.live = openLive(this.http, this.keys.token, {
      batch: (seq) => {
        if (seq > this.device.state.lastSeq) this.kick()
      },
      closed: () => {
        this.live = null
        setStatus({ live: false })
        this.liveShortCloses = Date.now() - this.liveOpenedAt < LIVE_SHORT_MS ? this.liveShortCloses + 1 : 0
        // Reconnect at the next sync, never by itself while hidden; backing off while it keeps failing
        if (this.liveWanted && this.visible())
          this.plan(this.liveShortCloses >= LIVE_MAX_SHORT ? POLL_NO_LIVE : BACKOFF[Math.min(Math.max(this.failures, this.liveShortCloses), BACKOFF.length - 1)])
      },
    })
    setStatus({ live: !!this.live })
  }

  private closeLive() {
    this.liveWanted = false
    const l = this.live
    this.live = null
    l?.close()
    setStatus({ live: false })
  }
}

let runner: Runner | null = null
export const currentRunner = () => runner

/** At start-up (after the app is interactive): start sync when this device has it on */
export const startFromConfig = async (): Promise<boolean> => {
  const job = await Storage.getStrict(SYNC_REPLACING).catch(() => null)
  if (isJob(job) && !runner) {
    await replaceAndStart(job)
    setStatus({ phase: 'starting', progress: 'Finishing joining: fetching your data from the other devices…' })
    runner?.kick()
    return true
  }
  const config = await readConfig()
  if (!config) {
    // Sync was turned off or never on: make sure nothing watches writes
    try {
      localStorage.removeItem(SYNC_ON_KEY)
    } catch (e) {}
    return false
  }
  if (runner) return true
  runner = new Runner()
  await runner.start(config)
  return true
}

/** Check that an address is a Nomie relay this app can use */
export const checkRelay = async (url: string) => {
  const base = normaliseRelayUrl(url)
  if (!base) throw new RelayError('protocol', 'Enter an https:// address')
  const info = await new HttpRelay(base, 'x'.repeat(16), 'x'.repeat(43)).getInfo()
  return { base, info }
}

const saveConfig = async (config: SyncConfig) => {
  await Storage.put(SYNC_CONFIG, config)
  const back = await Storage.getStrict(SYNC_CONFIG)
  if (!back || back.secret !== config.secret) throw new Error('The sync settings could not be saved on this device')
}

/** Remove this device's sync bookkeeping (kept copies stay: they are the owner's data) */
const clearBookkeeping = async () => {
  const keys: Array<string> = ((await Storage.list()) || []).filter(
    (k: string) => typeof k === 'string' && k.startsWith('sync/') && k !== 'sync/kept' && k !== SYNC_REPLACING,
  )
  for (const k of keys) await Storage.delete(k)
  try {
    localStorage.removeItem(SYNC_ON_KEY)
    localStorage.removeItem(SYNC_DIRTY_KEY)
  } catch (e) {}
}

/** The first device: create a group on the relay; everything here becomes its starting point */
export const setUpNewGroup = async (relayUrl: string, deviceName: string): Promise<void> => {
  if (runner) throw new Error('Sync is already on')
  const { base } = await checkRelay(relayUrl)
  const secret = newSecret()
  const keys = await deriveKeys(secret)
  const http = new HttpRelay(base, keys.groupId, keys.token)
  await http.createGroup()
  await clearBookkeeping()
  await saveConfig({ v: 1, relayUrl: base, secret: toB64url(secret), deviceName, since: Date.now() })
  runner = new Runner()
  await runner.start((await readConfig())!)
  setStatus({ phase: 'starting', progress: 'Preparing everything for the first upload…' })
  await runner.device.create()
  await runner.kick()
}

/**
 * Before joining (§24.5): the code and relay are checked, then what this device has is counted.
 * When there is anything, the Sync screen asks before it is replaced.
 */
export const checkJoin = async (relayUrl: string, code: string): Promise<{ summary: LocalDataSummary; hasData: boolean }> => {
  if (runner) throw new Error('Sync is already on: turn it off on this device first')
  await reachGroup(relayUrl, code)
  const summary = await localDataSummary()
  return { summary, hasData: hasLocalData(summary) }
}

/** A backup of this device before joining replaces its data: on Android a snapshot, on the web a download */
const backupBeforeReplace = async (): Promise<boolean> => {
  const { isNative } = await import('../../modules/native/native')
  if (isNative()) {
    const { safetySnapshot } = await import('../backup/native-snapshots')
    return safetySnapshot('pre-sync-join')
  }
  const { exportStorage } = await import('../storage/import-export')
  return exportStorage()
}

const reachGroup = async (relayUrl: string, code: string) => {
  const secret = codeToSecret(code)
  if (!secret) throw new RelayError('protocol', 'That is not a pairing code (26 letters and digits)')
  const { base } = await checkRelay(relayUrl)
  const keys = await deriveKeys(secret)
  const http = new HttpRelay(base, keys.groupId, keys.token)
  try {
    await http.groupStatus()
  } catch (e) {
    if (e instanceof RelayError && (e.kind === 'no-group' || e.kind === 'auth')) throw new RelayError(e.kind, 'This code is not known on that relay. Check both.')
    throw e
  }
  return { base, secret }
}

/**
 * Join with a pairing code. This device's data is replaced by the group's (§24.5, the owner:
 * merging would send this device's old data to the others): a backup first when there is
 * anything, then the synced files are emptied (sync is off, so nothing is sent), then the
 * group's data is taken in. The backup failing changes nothing.
 */
export const joinGroup = async (
  relayUrl: string,
  code: string,
  deviceName: string,
  options: { backup?: () => Promise<boolean> } = {}
): Promise<'joined' | 'held' | 'blocked'> => {
  if (runner) throw new Error('Sync is already on: turn it off on this device first')
  const { base, secret } = await reachGroup(relayUrl, code)
  if (hasLocalData(await localDataSummary())) {
    const backedUp = await (options.backup || backupBeforeReplace)()
    if (!backedUp) throw new Error('The backup of this device could not be made, so nothing was changed. Try again.')
  }
  const job: ReplacingJob = { v: 1, relayUrl: base, secret: toB64url(secret), deviceName, at: Date.now() }
  await Storage.put(SYNC_REPLACING, job)
  await replaceAndStart(job)
  setStatus({ phase: 'starting', progress: 'Fetching your data from the other devices…' })
  const r = (await runner.device.join()) as 'joined' | 'held' | 'blocked'
  await runner.kick()
  return r
}

/**
 * Clear this device's synced data and bookkeeping, save the sync settings, then start the runner
 * (which finishes the join, also after a restart). Runs again from the start after a crash:
 * clearing is the same whatever was cleared before, and nothing is sent until the settings exist.
 */
const replaceAndStart = async (job: ReplacingJob) => {
  runner?.stop()
  runner = null
  await stopSyncAndWait()
  // Sync is loaded at the next start even if Nomie is killed in the middle of this
  try {
    localStorage.setItem(SYNC_ON_KEY, '1')
  } catch (e) {}
  setStatus({ phase: 'starting', progress: "Replacing this device's data…" })
  await clearSyncedData()
  await clearBookkeeping()
  await saveConfig({ v: 1, relayUrl: job.relayUrl, secret: job.secret, deviceName: job.deviceName, since: Date.now() })
  // From here the runner finishes the join by itself (it joins whenever the device hasn't)
  await Storage.delete(SYNC_REPLACING)
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) navigator.storage.persist().catch(() => undefined)
  runner = new Runner()
  await runner.start((await readConfig())!)
}

/** Stop syncing here. All data stays; this device can join again later */
export const turnOff = async (): Promise<void> => {
  runner?.stop()
  runner = null
  // The engine finishes what it is doing before its bookkeeping is removed
  await stopSyncAndWait()
  await clearBookkeeping()
}

/**
 * A new key (a lost device), or another relay: a new group with everything on this device,
 * then the old group is deleted. The other devices pair again.
 */
export const startOver = async (relayUrl?: string): Promise<void> => {
  const old = await readConfig()
  if (!old) throw new Error('Sync is off')
  const deviceName = old.deviceName
  const target = relayUrl || old.relayUrl
  await checkRelay(target)
  // Wait for what this device still has to send to the old group (best effort)
  if (runner) await runner.device.syncNow().catch(() => undefined)
  runner?.stop()
  runner = null
  await stopSyncAndWait()
  await setUpNewGroup(target, deviceName)
  try {
    const keys = await deriveKeys(fromB64url(old.secret))
    await new HttpRelay(old.relayUrl, keys.groupId, keys.token).deleteGroup()
  } catch (e) {
    console.warn('sync: the old group could not be deleted', e)
  }
}

export const renameDevice = async (name: string) => {
  const c = await readConfig()
  if (!c || !runner) return
  await saveConfig({ ...c, deviceName: name })
  runner.config = { ...c, deviceName: name }
  runner.device.setDeviceName(name)
  await runner.device.announce()
  await runner.kick()
}

export const pairingDetails = async (): Promise<{ code: string; link: string; relayUrl: string }> => {
  const c = await readConfig()
  if (!c) throw new Error('Sync is off')
  const code = secretToCode(fromB64url(c.secret))
  return { code, link: pairingLink(c.relayUrl, code), relayUrl: c.relayUrl }
}

export const syncDevices = (): Array<{ id: string; name: string; seen: number; me: boolean }> => {
  if (!runner) return []
  const st = runner.device.state
  const list = Object.entries(st.devices || {}).map(([id, d]: [string, any]) => ({ id, name: d.name || 'Unnamed device', seen: d.seen || 0, me: false }))
  list.push({ id: st.deviceId, name: runner.config.deviceName, seen: Date.now(), me: true })
  return list.sort((a, b) => Number(b.me) - Number(a.me) || b.seen - a.seen)
}

/** Waiting for the group's first device to send the tabs and settings (§24.6), or null */
export const syncWaitingFor = (): { name: string } | null => {
  const w = runner?.device.waitingFor()
  return w ? { name: w.name } : null
}

/** The owner chose this device's tabs and settings for every device (its first device is gone) */
export const seedFromHere = async () => {
  if (!runner) return
  await runner.device.seedFromHere()
  await runner.kick()
}

export const readHeld = (): Promise<HeldBatch | null> => (runner ? runner.device.readHeld() : Promise.resolve(null))
export const answerHeld = async (apply: boolean) => {
  if (!runner) return
  if (apply) {
    // Android: an on-device snapshot first, so even a mass delete from another device can be undone
    const { safetySnapshot } = await import('../backup/native-snapshots')
    if (!(await safetySnapshot('pre-sync-delete'))) throw new Error('A safety snapshot could not be made first, so nothing was deleted. Try again.')
    await runner.device.applyHeld()
  }
  else await runner.device.keepHeld()
  await runner.kick()
}
export const readKept = (): Promise<Array<KeptCopy>> => (runner ? runner.device.readKept() : Promise.resolve([]))
export const restoreKept = async (i: number) => {
  if (!runner) return
  await runner.device.restoreKept(i)
  await runner.kick()
}
export const syncNow = () => runner?.kick() || Promise.resolve()

/** Only for tests */
export const _resetRunner = () => {
  runner?.stop()
  runner = null
}
export { localDirty }
