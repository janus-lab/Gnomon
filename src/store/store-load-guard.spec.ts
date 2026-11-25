/**
 * Regression tests: a KV or Array store whose file could not be read must not
 * write its empty in-memory state over the stored data (audit DL-10).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mem = vi.hoisted(() => ({ files: new Map<string, string>(), failGet: new Set<string>() }))

vi.mock('../domains/storage/storage', () => ({
  default: {
    get: async (p: string) => {
      if (mem.failGet.has(p)) throw new Error(`read failed: ${p}`)
      return mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null
    },
    put: async (p: string, c: any) => {
      mem.files.set(p, JSON.stringify(c))
    },
  },
}))

import { createKVStore } from './KVStore'
import { createArrayStore } from './ArrayStore'

beforeEach(() => {
  mem.files.clear()
  mem.failGet.clear()
})

describe('KV store load guard', () => {
  it('refuses to write after a failed load, and writes again after a successful load', async () => {
    mem.files.set('people.json', JSON.stringify({ bob: { username: 'bob' }, ann: { username: 'ann' } }))
    const store = createKVStore('people.json', { label: 'people', key: 'username' })
    mem.failGet.add('people.json')
    await expect(store.init()).rejects.toThrow('read failed')
    await expect(store.upsert({ username: 'new' })).rejects.toThrow('could not be loaded')
    expect(Object.keys(JSON.parse(mem.files.get('people.json') as string))).toEqual(['bob', 'ann'])

    mem.failGet.clear()
    await store.init()
    await store.upsert({ username: 'new' })
    expect(Object.keys(JSON.parse(mem.files.get('people.json') as string)).sort()).toEqual(['ann', 'bob', 'new'])
  })
})

describe('Array store load guard', () => {
  it('refuses to write after a failed load', async () => {
    mem.files.set('goals.json', JSON.stringify([{ id: 'g1' }, { id: 'g2' }]))
    const store = createArrayStore('goals.json', { label: 'goals', key: 'id' })
    mem.failGet.add('goals.json')
    await expect(store.init()).rejects.toThrow('read failed')
    await expect(store.upsert({ id: 'g3' })).rejects.toThrow('could not be loaded')
    expect(JSON.parse(mem.files.get('goals.json') as string)).toEqual([{ id: 'g1' }, { id: 'g2' }])
  })

  it('works normally when the file does not exist yet', async () => {
    const store = createArrayStore('new.json', { label: 'new', key: 'id' })
    await store.init()
    await store.upsert({ id: 'a' })
    expect(JSON.parse(mem.files.get('new.json') as string)).toEqual([{ id: 'a' }])
  })
})
