/**
 * Immediate feedback for tracker saves (Save-on-tap trackers).
 *
 * A tap shows "+1" on the tracker button in the next frame, while the write is still
 * running. The badge only turns into a check mark after the write succeeded, and into
 * "!" if it failed (the text is then back in the capture box and the error is shown).
 * Nothing here says "saved" before the storage layer did: this store only mirrors the
 * real result of each save.
 *
 * Keys are tracker tags without the # (tracker.tag).
 */
import { writable } from 'svelte/store'

export type PendingSaveStatus = 'pending' | 'saved' | 'failed'
export type PendingSave = {
  /** Saves started and not finished yet */
  pending: number
  status: PendingSaveStatus
  /** Increases on every change, so a late timer never clears a newer state */
  version: number
}

/** How long the check mark stays after the last pending save finished */
export const SAVED_MARK_MS = 900
/** How long "!" stays after a failed save (the error message is shown separately) */
export const FAILED_MARK_MS = 4000

export const PendingSaves = writable<Record<string, PendingSave>>({})

let version = 0

const clearLater = (key: string, atVersion: number, ms: number) => {
  setTimeout(() => {
    PendingSaves.update((all) => {
      const entry = all[key]
      if (!entry || entry.version !== atVersion || entry.pending > 0) return all
      const { [key]: _gone, ...rest } = all
      return rest
    })
  }, ms)
}

/**
 * Mark one save of `key` as started. Returns the function to call with the real
 * result (true only if the log is stored). Call it exactly once.
 */
export const beginPendingSave = (key: string): ((saved: boolean) => void) => {
  PendingSaves.update((all) => {
    const entry = all[key]
    return { ...all, [key]: { pending: (entry?.pending || 0) + 1, status: 'pending', version: ++version } }
  })
  let settled = false
  return (saved: boolean) => {
    if (settled) return
    settled = true
    let next: PendingSave | undefined
    PendingSaves.update((all) => {
      const entry = all[key] || { pending: 1, status: 'pending' as PendingSaveStatus, version: 0 }
      const pending = Math.max(0, entry.pending - 1)
      // A failure stays visible until the next tap of this tracker, even if other saves succeed
      const status: PendingSaveStatus = !saved || entry.status === 'failed' ? 'failed' : pending > 0 ? 'pending' : 'saved'
      next = { pending, status, version: ++version }
      return { ...all, [key]: next }
    })
    if (next && next.pending === 0) clearLater(key, next.version, next.status === 'failed' ? FAILED_MARK_MS : SAVED_MARK_MS)
  }
}
