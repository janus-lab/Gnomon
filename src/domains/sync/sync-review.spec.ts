/**
 * Round 16: the independent review of the round-15 engine. Each test is a scenario the review
 * proved against that engine (where it lost, reverted or resurrected data, or stalled). The
 * crashes are timed by what is stored ("after the applied value is in the file"), so they hit the
 * same moment whatever order an engine saves its bookkeeping in.
 */
import { describe, expect, it } from 'vitest'
import { MemoryRelay } from './memory-relay'
import { MemoryDevice } from './testing/memory-device'

const B1 = '2026-11-3'
const log = (id: string, note: string, end = 1764500000000) => ({ _id: id, note, end, start: end - 1000 })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const until = async (f: () => boolean) => {
  for (let i = 0; i < 200 && !f(); i++) await sleep(2)
  if (!f()) throw new Error('until: timed out')
}
const pair = async () => {
  const relay = new MemoryRelay()
  const a = await MemoryDevice.start('phone', relay)
  const b = await MemoryDevice.start('tablet', relay)
  await a.sync.create()
  await b.sync.join()
  return { relay, a, b }
}
/**
 * meta.put never returns (the app is killed while waiting) for keys with this prefix, once
 * `when()` holds (default: always). Crashing "once the applied value is in the file" hits the
 * same moment whatever order the engine saves its bookkeeping in.
 */
const hangMeta = (d: MemoryDevice, prefix: string, when: () => boolean = () => true) => {
  const put = d.io.meta.put
  const ctl = { on: true }
  d.io.meta.put = (k: string, v: any) => (ctl.on && k.startsWith(prefix) && when() ? new Promise<void>(() => {}) : put(k, v))
  return ctl
}

describe('review of the round-15 engine', () => {
  it('a local edit made while a pull is applying is never dropped without a kept copy', async () => {
    const { a, b } = await pair()
    a.write('goals.json', [{ id: 'g', name: 'base' }])
    await a.syncNow()
    await b.syncNow()
    a.write('goals.json', [{ id: 'g', name: 'from phone' }])
    await a.syncNow()
    const orig = b.io.apply
    let done = false
    b.io.apply = async (p, change) => {
      if (!done && p === 'goals.json') {
        done = true
        b.write('goals.json', [{ id: 'g', name: 'tablet edit' }])
      }
      return orig(p, change)
    }
    await b.syncNow()
    await a.syncNow()
    const everywhere = [
      a.read('goals.json')[0].name,
      b.read('goals.json')[0].name,
      ...(await a.sync.readKept()).map((k) => k.value.name),
      ...(await b.sync.readKept()).map((k) => k.value.name),
    ]
    expect(everywhere).toContain('tablet edit')
  })

  it('a crash between an applied write and its index save never reverts a later edit', async () => {
    const { a, b } = await pair()
    a.write('goals.json', [{ id: 'g', v: 0 }])
    await a.syncNow()
    await b.syncNow()
    a.write('goals.json', [{ id: 'g', v: 1 }])
    await a.syncNow()
    const hang = hangMeta(b, 'sync/idx/')
    b.sync.syncNow().catch(() => undefined)
    await until(() => b.read('goals.json')[0].v === 1)
    await sleep(5)
    a.write('goals.json', [{ id: 'g', v: 2 }])
    await a.syncNow()
    await sleep(5)
    hang.on = false
    await b.open()
    await b.sync.idle()
    await b.syncNow()
    await a.syncNow()
    await b.syncNow()
    expect(a.read('goals.json')[0].v).toBe(2)
    expect(b.read('goals.json')[0].v).toBe(2)
  })

  it('a crash right after an applied write never loses the version it replaced', async () => {
    const { a, b } = await pair()
    a.write('goals.json', [{ id: 'g', v: 'base' }])
    await a.syncNow()
    await b.syncNow()
    b.write('goals.json', [{ id: 'g', v: 'tablet' }])
    await b.syncNow()
    await sleep(5)
    a.write('goals.json', [{ id: 'g', v: 'phone' }])
    await a.syncNow()
    const hang = hangMeta(b, 'sync/kept', () => b.read('goals.json')[0].v === 'phone')
    b.sync.syncNow().catch(() => undefined)
    await until(() => b.read('goals.json')[0].v === 'phone')
    await sleep(10)
    hang.on = false
    await b.open()
    await b.sync.idle()
    await b.syncNow()
    await a.syncNow()
    const kept = [...(await a.sync.readKept()), ...(await b.sync.readKept())].map((k) => k.value.v)
    expect(kept).toContain('tablet')
  })

  it('a write still in flight while the previous check runs is found after a crash', async () => {
    const { a, b } = await pair()
    const path = `data/books/${B1}`
    a.addLog(B1, log('x1', 'one'))
    a.sync.willWrite(path)
    await a.sync.idle()
    a.files.set(path, JSON.stringify([...a.book(B1), log('x2', 'two')]))
    await a.restart()
    await a.syncNow()
    await b.syncNow()
    expect(b.book(B1).map((l) => l._id).sort()).toEqual(['x1', 'x2'])
  })

  it('a deleted item never comes back when the other device had a duplicate key', async () => {
    const { a, b } = await pair()
    a.write('goals.json', [{ id: 'g', n: 1 }, { id: 'g', n: 2 }, { id: 'h' }])
    await a.syncNow()
    await b.syncNow()
    expect(b.read('goals.json')).toEqual([{ id: 'g', n: 1 }, { id: 'h' }])
    b.write('goals.json', b.read('goals.json').filter((x: any) => x.id !== 'g'))
    await b.syncNow()
    await a.syncNow()
    await b.syncNow()
    await a.syncNow()
    expect(b.read('goals.json').map((x: any) => x.id)).toEqual(['h'])
  })

  it('an engine left running next to a new one never sets the outbox number back (no batch id reused)', async () => {
    const { a, b } = await pair()
    b.write('goals.json', [{ id: 'g' }])
    await b.syncNow()
    const orig = a.io.apply
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let gated = false
    a.io.apply = async (p, change) => {
      if (!gated) {
        gated = true
        await gate
      }
      return orig(p, change)
    }
    const oldRun = a.sync.syncNow().catch(() => undefined)
    await until(() => gated)
    await a.open()
    a.addLog(B1, log('e1', 'first'))
    await a.syncNow()
    release()
    await oldRun
    await a.restart()
    a.addLog(B1, log('e2', 'second'))
    await a.syncNow()
    await b.syncNow()
    expect(b.book(B1).map((l) => l._id).sort()).toEqual(['e1', 'e2'])
  })

  it('a join whose history includes a mass delete finishes, and the joined device sends its changes', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    await a.sync.create()
    a.write(`data/books/${B1}`, Array.from({ length: 30 }, (_, i) => log(`m${i}`, `#x ${i}`)))
    await a.syncNow()
    a.write(`data/books/${B1}`, [])
    await a.syncNow()
    const b = await MemoryDevice.start('tablet', relay, { pullLimit: 1 })
    expect(await b.sync.join()).toBe('joined')
    expect(b.book(B1)).toEqual([])
    b.addLog('2026-12-0', log('t1', 'logged on the tablet after joining'))
    await b.syncNow()
    await a.syncNow()
    expect(a.book('2026-12-0').map((l) => l._id)).toEqual(['t1'])
  })

  it('after a crash before the clock is saved, a later local edit still wins (another device 2 minutes ahead)', async () => {
    const { a, b } = await pair()
    a.io.now = () => Date.now() + 120000
    a.write('goals.json', [{ id: 'g', v: 0 }])
    await a.syncNow()
    await b.syncNow()
    await sleep(5)
    a.write('goals.json', [{ id: 'g', v: 1 }])
    await a.syncNow()
    const hang = hangMeta(b, 'sync/state', () => b.read('goals.json')[0].v === 1) // dies after applying, before its clock is stored
    b.sync.syncNow().catch(() => undefined)
    await until(() => b.read('goals.json')[0].v === 1)
    await sleep(10)
    hang.on = false
    await b.open()
    await b.sync.idle()
    b.write('goals.json', [{ id: 'g', v: 2 }])
    await b.syncNow()
    await a.syncNow()
    await b.syncNow()
    expect([a.read('goals.json')[0].v, b.read('goals.json')[0].v]).toEqual([2, 2])
  })

  it('a batch with a file this app does not know stops sync ("update Nomie") instead of losing it', async () => {
    const { relay, a, b } = await pair()
    a.addLog(B1, log('x', 'before'))
    await a.syncNow()
    // A newer Nomie sends a file this version doesn't sync yet, along with an entry
    await relay.push([{ id: 'future:0000000001', data: { v: 1, dev: 'future', changes: [{ p: 'awards.json', k: 'a1', c: '0zzzzzzzz-0000-future', v: { id: 'a1' } }, { p: `data/books/${B1}`, k: 'y', c: '0zzzzzzzz-0001-future', v: log('y', 'with it') }] } }])
    expect(await b.syncNow()).toBe('blocked')
    expect(b.book(B1).map((l: any) => l._id)).toEqual(['x'])
    expect((await b.sync.status()).blockedAt).toBeTruthy()
  })
})
