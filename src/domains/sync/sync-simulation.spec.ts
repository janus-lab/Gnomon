/**
 * The main proof for round 15 (docs/specs/SYNC.md §18): three simulated devices do random
 * work (adds, edits, moves, deletes, trackers, tabs, Plan tasks), go offline, crash, and the
 * relay drops requests and replies. Afterwards, with everyone online:
 *
 * 1. Convergence: every device holds exactly the same data in every synced file.
 * 2. Newest wins: for every item, what the devices hold is the newest change any device sent
 *    (present with its value, or absent after a delete).
 * 3. Nothing silently lost: every version a device sent is the final one, or was seen and
 *    edited over by the device that replaced it, or is in some device's Kept copies.
 * 4. Untouched entries survive: an entry nobody touched after creating it is still there.
 */
import { describe, expect, it } from 'vitest'
import { compareClocks } from './sync-clock'
import { itemHash, stableStringify } from './sync-hash'
import { isStructuralKey, splitFile } from './sync-items'
import { isSyncedPath, syncKind } from './sync-paths'
import type { Change } from './sync-device'
import { MemoryRelay } from './memory-relay'
import { MemoryDevice } from './testing/memory-device'

const mulberry32 = (seed: number) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const BOOKS = ['2026-11-0', '2026-11-1', '2026-11-2', '2026-11-3']
const TRACKERS = ['water', 'mood', 'coffee', 'sleep', 'steps']
const BOARDS = ['main', 'gym', 'mind']

/** Normalised content of every synced file (books as sets of logs) */
const snapshotOf = (d: MemoryDevice) => {
  const out: { [p: string]: string } = {}
  for (const p of [...d.files.keys()].filter(isSyncedPath).sort()) {
    const items = splitFile(syncKind(p), d.read(p))
    if (!items.size) continue
    out[p] = stableStringify(Object.fromEntries([...items.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))))
  }
  return out
}

const runSimulation = async (seed: number, steps: number) => {
  const rand = mulberry32(seed)
  const pick = <T>(arr: Array<T>): T => arr[Math.floor(rand() * arr.length)]
  const relay = new MemoryRelay()
  const devices = [await MemoryDevice.start('phone', relay), await MemoryDevice.start('tablet', relay), await MemoryDevice.start('desktop', relay)]
  await devices[0].sync.create()
  await devices[0].syncNow()
  await devices[1].sync.join()
  await devices[2].sync.join()

  let n = 0
  const created = new Map<string, string>() // log id -> book it was created in
  const touched = new Set<string>()
  /** Devices whose index write was made to fail: their next change of an item can't name the version it replaced */
  const idxCrashed = new Set<string>()

  for (let step = 0; step < steps; step++) {
    const d = pick(devices)
    const r = rand()
    const book = pick(BOOKS)
    const logs = d.book(book)
    if (r < 0.25) {
      const id = `l${++n}`
      created.set(id, book)
      d.addLog(book, { _id: id, note: `note ${n} on ${d.name}`, end: 1764000000000 + n })
    } else if (r < 0.37 && logs.length) {
      const l = pick(logs)
      touched.add(l._id)
      d.editLog(book, l._id, (x) => ({ ...x, note: `${x.note} / edited ${step} on ${d.name}` }))
    } else if (r < 0.45 && logs.length) {
      const l = pick(logs)
      touched.add(l._id)
      d.deleteLog(book, l._id)
    } else if (r < 0.52 && logs.length) {
      const l = pick(logs)
      const to = pick(BOOKS.filter((b) => b !== book))
      touched.add(l._id)
      d.moveLog(book, to, l._id, (x) => ({ ...x, note: `${x.note} / moved on ${d.name}` }))
    } else if (r < 0.6) {
      const t = d.read('trackers.json') || {}
      const tag = pick(TRACKERS)
      if (t[tag] && rand() < 0.3) delete t[tag]
      else t[tag] = { tag, label: `${tag} ${step} ${d.name}` }
      d.write('trackers.json', t)
    } else if (r < 0.66) {
      let boards = d.read('uniboards.json') || []
      const id = pick(BOARDS)
      if (boards.find((b: any) => b.id === id) && rand() < 0.4) boards = boards.filter((b: any) => b.id !== id)
      else if (rand() < 0.5) boards = [...boards.filter((b: any) => b.id !== id), { id, label: `${id} ${step}` }]
      else boards = boards.slice().reverse()
      d.write('uniboards.json', boards)
    } else if (r < 0.7) {
      const plan = d.read('plan.json') || { schema: 2, activities: {}, tasks: {} }
      const id = `t${Math.floor(rand() * 4)}`
      plan.tasks = { ...(plan.tasks || {}), [id]: { id, text: `task ${step} ${d.name}`, updated: step } }
      if (rand() < 0.2) plan.schema = 2 + (step % 2)
      d.write('plan.json', plan)
    } else if (r < 0.82) {
      await d.syncNow()
    } else if (r < 0.87) {
      d.online = !d.online
    } else if (r < 0.9) {
      // a crash right after a write
      const id = `l${++n}`
      created.set(id, book)
      await d.crashAfterWrite(`data/books/${book}`, [...logs, { _id: id, note: `crash ${n}`, end: 1764000000000 + n }])
    } else if (r < 0.92) {
      d.failMetaPut = pick(['sync/idx/', 'sync/out/', 'sync/state'])
      if (d.failMetaPut === 'sync/idx/') idxCrashed.add(d.sync.state.deviceId)
    } else if (r < 0.94) {
      await d.restart()
    } else if (r < 0.96) {
      relay.failPushes = 1
    } else if (r < 0.97) {
      relay.loseReplies = 1
    } else if (r < 0.98) {
      relay.failPulls = 1
    } else if (r < 0.99) {
      // a local edit saved at the moment an incoming change is applied to the same file
      d.duringApply = (p) => {
        if (!p.startsWith('data/books/')) return
        const id = p.slice('data/books/'.length)
        const here = d.book(id)
        if (!here.length) return
        const l = here[Math.floor(rand() * here.length)]
        touched.add(l._id)
        d.editLog(id, l._id, (x) => ({ ...x, note: `${x.note} / edited during apply ${step} on ${d.name}` }))
      }
      await d.syncNow()
      d.duringApply = null
    } else {
      // a crash right after an applied write, before sync's bookkeeping
      d.crashAfterApply = true
      await d.syncNow()
      d.crashAfterApply = false
      await d.restart()
    }
    if (rand() < 0.5) await d.sync.idle().catch(() => undefined)
  }

  // Everyone online, held batches applied, sync until nothing moves
  for (const d of devices) {
    d.online = true
    d.failMetaPut = null
    await d.restart()
  }
  relay.failPushes = relay.loseReplies = relay.failPulls = 0
  for (let round = 0; round < 6; round++) {
    for (const d of devices) {
      let res = await d.syncNow()
      while (res === 'held') {
        res = await d.sync.applyHeld()
      }
    }
  }
  return { relay, devices, created, touched, idxCrashed }
}

describe('three devices, random work (simulation)', () => {
  // 40 seeds in the normal run; SYNC_SEEDS=300 SYNC_STEPS=600 for a longer search
  const count = Number(process.env.SYNC_SEEDS || 40)
  const steps = Number(process.env.SYNC_STEPS || 260)
  const seeds = process.env.SYNC_SEED ? [Number(process.env.SYNC_SEED)] : Array.from({ length: count }, (_, i) => i + 1)
  for (const seed of seeds) {
    it(`seed ${seed}: converges, newest wins, nothing lost`, async () => {
      const { relay, devices, created, touched, idxCrashed } = await runSimulation(seed, steps)

      // 0. Nothing left to send, nothing blocked
      for (const d of devices) {
        expect(await d.sync.outboxSize()).toBe(0)
        expect(d.sync.state.held || null).toBeNull()
        expect(d.dirtySet.size).toBe(0)
      }

      // 1. Convergence
      const first = snapshotOf(devices[0])
      if (process.env.SYNC_DEBUG) {
        for (const d of devices.slice(1)) {
          const s = snapshotOf(d)
          for (const p of Object.keys({ ...s, ...first })) {
            if (s[p] === first[p]) continue
            const x = splitFile(syncKind(p), devices[0].read(p))
            const y = splitFile(syncKind(p), d.read(p))
            for (const k of new Set([...x.keys(), ...y.keys()])) {
              if (stableStringify(x.get(k)) !== stableStringify(y.get(k))) {
                const all: Array<Change> = relay.batches.flatMap((b) => b.data.changes).filter((c) => c.p === p && c.k === k)
                console.log('DIFF', p, k, devices[0].name, JSON.stringify(x.get(k)?.note ?? x.get(k)), d.name, JSON.stringify(y.get(k)?.note ?? y.get(k)), JSON.stringify(all.map((c) => ({ c: c.c, b: c.b, d: c.d, v: c.v?.note }))))
                for (const dd of devices) console.log('  idx', dd.name, JSON.stringify(JSON.parse(dd.metaStore.get('sync/idx/' + p) || '{}')[k]), 'kept', (await dd.sync.readKept()).filter((q) => q.path === p && q.key === k).length)
              }
            }
          }
        }
      }
      for (const d of devices.slice(1)) expect(snapshotOf(d)).toEqual(first)

      // 2. Newest wins, against everything ever sent
      const all: Array<Change> = relay.batches.flatMap((b) => b.data.changes)
      const winner = new Map<string, Change>()
      for (const c of all) {
        const key = `${c.p}\u0000${c.k}`
        const w = winner.get(key)
        if (!w || compareClocks(c.c, w.c) > 0) winner.set(key, c)
      }
      const d0 = devices[0]
      for (const [key, c] of winner) {
        const [p, k] = key.split('\u0000')
        const items = splitFile(syncKind(p), d0.read(p))
        if (c.d) expect(items.has(k), `${p} ${k} should be deleted`).toBe(false)
        else expect(itemHash(items.get(k)), `${p} ${k} should be the newest version`).toBe(itemHash(c.v))
      }
      for (const p of [...d0.files.keys()].filter(isSyncedPath)) {
        for (const k of splitFile(syncKind(p), d0.read(p)).keys()) {
          expect(winner.has(`${p}\u0000${k}`), `${p} ${k} was never sent`).toBe(true)
        }
      }

      // 3. Nothing silently lost
      const keptHashes = new Set<string>()
      for (const d of devices) for (const k of await d.sync.readKept()) keptHashes.add(`${k.path}\u0000${k.key}\u0000${itemHash(k.value)}`)
      const seenClocks = new Set(all.map((c) => `${c.p}\u0000${c.k}\u0000${c.b}`))
      const accounted = new Set<string>()
      const versions = new Map<string, Array<Change>>()
      for (const c of all) {
        if (c.d || isStructuralKey(c.k)) continue
        const vk = `${c.p}\u0000${c.k}\u0000${itemHash(c.v)}`
        if (!versions.has(vk)) versions.set(vk, [])
        versions.get(vk).push(c)
      }
      let lost = 0
      for (const [vk, changes] of versions) {
        const [p, k] = vk.split('\u0000')
        const w = winner.get(`${p}\u0000${k}`)
        const device = (c: Change) => c.c.slice(15)
        // After a crash in the index write, the same device's next change of the item carries no base;
        // it is still that device's own later edit (it had this version), so the version was seen
        const sameDeviceAfterCrash = (c: Change) =>
          idxCrashed.has(device(c)) && all.some((x) => x.p === p && x.k === k && device(x) === device(c) && compareClocks(x.c, c.c) > 0)
        const ok =
          (w && !w.d && itemHash(w.v) === vk.split('\u0000')[2]) ||
          changes.some((c) => seenClocks.has(`${p}\u0000${k}\u0000${c.c}`)) ||
          keptHashes.has(vk) ||
          changes.some(sameDeviceAfterCrash)
        if (ok) accounted.add(vk)
        else {
          lost++
          if (process.env.SYNC_DEBUG) console.log('LOST', p, k, JSON.stringify(changes), 'winner', JSON.stringify(w), 'all on key', JSON.stringify(all.filter((c) => c.p === p && c.k === k).map((c) => ({ c: c.c, b: c.b, d: c.d, v: c.v?.note || c.v?.label || c.v?.text }))))
        }
      }
      expect(lost).toBe(0)

      // 4. Untouched entries survive where they were made
      for (const [id, book] of created) {
        if (touched.has(id)) continue
        for (const d of devices) expect(d.book(book).some((l) => l._id === id), `${id} missing on ${d.name}`).toBe(true)
      }
    }, 30000)
  }
})
