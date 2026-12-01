// @vitest-environment jsdom
/**
 * Ledger data-integrity regression tests.
 *
 * Each block reproduces one of the data-loss bugs found in the Nov 2026 audit
 * (docs/audit/2026-11-25/STORAGE_AUDIT.md, section 6, probes P1-P5) and
 * asserts the fixed behaviour. The Storage facade is replaced by an in-memory
 * engine that can delay or fail writes; everything else is the real LedgerStore,
 * LedgerTools, LedgerImporter and NLog.
 *
 * Do not weaken these tests. If one fails, a change has reintroduced data loss.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as any).window.matchMedia = () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  })
})

const mem = vi.hoisted(() => ({
  files: new Map<string, string>(),
  putDelay: 0,
  failPut: new Set<string>(),
  puts: [] as Array<string>,
}))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

vi.mock('../storage/storage', () => {
  const clone = (p: string) => (mem.files.has(p) ? JSON.parse(mem.files.get(p) as string) : null)
  const S: any = {
    storageType: () => 'local',
    engine: 'local',
    list: async () => Array.from(mem.files.keys()),
    get: async (p: string) => clone(p),
    getStrict: async (p: string) => clone(p),
    put: async (p: string, c: any) => {
      const serialized = JSON.stringify(c) // serialized when called, like the LocalForage engine
      if (mem.putDelay) await sleep(mem.putDelay)
      if (mem.failPut.has(p)) throw new Error(`write failed: ${p}`)
      mem.files.set(p, serialized)
      mem.puts.push(p)
    },
    delete: async (p: string) => mem.files.delete(p),
    convertPath: (p: string) => p,
    local: { get: () => null, put: () => null, remove: () => null },
  }
  return { default: S }
})
vi.mock('../../store/interact', () => ({
  Interact: {
    blocker: vi.fn(),
    stopBlocker: vi.fn(),
    alert: vi.fn(),
    error: vi.fn(),
    confirm: vi.fn(async () => true),
    confetti: vi.fn(),
  },
}))
vi.mock('../../components/toast/ToastStore', () => ({ showToast: vi.fn() }))
vi.mock('../usage/UsageStore', () => ({ UsageStore: { updateSync: vi.fn() }, updateLastUsed: vi.fn(async () => ({})) }))
vi.mock('../usage/today/TodayStore', () => ({ loadToday: vi.fn() }))
vi.mock('./ledger-add-location', () => ({
  logAppendLocationIfNeeded: async (l: any) => l,
  needsLocationAfterSave: () => false,
  markAwaitingLocation: () => {},
  whenLocated: () => new Promise(() => {}),
}))

import dayjs from 'dayjs'
import { flushPendingNoteChanges, LedgerStore, onLogNoteChange, saveLog } from './LedgerStore'
import NLog from '../nomie-log/nomie-log'
import { getBookIdFromDate } from './ledger-books-to-get'
import { saveThenClear } from '../capture-log/capture-save'

const bookPath = (d: any) => `data/books/${getBookIdFromDate(d)}`
const stored = (d: any): Array<any> => JSON.parse(mem.files.get(bookPath(d)) || 'null')
const seed = (d: any, rows: Array<any>) => mem.files.set(bookPath(d), JSON.stringify(rows))
const stateBook = (d: any): Array<any> => LedgerStore.getState().books[getBookIdFromDate(d)]

beforeEach(() => {
  mem.files.clear()
  mem.failPut.clear()
  mem.puts = []
  mem.putDelay = 0
  LedgerStore.reset()
  LedgerStore.update((s) => ({ ...s, books: {} }))
})

describe('1. concurrent saves never overwrite each other (P2)', () => {
  it('keeps every log when several saves into the same book overlap', async () => {
    const now = Date.now()
    seed(now, [{ _id: 'existing', note: 'existing', end: now - 1000 }])
    mem.putDelay = 15
    const notes = ['A', 'B', 'C', 'D', 'E']
    const results = await Promise.all(notes.map((note) => saveLog(new NLog({ note, end: now }))))
    expect(results.every((r) => r && r.log)).toBe(true)
    expect(stored(now).map((l) => l.note).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'existing'])
    expect(stateBook(now).map((l: any) => l.note).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'existing'])
  })

  it('keeps a save and an edit that overlap in the same book', async () => {
    const now = Date.now()
    seed(now, [{ _id: 'edit-me', note: 'before', end: now - 1000 }])
    mem.putDelay = 15
    const edited = new NLog({ _id: 'edit-me', note: 'after', end: now - 1000 })
    await Promise.all([saveLog(new NLog({ note: 'new one', end: now })), LedgerStore.updateLog(edited, new Date(now - 1000))])
    const notes = stored(now).map((l) => l.note).sort()
    expect(notes).toEqual(['after', 'new one'])
  })

  it('keeps a save that overlaps a delete in the same book', async () => {
    const now = Date.now()
    const doomed = new NLog({ _id: 'doomed', note: 'delete me', end: now - 1000 })
    seed(now, [doomed])
    mem.putDelay = 15
    await Promise.all([LedgerStore.deleteLogs([doomed]), saveLog(new NLog({ note: 'keep me', end: now }))])
    expect(stored(now).map((l) => l.note)).toEqual(['keep me'])
  })
})

describe('2. deletes only report success after the write (P1)', () => {
  it('resolves after the book without the log has been written', async () => {
    const now = Date.now()
    const log = new NLog({ _id: 'gone', note: 'to delete', end: now })
    seed(now, [log, { _id: 'stays', note: 'stays', end: now }])
    mem.putDelay = 30
    const results = await LedgerStore.deleteLogs([log])
    expect(results.length).toBe(1)
    expect(stored(now).map((l) => l._id)).toEqual(['stays'])
    expect(stateBook(now).map((l: any) => l._id)).toEqual(['stays'])
  })

  it('deletes logs spread over several books', async () => {
    const a = dayjs('2025-01-05T10:00:00').valueOf()
    const b = dayjs('2025-03-25T10:00:00').valueOf()
    const la = new NLog({ _id: 'a', note: 'a', end: a })
    const lb = new NLog({ _id: 'b', note: 'b', end: b })
    seed(a, [la])
    seed(b, [lb, { _id: 'b2', note: 'b2', end: b }])
    const results = await LedgerStore.deleteLogs([la, lb])
    expect(results.length).toBe(2)
    expect(stored(a)).toEqual([])
    expect(stored(b).map((l) => l._id)).toEqual(['b2'])
  })

  it('rejects, and leaves the log in place, when the write fails', async () => {
    const now = Date.now()
    const log = new NLog({ _id: 'stuck', note: 'cannot delete', end: now })
    seed(now, [log])
    mem.failPut.add(bookPath(now))
    await expect(LedgerStore.deleteLogs([log])).rejects.toThrow('write failed')
    expect(stored(now).map((l) => l._id)).toEqual(['stuck'])
  })
})

describe('3. backdated entries work when their period is not loaded (P3)', () => {
  it('saves into an empty, unloaded book while other books are loaded', async () => {
    const now = Date.now()
    seed(now, [{ _id: 'today', note: 'today', end: now }])
    await LedgerStore.query({ start: dayjs(now).startOf('day'), end: dayjs(now) })
    const past = dayjs(now).subtract(400, 'day').valueOf()
    const result = await saveLog(new NLog({ note: 'backdated', end: past }))
    expect(result && result.date).toBe(getBookIdFromDate(past))
    expect(stored(past).map((l) => l.note)).toEqual(['backdated'])
  })

  it('saves when no book has been loaded at all', async () => {
    const past = dayjs().add(3, 'month').valueOf()
    const result = await saveLog(new NLog({ note: 'first ever', end: past }))
    expect(result && result.log.note).toBe('first ever')
    expect(stored(past).map((l) => l.note)).toEqual(['first ever'])
  })

  it('adds to an existing, unloaded book without losing its logs', async () => {
    const past = dayjs().subtract(2, 'year').valueOf()
    seed(past, [{ _id: 'old', note: 'old', end: past }])
    await saveLog(new NLog({ note: 'added later', end: past + 1000 }))
    expect(stored(past).map((l) => l.note)).toEqual(['old', 'added later'])
  })

  it('refuses to overwrite a book whose stored content is not a list', async () => {
    const now = Date.now()
    mem.files.set(bookPath(now), JSON.stringify({ unexpected: true }))
    const result = await saveLog(new NLog({ note: 'x', end: now }))
    expect(result).toBeUndefined()
    expect(JSON.parse(mem.files.get(bookPath(now)) as string)).toEqual({ unexpected: true })
  })
})

describe('4. failed saves keep the unsaved text', () => {
  it('saveLog reports failure instead of a result, and does not throw', async () => {
    const now = Date.now()
    mem.failPut.add(bookPath(now))
    const result = await saveLog(new NLog({ note: 'important thought', end: now }))
    expect(result).toBeUndefined()
  })

  it('saveThenClear only clears the input after a successful save', async () => {
    const now = Date.now()
    const clear = vi.fn()
    mem.failPut.add(bookPath(now))
    expect(await saveThenClear(() => saveLog(new NLog({ note: 'kept', end: now })), clear)).toBe(false)
    expect(clear).not.toHaveBeenCalled()

    mem.failPut.clear()
    expect(await saveThenClear(() => saveLog(new NLog({ note: 'saved', end: now })), clear)).toBe(true)
    expect(clear).toHaveBeenCalledTimes(1)
  })

  it('saveThenClear keeps the input when the save throws', async () => {
    const clear = vi.fn()
    const ok = await saveThenClear(async () => {
      throw new Error('boom')
    }, clear)
    expect(ok).toBe(false)
    expect(clear).not.toHaveBeenCalled()
  })
})

describe('5. editing, deleting and importing keep logs with empty notes (P4)', () => {
  const emptyRow = (end: number) => ({ _id: 'empty', note: '', end })

  it('updateLog keeps an empty-note log in the same book', async () => {
    const now = Date.now()
    seed(now, [{ _id: 'keep', note: 'ok', end: now }, emptyRow(now)])
    const edit = new NLog({ _id: 'keep', note: 'ok edited', end: now })
    await LedgerStore.updateLog(edit, new Date(now))
    expect(stored(now).map((l) => l._id).sort()).toEqual(['empty', 'keep'])
  })

  it('deleteLogs keeps an empty-note log in the same book', async () => {
    const now = Date.now()
    const target = new NLog({ _id: 'target', note: 'bye', end: now })
    seed(now, [target, emptyRow(now)])
    await LedgerStore.deleteLogs([target])
    expect(stored(now).map((l) => l._id)).toEqual(['empty'])
  })

  it('import keeps an empty-note log already in the book', async () => {
    const now = Date.now()
    seed(now, [emptyRow(now)])
    await LedgerStore.import([new NLog({ note: 'imported', end: now })], () => {})
    expect(stored(now).map((l) => l._id)).toContain('empty')
    expect(stored(now).map((l) => l.note)).toContain('imported')
  })

  it('queries still hide logs that have neither a note nor a location', async () => {
    const now = Date.now()
    seed(now, [{ _id: 'shown', note: 'visible', end: now }, emptyRow(now)])
    const logs = await LedgerStore.query({ start: dayjs(now).startOf('day'), end: dayjs(now).endOf('day') })
    expect(logs.map((l) => l._id)).toEqual(['shown'])
  })
})

describe('6. unknown fields survive editing, moving and importing (P5)', () => {
  const rich = (end: number) => ({
    _id: 'rich',
    note: '#mood(3) @bob',
    end,
    start: end - 1000,
    offset: 0,
    lat: 0,
    lng: 0,
    customField: 42,
    plugin: { id: 'x', data: [1, 2] },
  })

  it('updateLog keeps unknown fields, offset 0 and coordinates of 0', async () => {
    const now = Date.now()
    seed(now, [rich(now)])
    const [loaded] = await LedgerStore.getBook(getBookIdFromDate(now))
    loaded.note = '#mood(4) @bob'
    await LedgerStore.updateLog(loaded, new Date(now))
    const [saved] = stored(now)
    expect(saved.note).toBe('#mood(4) @bob')
    expect(saved.customField).toBe(42)
    expect(saved.plugin).toEqual({ id: 'x', data: [1, 2] })
    expect(saved.offset).toBe(0)
    expect(saved.lat).toBe(0)
    expect(saved.lng).toBe(0)
  })

  it('keeps unknown fields of the other logs in a rewritten book', async () => {
    const now = Date.now()
    seed(now, [rich(now), { _id: 'other', note: 'other', end: now }])
    await LedgerStore.updateLog(new NLog({ _id: 'other', note: 'other edited', end: now }), new Date(now))
    const saved = stored(now).find((l) => l._id === 'rich')
    expect(saved.customField).toBe(42)
  })

  it('keeps unknown fields when a log moves to another book', async () => {
    const from = dayjs('2025-01-05T10:00:00').valueOf()
    const to = dayjs('2025-02-15T10:00:00').valueOf()
    seed(from, [rich(from)])
    const [loaded] = await LedgerStore.getBook(getBookIdFromDate(from))
    loaded.end = new Date(to)
    loaded.start = new Date(to - 1000)
    await LedgerStore.updateLog(loaded, new Date(from))
    expect(stored(from)).toEqual([])
    const [moved] = stored(to)
    expect(moved._id).toBe('rich')
    expect(moved.customField).toBe(42)
  })

  it('import keeps unknown fields of new and existing logs', async () => {
    const now = Date.now()
    seed(now, [rich(now)])
    await LedgerStore.import([new NLog({ _id: 'in', note: 'imported', end: now, fromImport: 'yes' })], () => {})
    const byId = Object.fromEntries(stored(now).map((l) => [l._id, l]))
    expect(byId.rich.customField).toBe(42)
    expect(byId.in.fromImport).toBe('yes')
  })

  it('does not store the tokens that getMeta() adds to a log', async () => {
    const now = Date.now()
    seed(now, [rich(now)])
    const [loaded] = await LedgerStore.getBook(getBookIdFromDate(now))
    loaded.getMeta()
    await LedgerStore.updateLog(loaded, new Date(now))
    const [saved] = stored(now)
    ;['trackers', 'people', 'context', 'pointers', 'duration', 'startDate', 'endDate', '_dirty'].forEach((k) =>
      expect(saved).not.toHaveProperty(k)
    )
  })
})

describe('updateLog moving between books', () => {
  it('writes the destination book before removing the log from the source', async () => {
    const from = dayjs('2025-01-05T10:00:00').valueOf()
    const to = dayjs('2025-02-15T10:00:00').valueOf()
    seed(from, [{ _id: 'm', note: 'move me', end: from }])
    mem.failPut.add(bookPath(from)) // the second write fails
    const log = new NLog({ _id: 'm', note: 'move me', end: to })
    await expect(LedgerStore.updateLog(log, new Date(from))).rejects.toThrow('write failed')
    // never lost: the log is in the destination, and still in the source
    expect(stored(to).map((l) => l._id)).toEqual(['m'])
    expect(stored(from).map((l) => l._id)).toEqual(['m'])
  })
})

describe('inline note edits (onLogNoteChange)', () => {
  it('saves quick edits of two different logs; neither cancels the other', async () => {
    const now = Date.now()
    seed(now, [
      { _id: 'one', note: 'one', end: now },
      { _id: 'two', note: 'two', end: now },
    ])
    const [one, two] = await LedgerStore.getBook(getBookIdFromDate(now))
    await Promise.all([onLogNoteChange('one edited', one), onLogNoteChange('two edited', two)])
    expect(stored(now).map((l) => l.note).sort()).toEqual(['one edited', 'two edited'])
  })

  it('flushPendingNoteChanges saves a pending edit right away', async () => {
    const now = Date.now()
    seed(now, [{ _id: 'one', note: 'one', end: now }])
    const [one] = await LedgerStore.getBook(getBookIdFromDate(now))
    const done = onLogNoteChange('saved before backgrounding', one)
    await flushPendingNoteChanges()
    expect(stored(now)[0].note).toBe('saved before backgrounding')
    await expect(done).resolves.toBeTruthy()
  })
})

describe('logs stored in a neighbouring book (another time zone; ready build review)', () => {
  // 10 Jan 00:30 here is in the book of days 10-19; the same log made in a zone a few hours
  // behind was stored in the book of days 0-9
  const end = dayjs('2026-01-10T00:30:00').valueOf()
  const neighbour = dayjs('2026-01-09T12:00:00').valueOf()

  it('delete finds the log in the book next to it, and removes only it', async () => {
    const log = new NLog({ _id: 'tz', note: 'made abroad', end })
    seed(neighbour, [{ _id: 'tz', note: 'made abroad', end }, { _id: 'other', note: 'other', end: neighbour }])
    await LedgerStore.deleteLogs([log])
    // Before: only its own book was looked at; the note stayed and "Note Deleted" was shown
    expect(stored(neighbour).map((l) => l._id)).toEqual(['other'])
  })

  it('a delete that finds nothing rejects and reports no deleted ids (Plan tasks stay done)', async () => {
    const ids: Array<string> = []
    const off = LedgerStore.hook('onLogIdsDeleted', (d: Array<string>) => ids.push(...d))
    await expect(LedgerStore.deleteLogs([new NLog({ _id: 'nowhere', note: 'x', end })])).rejects.toThrow('not found')
    off()
    expect(ids).toEqual([])
  })

  it('an edit removes the old copy from the neighbouring book (no second copy with the same id)', async () => {
    seed(neighbour, [{ _id: 'tz', note: 'before', end }])
    await LedgerStore.updateLog(new NLog({ _id: 'tz', note: 'after', end }), new Date(end))
    expect(stored(end).map((l) => [l._id, l.note])).toEqual([['tz', 'after']])
    expect(stored(neighbour)).toEqual([])
  })
})
