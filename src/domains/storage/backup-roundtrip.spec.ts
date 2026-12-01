import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Backup round-trip tests for the Nomie 6 storage archive.
 * The storage engine and the UI helpers are replaced with in-memory fakes,
 * so these tests exercise the real export, detection, merge and restore code.
 */

const memory = vi.hoisted(() => ({ files: new Map<string, any>(), failing: new Set<string>(), failingPut: new Set<string>() }))

vi.mock('./storage', () => ({
  default: {
    list: async () => Array.from(memory.files.keys()),
    get: async (path: string) => (memory.files.has(path) ? structuredClone(memory.files.get(path)) : null),
    getStrict: async (path: string) => {
      if (memory.failing.has(path)) throw new Error(`read failed: ${path}`)
      return memory.files.has(path) ? structuredClone(memory.files.get(path)) : null
    },
    put: async (path: string, content: any) => {
      if (memory.failingPut.has(path)) throw new Error(`write failed: ${path}`)
      memory.files.set(path, structuredClone(content))
    },
    convertPath: (path: string) => path,
  },
}))
vi.mock('../../store/interact', () => ({
  Interact: { blocker: vi.fn(), stopBlocker: vi.fn(), alert: vi.fn(), confirm: vi.fn(async () => true) },
}))
vi.mock('../../modules/download/download', () => ({ default: { json: vi.fn() }, selectFile: vi.fn() }))
vi.mock('../import-export/ImporterStore', () => ({
  hideImportModal: vi.fn(),
  showCSVImportModal: vi.fn(),
  showImportModal: vi.fn(),
}))
vi.mock('../trackable/TrackableStore', () => ({ MasterTrackables: {}, saveTrackable: vi.fn() }))

import { buildStorageArchive, importStorage, importStorageArchive, isStorageArchive, writeStorageArchive } from './import-export'
import { normalizeExerciseFile, removeRoutine } from '../exercise/workout-model'
import { PREFERENCES_KEY } from '../backup/local-settings'
import Importer from '../../modules/import/import'
import { selectFile } from '../../modules/download/download'
import { showImportModal } from '../import-export/ImporterStore'

const reload = vi.fn()
vi.stubGlobal('window', { location: { reload } })

// A backup as made by "Generate backup" between 14 Sep 2026 and this fix (Export class format)
const septemberBackup = () => ({
  nomie: { number: 'dn6.8.0v20260928', created: '2026-10-01T10:00:00.000Z', startDate: '', endDate: '' },
  goals: [{ id: 'g1', tag: '#mood' }],
  pivots: [{ id: 'pv1' }],
  boards: [{ id: 'b1', label: 'Health', elements: ['#mood'] }],
  events: [
    { _id: 'l1', note: '#mood(7)', start: 1759312800000, end: 1759312800000 },
    { _id: 'l2', note: '#mood(5)', start: 1759399200000, end: 1759399200000 },
  ],
  trackers: { mood: { tag: 'mood', label: 'Mood' } },
  people: {},
  locations: [],
  dashboards: [{ id: 'd1', label: 'Main', widgets: [] }],
  context: [],
  pointers: [{ id: 'p1', tag: 'meds' }],
  plugins: [{ id: 'blockly' }],
})

const pickFile = (content: any, name = 'backup.json') =>
  vi.mocked(selectFile).mockResolvedValueOnce({ data: JSON.stringify(content), file: { name } as File })

class MemoryLocalStorage {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value))
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
  clear() {
    this.data.clear()
  }
}
const local = new MemoryLocalStorage()
vi.stubGlobal('localStorage', local)

// A device with data from both original and newer Daily Nomie features
const seedDevice = () => {
  memory.files.clear()
  memory.failing.clear()
  memory.failingPut.clear()
  memory.files.set('trackers.json', { mood: { tag: 'mood', label: 'Mood', type: 'range' } })
  memory.files.set('boards.json', [{ id: 'b1', label: 'Health', elements: ['#mood', '#sleep'] }])
  memory.files.set('goals.json', [{ id: 'g1', tag: '#mood', period: 'week' }])
  memory.files.set('pointers.json', [{ id: 'p1', tag: 'meds', reminder: '08:00' }])
  memory.files.set('templates.json', [{ id: 't1', name: 'My template' }])
  memory.files.set('awards.json', [{ id: 'a1', name: 'First week' }])
  memory.files.set('uom.json', { cups: { label: 'Cups' } })
  memory.files.set('plugins.json', [{ id: 'blockly', url: '/plugins/blockly' }])
  memory.files.set('data/books/2026-33', [
    { _id: 'l1', note: '#mood(7)', start: 1755684000000, end: 1755684000000 },
    { _id: 'l2', note: '#sleep(8)', start: 1755770400000, end: 1755770400000 },
  ])
  memory.files.set('data/books/2026-34', [{ _id: 'l3', note: '#mood(6)', start: 1756289200000, end: 1756289200000 }])

  local.clear()
  local.setItem(
    PREFERENCES_KEY,
    JSON.stringify({
      state: {
        theme: 'dark',
        useMetric: true,
        usePin: '1234',
        storageType: 'pouchdb',
        ai: { enabled: true, selectedService: 'claude', services: { claude: { apiKey: 'sk-ant-secret', encrypted: false } } },
      },
    })
  )
  local.setItem('timeline-settings', JSON.stringify({ compact: true }))
  local.setItem('nomie-server-token', 'server-secret')
}

const snapshot = () => structuredClone(Object.fromEntries(memory.files))

describe('storage archive detection', () => {
  it('recognises archives by shape, whatever the version string', () => {
    expect(isStorageArchive({ version: '6.7.4-dn', files: {} })).toBe(true)
    expect(isStorageArchive({ version: 'dn6.8.0v20260813', files: {} })).toBe(true)
    expect(isStorageArchive({ files: { 'trackers.json': {} } })).toBe(true)
  })

  it('rejects legacy backups, templates and junk', () => {
    expect(isStorageArchive({ nomie: { number: '5.0' }, events: [] })).toBe(false)
    expect(isStorageArchive({ type: 'template', trackables: [] })).toBe(false)
    expect(isStorageArchive({ files: [] })).toBe(false)
    expect(isStorageArchive(null)).toBe(false)
  })
})

describe('storage archive round trip', () => {
  beforeEach(seedDevice)

  it('backs up every stored file, including newer features, with counts', async () => {
    const { archive, failures } = await buildStorageArchive()
    expect(failures).toEqual([])
    expect(archive.format).toBe('nomie-storage-archive')
    expect(Object.keys(archive.files).sort()).toEqual(Array.from(memory.files.keys()).sort())
    expect(archive.counts).toEqual({ files: 10, logs: 3 })
  })

  it('never puts secrets or device-only settings in the backup', async () => {
    const { archive } = await buildStorageArchive()
    const text = JSON.stringify(archive)
    expect(text).not.toContain('sk-ant-secret')
    expect(text).not.toContain('server-secret')
    const prefs = JSON.parse(archive.local![PREFERENCES_KEY]).state
    expect(prefs.usePin).toBeUndefined()
    expect(prefs.storageType).toBeUndefined()
    expect(prefs.ai).toEqual({ enabled: true, selectedService: 'claude' })
    expect(prefs.theme).toBe('dark')
    expect(archive.local!['timeline-settings']).toBe(JSON.stringify({ compact: true }))
  })

  it('never puts sync bookkeeping (and its secret) in a backup, and never restores it', async () => {
    memory.files.set('sync/state', { deviceId: 'phone123', secret: 'sync-secret' })
    memory.files.set('sync/idx/trackers.json', { water: ['abc', '0mx-0000-phone123'] })
    const { archive } = await buildStorageArchive()
    expect(Object.keys(archive.files).filter((p) => p.startsWith('sync/'))).toEqual([])
    expect(JSON.stringify(archive)).not.toContain('sync-secret')
    memory.files.clear()
    archive.files['sync/state'] = { deviceId: 'other-device' }
    await writeStorageArchive(archive)
    expect(memory.files.has('sync/state')).toBe(false)
  })

  it('restores everything onto an empty device', async () => {
    const original = snapshot()
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive)) // as it would be read from disk

    memory.files.clear()
    local.clear()
    const { errors } = await writeStorageArchive(backupFile)

    expect(errors).toEqual([])
    expect(snapshot()).toEqual(original)
    expect(JSON.parse(local.getItem(PREFERENCES_KEY)!).state.theme).toBe('dark')
    expect(JSON.parse(local.getItem('timeline-settings')!)).toEqual({ compact: true })
  })

  it('keeps this device’s PIN, storage type and AI key when restoring settings', async () => {
    const { archive } = await buildStorageArchive()
    local.setItem(
      PREFERENCES_KEY,
      JSON.stringify({
        state: { theme: 'light', usePin: '9999', storageType: 'local', ai: { services: { claude: { apiKey: 'sk-ant-this-device' } } } },
      })
    )
    await writeStorageArchive(JSON.parse(JSON.stringify(archive)))
    const state = JSON.parse(local.getItem(PREFERENCES_KEY)!).state
    expect(state.theme).toBe('dark')
    expect(state.usePin).toBe('9999')
    expect(state.storageType).toBe('local')
    expect(state.ai).toEqual({ enabled: true, selectedService: 'claude', services: { claude: { apiKey: 'sk-ant-this-device' } } })
  })

  it('restoring the same backup onto the same data changes nothing (no duplicates)', async () => {
    const original = snapshot()
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))

    await writeStorageArchive(backupFile)
    await writeStorageArchive(backupFile)

    expect(snapshot()).toEqual(original)
    expect(memory.files.get('boards.json')[0].elements).toEqual(['#mood', '#sleep'])
    expect(memory.files.get('data/books/2026-33')).toHaveLength(2)
  })

  it('merges a backup with data added on the device since', async () => {
    const { archive } = await buildStorageArchive()
    memory.files.get('boards.json')[0].elements.push('#water')
    memory.files.set('goals.json', [...memory.files.get('goals.json'), { id: 'g2', tag: '#water' }])

    await writeStorageArchive(JSON.parse(JSON.stringify(archive)))

    expect(memory.files.get('boards.json')[0].elements).toEqual(['#mood', '#sleep', '#water'])
    expect(memory.files.get('goals.json').map((g: any) => g.id)).toEqual(['g1', 'g2'])
  })

  it('restores a Daily Nomie archive made between 13 Aug and 14 Sep 2026 (no format field)', async () => {
    const augustArchive = {
      version: 'dn6.8.0v20260813',
      created: '2026-08-20T10:00:00.000Z',
      files: {
        'trackers.json': { mood: { tag: 'mood' } },
        'data/books/2026-33': [{ _id: 'l1', note: '#mood(7)', start: 1755684000000, end: 1755684000000 }],
      },
    }
    memory.files.clear()
    expect(isStorageArchive(augustArchive)).toBe(true)
    await writeStorageArchive(augustArchive as any)
    expect(memory.files.get('data/books/2026-33')).toHaveLength(1)
  })
})

describe('log records keep fields this version does not know', () => {
  beforeEach(seedDevice)
  const richLog = { _id: 'rich', note: '#mood(3)', start: 1759312800000, end: 1759312800000, offset: 0, customField: 42, plugin: { id: 'x' } }

  it('a backup carries every field of a stored log, and restores it onto an empty device', async () => {
    memory.files.set('data/books/2025-10-0', [richLog])
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))
    expect(backupFile.files['data/books/2025-10-0']).toEqual([richLog])

    memory.files.clear()
    await writeStorageArchive(backupFile)
    expect(memory.files.get('data/books/2025-10-0')).toEqual([richLog])
  })

  it('merging a backup into an existing book keeps the unknown fields on both sides', async () => {
    memory.files.set('data/books/2025-10-0', [richLog])
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))
    memory.files.set('data/books/2025-10-0', [{ ...richLog, deviceOnly: true }, { _id: 'new', note: 'added on device', end: 1759312900000 }])

    await writeStorageArchive(backupFile, undefined, 'merge')
    const book = memory.files.get('data/books/2025-10-0')
    const rich = book.find((l: any) => l._id === 'rich')
    expect(rich.customField).toBe(42)
    expect(rich.plugin).toEqual({ id: 'x' })
    expect(rich.offset).toBe(0)
    expect(rich.deviceOnly).toBe(true)
    expect(book.map((l: any) => l._id).sort()).toEqual(['new', 'rich'])
  })
})

describe('choosing the restore path for a selected file', () => {
  beforeEach(() => {
    seedDevice()
    vi.mocked(showImportModal).mockClear()
    reload.mockClear()
  })

  it('sends a Sep-Oct 2026 backup to the older import screen and leaves storage untouched', async () => {
    const before = snapshot()
    pickFile(septemberBackup())
    await importStorage()
    expect(showImportModal).toHaveBeenCalledTimes(1)
    expect(vi.mocked(showImportModal).mock.calls[0][0].nomie.number).toBe('dn6.8.0v20260928')
    expect(snapshot()).toEqual(before)
  })

  it('sends a storage archive to the v6 restore', async () => {
    const { archive } = await buildStorageArchive()
    memory.files.clear()
    pickFile({ ...JSON.parse(JSON.stringify(archive)), version: 'dn6.8.0v20260928' })
    await importStorage()
    expect(showImportModal).not.toHaveBeenCalled()
    expect(memory.files.get('data/books/2026-33')).toHaveLength(2)
    expect(reload).toHaveBeenCalled()
  })
})

describe('template install adds only what is missing', () => {
  beforeEach(seedDevice)

  it('keeps existing trackers, boards and goals as they are and adds the new ones', async () => {
    memory.files.set('trackers.json', { mood: { tag: 'mood', label: 'My mood', type: 'range', max: 10 } })
    const template = {
      version: 'template',
      files: {
        'trackers.json': {
          mood: { tag: 'mood', label: 'Mood', type: 'range', max: 5 },
          sleep: { tag: 'sleep', label: 'Sleep', type: 'range' },
        },
        'boards.json': [
          { id: 'b1', label: 'Health', elements: ['#mood', '#walk'] },
          { id: 'b2', label: 'New board', elements: ['#sleep'] },
        ],
        'goals.json': [
          { id: 'g1', tag: '#mood', period: 'day' },
          { id: 'g5', tag: '#sleep', period: 'day' },
        ],
      },
    }

    await writeStorageArchive(template as any, undefined, 'add-missing')

    expect(memory.files.get('trackers.json')).toEqual({
      mood: { tag: 'mood', label: 'My mood', type: 'range', max: 10 },
      sleep: { tag: 'sleep', label: 'Sleep', type: 'range' },
    })
    expect(memory.files.get('boards.json')).toEqual([
      { id: 'b1', label: 'Health', elements: ['#mood', '#sleep'] },
      { id: 'b2', label: 'New board', elements: ['#sleep'] },
    ])
    expect(memory.files.get('goals.json')).toEqual([
      { id: 'g1', tag: '#mood', period: 'week' },
      { id: 'g5', tag: '#sleep', period: 'day' },
    ])
  })
})

describe('restore keeps this device’s version of items that exist on both sides', () => {
  beforeEach(seedDevice)

  it('keeps the device version of a board and a setting, and adds what only the backup has', async () => {
    const { archive } = await buildStorageArchive()
    memory.files.set('boards.json', [{ id: 'b1', label: 'Health', elements: ['#mood'] }])
    local.setItem('timeline-settings', JSON.stringify({ compact: false }))

    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['boards.json'] = [
      { id: 'b1', label: 'Health', elements: ['#mood', '#sleep', '#water'] },
      { id: 'b9', label: 'Backup only', elements: [] },
    ]

    await writeStorageArchive(backupFile, undefined, 'add-missing')

    expect(memory.files.get('boards.json')).toEqual([
      { id: 'b1', label: 'Health', elements: ['#mood'] },
      { id: 'b9', label: 'Backup only', elements: [] },
    ])
    expect(JSON.parse(local.getItem('timeline-settings')!)).toEqual({ compact: false })
  })

  it('uses the backup version when asked to', async () => {
    const { archive } = await buildStorageArchive()
    memory.files.set('boards.json', [{ id: 'b1', label: 'Health', elements: ['#mood'] }])
    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['boards.json'] = [{ id: 'b1', label: 'Health', elements: ['#mood', '#sleep'] }]

    await writeStorageArchive(backupFile, undefined, 'merge')

    expect(memory.files.get('boards.json')[0].elements).toEqual(['#mood', '#sleep'])
  })
})

describe('template install reports failure', () => {
  beforeEach(seedDevice)

  it('returns false when a file cannot be saved, so the caller can say so', async () => {
    memory.failingPut.add('goals.json')
    const template = {
      version: 'template',
      files: {
        'goals.json': [{ id: 'g5', tag: '#sleep' }],
        'trackers.json': { sleep: { tag: 'sleep', label: 'Sleep', type: 'range' } },
      },
    }
    const installed = await importStorageArchive(template as any, { silent: true, addMissingOnly: true })
    expect(installed).toBe(false)
  })
})

describe('unreadable files', () => {
  beforeEach(seedDevice)

  it('a backup reports a file it could not read instead of leaving it out silently', async () => {
    memory.failing.add('goals.json')
    const { archive, failures } = await buildStorageArchive()
    expect(failures).toEqual(['goals.json'])
    expect(archive.files['goals.json']).toBeUndefined()
    expect(archive.files['boards.json']).toBeDefined()
  })

  it('a restore does not overwrite a file it could not read', async () => {
    const { archive } = await buildStorageArchive()
    const before = memory.files.get('goals.json')
    memory.failing.add('goals.json')
    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['goals.json'] = [{ id: 'g9', tag: '#other' }]

    const { errors } = await writeStorageArchive(backupFile)

    expect(errors.map((e) => e.path)).toContain('goals.json')
    expect(memory.files.get('goals.json')).toEqual(before)
  })
})

describe('legacy importer fallback', () => {
  it('restores everything in a Sep-Oct 2026 backup (Export format)', () => {
    const backup = septemberBackup()
    expect(isStorageArchive(backup)).toBe(false)
    const importer = new Importer(backup)
    const n = importer.normalized
    expect(importer.version).toBe(6)
    expect(n.logs).toHaveLength(2)
    expect(Object.keys(n.trackers || {})).toEqual(['mood'])
    expect(n.boards).toHaveLength(1)
    expect(n.dashboards).toHaveLength(1)
    expect(n.goals).toHaveLength(1)
    expect(n.pivots).toHaveLength(1)
    expect(n.pointers).toHaveLength(1)
    expect(n.plugins).toHaveLength(1)
  })

  it('no longer drops logs when given a storage archive', () => {
    const importer = new Importer({
      version: 'dn6.8.0v20260813',
      files: {
        'trackers.json': { mood: { tag: 'mood', label: 'Mood' } },
        'data/books/2026-33': [{ _id: 'l1', note: '#mood(7)', start: 1755684000000, end: 1755684000000 }],
        'data/books/2026-34': [{ _id: 'l2', note: '#mood(6)', start: 1756289200000, end: 1756289200000 }],
      },
    })
    expect(importer.normalized.logs).toHaveLength(2)
    expect(Object.keys(importer.normalized.trackers || {})).toEqual(['mood'])
  })
})

// Round 9 review: with "Keep this device" (add-missing) a device that already had
// plan.json / exercise.json kept its whole activities / sessions / routines, so the
// backup's other items were silently not restored.
describe('restore "Keep this device": plan and workouts are completed item by item', () => {
  beforeEach(seedDevice)

  const day = 86400000
  const plan = (activities: any) => ({ schema: 1, activities })
  const act = (id: string, extra: any = {}) => ({ id, trackerId: `t-${id}`, trackerTag: id, start: 420, duration: 30, days: 127, from: '2026-01-01', created: 1, updated: 1, ...extra })

  it('adds the backup’s plan activities the device does not have; the device’s own stay exactly as they are', async () => {
    memory.files.set('plan.json', plan({ a1: act('a1', { duration: 45 }), a2: act('a2', { deleted: 5 }) }))
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['plan.json'] = plan({ a1: act('a1', { duration: 10, note: 'old' }), a2: act('a2'), a3: act('a3') })

    await writeStorageArchive(backupFile, undefined, 'add-missing')

    const stored = memory.files.get('plan.json')
    expect(Object.keys(stored.activities).sort()).toEqual(['a1', 'a2', 'a3'])
    expect(stored.activities.a1).toEqual(act('a1', { duration: 45 })) // device version, not merged field by field
    expect(stored.activities.a2.deleted).toBe(5) // deleted on the device: stays deleted
    expect(stored.activities.a3).toEqual(act('a3'))
  })

  it('adds the backup’s routines, past workouts and previous-session pointers; settings and the device’s items stay', async () => {
    const T = Date.parse('2026-11-20T10:00:00Z')
    memory.files.set('exercise.json', {
      schema: 1,
      sessions: { s1: { id: 's1', startedAt: T, endedAt: T + 3600000, pausedMs: 0, entries: [] } },
      recent: { 't-curls': { logId: 'L2', at: T, first: T - day } },
      settings: { timeTrackerId: 't-device' },
      routines: { r1: { id: 'r1', timer: { trackerId: 't-up', tag: 'upper' }, exercises: [], created: 1, updated: 2 } },
    })
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['exercise.json'] = {
      schema: 1,
      sessions: {
        s1: { id: 's1', startedAt: T, endedAt: T + 60000, pausedMs: 0, entries: [] },
        s0: { id: 's0', startedAt: T - day, endedAt: T - day + 1800000, pausedMs: 0, entries: [] },
        sx: { id: 'sx', startedAt: T - 2 * day, discardedAt: T - 2 * day + 60000, pausedMs: 0, entries: [] },
        run: { id: 'run', startedAt: T - 3 * day, pausedMs: 0, entries: [] },
      },
      recent: { 't-curls': { logId: 'L1', at: T - day, first: T - day }, 't-run': { logId: 'L9', at: T - day, first: T - day } },
      settings: { timeTrackerId: 't-backup' },
      routines: { r1: { id: 'r1', timer: { trackerId: 't-old', tag: 'old' }, exercises: [], created: 1, updated: 1 }, r2: { id: 'r2', timer: { trackerId: 't-legs', tag: 'legs' }, exercises: [], created: 1, updated: 1 } },
    }

    await writeStorageArchive(backupFile, undefined, 'add-missing')

    const stored = memory.files.get('exercise.json')
    expect(Object.keys(stored.sessions).sort()).toEqual(['s0', 's1', 'sx'])
    expect(stored.sessions.s1.endedAt).toBe(T + 3600000) // device version
    expect(stored.sessions.run).toBeUndefined() // an unfinished workout from the backup is not brought back as running
    expect(Object.keys(stored.routines).sort()).toEqual(['r1', 'r2'])
    expect(stored.routines.r1.timer.tag).toBe('upper')
    expect(stored.recent['t-curls'].logId).toBe('L2')
    expect(stored.recent['t-run'].logId).toBe('L9')
    expect(stored.settings).toEqual({ timeTrackerId: 't-device' })
  })

  it('other files keep the top-level rule: an existing tracker is never completed field by field', async () => {
    memory.files.set('trackers.json', { focus: { tag: 'focus', type: 'timer' } })
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['trackers.json'] = { focus: { tag: 'focus', type: 'timer', started: 123, timeTracked: 50 }, water: { tag: 'water', type: 'value' } }

    await writeStorageArchive(backupFile, undefined, 'add-missing')

    expect(memory.files.get('trackers.json')).toEqual({ focus: { tag: 'focus', type: 'timer' }, water: { tag: 'water', type: 'value' } })
  })
})

describe('restoring never brings back a deleted routine, nor an exercise removed from one (round 10)', () => {
  beforeEach(seedDevice)
  const R = (id: string, updated: number, tags: string[]) => ({
    id,
    timer: { trackerId: `t-${id}`, tag: id },
    exercises: tags.map((tag) => ({ trackerId: `t-${tag}`, tag })),
    created: 1,
    updated,
  })
  const file = (routines: any, extra: any = {}) => ({ schema: 1, sessions: {}, recent: {}, settings: {}, routines, ...extra })
  const restore = async (backupExercise: any, mode: 'merge' | 'add-missing') => {
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['exercise.json'] = backupExercise
    await writeStorageArchive(backupFile, undefined, mode)
    return normalizeExerciseFile(memory.files.get('exercise.json'))
  }

  it('"Use backup version": a routine deleted on this device stays deleted', async () => {
    let device = file({ r1: R('r1', 2, ['curls']), r2: R('r2', 2, ['squat']) })
    device = removeRoutine(device, 'r2', 50)
    memory.files.set('exercise.json', device)
    const stored = await restore(file({ r1: R('r1', 2, ['curls']), r2: R('r2', 2, ['squat']) }), 'merge')
    expect(Object.keys(stored.routines)).toEqual(['r1'])
    expect(stored.deletedRoutines).toEqual({ r2: 50 })
  })

  it('"Keep this device": a routine deleted on this device is not added back', async () => {
    memory.files.set('exercise.json', removeRoutine(file({ r2: R('r2', 2, ['squat']) }), 'r2', 50))
    const stored = await restore(file({ r2: R('r2', 2, ['squat']), r3: R('r3', 2, ['row']) }), 'add-missing')
    expect(Object.keys(stored.routines)).toEqual(['r3'])
  })

  it('"Use backup version": the routine saved last is taken whole (an exercise removed on this device stays removed)', async () => {
    memory.files.set('exercise.json', file({ r1: R('r1', 9, ['curls']) }))
    const stored = await restore(file({ r1: R('r1', 3, ['curls', 'plank']) }), 'merge')
    expect(stored.routines.r1.exercises.map((e: any) => e.tag)).toEqual(['curls'])
    expect(stored.routines.r1.updated).toBe(9)
  })

  it('"Use backup version": a newer routine in the backup wins (a backup from another phone)', async () => {
    memory.files.set('exercise.json', file({ r1: R('r1', 3, ['curls', 'plank']) }))
    const stored = await restore(file({ r1: R('r1', 9, ['plank']) }), 'merge')
    expect(stored.routines.r1.exercises.map((e: any) => e.tag)).toEqual(['plank'])
  })
})

// Round 11: one-time tasks in plan.json `tasks`. "Keep this device" adds the backup's
// tasks the device does not have; "Use backup version" takes a task on both sides whole
// from the side changed last (a finished task must not get the other side's later day).
describe('restoring one-time tasks (round 11)', () => {
  beforeEach(seedDevice)
  const T = (id: string, updated: number, extra: any = {}) => ({ id, text: `Task ${id}`, on: '2026-12-03', created: 1, updated, ...extra })
  const file = (tasks: any) => ({ schema: 1, activities: { a1: { id: 'a1', trackerTag: 'read', start: 600, duration: 30, days: 127, created: 1, updated: 1 } }, tasks })
  const restore = async (backupPlan: any, mode: 'merge' | 'add-missing') => {
    const { archive } = await buildStorageArchive()
    const backupFile = JSON.parse(JSON.stringify(archive))
    backupFile.files['plan.json'] = backupPlan
    await writeStorageArchive(backupFile, undefined, mode)
    return memory.files.get('plan.json')
  }

  it('"Keep this device": the backup’s tasks are added; the device’s own (deleted ones too) stay as they are', async () => {
    memory.files.set('plan.json', file({ t1: T('t1', 5, { on: '2026-12-09', delays: 2 }), t2: T('t2', 6, { deleted: 6 }) }))
    const stored = await restore(file({ t1: T('t1', 9), t2: T('t2', 2), t3: T('t3', 2) }), 'add-missing')
    expect(Object.keys(stored.tasks).sort()).toEqual(['t1', 't2', 't3'])
    expect(stored.tasks.t1).toEqual(T('t1', 5, { on: '2026-12-09', delays: 2 }))
    expect(stored.tasks.t2.deleted).toBe(6)
    expect(stored.tasks.t3).toEqual(T('t3', 2))
    expect(Object.keys(stored.activities)).toEqual(['a1'])
  })

  it('"Keep this device": a device without tasks gets the backup’s', async () => {
    memory.files.set('plan.json', { schema: 1, activities: {} })
    const stored = await restore(file({ t3: T('t3', 2) }), 'add-missing')
    expect(stored.tasks).toEqual({ t3: T('t3', 2) })
  })

  it('"Use backup version": a task finished on this device after the backup stays finished, on its own day', async () => {
    const done = T('t1', 20, { on: '2026-12-05', delays: 1, result: { kind: 'done', at: 20, logId: 'log-1' } })
    memory.files.set('plan.json', file({ t1: done }))
    const stored = await restore(file({ t1: T('t1', 10, { on: '2026-12-04', start: 600, duration: 30 }) }), 'merge')
    expect(stored.tasks.t1).toEqual(done)
  })

  it('"Use backup version": a task deleted on this device stays deleted', async () => {
    memory.files.set('plan.json', file({ t1: T('t1', 30, { deleted: 30 }) }))
    const stored = await restore(file({ t1: T('t1', 10) }), 'merge')
    expect(stored.tasks.t1.deleted).toBe(30)
  })

  it('"Use backup version": a newer task in the backup wins whole (no time left over from this device)', async () => {
    memory.files.set('plan.json', file({ t1: T('t1', 10, { start: 600, duration: 45 }) }))
    const stored = await restore(file({ t1: T('t1', 40, { on: '2026-12-08' }) }), 'merge')
    expect(stored.tasks.t1).toEqual(T('t1', 40, { on: '2026-12-08' }))
  })

  it('an old backup without tasks leaves the device’s tasks as they are (both modes)', async () => {
    memory.files.set('plan.json', file({ t1: T('t1', 10) }))
    expect((await restore({ schema: 1, activities: {} }, 'merge')).tasks).toEqual({ t1: T('t1', 10) })
    expect((await restore({ schema: 1, activities: {} }, 'add-missing')).tasks).toEqual({ t1: T('t1', 10) })
  })
})

describe('restoring the tabs (ready build review)', () => {
  it("a backup with its own tabs: its trackers count as placed, so Main isn't given all of them", async () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, `${v}`),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size
      },
    })
    memory.files.clear()
    const archive = {
      version: '6',
      created: '2026-01-01T00:00:00.000Z',
      files: {
        'trackers.json': { coffee: { tag: 'coffee' }, egg: { tag: 'egg' } },
        'boards.json': [{ id: 'food', label: 'Food', elements: ['#egg'] }],
      },
    }
    const { errors } = await writeStorageArchive(archive as any)
    expect(errors).toEqual([])
    // Before: no seen list after a wipe, so the next start added #coffee and #egg to Main
    expect(JSON.parse(store.get('main-board-seen-trackers') || '[]').sort()).toEqual(['#coffee', '#egg'])
  })
})

describe('workouts in a backup (ready build review)', () => {
  const exercise = () => ({
    schema: 1,
    recent: {},
    settings: {},
    routines: {},
    sessions: {
      done: { id: 'done', startedAt: 1, endedAt: 2, pausedMs: 0, entries: [], updated: 2 },
      running: { id: 'running', startedAt: 3, pausedMs: 0, entries: [], updated: 3 },
    },
  })
  it.each(['merge', 'add-missing'] as const)('a workout running when the backup was made is not restored as running (%s, no exercise.json here)', async (mode) => {
    memory.files.clear()
    const { errors } = await writeStorageArchive({ version: '6', created: '', files: { 'exercise.json': exercise() } } as any, undefined, mode)
    expect(errors).toEqual([])
    // Before: the whole file was written, and the pill showed the old workout running
    expect(Object.keys(memory.files.get('exercise.json').sessions)).toEqual(['done'])
  })
  it("this device's own running workout is kept", async () => {
    memory.files.clear()
    memory.files.set('exercise.json', { ...exercise(), sessions: { mine: { id: 'mine', startedAt: 9, pausedMs: 0, entries: [], updated: 9 } } })
    await writeStorageArchive({ version: '6', created: '', files: { 'exercise.json': exercise() } } as any, undefined, 'merge')
    expect(Object.keys(memory.files.get('exercise.json').sessions).sort()).toEqual(['done', 'mine'])
  })
})

describe('restore onto a phone just wiped (ready build, owner R17)', () => {
  // What the app writes by itself on its first start after Destroy all Data
  const startUp = () => {
    memory.files.clear()
    memory.files.set('awards.json', [{ id: 'nomie-6', name: 'Started Nomie 6', value: 1 }])
    memory.files.set('plugins.json', [{ id: 'nomie-blockly', name: 'Nomie Blockly' }])
    memory.files.set('open-streak.json', { lastOpened: '2026-12-01T10:00:00Z', streak: 0 })
    memory.files.set('trackable-usage.json', { '#tea': { dates: [] } })
  }
  const original = () => ({
    version: '6.0.0',
    created: '2025-12-01T10:00:00.000Z',
    files: {
      'trackers.json': { coffee: { tag: 'coffee', type: 'tick' } },
      'awards.json': [{ id: 'nomie-6', name: 'Started Nomie 6', value: 1 }, { id: 'open-streak-7', name: 'A week', value: 1 }],
      'plugins.json': [{ id: 'nomie-weather', name: 'Weather' }],
      'open-streak.json': { lastOpened: '2025-12-01T10:00:00Z', streak: 40 },
      'trackable-usage.json': { '#coffee': { dates: [] } },
    },
  })

  it('asks nothing about awards, open streak, plugins or usage (they were only the first start)', async () => {
    startUp()
    const { Interact } = await import('../../store/interact')
    const confirm = vi.mocked(Interact.confirm)
    confirm.mockClear()
    await importStorageArchive(original() as any)
    const asked = confirm.mock.calls.map((c) => `${c[0]}`)
    expect(asked).not.toContain('Items already on this device')
  })
  it("the backup's awards, plugins and streak come back (the first-start ones no longer hide them)", async () => {
    startUp()
    await writeStorageArchive(original() as any, undefined, 'add-missing')
    expect(memory.files.get('awards.json').map((a: any) => a.id)).toEqual(['nomie-6', 'open-streak-7'])
    expect(memory.files.get('plugins.json').map((p: any) => p.id)).toEqual(['nomie-weather'])
    expect(memory.files.get('open-streak.json').streak).toBe(40)
  })
  it('a device in use keeps its own (awards earned here, a streak, its plugins) and is asked', async () => {
    startUp()
    memory.files.set('awards.json', [{ id: 'nomie-6' }, { id: 'open-streak-2' }])
    memory.files.set('open-streak.json', { streak: 9 })
    await writeStorageArchive(original() as any, undefined, 'add-missing')
    expect(memory.files.get('awards.json').map((a: any) => a.id)).toEqual(['nomie-6', 'open-streak-2', 'open-streak-7'])
    expect(memory.files.get('open-streak.json').streak).toBe(9)
    const { Interact } = await import('../../store/interact')
    const confirm = vi.mocked(Interact.confirm)
    confirm.mockClear()
    await importStorageArchive(original() as any)
    expect(confirm.mock.calls.map((c) => `${c[0]}`)).toContain('Items already on this device')
  })
})
