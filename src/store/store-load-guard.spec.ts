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

describe('KV store writes keep every item', () => {
  class Item {
    constructor(public tag: string, public n = 0) {}
    get asObject() {
      return JSON.parse(JSON.stringify(this))
    }
  }
  const make = () =>
    createKVStore('trackers.json', { label: 't', key: 'tag', itemSerializer: (i: Item) => i.asObject, itemInitializer: (i: any) => new Item(i.tag, i.n) })

  it('several writes in a row (no reload between) keep all items and keep them as class instances', async () => {
    const store = make()
    await store.init()
    await store.upsert(new Item('a'))
    await store.upsert(new Item('b'))
    await store.updateSync((s: any) => ({ ...s, c: new Item('c', 3) }))
    await store.upsert(new Item('d'))
    expect(Object.keys(JSON.parse(mem.files.get('trackers.json') as string)).sort()).toEqual(['a', 'b', 'c', 'd'])
    let state: any
    store.subscribe((s: any) => (state = s))()
    expect(Object.values(state).every((i) => i instanceof Item)).toBe(true)
  })

  it('a plain object put in by an update is stored as it is, not dropped', async () => {
    const store = make()
    await store.init()
    await store.updateSync((s: any) => ({ ...s, p: { tag: 'p', n: 1 } }))
    expect(JSON.parse(mem.files.get('trackers.json') as string)).toEqual({ p: { tag: 'p', n: 1 } })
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

describe('an item that cannot be built (ready build review)', () => {
  const bad = (i: any) => {
    if (i.broken) throw new Error('cannot build')
    return i
  }
  it('KV store: init fails and writes are refused, so the file keeps every item', async () => {
    mem.files.set('trackers.json', JSON.stringify({ a: { tag: 'a' }, b: { tag: 'b', broken: true } }))
    const store = createKVStore('trackers.json', { label: 't', key: 'tag', itemInitializer: bad })
    await expect(store.init()).rejects.toThrow('cannot build')
    // Before: the store counted as loaded with nothing in memory; this wrote { c } over the file
    await expect(store.upsert({ tag: 'c' })).rejects.toThrow('could not be loaded')
    expect(Object.keys(JSON.parse(mem.files.get('trackers.json') as string))).toEqual(['a', 'b'])
  })
  it('Array store: the same', async () => {
    mem.files.set('goals.json', JSON.stringify([{ id: 'g1' }, { id: 'g2', broken: true }]))
    const store = createArrayStore('goals.json', { label: 'goals', key: 'id', itemInitializer: bad })
    await expect(store.init()).rejects.toThrow('cannot build')
    await expect(store.upsert({ id: 'g3' })).rejects.toThrow('could not be loaded')
    expect(JSON.parse(mem.files.get('goals.json') as string)).toEqual([{ id: 'g1' }, { id: 'g2', broken: true }])
  })
})
