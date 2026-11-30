/**
 * A simulated device for tests: files and sync bookkeeping in memory (stored as JSON text,
 * like IndexedDB), the dirty list like localStorage, and the same hooks the Storage facade
 * calls. It can "crash": the engine is thrown away and opened again on the same storage.
 */
import { SyncDevice, type RelayConnector, type SyncIO, type SyncOptions } from '../sync-device'

export class MemoryDevice {
  files = new Map<string, string>()
  metaStore = new Map<string, string>()
  dirtySet = new Set<string>()
  sync!: SyncDevice
  online = true
  /** Make the next meta.put whose key starts with this fail (a crash in the middle of bookkeeping) */
  failMetaPut: string | null = null
  applied: Array<any> = []
  /** Run once inside the next apply, before the store reads the file */
  duringApply: ((path: string) => void) | null = null
  /** The next apply stops right after its write (a crash before sync's bookkeeping) */
  crashAfterApply = false
  /** After a simulated crash nothing more reaches storage until restart() */
  dead = false

  constructor(public name: string, public relay: RelayConnector, public opts: SyncOptions & { deviceId?: string } = {}) {}

  static async start(name: string, relay: RelayConnector, opts: SyncOptions & { deviceId?: string } = {}) {
    const d = new MemoryDevice(name, relay, { deviceId: name.padEnd(8, 'x').slice(0, 8), ...opts })
    await d.open()
    return d
  }

  private offlineRelay(): RelayConnector {
    return {
      push: (b) => (this.online ? this.relay.push(b) : Promise.reject(new Error('offline'))),
      pull: (a, l) => (this.online ? this.relay.pull(a, l) : Promise.reject(new Error('offline'))),
    }
  }

  io: SyncIO = {
    read: async (p) => this.read(p),
    list: async () => [...this.files.keys()],
    apply: async (p, change) => {
      // A local write that lands while an incoming change is being applied (inside the store)
      if (this.duringApply) {
        const fn = this.duringApply
        this.duringApply = null
        fn(p)
      }
      const cur = this.read(p)
      const next = change(cur)
      if (next === cur) return
      if (this.crashAfterApply) {
        // The write lands (the facade marked it first), then the app dies: nothing after it runs
        this.crashAfterApply = false
        this.sync.willWrite(p)
        this.files.set(p, JSON.stringify(next))
        this.dead = true
        throw new Error('simulated crash right after an applied write')
      }
      this.write(p, next)
    },
    afterApply: async (s) => {
      this.applied.push(s)
    },
    meta: {
      get: async (k) => (this.metaStore.has(k) ? JSON.parse(this.metaStore.get(k)) : null),
      put: async (k, v) => {
        if (this.dead) throw new Error('the app is not running')
        if (this.failMetaPut && k.startsWith(this.failMetaPut)) {
          this.failMetaPut = null
          throw new Error(`simulated crash writing ${k}`)
        }
        this.metaStore.set(k, JSON.stringify(v))
      },
      delete: async (k) => {
        if (this.dead) throw new Error('the app is not running')
        this.metaStore.delete(k)
      },
      list: async (prefix) => [...this.metaStore.keys()].filter((k) => k.startsWith(prefix)),
    },
    dirty: {
      add: (p) => {
        this.dirtySet.add(p)
      },
      remove: (p) => {
        this.dirtySet.delete(p)
      },
      all: () => [...this.dirtySet],
    },
  }

  async open() {
    this.sync = await SyncDevice.open(this.io, this.offlineRelay(), this.opts)
  }

  read(path: string): any {
    const t = this.files.get(path)
    return t === undefined ? null : JSON.parse(t)
  }

  /** A write as the Storage facade does it: hooks before and after */
  write(path: string, value: any) {
    this.sync.willWrite(path)
    this.files.set(path, JSON.stringify(value))
    this.sync.didWrite(path)
  }

  remove(path: string) {
    this.sync.willWrite(path)
    this.files.delete(path)
    this.sync.didWrite(path)
  }

  /** The app dies right after writing `path`, before sync looked at it; then starts again */
  async crashAfterWrite(path: string, value: any) {
    this.sync.willWrite(path)
    this.files.set(path, JSON.stringify(value))
    await this.restart()
  }

  async restart() {
    await this.sync.idle().catch(() => undefined)
    this.dead = false
    await this.open()
    await this.sync.idle()
  }

  async syncNow() {
    try {
      return await this.sync.syncNow()
    } catch (e) {
      return `error: ${(e as Error).message}`
    }
  }

  // Helpers for books
  book(id: string): Array<any> {
    return this.read(`data/books/${id}`) || []
  }
  addLog(bookId: string, log: any) {
    this.write(`data/books/${bookId}`, [...this.book(bookId), log])
  }
  editLog(bookId: string, id: string, change: (l: any) => any) {
    this.write(
      `data/books/${bookId}`,
      this.book(bookId).map((l) => (l._id === id ? change({ ...l }) : l))
    )
  }
  deleteLog(bookId: string, id: string) {
    this.write(
      `data/books/${bookId}`,
      this.book(bookId).filter((l) => l._id !== id)
    )
  }
  /** As LedgerStore.updateLog does it: the new book first, then removed from the old one */
  moveLog(fromBook: string, toBook: string, id: string, change: (l: any) => any = (l) => l) {
    const log = this.book(fromBook).find((l) => l._id === id)
    if (!log) return
    this.addLog(toBook, change({ ...log }))
    this.deleteLog(fromBook, id)
  }
}
