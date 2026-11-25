/**
 * Android backup: exportStorage reports success only when the backup file was
 * written, read back and verified, AND handed to a share target.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const share = vi.hoisted(() => ({ result: { created: true, shared: true } as any, calls: [] as Array<any> }))

vi.mock('../../modules/native/native', () => ({
  isNative: () => true,
  shareTextFile: vi.fn(async (name: string, text: string) => {
    share.calls.push({ name, text })
    return share.result
  }),
}))
vi.mock('../backup/native-snapshots', () => ({ safetySnapshot: vi.fn(async () => true) }))
vi.mock('./storage', () => ({
  default: {
    list: async () => ['trackers.json', 'data/books/2026-11-2'],
    getStrict: async (p: string) => (p === 'trackers.json' ? { mood: { tag: 'mood' } } : [{ _id: 'a', note: 'x', end: 1 }]),
    convertPath: (p: string) => p,
  },
}))
vi.mock('../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(async () => true), confirm: vi.fn(async () => true) },
}))
vi.mock('../../modules/download/download', () => ({ default: { json: vi.fn() }, selectFile: vi.fn() }))
vi.mock('../import-export/ImporterStore', () => ({ hideImportModal: vi.fn(), showCSVImportModal: vi.fn(), showImportModal: vi.fn() }))
vi.mock('../trackable/TrackableStore', () => ({ MasterTrackables: {}, saveTrackable: vi.fn() }))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => null })

import { exportStorage } from './import-export'
import download from '../../modules/download/download'

beforeEach(() => {
  share.calls = []
})

describe('Android backup export', () => {
  it('succeeds when the verified file was shared, and never uses the browser download', async () => {
    share.result = { created: true, shared: true }
    expect(await exportStorage()).toBe(true)
    expect(download.json).not.toHaveBeenCalled()
    const archive = JSON.parse(share.calls[0].text)
    expect(archive.format).toBe('nomie-storage-archive')
    expect(archive.counts).toEqual({ files: 2, logs: 1 })
  })
  it('fails when the file could not be written and verified', async () => {
    share.result = { created: false, shared: false, error: 'disk full' }
    expect(await exportStorage()).toBe(false)
  })
  it('fails when the share sheet was closed without saving the file anywhere', async () => {
    share.result = { created: true, shared: false }
    expect(await exportStorage()).toBe(false)
  })
})
