import { describe, expect, it } from 'vitest'
import dayjs from 'dayjs'
import { createMemoryFileStore, sha256Hex, writeVerified } from '../../modules/native/file-store'
import { createSnapshotService, KEEP_RECENT, parseSnapshotName, SNAPSHOT_DIR, snapshotName } from './snapshots'

const archiveWith = (logs: number, extra: any = {}) => ({
  format: 'nomie-storage-archive',
  schema: 1,
  version: 'test',
  created: '2026-11-25T10:00:00.000Z',
  counts: { files: 2, logs },
  files: {
    'trackers.json': { mood: { tag: 'mood' } },
    'data/books/2026-11-2': Array.from({ length: logs }, (_, i) => ({ _id: `l${i}`, note: `#mood(${i % 5})`, end: 1764064800000 + i })),
    ...extra,
  },
})

const setup = (initialLogs = 3) => {
  const mem = createMemoryFileStore()
  let logs = initialLogs
  let failures: Array<string> = []
  let clock = dayjs('2026-11-25T10:00:00.000Z')
  const service = createSnapshotService({
    store: mem.store,
    buildArchive: async () => ({ archive: archiveWith(logs), failures }),
    now: () => clock.toDate(),
  })
  return {
    mem,
    service,
    setLogs: (n: number) => (logs = n),
    setFailures: (f: Array<string>) => (failures = f),
    tick: (amount: number, unit: any) => (clock = clock.add(amount, unit)),
  }
}

describe('writeVerified', () => {
  it('writes in chunks, verifies, and leaves only the final file', async () => {
    const { store, files } = createMemoryFileStore()
    const text = 'x'.repeat(1_300_000) + 'end'
    const { sha256, bytes } = await writeVerified(store, 'dir/a.json', text)
    expect(files.get('dir/a.json')).toBe(text)
    expect(files.has('dir/a.json.partial')).toBe(false)
    expect(sha256).toBe(await sha256Hex(text))
    expect(bytes).toBe(text.length)
  })

  it('does not create the final file when the write is interrupted', async () => {
    const { store, files, fail } = createMemoryFileStore()
    fail.add('append:dir/a.json.partial')
    await expect(writeVerified(store, 'dir/a.json', 'y'.repeat(1_000_000))).rejects.toThrow('append failed')
    expect(files.has('dir/a.json')).toBe(false)
  })

  it('does not keep a file that reads back differently', async () => {
    const { store, files } = createMemoryFileStore()
    const corrupting = { ...store, read: async (p: string) => (await store.read(p)).slice(1) }
    await expect(writeVerified(corrupting, 'dir/a.json', 'hello world')).rejects.toThrow('did not verify')
    expect(files.has('dir/a.json')).toBe(false)
    expect(files.has('dir/a.json.partial')).toBe(false)
  })
})

describe('snapshot names', () => {
  it('round-trip time, reason, counts and hash', () => {
    const sha = 'a'.repeat(64)
    const created = new Date('2026-11-25T14:03:07.123Z')
    const entry = parseSnapshotName(snapshotName(created, 'pre-restore', 12345, 20, sha))
    expect(entry).toMatchObject({ reason: 'pre-restore', logs: 12345, files: 20, sha256: sha })
    expect(entry!.created.toISOString()).toBe('2026-11-25T14:03:07.123Z')
  })
  it('ignore other files', () => {
    expect(parseSnapshotName('notes.txt')).toBeUndefined()
    expect(parseSnapshotName('snapshot-x.json.partial')).toBeUndefined()
  })
})

describe('snapshot service', () => {
  it('creates a verified snapshot in the normal backup format and reads it back', async () => {
    const { service, mem } = setup(3)
    const { entry } = await service.create('manual')
    expect(entry!.logs).toBe(3)
    expect(await service.verify(entry!)).toBe(true)
    const archive = await service.read(entry!)
    expect(archive.format).toBe('nomie-storage-archive')
    expect(archive.files['data/books/2026-11-2']).toHaveLength(3)
    expect(Array.from(mem.files.keys()).every((k) => !k.endsWith('.partial'))).toBe(true)
  })

  it('detects a damaged snapshot', async () => {
    const { service, mem } = setup(3)
    const { entry } = await service.create('manual')
    mem.files.set(entry!.path, mem.files.get(entry!.path)!.replace('mood', 'MOOD'))
    expect(await service.verify(entry!)).toBe(false)
    await expect(service.read(entry!)).rejects.toThrow('damaged')
  })

  it('removes unfinished files from an interrupted snapshot on the next run', async () => {
    const { service, mem } = setup(3)
    mem.files.set(`${SNAPSHOT_DIR}/snapshot-interrupted.json.partial`, '{"half')
    expect(await service.recover()).toBe(1)
    expect(mem.files.size).toBe(0)
  })

  it('keeps the earlier snapshots when a new one fails half way', async () => {
    const { service, mem, tick } = setup(3)
    const { entry: first } = await service.create('daily')
    tick(1, 'day')
    mem.fail.add('rename:*')
    await expect(service.create('daily')).rejects.toThrow('rename failed')
    mem.fail.clear()
    const entries = await service.list()
    expect(entries.map((e) => e.name)).toEqual([first!.name])
    await service.recover()
    expect(Array.from(mem.files.keys()).filter((k) => k.endsWith('.partial'))).toEqual([])
  })

  it('refuses to make a snapshot when a stored file could not be read', async () => {
    const { service, setFailures } = setup(3)
    setFailures(['data/books/2026-11-2'])
    await expect(service.create('daily')).rejects.toThrow('could not be read')
    expect(await service.list()).toEqual([])
  })

  it('never snapshots an empty Nomie over snapshots that have logs, unless asked', async () => {
    const { service, setLogs, tick } = setup(50)
    await service.create('daily')
    setLogs(0)
    tick(1, 'day')
    expect((await service.create('daily')).skipped).toBe('empty')
    expect((await service.list()).length).toBe(1)
    const { entry } = await service.create('pre-restore', { allowEmpty: true })
    expect(entry!.logs).toBe(0)
  })

  it('retention keeps the recent snapshots, one per week, and the last known-good', async () => {
    const { service, setLogs, tick } = setup(1000)
    const { entry: big } = await service.create('daily')
    // after the big one, many smaller daily snapshots (for example after a mass delete)
    setLogs(100)
    for (let i = 0; i < 70; i++) {
      tick(1, 'day')
      await service.create('daily')
    }
    const entries = await service.list()
    const names = entries.map((e) => e.name)
    expect(names).toContain(big!.name) // the known-good snapshot is never pruned
    expect(entries.length).toBeLessThanOrEqual(KEEP_RECENT + 8 + 1)
    expect(entries.length).toBeGreaterThanOrEqual(KEEP_RECENT)
    // the newest 7 days are all there
    const newest = entries.slice(0, KEEP_RECENT).map((e) => dayjs(e.created).format('YYYY-MM-DD'))
    expect(new Set(newest).size).toBe(KEEP_RECENT)
    expect(service.lastKnownGood(entries)!.name).toBe(big!.name)
  })
})
