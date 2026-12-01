import { SYNC_FORMAT } from './sync-device'
import { describe, expect, it } from 'vitest'
import { HybridClock, compareClocks, parseClock } from './sync-clock'
import { itemHash, stableStringify } from './sync-hash'
import { ORDER, REST, applyToFile, splitFile } from './sync-items'
import { syncKind } from './sync-paths'
import { MemoryRelay } from './memory-relay'
import { MemoryDevice } from './testing/memory-device'

const B1 = '2026-11-3'
const B2 = '2026-12-0'
const log = (id: string, note: string, end = 1764500000000) => ({ _id: id, note, end, start: end - 1000 })
const ids = (d: MemoryDevice, book: string) => d.book(book).map((l) => l._id).sort()

const pair = async () => {
  const relay = new MemoryRelay()
  const a = await MemoryDevice.start('phone', relay)
  const b = await MemoryDevice.start('tablet', relay)
  await a.sync.create()
  await b.sync.join()
  return { relay, a, b }
}

describe('sync building blocks', () => {
  it('hashes equal values equally, whatever the key order', () => {
    expect(stableStringify({ b: 1, a: [1, { y: 2, x: 1 }] })).toBe(stableStringify({ a: [1, { x: 1, y: 2 }], b: 1 }))
    expect(itemHash({ a: 1, b: undefined })).toBe(itemHash({ a: 1 }))
    expect(itemHash({ a: 1 })).not.toBe(itemHash({ a: 2 }))
  })

  it('knows which files sync and how', () => {
    expect(syncKind('data/books/2026-11-3')).toEqual({ type: 'book' })
    expect(syncKind('data/books/2026-11-3_last')).toBeNull()
    expect(syncKind('trackable-usage.json')).toBeNull()
    expect(syncKind('sync/state')).toBeNull()
    expect(syncKind('trackers.json')).toEqual({ type: 'kv' })
    expect(syncKind('pointers.json')).toEqual({ type: 'array', key: 'tag' })
    expect(syncKind('plan.json')?.type).toBe('nested')
  })

  it('splits and rebuilds every kind of file', () => {
    const book = [log('a', 'one'), log('b', 'two')]
    const bi = splitFile({ type: 'book' }, book)
    expect([...bi.keys()]).toEqual(['a', 'b'])
    expect(applyToFile({ type: 'book' }, [], bi, new Set())).toEqual(book)

    const boards = [{ id: 'main', label: 'Main' }, { id: 'gym', label: 'Gym' }]
    const ai = splitFile({ type: 'array', key: 'id' }, boards)
    expect(ai.get(ORDER)).toEqual(['main', 'gym'])
    // order applies even when items arrive in another order
    const rebuilt = applyToFile({ type: 'array', key: 'id' }, [boards[1]], new Map([[ORDER, ['main', 'gym']], ['main', boards[0]]]), new Set())
    expect(rebuilt).toEqual(boards)

    const plan = { schema: 2, activities: { x: { id: 'x' } }, tasks: { t: { id: 't', text: 'call' } } }
    const ni = splitFile({ type: 'nested', maps: ['activities', 'tasks'] }, plan)
    expect([...ni.keys()].sort()).toEqual([REST, 'activities.x', 'tasks.t'].sort())
    expect(applyToFile({ type: 'nested', maps: ['activities', 'tasks'] }, {}, ni, new Set())).toEqual(plan)

    const kv = { water: { tag: 'water' }, mood: { tag: 'mood' } }
    const ki = splitFile({ type: 'kv' }, kv)
    expect(applyToFile({ type: 'kv' }, kv, new Map(), new Set(['mood']))).toEqual({ water: { tag: 'water' } })
    expect(ki.size).toBe(2)
  })

  it('never takes a wrong-shaped file for an empty one', () => {
    expect(() => splitFile({ type: 'book' }, { not: 'a list' })).toThrow()
    expect(() => splitFile({ type: 'kv' }, [1, 2])).toThrow()
  })

  it('keeps duplicate keys as they are, and items without a key', () => {
    const book = [log('a', 'first'), log('a', 'duplicate'), { note: 'no id', end: 1 }]
    const items = splitFile({ type: 'book' }, book)
    expect(items.get('a').note).toBe('first')
    const next = applyToFile({ type: 'book' }, book, new Map([['a', log('a', 'edited')]]), new Set())
    expect(next.map((l: any) => l.note)).toEqual(['edited', 'duplicate', 'no id'])
  })

  it('orders clocks in time, also when another device is ahead', () => {
    const a = new HybridClock('aaaaaaaa')
    const t1 = a.tick(1000)
    const t2 = a.tick(1000)
    expect(compareClocks(t2, t1)).toBe(1)
    const b = new HybridClock('bbbbbbbb')
    const ahead = b.tick(1000 + 3_600_000) // an hour ahead
    a.observe(ahead, 2000)
    expect(compareClocks(a.tick(2000), ahead)).toBe(1)
    expect(parseClock(ahead).device).toBe('bbbbbbbb')
  })
})

describe('two devices', () => {
  it('a tap on the tablet is on the phone the next time the phone syncs (never both at once)', async () => {
    const { a, b } = await pair()
    b.addLog(B1, log('t1', '#coffee'))
    await b.syncNow() // the tablet sends; the phone is "off"
    expect(a.book(B1)).toEqual([])
    await a.syncNow() // the phone opens later
    expect(a.book(B1)).toEqual([log('t1', '#coffee')])
  })

  it('applying sends nothing back (no echo)', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'hello'))
    await a.syncNow()
    await b.syncNow()
    expect(await b.sync.outboxSize()).toBe(0)
    expect(b.book(B1)).toEqual([log('x', 'hello')])
  })

  it('edits of different entries in the same book, made offline, both survive', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'x'))
    a.addLog(B1, log('y', 'y'))
    await a.syncNow()
    await b.syncNow()
    a.online = false
    b.online = false
    a.editLog(B1, 'x', (l) => ({ ...l, note: 'x phone' }))
    b.editLog(B1, 'y', (l) => ({ ...l, note: 'y tablet' }))
    b.addLog(B1, log('z', 'new on tablet'))
    a.online = b.online = true
    for (const d of [a, b, a, b]) await d.syncNow()
    for (const d of [a, b]) {
      const notes = Object.fromEntries(d.book(B1).map((l) => [l._id, l.note]))
      expect(notes).toEqual({ x: 'x phone', y: 'y tablet', z: 'new on tablet' })
    }
  })

  it('the same entry edited on both: the newer wins, the other is kept', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'start'))
    await a.syncNow()
    await b.syncNow()
    a.online = b.online = false
    a.editLog(B1, 'x', (l) => ({ ...l, note: 'phone version' }))
    await a.sync.idle()
    await new Promise((r) => setTimeout(r, 5))
    b.editLog(B1, 'x', (l) => ({ ...l, note: 'tablet version' }))
    await b.sync.idle()
    a.online = b.online = true
    for (const d of [a, b, a, b]) await d.syncNow()
    expect(a.book(B1)[0].note).toBe('tablet version')
    expect(b.book(B1)[0].note).toBe('tablet version')
    const kept = await a.sync.readKept()
    expect(kept.map((k) => k.value.note)).toEqual(['phone version'])
  })

  it('a delete is not undone by a device that was offline', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'delete me'))
    a.addLog(B1, log('y', 'keep me'))
    await a.syncNow()
    await b.syncNow()
    b.online = false
    a.deleteLog(B1, 'x')
    await a.syncNow()
    b.editLog(B1, 'y', (l) => ({ ...l, note: 'kept and edited' })) // the tablet writes the same book offline
    b.online = true
    for (const d of [b, a, b, a]) await d.syncNow()
    expect(ids(a, B1)).toEqual(['y'])
    expect(ids(b, B1)).toEqual(['y'])
    expect(a.book(B1)[0].note).toBe('kept and edited')
  })

  it('delete vs a newer edit: the entry stays; delete newer: the edit is kept', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'one'))
    a.addLog(B1, log('y', 'two'))
    await a.syncNow()
    await b.syncNow()
    a.online = b.online = false
    a.deleteLog(B1, 'x') // older delete
    await a.sync.idle()
    await new Promise((r) => setTimeout(r, 5))
    b.editLog(B1, 'x', (l) => ({ ...l, note: 'one, edited later' }))
    b.deleteLog(B1, 'y') // newer delete ...
    await b.sync.idle()
    await new Promise((r) => setTimeout(r, 5))
    a.editLog(B1, 'y', (l) => ({ ...l, note: 'two, edited after the delete' })) // ... no: this edit is newer still
    await a.sync.idle()
    a.online = b.online = true
    for (const d of [a, b, a, b]) await d.syncNow()
    for (const d of [a, b]) {
      expect(Object.fromEntries(d.book(B1).map((l) => [l._id, l.note]))).toEqual({
        x: 'one, edited later',
        y: 'two, edited after the delete',
      })
    }
  })

  it('an entry moved to another day is only in the new book on the other device', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'moving'))
    await a.syncNow()
    await b.syncNow()
    a.moveLog(B1, B2, 'x', (l) => ({ ...l, end: 1764600000000 }))
    await a.syncNow()
    await b.syncNow()
    expect(ids(b, B1)).toEqual([])
    expect(ids(b, B2)).toEqual(['x'])
  })

  // Tabs are boards.json (round 18: round 15 listed uniboards.json, which nothing writes)
  it('trackers and tabs merge per item', async () => {
    const { a, b } = await pair()
    a.write('trackers.json', { water: { tag: 'water', uom: 'ml' }, mood: { tag: 'mood' } })
    a.write('boards.json', [{ id: 'main', elements: ['water'] }])
    await a.syncNow()
    await b.syncNow()
    a.online = b.online = false
    a.write('trackers.json', { ...a.read('trackers.json'), water: { tag: 'water', uom: 'l' } })
    b.write('trackers.json', { ...b.read('trackers.json'), coffee: { tag: 'coffee' } })
    b.write('boards.json', [...b.read('boards.json'), { id: 'gym', elements: [] }])
    a.online = b.online = true
    for (const d of [a, b, a, b]) await d.syncNow()
    for (const d of [a, b]) {
      expect(d.read('trackers.json')).toEqual({ water: { tag: 'water', uom: 'l' }, mood: { tag: 'mood' }, coffee: { tag: 'coffee' } })
      expect(d.read('boards.json').map((x: any) => x.id)).toEqual(['main', 'gym'])
    }
  })

  it('holds a batch that deletes many entries, until the owner applies it', async () => {
    const { a, b } = await pair()
    for (let i = 0; i < 30; i++) a.addLog(B1, log(`l${i}`, `n${i}`))
    await a.syncNow()
    await b.syncNow()
    a.write(`data/books/${B1}`, a.book(B1).slice(0, 5)) // 25 deleted at once
    await a.syncNow()
    expect(await b.syncNow()).toBe('held')
    expect(b.book(B1).length).toBe(30)
    expect((await b.sync.status()).held?.deletes).toEqual({ logs: 25 })
    b.addLog(B1, log('new', 'logged while held')) // the tablet keeps working and sending
    await b.sync.idle()
    await b.sync.push()
    await a.syncNow()
    expect(ids(a, B1)).toContain('new')
    expect(await b.sync.applyHeld()).toBe('done')
    expect(b.book(B1).length).toBe(6)
  })

  it('asking again while a batch is held answers "held" each time, and sync carries on after Apply', async () => {
    const { a, b } = await pair()
    for (let i = 0; i < 30; i++) a.addLog(B1, log(`l${i}`, `n${i}`))
    await a.syncNow()
    await b.syncNow()
    a.write(`data/books/${B1}`, [])
    await a.syncNow()
    expect(await b.syncNow()).toBe('held')
    expect(await b.syncNow()).toBe('held') // returns at once, before any await
    expect(await b.sync.applyHeld()).toBe('done')
    a.addLog(B1, log('after', 'after the held batch'))
    await a.syncNow()
    expect(await b.syncNow()).toBe('done')
    expect(ids(b, B1)).toEqual(['after'])
  })

  it('"Keep them" refuses a held mass delete: the entries come back on the device that deleted them', async () => {
    const { a, b } = await pair()
    for (let i = 0; i < 30; i++) a.addLog(B1, log(`l${i}`, `n${i}`))
    a.addLog(B2, log('mv', 'moved with the deletes'))
    await a.syncNow()
    await b.syncNow()
    const kept5 = a.book(B1).slice(0, 5)
    a.write(`data/books/${B1}`, [...kept5, log('fresh', 'added with the deletes')]) // 25 deleted, 1 added
    a.moveLog(B2, B1, 'mv') // a move travels in the same batch: not a delete
    a.editLog(B1, 'l0', (l: any) => ({ ...l, note: 'edited with the deletes' }))
    await a.syncNow()
    expect(await b.syncNow()).toBe('held')
    expect(await b.sync.keepHeld()).toBe('done')
    // Here: nothing deleted; the rest of the batch applied
    expect(b.book(B1).length).toBe(32)
    expect(b.book(B1).find((l: any) => l._id === 'l0').note).toBe('edited with the deletes')
    expect(ids(b, B1)).toContain('fresh')
    expect(ids(b, B1)).toContain('mv')
    expect(ids(b, B2)).toEqual([])
    await b.syncNow()
    await a.syncNow()
    // There: the 25 are back; the move and the edit stay
    expect(ids(a, B1)).toEqual(ids(b, B1))
    expect(ids(a, B2)).toEqual([])
    expect(a.book(B1).find((l: any) => l._id === 'l0').note).toBe('edited with the deletes')
    expect(await b.syncNow()).toBe('done')
  })

  it('device names and last seen travel inside the batches; an announce is an empty batch', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay, { deviceName: 'My phone' })
    const b = await MemoryDevice.start('tablet', relay, { deviceName: 'My tablet' })
    await a.sync.create()
    await a.sync.announce()
    await a.syncNow()
    await b.sync.join()
    await b.sync.announce()
    await b.syncNow()
    await a.syncNow()
    expect(b.sync.state.devices?.[a.sync.state.deviceId]?.name).toBe('My phone')
    expect(a.sync.state.devices?.[b.sync.state.deviceId]?.name).toBe('My tablet')
    expect(a.sync.state.devices?.[a.sync.state.deviceId]).toBeUndefined()
    expect(relay.batches.every((x: any) => Array.isArray(x.data.changes))).toBe(true)
  })

  it('outbox entries stay under the byte budget: one batch can never exceed what a relay takes', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay, { maxEntryBytes: 20000 })
    await a.sync.create()
    const big = 'x'.repeat(3000)
    a.write(`data/books/${B1}`, Array.from({ length: 40 }, (_, i) => log(`b${i}`, `${i} ${big}`)))
    a.write(`data/books/${B2}`, [log('huge', 'y'.repeat(50000))]) // one change larger than the budget: alone
    await a.sync.idle()
    await a.syncNow()
    const sizes = relay.batches.map((x: any) => JSON.stringify(x.data.changes).length)
    expect(relay.batches.length).toBeGreaterThanOrEqual(8)
    for (const s of sizes) expect(s < 20000 + 4000 || s > 50000).toBe(true)
    expect(relay.batches.flatMap((x: any) => x.data.changes).length).toBe(41)
    const b = await MemoryDevice.start('tablet', relay)
    await b.sync.join()
    expect(b.book(B1).length).toBe(40)
    expect(ids(b, B2)).toEqual(['huge'])
  })

  it('R1: a local edit saved while an incoming change is being applied wins, and is never silently lost', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'first'))
    await a.syncNow()
    await b.syncNow()
    b.editLog(B1, 'x', (l: any) => ({ ...l, note: 'tablet edit' }))
    await b.syncNow()
    // The phone saves its own edit of the same entry at the moment the tablet's edit is applied
    a.duringApply = () => a.editLog(B1, 'x', (l: any) => ({ ...l, note: 'phone edit, saved during the apply' }))
    await a.syncNow()
    await a.sync.idle()
    await a.syncNow()
    await b.syncNow()
    expect(a.book(B1)[0].note).toBe('phone edit, saved during the apply')
    expect(b.book(B1)[0].note).toBe('phone edit, saved during the apply')
  })

  it('R2: a crash right after an applied write never sends that value again as a new local edit', async () => {
    const { relay, a, b } = await pair()
    const c = await MemoryDevice.start('desktop', relay)
    await c.sync.join()
    a.addLog(B1, log('x', 'v1'))
    await a.syncNow()
    await b.syncNow()
    await c.syncNow()
    b.editLog(B1, 'x', (l: any) => ({ ...l, note: 'v2 from the tablet' }))
    await b.syncNow()
    a.crashAfterApply = true
    await a.syncNow() // applies v2, then dies before its bookkeeping (not started again yet)
    // Meanwhile the desktop edits it again: the newest version
    await c.syncNow()
    c.editLog(B1, 'x', (l: any) => ({ ...l, note: 'v3 from the desktop, the newest' }))
    await c.syncNow()
    await new Promise((r) => setTimeout(r, 5))
    await a.restart() // the phone starts again, later than the desktop's edit
    for (const d of [a, b, c, a, b, c]) await d.syncNow()
    for (const d of [a, b, c]) expect(d.book(B1)[0].note).toBe('v3 from the desktop, the newest')
  })

  it('R3: a crash right after an applied write still keeps the version it replaced', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'shared'))
    await a.syncNow()
    await b.syncNow()
    a.online = false
    a.editLog(B1, 'x', (l: any) => ({ ...l, note: 'phone edit, not sent yet' }))
    await a.sync.idle()
    await new Promise((r) => setTimeout(r, 5))
    b.editLog(B1, 'x', (l: any) => ({ ...l, note: 'tablet edit, newer' }))
    await b.syncNow()
    // The phone pulls (it can receive, not send), applies the newer edit, and dies before its bookkeeping
    a.online = true
    a.crashAfterApply = true
    await a.sync.pullAll().catch(() => undefined)
    await a.restart()
    const kept = await a.sync.readKept()
    expect(kept.map((k) => k.value.note)).toContain('phone edit, not sent yet')
  })

  it('R4: a write still in flight when a check finishes is found again after a crash', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'first write'))
    // A second write of the same book starts before the first one's check has run…
    const next = [...a.book(B1), log('y', 'second write, in flight')]
    a.sync.willWrite(`data/books/${B1}`)
    await a.sync.idle() // …the check of the first write runs and finishes
    a.files.set(`data/books/${B1}`, JSON.stringify(next)) // the second write lands, then the app dies
    await a.restart()
    await a.syncNow()
    await b.syncNow()
    expect(ids(b, B1)).toEqual(['x', 'y'])
  })

  it('R5: a delete removes every copy of a duplicated id, so it never comes back', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'one'))
    await a.syncNow()
    await b.syncNow()
    b.write(`data/books/${B1}`, [...b.book(B1), log('x', 'one')]) // the tablet happens to hold it twice
    await b.syncNow()
    a.deleteLog(B1, 'x')
    for (const d of [a, b, a, b]) await d.syncNow()
    expect(b.book(B1)).toEqual([])
    expect(a.book(B1)).toEqual([])
  })

  it('moving many entries to another day is not held', async () => {
    const { a, b } = await pair()
    for (let i = 0; i < 30; i++) a.addLog(B1, log(`l${i}`, `n${i}`))
    await a.syncNow()
    await b.syncNow()
    a.write(`data/books/${B2}`, a.book(B1))
    a.write(`data/books/${B1}`, [])
    await a.syncNow()
    expect(await b.syncNow()).toBe('done')
    expect(ids(b, B2).length).toBe(30)
    expect(b.book(B1)).toEqual([])
  })

  it('a reply lost on the way: sending again makes no duplicate', async () => {
    const { relay, a, b } = await pair()
    await a.syncNow() // the new group's level marker (round 18) goes first
    const before = relay.batches.filter((x) => x.data.dev === a.sync.state.deviceId).length
    a.addLog(B1, log('x', 'once'))
    await a.sync.idle()
    ;(relay as MemoryRelay).loseReplies = 1
    expect(await a.syncNow()).toMatch(/^error/)
    expect(await a.sync.outboxSize()).toBe(1)
    await a.syncNow()
    expect(relay.batches.filter((x) => x.data.dev === a.sync.state.deviceId).length - before).toBe(1)
    await b.syncNow()
    expect(b.book(B1)).toEqual([log('x', 'once')])
  })

  it('a crash right after a save: the change is found at the next start', async () => {
    const { a, b } = await pair()
    await a.crashAfterWrite(`data/books/${B1}`, [log('x', 'saved just before the crash')])
    await a.syncNow()
    await b.syncNow()
    expect(ids(b, B1)).toEqual(['x'])
  })

  it('a crash while sync writes its bookkeeping loses nothing', async () => {
    const { a, b } = await pair()
    a.failMetaPut = 'sync/idx/'
    a.addLog(B1, log('x', 'one'))
    await a.sync.idle()
    expect(a.dirtySet.has(`data/books/${B1}`)).toBe(true)
    await a.restart()
    a.addLog(B1, log('y', 'two'))
    await a.syncNow()
    await b.syncNow()
    expect(ids(b, B1)).toEqual(['x', 'y'])
    expect(b.book(B1).length).toBe(2)
  })

  it('an index that failed to save is saved at the next check, so a restart cannot bring an old version back', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'old'))
    await a.syncNow()
    await b.syncNow()
    a.online = b.online = false
    b.editLog(B1, 'x', (l) => ({ ...l, note: 'older edit on the tablet' }))
    await b.sync.idle()
    await new Promise((r) => setTimeout(r, 5))
    a.failMetaPut = 'sync/idx/'
    a.deleteLog(B1, 'x') // newer delete; its index save fails
    await a.sync.idle()
    a.write(`data/books/${B1}`, a.book(B1)) // the book written again unchanged: nothing new, but the index must be saved now
    await a.sync.idle()
    await a.restart()
    a.online = b.online = true
    for (const d of [a, b, a, b]) await d.syncNow()
    expect(ids(a, B1)).toEqual([])
    expect(ids(b, B1)).toEqual([])
  })

  it('joining with data of its own: both are kept; where both have an item, the group wins and the other is kept', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    a.write('trackers.json', { water: { tag: 'water', uom: 'ml' } })
    a.addLog(B1, log('p1', 'phone entry'))
    await a.sync.create()
    await a.syncNow()
    const b = await MemoryDevice.start('tablet', relay)
    b.write('trackers.json', { water: { tag: 'water', uom: 'fl oz' }, steps: { tag: 'steps' } })
    b.addLog(B1, log('t1', 'tablet entry'))
    expect(await b.sync.join()).toBe('joined')
    await b.syncNow()
    await a.syncNow()
    for (const d of [a, b]) {
      expect(ids(d, B1)).toEqual(['p1', 't1'])
      expect(d.read('trackers.json')).toEqual({ water: { tag: 'water', uom: 'ml' }, steps: { tag: 'steps' } })
    }
    expect((await b.sync.readKept()).map((k) => k.value)).toEqual([{ tag: 'water', uom: 'fl oz' }])
  })

  it('a batch in a newer format stops applying (nothing after it is applied)', async () => {
    const { relay, a, b } = await pair()
    relay.batches.push({ seq: relay.batches.length + 1, id: 'future:1', data: { v: SYNC_FORMAT + 1, dev: 'future', changes: [] }, at: 0 })
    a.addLog(B1, log('x', 'after the new format'))
    await a.syncNow()
    expect(await b.syncNow()).toBe('blocked')
    expect(b.book(B1)).toEqual([])
  })

  // Round 21: a device on Preview 19 stopped at the first batch from Preview 20 and kept that
  // stop in its state, so after updating it still said "update Nomie" and never looked again
  const stoppedByAnOlderApp = async (b: MemoryDevice, seq: number, version: number) => {
    await b.sync.idle()
    const state = JSON.parse(b.metaStore.get('sync/state')!)
    b.metaStore.set('sync/state', JSON.stringify({ ...state, lastSeq: seq - 1, blockedAt: { seq, version } }))
    await b.open() // the updated app starts
  }

  it('after updating, a device that stopped at a newer batch applies it and carries on (round 21)', async () => {
    const { relay, a, b } = await pair()
    await b.syncNow()
    a.addLog(B1, log('x', 'sent by the newer app'))
    await a.syncNow()
    a.addLog(B1, log('y', 'sent after it'))
    await a.syncNow()
    await stoppedByAnOlderApp(b, relay.batches.length - 1, SYNC_FORMAT)
    expect(await b.syncNow()).toBe('done')
    expect(ids(b, B1)).toEqual(['x', 'y'])
    expect((await b.sync.status()).blockedAt).toBeNull()
    // and what it sends from now on reaches the other device as before
    b.addLog(B1, log('z', 'from the tablet'))
    await b.syncNow()
    await a.syncNow()
    expect(ids(a, B1)).toEqual(['x', 'y', 'z'])
  })

  it('after a restart, a batch that is still too new still stops sync', async () => {
    const { relay, a, b } = await pair()
    relay.batches.push({ seq: relay.batches.length + 1, id: 'future:1', data: { v: SYNC_FORMAT + 1, dev: 'future', changes: [] }, at: 0 })
    a.addLog(B1, log('x', 'after the new format'))
    await a.syncNow()
    expect(await b.syncNow()).toBe('blocked')
    await b.open()
    expect(await b.syncNow()).toBe('blocked')
    expect(b.book(B1)).toEqual([])
    expect((await b.sync.status()).blockedAt).toBeTruthy()
  })

  it('batches from Preview 19 and earlier (format 1) are still applied (round 20)', async () => {
    const { relay, b } = await pair()
    relay.batches.push({
      seq: relay.batches.length + 1,
      id: 'old:1',
      data: { v: 1, dev: 'old-phone', changes: [] },
      at: 0,
    })
    expect(await b.syncNow()).toBe('done')
  })

  it('a device whose clock is behind still wins with a later edit', async () => {
    const relay = new MemoryRelay()
    let tabletNow = Date.now() - 3_600_000 // the tablet's clock is an hour behind
    const a = await MemoryDevice.start('phone', relay)
    const b = await MemoryDevice.start('tablet', relay)
    b.io.now = () => tabletNow
    await a.sync.create()
    await b.sync.join()
    a.addLog(B1, log('x', 'phone first'))
    await a.syncNow()
    await b.syncNow()
    b.editLog(B1, 'x', (l) => ({ ...l, note: 'tablet later' }))
    tabletNow += 10
    await b.syncNow()
    await a.syncNow()
    expect(a.book(B1)[0].note).toBe('tablet later')
  })

  it('restoring a kept copy sends it to the other device', async () => {
    const { a, b } = await pair()
    a.addLog(B1, log('x', 'start'))
    await a.syncNow()
    await b.syncNow()
    a.online = b.online = false
    a.editLog(B1, 'x', (l) => ({ ...l, note: 'phone version' }))
    await a.sync.idle()
    await new Promise((r) => setTimeout(r, 5))
    b.editLog(B1, 'x', (l) => ({ ...l, note: 'tablet version' }))
    await b.sync.idle()
    a.online = b.online = true
    for (const d of [a, b, a, b]) await d.syncNow()
    await a.sync.restoreKept(0)
    for (const d of [a, b, a, b]) await d.syncNow()
    expect(b.book(B1)[0].note).toBe('phone version')
    expect(await a.sync.readKept()).toEqual([])
  })
})
