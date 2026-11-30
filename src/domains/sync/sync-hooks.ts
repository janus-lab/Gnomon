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
