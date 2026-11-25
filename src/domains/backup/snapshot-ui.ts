/**
 * Settings > Backup > On-device snapshots (Android app).
 * Uses the existing pop menus, so no new screens are needed.
 */
import dayjs from 'dayjs'
import { openPopMenu } from '../../components/pop-menu/usePopmenu'
import { Interact } from '../../store/interact'
import { getDataStore } from '../../modules/native/native'
import { Share } from '@capacitor/share'
import { importStorageArchive } from '../storage/import-export'
import { getSnapshots } from './native-snapshots'
import type { SnapshotEntry } from './snapshots'

const describe = (e: SnapshotEntry) =>
  `${e.logs.toLocaleString()} logs · ${e.files} files · ${(e.bytes / 1024 / 1024).toFixed(1)} MB · ${e.reason}`

export const restoreSnapshot = async (entry: SnapshotEntry): Promise<void> => {
  Interact.blocker('Checking snapshot...')
  let archive: any
  try {
    archive = await getSnapshots().read(entry)
  } catch (e) {
    Interact.stopBlocker()
    await Interact.alert('Snapshot damaged', `${e instanceof Error ? e.message : e} Choose another snapshot.`)
    return
  }
  Interact.stopBlocker()
  // The normal restore: confirmation, a safety snapshot of the current data, then merge
  await importStorageArchive(archive)
}

const snapshotActions = (entry: SnapshotEntry) => {
  openPopMenu({
    id: 'snapshot-actions',
    title: dayjs(entry.created).format('ddd D MMM YYYY, HH:mm'),
    description: describe(entry),
    buttons: [
      { title: 'Restore this snapshot', click: () => restoreSnapshot(entry) },
      {
        title: 'Check it',
        click: async () => {
          const ok = await getSnapshots().verify(entry)
          Interact.alert(ok ? 'Snapshot is intact' : 'Snapshot is damaged', ok ? 'Its content matches its checksum.' : 'Do not use it.')
        },
      },
      {
        title: 'Share as a backup file',
        click: async () => {
          try {
            await Share.share({ title: entry.name, files: [await getDataStore().uri(entry.path)] })
          } catch (e) {
            console.warn('Share closed', e)
          }
        },
      },
    ],
  })
}

export const openSnapshotsMenu = async () => {
  const snapshots = getSnapshots()
  const entries = await snapshots.list()
  const knownGood = snapshots.lastKnownGood(entries)
  openPopMenu({
    id: 'snapshots',
    title: 'On-device snapshots',
    description:
      'Automatic copies kept inside the app, outside its web storage. They are lost if the app is uninstalled or its data is cleared: use Backup Data to keep a copy elsewhere.',
    buttons: [
      {
        title: 'Make a snapshot now',
        click: async () => {
          Interact.blocker('Making snapshot...')
          try {
            const result = await snapshots.create('manual', { allowEmpty: true })
            Interact.stopBlocker()
            Interact.alert('Snapshot made', result.entry ? describe(result.entry) : '')
          } catch (e) {
            Interact.stopBlocker()
            Interact.alert('Snapshot failed', e instanceof Error ? e.message : String(e))
          }
        },
      },
      ...entries.map((e) => ({
        title: `${dayjs(e.created).format('D MMM YYYY, HH:mm')}${knownGood && e.name === knownGood.name ? ' · kept' : ''}`,
        description: describe(e),
        click: () => setTimeout(() => snapshotActions(e), 250),
      })),
    ],
  })
}
