/**
 * The native wrappers for Android backups: what counts as "saved" (a destination copy
 * with the same SHA-256 and size) and how share sheet results are read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({ save: null as any, share: null as any }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({ saveToDocument: async () => (typeof plugin.save === 'function' ? plugin.save() : plugin.save) }),
}))
vi.mock('@capacitor/share', () => ({ Share: { share: async () => (typeof plugin.share === 'function' ? plugin.share() : plugin.share) } }))
vi.mock('@capacitor/filesystem', () => ({ Directory: { Data: 'DATA', Cache: 'CACHE' }, Filesystem: {} }))
vi.mock('./file-store', () => ({
  createCapacitorFileStore: () => ({ uri: async (p: string) => `file:///cache/${p}` }),
  writeVerified: async () => ({ sha256: 'aa', bytes: 10 }),
}))

import { saveExportFileToDocument, shareExportFile } from './native'

const file = { created: true, path: 'exports/b.json', sha256: 'aa', bytes: 10 }

beforeEach(() => {
  plugin.save = null
  plugin.share = null
})

describe('saveExportFileToDocument', () => {
  it('saved when the destination has the same checksum and size', async () => {
    plugin.save = { saved: true, cancelled: false, name: 'b.json', bytes: 10, sha256: 'aa', sourceSha256: 'aa' }
    expect(await saveExportFileToDocument(file, 'b.json')).toEqual({ saved: true, name: 'b.json', bytes: 10 })
  })
  it('not saved when the checksum differs', async () => {
    plugin.save = { saved: true, cancelled: false, bytes: 10, sha256: 'bb', sourceSha256: 'aa' }
    expect((await saveExportFileToDocument(file, 'b.json')).saved).toBe(false)
  })
  it('not saved when the size differs (leftover bytes from an overwritten file)', async () => {
    plugin.save = { saved: true, cancelled: false, bytes: 14, sha256: 'aa', sourceSha256: 'aa' }
    expect((await saveExportFileToDocument(file, 'b.json')).saved).toBe(false)
  })
  it('not saved when the cache file changed before the copy', async () => {
    plugin.save = { saved: true, cancelled: false, bytes: 10, sha256: 'cc', sourceSha256: 'cc' }
    expect((await saveExportFileToDocument(file, 'b.json')).saved).toBe(false)
  })
  it('cancelled when no folder was chosen', async () => {
    plugin.save = { saved: false, cancelled: true }
    expect(await saveExportFileToDocument(file, 'b.json')).toEqual({ saved: false, cancelled: true })
  })
  it('an error from the plugin is returned, not thrown', async () => {
    plugin.save = () => Promise.reject(new Error('provider crashed'))
    expect(await saveExportFileToDocument(file, 'b.json')).toEqual({ saved: false, error: 'provider crashed' })
  })
})

describe('shareExportFile', () => {
  it('"Share canceled" is not an error: the sheet opened, the outcome is unknown', async () => {
    plugin.share = () => Promise.reject(new Error('Share canceled'))
    expect(await shareExportFile(file, 't')).toEqual({ opened: true })
  })
  it('a picked app is reported', async () => {
    plugin.share = { activityType: 'com.example.files' }
    expect(await shareExportFile(file, 't')).toEqual({ opened: true, target: 'com.example.files' })
  })
  it('other errors mean the sheet did not open', async () => {
    plugin.share = () => Promise.reject(new Error('No app can handle this'))
    expect(await shareExportFile(file, 't')).toEqual({ opened: false, error: 'No app can handle this' })
  })
})
