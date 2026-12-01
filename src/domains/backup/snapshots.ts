/**
 * On-device snapshots (Android app).
 *
 * A snapshot is a complete Nomie backup (the normal `nomie-storage-archive`
 * JSON, the same file "Backup Data" makes) stored in the app's private files
 * folder, outside the WebView's IndexedDB. If the WebView storage is evicted,
 * cleared or damaged, the data can be restored from a snapshot.
 *
 * What snapshots do NOT protect against: uninstalling the app, "Clear storage"
 * / "Clear data" in Android settings, or losing the phone. Those delete the
 * app's private folder too. Only a backup file shared off the device (Backup
 * Data -> share sheet -> Files, Drive, a computer...) survives them.
 *
 * Integrity rules
 * - A snapshot is written as `<name>.partial`, read back and checked against
 *   its SHA-256, and only then renamed to its final name. A crash leaves at most
 *   a .partial file, which recover() deletes on the next start.
 * - The file name carries everything needed to list and check snapshots
 *   (time, reason, log and file counts, full SHA-256), so there is no separate
 *   index that could be damaged.
 * - A snapshot of an empty Nomie is never made when the previous snapshot has
 *   logs: empty state must not push good snapshots out.
 * - Retention keeps the newest KEEP_RECENT, one per week for KEEP_WEEKS weeks,
 *   the snapshot with the most logs (the last known-good), and the newest one.
 */
import dayjs from 'dayjs'
import type { FileStore } from '../../modules/native/file-store'
import { sha256Hex, writeVerified } from '../../modules/native/file-store'

export const SNAPSHOT_DIR = 'nomie-snapshots'
export const KEEP_RECENT = 7
export const KEEP_WEEKS = 8

export type SnapshotReason = 'daily' | 'activity' | 'manual' | 'pre-restore' | 'pre-delete-all' | 'pre-sync-delete' | 'pre-sync-join' | 'startup'

export type SnapshotEntry = {
  name: string
  path: string
  created: Date
  reason: string
  logs: number
  files: number
  sha256: string
  bytes: number
}

const NAME = /^snapshot-(\d{8}T\d{9}Z)-([a-z-]+)-L(\d+)-F(\d+)-([0-9a-f]{64})\.json$/

export const snapshotName = (created: Date, reason: string, logs: number, files: number, sha256: string) =>
  `snapshot-${dayjs(created).toISOString().replace(/[-:.]/g, '')}-${reason}-L${logs}-F${files}-${sha256}.json`

export const parseSnapshotName = (name: string, size = 0): SnapshotEntry | undefined => {
  const m = NAME.exec(name)
  if (!m) return undefined
  const t = m[1]
  const iso = `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(9, 11)}:${t.slice(11, 13)}:${t.slice(13, 15)}.${t.slice(15, 18)}Z`
  return {
    name,
    path: `${SNAPSHOT_DIR}/${name}`,
    created: new Date(iso),
    reason: m[2],
    logs: parseInt(m[3]),
    files: parseInt(m[4]),
    sha256: m[5],
    bytes: size,
  }
}

type ArchiveBuilder = () => Promise<{ archive: any; failures: Array<string> }>

export type CreateResult = { entry?: SnapshotEntry; skipped?: 'empty' }

export const createSnapshotService = (deps: {
  store: FileStore
  buildArchive: ArchiveBuilder
  now?: () => Date
}) => {
  const { store, buildArchive } = deps
  const now = deps.now || (() => new Date())

  const list = async (): Promise<Array<SnapshotEntry>> => {
    const files = await store.list(SNAPSHOT_DIR)
    return files
      .map((f) => parseSnapshotName(f.name, f.size))
      .filter((e): e is SnapshotEntry => !!e)
      .sort((a, b) => b.created.getTime() - a.created.getTime())
  }

  /** Delete unfinished (.partial) files left by an interrupted write */
  const recover = async (): Promise<number> => {
    const files = await store.list(SNAPSHOT_DIR)
    let removed = 0
    for (const f of files) {
      if (f.name.endsWith('.partial')) {
        await store.remove(`${SNAPSHOT_DIR}/${f.name}`)
        removed++
      }
    }
    return removed
  }

  /** Read a snapshot and check its hash and shape. Throws when it is damaged. */
  const read = async (entry: SnapshotEntry): Promise<any> => {
    const text = await store.read(entry.path)
    const sha = await sha256Hex(text)
    if (sha !== entry.sha256) throw new Error(`Snapshot ${entry.name} is damaged (hash mismatch).`)
    const archive = JSON.parse(text)
    if (!archive || typeof archive.files !== 'object' || Array.isArray(archive.files)) {
      throw new Error(`Snapshot ${entry.name} is not a Nomie backup.`)
    }
    return archive
  }

  const verify = async (entry: SnapshotEntry): Promise<boolean> => {
    try {
      await read(entry)
      return true
    } catch (e) {
      return false
    }
  }

  /** The snapshots retention keeps. Never empty when there is at least one snapshot. */
  const keepSet = (entries: Array<SnapshotEntry>): Set<string> => {
    const keep = new Set<string>()
    entries.slice(0, KEEP_RECENT).forEach((e) => keep.add(e.name))
    const weeks = new Set<string>()
    for (const e of entries) {
      const week = dayjs(e.created).startOf('week').format('YYYY-MM-DD')
      if (weeks.size >= KEEP_WEEKS && !weeks.has(week)) break
      if (!weeks.has(week)) {
        weeks.add(week)
        keep.add(e.name) // newest snapshot of each week
      }
    }
    const knownGood = lastKnownGood(entries)
    if (knownGood) keep.add(knownGood.name)
    if (entries[0]) keep.add(entries[0].name)
    return keep
  }

  /** The snapshot with the most logs (the newest of equals): never deleted by retention */
  const lastKnownGood = (entries: Array<SnapshotEntry>): SnapshotEntry | undefined =>
    entries.reduce<SnapshotEntry | undefined>((best, e) => (!best || e.logs > best.logs ? e : best), undefined)

  const prune = async (): Promise<Array<string>> => {
    const entries = await list()
    const keep = keepSet(entries)
    const removed: Array<string> = []
    for (const e of entries) {
      if (!keep.has(e.name)) {
        await store.remove(e.path)
        removed.push(e.name)
      }
    }
    return removed
  }

  /**
   * Make a snapshot of everything stored now.
   * - Fails (throws) when any stored file could not be read: an incomplete
   *   snapshot must not take the place of a complete one.
   * - Skips an empty Nomie when the previous snapshot has logs, unless allowEmpty.
   */
  const create = async (reason: SnapshotReason, options: { allowEmpty?: boolean } = {}): Promise<CreateResult> => {
    await recover()
    const { archive, failures } = await buildArchive()
    if (failures.length) {
      throw new Error(`Snapshot not made: ${failures.length} stored file(s) could not be read (${failures.join(', ')}).`)
    }
    const logs = archive.counts?.logs ?? 0
    const files = archive.counts?.files ?? Object.keys(archive.files || {}).length
    const previous = (await list())[0]
    if (!options.allowEmpty && logs === 0 && previous && previous.logs > 0) {
      console.warn(`Snapshot skipped: Gnomon has no logs, the previous snapshot has ${previous.logs}.`)
      return { skipped: 'empty' }
    }
    const text = JSON.stringify(archive)
    const sha = await sha256Hex(text)
    const created = now()
    const name = snapshotName(created, reason, logs, files, sha)
    const { bytes } = await writeVerified(store, `${SNAPSHOT_DIR}/${name}`, text)
    const entry = { ...(parseSnapshotName(name, bytes) as SnapshotEntry), bytes }
    await prune()
    return { entry }
  }

  return { list, recover, read, verify, prune, create, keepSet, lastKnownGood }
}

export type SnapshotService = ReturnType<typeof createSnapshotService>
