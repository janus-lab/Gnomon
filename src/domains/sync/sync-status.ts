/**
 * What the Settings row and the Sync screen show (docs/specs/SYNC.md §13). Always loaded, tiny:
 * the engine (a separate chunk) writes it while it runs.
 */
import { writable } from 'svelte/store'

export type SyncPhase = 'off' | 'starting' | 'syncing' | 'ok' | 'offline' | 'error' | 'held' | 'blocked'

export type SyncStatus = {
  phase: SyncPhase
  /** When the last full sync finished well */
  lastOk: number | null
  /** Changes on this device not yet confirmed by the relay (outbox entries) */
  waiting: number
  error: string | null
  live: boolean
  /** Shown while a first upload or a join is running */
  progress: string | null
}

export const SYNC_OFF: SyncStatus = { phase: 'off', lastOk: null, waiting: 0, error: null, live: false, progress: null }

export const SyncStatusStore = writable<SyncStatus>({ ...SYNC_OFF })

/** The one-line subtitle of Settings → Sync */
export const syncSubtitle = (s: SyncStatus, now = Date.now()): string => {
  switch (s.phase) {
    case 'off':
      return 'Off'
    case 'starting':
      return s.progress || 'Starting…'
    case 'syncing':
      return s.progress || 'Syncing…'
    case 'held':
    case 'blocked':
    case 'error':
      return 'Needs attention'
    case 'offline':
      return s.waiting ? `Offline · ${s.waiting} ${s.waiting === 1 ? 'change' : 'changes'} waiting` : 'Offline'
  }
  if (s.waiting) return `${s.waiting} ${s.waiting === 1 ? 'change' : 'changes'} waiting`
  if (!s.lastOk) return 'On'
  const min = Math.floor((now - s.lastOk) / 60000)
  return `Up to date · ${min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} d ago`}`
}
