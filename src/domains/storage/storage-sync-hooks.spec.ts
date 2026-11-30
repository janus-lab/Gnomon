// @vitest-environment jsdom
/**
 * Round 15: the Storage facade tells sync about every write, before and after, and only when sync
 * is on. The write itself is unchanged: same engine call, same errors.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const engine = vi.hoisted(() => ({
  calls: [] as Array<string>,
  fail: false,
}))

vi.mock('./engines/localforage/engine.localforage', () => ({
  LocalForageEngine: {
    put: async (p: string) => {
      engine.calls.push(`put ${p}`)
      if (engine.fail) throw new Error('disk full')
    },
    delete: async (p: string) => {
      engine.calls.push(`delete ${p}`)
    },
    get: async () => null,
    list: async () => [],
  },
}))
vi.mock('./engines/nomie-server/engine.nomie-server', () => ({ NomieServierStorage: {} }))
vi.mock('./engines/pouchdb/engine.pouchdb', () => ({ PouchDBEngine: {} }))
vi.mock('../settings/settings-functions', () => ({ switchToLocal: vi.fn() }))
vi.mock('../../store/interact', () => ({ Interact: { confirm: vi.fn() } }))
vi.mock('../preferences/Preferences', () => ({ getStorageType: () => 'local', saveStorageType: vi.fn() }))

import Storage from './storage'
import { setSyncHooks } from '../sync/sync-hooks'

describe('Storage facade and sync', () => {
  beforeEach(() => {
    engine.calls = []
    engine.fail = false
    setSyncHooks(null)
  })

  it('tells sync before and after a write, and after a failed one', async () => {
    setSyncHooks({
      willWrite: (p) => engine.calls.push(`will ${p}`),
      didWrite: (p) => engine.calls.push(`did ${p}`),
    })
    await Storage.put('trackers.json', {})
    await Storage.delete('data/books/2026-11-3')
    engine.fail = true
    await expect(Storage.put('goals.json', [])).rejects.toThrow('disk full')
    expect(engine.calls).toEqual([
      'will trackers.json',
      'put trackers.json',
      'did trackers.json',
      'will data/books/2026-11-3',
      'delete data/books/2026-11-3',
      'did data/books/2026-11-3',
      'will goals.json',
      'put goals.json',
      'did goals.json',
    ])
  })

  it('never tells sync about its own bookkeeping, and does nothing while sync is off', async () => {
    const seen: Array<string> = []
    setSyncHooks({ willWrite: (p) => seen.push(p), didWrite: (p) => seen.push(p) })
    await Storage.put('sync/idx/trackers.json', {})
    setSyncHooks(null)
    await Storage.put('trackers.json', {})
    expect(seen).toEqual([])
    expect(engine.calls).toEqual(['put sync/idx/trackers.json', 'put trackers.json'])
  })

  it('a failing sync hook never breaks a save', async () => {
    setSyncHooks({
      willWrite: () => {
        throw new Error('sync bug')
      },
      didWrite: () => {
        throw new Error('sync bug')
      },
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await Storage.put('trackers.json', { ok: 1 })
    expect(engine.calls).toEqual(['put trackers.json'])
    err.mockRestore()
  })
})
