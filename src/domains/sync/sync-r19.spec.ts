/**
 * Round 19 (docs/specs/SYNC.md §25): a device whose clock is far ahead must not drag every
 * other device's clocks into the future, and an edit made after seeing its change still wins.
 */
import { describe, expect, it } from 'vitest'
import { MemoryRelay } from './memory-relay'
import { MemoryDevice } from './testing/memory-device'
import { parseClock } from './sync-clock'

const YEAR = 365 * 24 * 3600 * 1000

describe('round 19: a clock far in the future', () => {
  it("one device a year ahead: the others' clocks stay at today, and editing its item still wins", async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    const b = await MemoryDevice.start('tablet', relay)
    await a.sync.create()
    await b.sync.join()
    // The tablet's clock is set a year ahead (a wrong date setting)
    b.io.now = () => Date.now() + YEAR
    b.write('goals.json', [{ id: 'g', name: 'from the future' }])
    await b.syncNow()
    await a.syncNow()
    expect(a.read('goals.json')).toEqual([{ id: 'g', name: 'from the future' }])
    // The phone's own clock did not jump
    expect(parseClock(a.sync.clock.current()).wall).toBeLessThan(Date.now() + 24 * 3600 * 1000)
    // A new item on the phone gets today's time
    a.write('trackers.json', { tea: { tag: 'tea' } })
    await a.sync.idle()
    const idx = await a.io.meta.get('sync/idx/trackers.json')
    expect(parseClock(idx.tea[1]).wall).toBeLessThan(Date.now() + 24 * 3600 * 1000)
    // Editing the future item on the phone still wins, on both devices
    a.write('goals.json', [{ id: 'g', name: 'fixed on the phone' }])
    await a.syncNow()
    await b.syncNow()
    expect(b.read('goals.json')).toEqual([{ id: 'g', name: 'fixed on the phone' }])
    expect(a.read('goals.json')).toEqual([{ id: 'g', name: 'fixed on the phone' }])
  })

  it('(guard) a clock a few seconds ahead is followed as before: the next local change is later', async () => {
    const relay = new MemoryRelay()
    const a = await MemoryDevice.start('phone', relay)
    const b = await MemoryDevice.start('tablet', relay)
    await a.sync.create()
    await b.sync.join()
    b.io.now = () => Date.now() + 5000
    b.write('trackers.json', { tea: { tag: 'tea' } })
    await b.syncNow()
    await a.syncNow()
    const seen = (await a.io.meta.get('sync/idx/trackers.json')).tea[1]
    a.write('trackers.json', { tea: { tag: 'tea' }, coffee: { tag: 'coffee' } })
    await a.sync.idle()
    const mine = (await a.io.meta.get('sync/idx/trackers.json')).coffee[1]
    expect(mine > seen).toBe(true)
  })
})
