/**
 * When on-device snapshots are made (Android app only), and the start-up check.
 *
 * - At start (after the app has settled) and on every return to the app:
 *   a 'daily' snapshot when the newest is more than 20 hours old.
 * - After 50 log changes, an 'activity' snapshot at most once an hour.
 * - Before restore and before "delete everything": see native-snapshots.ts.
 * Snapshots are made one at a time, never while another one is running.
 *
 * Start-up check: if Nomie has no logs at all but a snapshot has logs, the
 * WebView storage was probably cleared or evicted: offer to restore it.
 */
import { App } from '@capacitor/app'
import { isNative } from '../../modules/native/native'
import { createMutex } from '../../utils/mutex/mutex'
import { LedgerStore } from '../ledger/LedgerStore'
import { getSnapshots } from './native-snapshots'
import type { SnapshotReason } from './snapshots'

const DAILY_MS = 20 * 60 * 60 * 1000
const ACTIVITY_MS = 60 * 60 * 1000
const ACTIVITY_WRITES = 50
const START_DELAY_MS = 15 * 1000

const running = createMutex()
let writesSinceSnapshot = 0
let started = false

const newestAgeMs = async (): Promise<number> => {
  const [newest] = await getSnapshots().list()
  return newest ? Date.now() - newest.created.getTime() : Infinity
}

export const snapshotIfDue = async (reason: SnapshotReason, maxAgeMs: number): Promise<void> => {
  if (running.pending) return // one already running or queued
  await running.run(async () => {
    try {
      if ((await newestAgeMs()) < maxAgeMs) return
      const result = await getSnapshots().create(reason)
      if (result.entry) {
        writesSinceSnapshot = 0
        console.info(`Snapshot ${result.entry.name} (${result.entry.bytes} bytes)`)
      }
    } catch (e) {
      console.error(`Snapshot (${reason}) failed`, e)
    }
  })
}

/** Offer a restore when Nomie looks empty but a snapshot has data. Returns true if offered. */
export const checkForLostData = async (): Promise<boolean> => {
  try {
    const books = await LedgerStore.listBooks()
    if (books.length) return false
    const snapshots = getSnapshots()
    const best = snapshots.lastKnownGood(await snapshots.list())
    if (!best || best.logs === 0) return false
    const { Interact } = await import('../../store/interact')
    const when = best.created.toLocaleString()
    const restore = await Interact.confirm(
      'Restore your data?',
      `Gnomon has no logs on this device, but an on-device snapshot from ${when} has ${best.logs.toLocaleString()} logs. This can happen when Android clears the app's web storage. Restore the snapshot?`,
      'Restore'
    )
    if (restore) {
      const { restoreSnapshot } = await import('./snapshot-ui')
      await restoreSnapshot(best)
    }
    return true
  } catch (e) {
    console.error('Start-up data check failed', e)
    return false
  }
}

/** Run now if the app is on screen, else when it is next shown (snapshots are heavy file work, I35) */
const onScreen = () => typeof document === 'undefined' || document.visibilityState === 'visible'
const whenVisible = (fn: () => void) => {
  if (onScreen()) return fn()
  const on = () => {
    if (document.visibilityState !== 'visible') return
    document.removeEventListener('visibilitychange', on)
    fn()
  }
  document.addEventListener('visibilitychange', on)
}

export const startSnapshotScheduler = () => {
  if (!isNative() || started) return
  started = true
  getSnapshots().recover().catch((e) => console.error('Snapshot recovery failed', e))

  setTimeout(() => {
    whenVisible(async () => {
      const offered = await checkForLostData()
      if (!offered) snapshotIfDue('daily', DAILY_MS)
    })
  }, START_DELAY_MS)

  const onWrite = () => {
    writesSinceSnapshot++
    if (writesSinceSnapshot >= ACTIVITY_WRITES) snapshotIfDue('activity', ACTIVITY_MS)
  }
  LedgerStore.hook('onLogSaved', onWrite)
  LedgerStore.hook('onLogUpdate', onWrite)
  LedgerStore.hook('onLogsDeleted', onWrite)

  // One check 15 s after the last return to the app: turning the screen on and off a few
  // times in a row used to queue one check (a native file listing) per return
  let resumeTimer: ReturnType<typeof setTimeout> | undefined
  App.addListener('resume', () => {
    clearTimeout(resumeTimer)
    resumeTimer = setTimeout(() => {
      // gone to the background again in the meantime: the next return checks
      if (onScreen()) snapshotIfDue('daily', DAILY_MS)
    }, START_DELAY_MS)
  })
  App.addListener('pause', () => clearTimeout(resumeTimer))
}
