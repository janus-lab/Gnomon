import download, { selectFile } from '../../modules/download/download'

import { isSyncMetaPath } from '../sync/sync-hooks'
import { AppVersion } from '../../modules/app-version/app-version'
import { Interact } from '../../store/interact'
import Storage from './storage'
import dayjs from 'dayjs'
import math from '../../utils/math/math'

import { hideImportModal, showCSVImportModal, showImportModal } from '../import-export/ImporterStore'
import { wait } from '../../utils/tick/tick'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { MasterTrackables, saveTrackable } from '../trackable/TrackableStore'

import { addMissingFile, mergeFile, smartMerge } from './smart-merge'
import { TemplateToImport } from './storage-export.helper'
import { collectLocalSettings, restoreLocalSettings, type LocalSettings } from '../backup/local-settings'
import { isNative, saveExportFileToDocument, shareExportFile, writeExportFile } from '../../modules/native/native'
import { safetySnapshot } from '../backup/native-snapshots'

/**
 * Normalize context.json from backup format to storage format
 * Backups might have context as arrays, but context storage needs key-value objects (KVStore format)
 * Note: pointers.json should remain as arrays since PointerStore uses ArrayStore format
 */
const normalizeContextFile = (path: string, content: any): any => {
  // Only process context.json
  if (path !== 'context.json') {
    return content
  }

  // If already an object (key-value), return as-is
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    return content
  }

  // If it's an array, convert to key-value object using 'tag' as key
  if (Array.isArray(content)) {
    const result: { [key: string]: any } = {}
    content.forEach((item) => {
      if (item && item.tag) {
        result[item.tag] = item
      }
    })
    return result
  }

  // Return as-is if it's neither array nor object
  return content
}

export const STORAGE_ARCHIVE_FORMAT = 'nomie-storage-archive'
export const STORAGE_ARCHIVE_SCHEMA = 1

export type N6StorageExport = {
  format?: string // 'nomie-storage-archive' (archives made before Oct 2026 have no format field)
  schema?: number
  version: string // app version that made the archive, e.g. "6.7.4-dn" or "dn6.8.0v20260928"
  created: Date | string
  counts?: {
    files: number
    logs: number
  }
  files: {
    [key: string]: any
  }
  local?: LocalSettings // allow-listed browser settings, see backup/local-settings.ts
}

/**
 * Is this a Nomie 6 storage archive?
 * Detected by its shape, never by the version string: the version prefix changed
 * from "6." to "dn6." in August 2026 and broke the old check.
 */
export const isStorageArchive = (archive: any): boolean => {
  return !!archive && typeof archive === 'object' && !!archive.files && typeof archive.files === 'object' && !Array.isArray(archive.files)
}

export const isBookPath = (path: string): boolean => /(^|\/)books\//.test(path)

/**
 * Read every file in the storage engine into an archive object.
 * Files that fail to read are reported, not silently skipped.
 */
export const buildStorageArchive = async (
  onProgress?: (path: string, percent: number) => void
): Promise<{ archive: N6StorageExport; failures: Array<string> }> => {
  const files: { [key: string]: any } = {}
  const failures: Array<string> = []
  // sync/… is sync's own bookkeeping (and holds its secret): never in a backup or snapshot
  const paths: Array<string> = ((await Storage.list()) || []).filter((p: string) => !isSyncMetaPath(p))
  let logs = 0

  for (let i = 0; i < paths.length; i++) {
    const path = Storage.convertPath(paths[i])
    if (onProgress) onProgress(path, math.percentage(paths.length, i))
    try {
      const content = await Storage.getStrict(path)
      if (content !== null && content !== undefined) {
        files[path] = content
        if (isBookPath(path) && Array.isArray(content)) logs += content.length
      }
    } catch (e) {
      console.error(`Backup could not read ${path}`, e)
      failures.push(path)
    }
  }

  const archive: N6StorageExport = {
    format: STORAGE_ARCHIVE_FORMAT,
    schema: STORAGE_ARCHIVE_SCHEMA,
    version: `${AppVersion}`,
    created: new Date().toJSON(),
    counts: { files: Object.keys(files).length, logs },
    files,
    local: collectLocalSettings(),
  }
  return { archive, failures }
}

/**
 * Export all Files within the Storage Engine as a download
 * @returns true only when every file was read and the download was started
 */
export const exportStorage = async (): Promise<boolean> => {
  Interact.blocker('Starting backup...', 0)
  try {
    await wait(200)
    const { archive, failures } = await buildStorageArchive((path, percent) => Interact.blocker(path, percent))
    const filename = `nomie-backup-${dayjs().format('YYYY-MM-DD-HHmm')}.json`
    if (isNative()) {
      Interact.blocker('Writing backup file...')
      const file = await writeExportFile(filename, JSON.stringify(archive))
      Interact.stopBlocker()
      if (!file.created) {
        await Interact.alert('Backup failed', `The backup file could not be written and verified. ${file.error || ''}`)
        return false
      }
      if (failures.length) {
        await Interact.alert(
          'Backup incomplete',
          `${failures.length} file(s) could not be read and are missing from this backup: ${failures.join(', ')}. You can still save what was read.`
        )
      }
      const saved = await deliverNativeBackup(file, filename, archive.counts.logs)
      return saved && failures.length === 0
    }
    await download.json(filename, archive)
    Interact.stopBlocker()

    if (failures.length) {
      await Interact.alert(
        'Backup incomplete',
        `${failures.length} file(s) could not be read and are missing from this backup: ${failures.join(', ')}`
      )
      return false
    }
    return true
  } catch (e) {
    Interact.stopBlocker()
    console.error(e)
    await Interact.alert('Backup failed', e instanceof Error ? e.message : String(e))
    return false
  }
}

const sizeLabel = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Android: let the user choose where the verified backup file goes */
export const chooseBackupDestination = async (logs: number, bytes: number): Promise<'folder' | 'share' | 'cancel'> => {
  // Loaded when needed: the pop menu brings UI modules that the storage layer should not load
  const { openPopMenu } = await import('../../components/pop-menu/usePopmenu')
  return new Promise((resolve) => {
    openPopMenu({
      id: 'backup-destination',
      title: 'Backup ready',
      description: `${logs.toLocaleString()} logs, ${sizeLabel(bytes)}, checked. Where should it go?`,
      buttons: [
        {
          title: 'Save to a folder...',
          description: 'Pick a folder (Downloads, Drive, a USB stick). Gnomon checks the saved copy.',
          click: () => resolve('folder'),
        },
        {
          title: 'Share with an app...',
          description: 'Email, messaging or any app. Android does not tell Gnomon whether the app kept it.',
          click: () => resolve('share'),
        },
      ],
      // Back or a tap outside: no choice (a button's choice comes first and wins)
      onClose: () => resolve('cancel'),
    })
  })
}

/**
 * Android: hand the verified backup file to the place the user chooses.
 * Resolves true only when the backup is known to be outside the app:
 * - "Save to a folder": the copy at the destination was read back and matches;
 * - "Share": the user says the receiving app saved it. Android's share sheet cannot
 *   report that (device test D12: it said "canceled" after My Files had saved the
 *   file), so the share result alone never counts as success or failure.
 */
export const deliverNativeBackup = async (
  file: { path?: string; sha256?: string; bytes?: number },
  filename: string,
  logs: number,
  choose: (logs: number, bytes: number) => Promise<'folder' | 'share' | 'cancel'> = chooseBackupDestination
): Promise<boolean> => {
  const how = await choose(logs, file.bytes)
  // The menu was closed without a choice: nothing was saved, and the reminder stays
  if (how === 'cancel') return false
  if (how === 'folder') {
    Interact.blocker('Saving backup...')
    const res = await saveExportFileToDocument(file, filename)
    Interact.stopBlocker()
    if (res.saved) {
      await Interact.alert('Backup saved', `${res.name || filename} (${logs.toLocaleString()} logs, ${sizeLabel(res.bytes)}). Gnomon read the saved copy back and it is complete.`)
      return true
    }
    if (res.cancelled) {
      await Interact.alert('No folder chosen', 'Nothing was saved. Tap Backup Data again when you are ready.')
      return false
    }
    await Interact.alert('Backup not saved', `${res.error || 'The backup could not be written to the chosen place.'} Your data in Gnomon is not affected.`)
    return false
  }

  const shared = await shareExportFile(file, 'Gnomon backup')
  if (!shared.opened) {
    await Interact.alert('Could not open the share sheet', `${shared.error || ''} Use "Save to a folder" instead.`)
    return false
  }
  return Interact.confirm(
    'Did the app save the backup?',
    `The backup file was made and checked (${logs.toLocaleString()} logs). ${
      shared.target ? `It was handed to ${shared.target}. ` : ''
    }Android does not tell Gnomon whether the app you picked kept it. If it did, the backup reminder is reset.`,
    'Yes, it was saved',
    'No'
  )
}

/**
 * Import Storage
 * @param merge
 * @returns
 */
export const importStorage = async (merge: boolean = true): Promise<Boolean> => {
  const fileUpload = await selectFile('.json,.csv')
  if (!fileUpload) return false // the file picker was closed

  if (`${fileUpload.file.name}`.toLowerCase().endsWith('.csv')) {
    hideImportModal()

    showCSVImportModal(fileUpload);

  } else {
    let archive: N6StorageExport | any
    try {
      archive = JSON.parse(fileUpload.data)
    } catch (e) {
      await Interact.alert('Not a valid file', 'This file is not valid JSON, so it cannot be imported.')
      return false
    }
    if (!archive || typeof archive !== 'object') {
      await Interact.alert('Not a valid file', 'This file does not contain a Nomie backup.')
      return false
    }

    /**
     * Is this a version 6 Archive, or the older format?
     */
    if (archive && archive.type && archive.type == 'template') {
      const importerFormat: any = TemplateToImport(archive);
      return await importStorageArchive(importerFormat);
    } else if (isStorageArchive(archive)) {
      // Nomie 6 / Daily Nomie storage archive - restores every file it contains
      return await importStorageArchive(archive)
    } else if (archive.type === 'tracker' && archive.tracker) {
      const tracker = new TrackerClass(archive.tracker)
      const confirmed = await Interact.confirm(`Install ${tracker.tag}?`)
      if (confirmed) {
        const saved = await saveTrackable({
          trackable: tracker.toTrackable(),
          known: MasterTrackables,
          permissions: {},
          prompt: true,
        })
        if (!saved) await Interact.alert(`${tracker.tag} could not be installed`)
        //tracker.toTrackable()
        // MasterTrackables, getRawPermissions(), true
      }
    } else {
      // Older Formats - use the older Importer
      hideImportModal()
      await wait(300)
      showImportModal(archive)
    }
  }
}


type ImportProps = {
  silent?: boolean
  addMissingOnly?: boolean // keep what is already on this device, only add what is missing (templates)
}
/**
 * Import a Storage Archive
 * @param archive N6StorageExport
 * @param mergeData Should we merge this with existing, or overrite?
 * @returns
 */
/**
 * Write every file of an archive into the storage engine, merging with what is
 * already there (see smartMerge). Also restores allow-listed local settings.
 */
/**
 * A backup made during a workout holds it unfinished: restored, it showed as running for days
 * (and Finish saved days of seconds). Only finished or discarded workouts come back, in both
 * restore modes and onto a device without exercise.json (I31)
 */
const withoutRunningWorkouts = (path: string, content: any): any => {
  if (path !== 'exercise.json' || !content || typeof content !== 'object' || !content.sessions || typeof content.sessions !== 'object') return content
  const sessions = Object.fromEntries(Object.entries(content.sessions).filter(([, s]: [string, any]) => !!s && (!!s.endedAt || !!s.discardedAt)))
  return { ...content, sessions }
}

/**
 * Files the app writes by itself on its first start, also right after Destroy all Data: the
 * "Started Nomie 6" award, the open streak, the built-in Blockly plugin. While they hold only
 * that, they aren't the owner's data: a restore never asks about them, and the backup's
 * version replaces them (kept, they hid the backup's awards and plugins, and a restore onto a
 * wiped phone asked "Items already on this device" about awards, open-streak and plugins).
 */
export const isStartUpDefault = (path: string, here: any): boolean => {
  const name = `${path}`.split('/').pop()
  if (name === 'awards.json') return Array.isArray(here) && here.every((a) => a && a.id === 'nomie-6')
  if (name === 'plugins.json') return Array.isArray(here) && here.every((p) => p && p.id === 'nomie-blockly')
  if (name === 'open-streak.json') return !!here && typeof here === 'object' && !Array.isArray(here) && (Number(here.streak) || 0) <= 1
  return false
}
/** Rebuilt from the logs: never a reason to ask */
const isDerivedCache = (path: string): boolean => `${path}`.split('/').pop() === 'trackable-usage.json'

export const writeStorageArchive = async (
  archive: N6StorageExport,
  onProgress?: (path: string, percent: number) => void,
  mode: 'merge' | 'add-missing' = 'merge'
): Promise<{ done: Array<string>; errors: Array<{ path: string; e: any }>; localSettings: number }> => {
  // A backup never carries sync bookkeeping; if one does, it is not written (it would belong to another device)
  const files = Object.keys(archive.files)
    .filter((path) => !isSyncMetaPath(path))
    .map((path) => ({ path, content: archive.files[path] }))
  const errors: Array<{ path: string; e: any }> = []
  const done: Array<string> = []

  for (const file of files) {
    if (onProgress) onProgress(file.path, math.percentage(files.length, done.length))
    try {
      const path = file.path
      // Normalize context.json from array to key-value format (KVStore)
      // Pointers.json is left as-is since PointerStore uses ArrayStore format
      const content = withoutRunningWorkouts(path, normalizeContextFile(path, file.content))

      // Merge with existing data when there is any; otherwise write as-is
      const existing = await Storage.getStrict(path)
      if (existing && typeof existing !== 'string' && !isStartUpDefault(path, existing)) {
        await Storage.put(path, mode === 'add-missing' ? addMissingFile(path, existing, content) : mergeFile(path, existing, content))
      } else {
        await Storage.put(path, content)
      }
      done.push(path)
    } catch (e) {
      errors.push({ path: file.path, e })
    }
  }

  // The backup's tabs place its trackers: they count as seen, so the Main tab isn't given every
  // tracker of the backup after a restore (the seen list lives in localStorage, which a wipe
  // clears and an original Nomie backup doesn't carry). Without tabs in the backup: as before.
  if (done.includes('boards.json') && done.includes('trackers.json')) {
    try {
      const { markTrackablesSeen } = await import('../board/UniboardStore')
      const trackers = archive.files['trackers.json']
      const tags = trackers && typeof trackers === 'object' ? Object.keys(trackers).map((k) => `#${k}`) : []
      markTrackablesSeen(tags)
    } catch (e) {
      console.error('Restore: the backup trackers could not be marked as placed', e)
    }
  }

  let localSettings = 0
  try {
    localSettings = restoreLocalSettings(archive.local, localStorage, mode === 'add-missing')
  } catch (e) {
    errors.push({ path: 'local settings', e })
  }

  return { done, errors, localSettings }
}

/** The backup's files that this device has too, with content (sync bookkeeping not counted) */
const filesOnBothSides = async (archive: N6StorageExport): Promise<Array<string>> => {
  const both: Array<string> = []
  for (const path of Object.keys(archive.files)) {
    if (isSyncMetaPath(path) || isDerivedCache(path)) continue
    const here = await Storage.getStrict(path).catch(() => null)
    if (isStartUpDefault(path, here)) continue
    const hasContent = Array.isArray(here) ? here.length > 0 : here && typeof here === 'object' ? Object.keys(here).length > 0 : !!here
    if (hasContent) both.push(path)
  }
  return both
}
/** "trackers.json" -> "trackers", a book -> "entries" */
const describeFile = (path: string): string => (isBookPath(path) ? 'entries' : path.replace(/^.*\//, '').replace(/\.json$/, ''))

export const importStorageArchive = async (archive: N6StorageExport, props: ImportProps = {}): Promise<Boolean> => {
  const fileCount = Object.keys(archive.files).length
  const logCount =
    archive.counts?.logs ??
    Object.keys(archive.files)
      .filter(isBookPath)
      .reduce((total, path) => total + (Array.isArray(archive.files[path]) ? archive.files[path].length : 0), 0)
  const created = archive.created ? ` from ${dayjs(archive.created).format('D MMM YYYY HH:mm')}` : ''

  let confirmed = props.silent ? true : await Interact.confirm(
    `Restore backup?`,
    `This backup${created} contains ${fileCount} files and ${logCount.toLocaleString()} logs. It will be merged with the data on this device. This action cannot be undone.`
  )
  if (confirmed) {
    // Android: a snapshot of the current data first, so a restore can always be undone
    if (!props.silent && !(await safetySnapshot('pre-restore'))) {
      const goOn = await Interact.confirm(
        'No safety snapshot',
        'A snapshot of the current data could not be made before the restore. Restore anyway?',
        'Restore anyway'
      )
      if (!goOn) return false
    }
    // Items that exist on both sides keep this device's version, unless the user picks the backup's.
    // Dismissing the question keeps this device's version too.
    let mode: 'merge' | 'add-missing' = 'add-missing'
    if (!props.addMissingOnly && !props.silent) {
      // Asked only when something of the backup is on this device too, and naming it: it was
      // asked on every restore, also on an empty (wiped) device, where there is nothing to choose
      const both = await filesOnBothSides(archive)
      if (both.length) {
        const kinds = [...new Set(both.map(describeFile))]
        const names = kinds.slice(0, 6).join(', ') + (kinds.length > 6 ? `, and ${kinds.length - 6} more` : '')
        const useBackup = await Interact.confirm(
          'Items already on this device',
          `On this device and in the backup: ${names}. Keep this device's version (recommended), or use the version from the backup? Items only in the backup are always added.`,
          'Use backup version',
          'Keep this device (recommended)'
        )
        mode = useBackup ? 'merge' : 'add-missing'
      }
    }
    const { errors } = await writeStorageArchive(archive, (path, percent) => Interact.blocker(path, percent), mode)

    Interact.stopBlocker()

    /**
     * Check if we have errors
     */
    if (errors.length) console.error(errors)
    if (!props.silent) {
      if (!errors.length) {
        await Interact.alert(`Successfully restored ${fileCount} files`)
        window.location.reload()
        return true
      } else {
        await Interact.alert(
          'Restore incomplete',
          `${errors.length} of ${fileCount} files could not be restored: ${errors.map((e) => e.path).join(', ')}`
        )
        window.location.reload()
        return false
      }
    }
    return !errors.length
  } // end if Confirmed
}
