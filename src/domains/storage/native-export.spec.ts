/**
 * Android backup (device test D12, Nov 2026).
 *
 * exportStorage writes the backup, reads it back and checks it, then lets the user
 * choose where it goes. It counts as a backup (the reminder resets) only when:
 * - "Save to a folder": the copy at the destination was read back and matches; or
 * - "Share": the user confirms the receiving app saved it.
 * The share sheet's own result is never used as success or failure: on the device it
 * said "canceled" after My Files had saved the file, and Nomie said "Backup not saved
 * anywhere". No message may call a created backup a failure after a completed flow.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  file: { created: true, path: 'exports/b.json', sha256: 'abc', bytes: 1234 } as any,
  texts: [] as Array<string>,
  choice: 'folder' as 'folder' | 'share',
  saveResult: { saved: true, name: 'nomie-backup.json', bytes: 1234 } as any,
  shareResult: { opened: true } as any,
  confirm: true,
}))

vi.mock('../../modules/native/native', () => ({
  isNative: () => true,
  writeExportFile: vi.fn(async (_name: string, text: string) => {
    native.texts.push(text)
    return native.file
  }),
  saveExportFileToDocument: vi.fn(async () => native.saveResult),
  shareExportFile: vi.fn(async () => native.shareResult),
}))
vi.mock('../../components/pop-menu/usePopmenu', () => ({
  openPopMenu: vi.fn((menu: any) => {
    const index = native.choice === 'folder' ? 0 : 1
    setTimeout(() => menu.buttons[index].click(), 0)
  }),
}))
vi.mock('../backup/native-snapshots', () => ({ safetySnapshot: vi.fn(async () => true) }))
const storage = vi.hoisted(() => ({ failRead: false }))
vi.mock('./storage', () => ({
  default: {
    list: async () => ['trackers.json', 'data/books/2026-11-2'],
    getStrict: async (p: string) => {
      if (storage.failRead && p === 'trackers.json') throw new Error('read failed')
      return p === 'trackers.json' ? { mood: { tag: 'mood' } } : [{ _id: 'a', note: 'x', end: 1 }]
    },
    convertPath: (p: string) => p,
  },
}))
vi.mock('../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(async () => true), confirm: vi.fn(async () => native.confirm) },
}))
vi.mock('../../modules/download/download', () => ({ default: { json: vi.fn() }, selectFile: vi.fn() }))
vi.mock('../import-export/ImporterStore', () => ({ hideImportModal: vi.fn(), showCSVImportModal: vi.fn(), showImportModal: vi.fn() }))
vi.mock('../trackable/TrackableStore', () => ({ MasterTrackables: {}, saveTrackable: vi.fn() }))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => null })

import { exportStorage } from './import-export'
import download from '../../modules/download/download'
import { Interact } from '../../store/interact'
import { saveExportFileToDocument, shareExportFile } from '../../modules/native/native'

const alerts = () => (Interact.alert as any).mock.calls.map((c: any) => c[0])
const failureWords = /fail|not saved anywhere|could not/i

beforeEach(() => {
  vi.clearAllMocks()
  native.texts = []
  native.file = { created: true, path: 'exports/b.json', sha256: 'abc', bytes: 1234 }
  native.saveResult = { saved: true, name: 'nomie-backup.json', bytes: 1234 }
  native.shareResult = { opened: true }
  native.confirm = true
  storage.failRead = false
})

describe('Android backup: Save to a folder', () => {
  it('counts only when the saved copy was checked, and never uses the browser download', async () => {
    native.choice = 'folder'
    expect(await exportStorage()).toBe(true)
    expect(download.json).not.toHaveBeenCalled()
    expect(saveExportFileToDocument).toHaveBeenCalledTimes(1)
    expect(alerts()).toEqual(['Backup saved'])
    const archive = JSON.parse(native.texts[0])
    expect(archive.format).toBe('nomie-storage-archive')
    expect(archive.counts).toEqual({ files: 2, logs: 1 })
  })
  it('a closed folder picker saves nothing and says so, without calling it a failure', async () => {
    native.choice = 'folder'
    native.saveResult = { saved: false, cancelled: true }
    expect(await exportStorage()).toBe(false)
    expect(alerts()).toEqual(['No folder chosen'])
  })
  it('a copy that does not match is not counted', async () => {
    native.choice = 'folder'
    native.saveResult = { saved: false, error: 'The saved copy does not match the backup' }
    expect(await exportStorage()).toBe(false)
    expect(alerts()).toEqual(['Backup not saved'])
  })
})

describe('Android backup: Share', () => {
  it('D12: the share plugin says "canceled" after My Files saved the file: no failure message, the user decides', async () => {
    native.choice = 'share'
    native.shareResult = { opened: true } // what shareExportFile returns for "Share canceled"
    native.confirm = true
    expect(await exportStorage()).toBe(true)
    expect(shareExportFile).toHaveBeenCalledTimes(1)
    expect(alerts().filter((t: string) => failureWords.test(t))).toEqual([])
    expect((Interact.confirm as any).mock.calls[0][0]).toBe('Did the app save the backup?')
  })
  it('when the user says it was not saved, the reminder is not reset and no failure is claimed', async () => {
    native.choice = 'share'
    native.confirm = false
    expect(await exportStorage()).toBe(false)
    expect(alerts()).toEqual([])
  })
  it('names the app when Android reports it', async () => {
    native.choice = 'share'
    native.shareResult = { opened: true, target: 'com.google.android.apps.docs' }
    await exportStorage()
    expect((Interact.confirm as any).mock.calls[0][1]).toContain('com.google.android.apps.docs')
  })
  it('a share sheet that cannot open is reported', async () => {
    native.choice = 'share'
    native.shareResult = { opened: false, error: 'No app can handle this' }
    expect(await exportStorage()).toBe(false)
    expect(alerts()).toEqual(['Could not open the share sheet'])
  })
})

describe('Android backup: the file itself', () => {
  it('fails, and offers no destination, when the file could not be written and verified', async () => {
    native.file = { created: false, error: 'disk full' }
    expect(await exportStorage()).toBe(false)
    expect(alerts()).toEqual(['Backup failed'])
    expect(saveExportFileToDocument).not.toHaveBeenCalled()
    expect(shareExportFile).not.toHaveBeenCalled()
  })
  it('an incomplete backup is said to be incomplete and never counts, even when saved', async () => {
    storage.failRead = true
    native.choice = 'folder'
    expect(await exportStorage()).toBe(false)
    expect(alerts()).toEqual(['Backup incomplete', 'Backup saved'])
  })
})
