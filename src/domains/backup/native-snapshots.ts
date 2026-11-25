/**
 * The app's snapshot service (Android only), plus the two safety snapshots taken
 * before restoring a backup and before "delete everything".
 */
import { getDataStore, isNative } from '../../modules/native/native'
import { createSnapshotService, type SnapshotReason, type SnapshotService } from './snapshots'

let service: SnapshotService
export const getSnapshots = (): SnapshotService =>
  (service =
    service ||
    createSnapshotService({
      store: getDataStore(),
      // loaded on use: import-export imports this file
      buildArchive: async () => (await import('../storage/import-export')).buildStorageArchive(),
    }))

/**
 * Take a safety snapshot before an operation that overwrites or deletes data.
 * Returns true when a snapshot exists afterwards (or on the web, where there are none).
 */
export const safetySnapshot = async (reason: SnapshotReason): Promise<boolean> => {
  if (!isNative()) return true
  try {
    await getSnapshots().create(reason, { allowEmpty: true })
    return true
  } catch (e) {
    console.error(`Safety snapshot (${reason}) failed`, e)
    return false
  }
}
