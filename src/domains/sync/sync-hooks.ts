/**
 * The only sync code that is always loaded (docs/specs/SYNC.md §5).
 *
 * The Storage facade calls these around every put/delete. They do nothing until a sync
 * device installs itself with setSyncHooks(), which only happens when sync is turned on.
 * No imports here: storage.ts imports this file, and it must stay free of cycles.
 */
export type SyncHooks = {
  /** Called synchronously before a write starts (crash recovery marks the path) */
  willWrite(path: string): void
  /** Called after the write settled (success or failure): the path is checked for changes */
  didWrite(path: string): void
}

let hooks: SyncHooks | null = null

/** localStorage: '1' while sync is on for this device (read synchronously at start-up) */
export const SYNC_ON_KEY = 'nomie-sync-on'
/** localStorage: paths written but not yet checked by sync (the engine reads the same list) */
export const SYNC_DIRTY_KEY = 'nomie-sync-dirty'

const ls = (): globalThis.Storage | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch (e) {
    return null
  }
}

/**
 * Until the engine is loaded (it is a separate chunk, started after the app is interactive),
 * a write is only marked as dirty; the engine checks every dirty path when it opens. Without
 * this, a write made while Nomie starts (a day change, a plan update) would never be sent.
 */
export const earlyHooks: SyncHooks = {
  willWrite(path: string) {
    const store = ls()
    if (!store) return
    let list: Array<string> = []
    try {
      const v = JSON.parse(store.getItem(SYNC_DIRTY_KEY) || '[]')
      if (Array.isArray(v)) list = v
    } catch (e) {}
    if (!list.includes(path)) store.setItem(SYNC_DIRTY_KEY, JSON.stringify([...list, path]))
  },
  didWrite() {},
}

/** Sync was on when this device was last used: catch writes from the very start */
export const syncWasOn = (): boolean => ls()?.getItem(SYNC_ON_KEY) === '1'

if (syncWasOn()) hooks = earlyHooks

/** Paths that are sync's own bookkeeping: never watched, never in backups */
export const isSyncMetaPath = (path: string): boolean => typeof path === 'string' && path.startsWith('sync/')

export const setSyncHooks = (h: SyncHooks | null) => {
  hooks = h
}

export const syncHooksActive = (): boolean => !!hooks

export const syncWillWrite = (path: string) => {
  if (!hooks || isSyncMetaPath(path)) return
  try {
    hooks.willWrite(path)
  } catch (e) {
    console.error('sync: willWrite failed', e)
  }
}

export const syncDidWrite = (path: string) => {
  if (!hooks || isSyncMetaPath(path)) return
  try {
    hooks.didWrite(path)
  } catch (e) {
    console.error('sync: didWrite failed', e)
  }
}

let stopper: (() => void) | null = null

/** The running sync registers how to stop it (network, timers, hooks) */
export const setSyncStopper = (fn: (() => void) | null) => {
  stopper = fn
}

/**
 * Stop everything sync does on this device, at once: no write is watched from here on and
 * nothing more is sent or applied. Used by Delete everything, right before it deletes.
 */
export const stopAllSync = () => {
  hooks = null
  const fn = stopper
  stopper = null
  if (fn) {
    try {
      fn()
    } catch (e) {
      console.error('sync: stopping failed', e)
    }
  }
}
