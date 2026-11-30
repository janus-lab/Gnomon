/**
 * Round 19: a sync write (applyRemote) that fails must not drop a local edit made while it was
 * being written. Memory goes back to what is stored, not to a copy taken before.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mem = vi.hoisted(() => ({ files: new Map<string, string>(), gate: null as null | { fail: string; open: Promise<void> } }))

vi.mock('../domains/storage/storage', () => ({
  default: {
    get: async (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null),
    getStrict: async (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null),
    put: async (p: string, c: any) => {
      const g = mem.gate
      // The write whose content contains `fail` waits, then fails (a full disk, a killed write)
      if (g && JSON.stringify(c).includes(g.fail)) {
        mem.gate = null
        await g.open
        throw new Error('write failed')
      }
      mem.files.set(p, JSON.stringify(c))
    },
  },
}))

import { createKVStore } from './KVStore'
import { createArrayStore } from './ArrayStore'

beforeEach(() => {
  mem.files.clear()
  mem.gate = null
})

const failing = (marker: string) => {
  let open!: () => void
  mem.gate = { fail: marker, open: new Promise<void>((r) => (open = r)) }
  return () => open()
}

describe('a failed sync write keeps local edits made meanwhile', () => {
  it('KV store (trackers, people, context)', async () => {
    mem.files.set('trackers.json', JSON.stringify({ water: { tag: 'water' } }))
    const store = createKVStore('trackers.json', { label: 'trackers', key: 'tag' })
    await store.init()
    const release = failing('from-sync')
    const remote = store.applyRemote((cur) => ({ ...cur, synced: { tag: 'synced', note: 'from-sync' } }))
    await new Promise((r) => setTimeout(r, 5))
    await store.upsert({ tag: 'coffee' }) // a tap meanwhile: stored at once
    release()
    await expect(remote).rejects.toThrow('write failed')
    expect(Object.keys(JSON.parse(mem.files.get('trackers.json') as string)).sort()).toContain('coffee')
    expect(Object.keys(store.rawState())).toContain('coffee')
    expect(Object.keys(store.rawState()).sort()).toEqual(Object.keys(JSON.parse(mem.files.get('trackers.json') as string)).sort())
  })

  it('Array store (goals, templates, locations…)', async () => {
    mem.files.set('goals.json', JSON.stringify([{ id: 'g1' }]))
    const store = createArrayStore('goals.json', { label: 'goals', key: 'id' })
    await store.init()
    const release = failing('from-sync')
    const remote = store.applyRemote((cur) => [...cur, { id: 'g2', note: 'from-sync' }])
    await new Promise((r) => setTimeout(r, 5))
    await store.upsert({ id: 'g3' })
    release()
    await expect(remote).rejects.toThrow('write failed')
    const ids = store.rawState().map((g: any) => g.id)
    expect(ids).toContain('g3')
    expect(ids).toEqual(JSON.parse(mem.files.get('goals.json') as string).map((g: any) => g.id))
  })

  it('(guard) with nothing else happening, memory goes back to what is stored', async () => {
    mem.files.set('goals.json', JSON.stringify([{ id: 'g1' }]))
    const store = createArrayStore('goals.json', { label: 'goals', key: 'id' })
    await store.init()
    const release = failing('from-sync')
    const remote = store.applyRemote((cur) => [...cur, { id: 'g2', note: 'from-sync' }])
    release()
    await expect(remote).rejects.toThrow('write failed')
    expect(store.rawState()).toEqual([{ id: 'g1' }])
  })
})
