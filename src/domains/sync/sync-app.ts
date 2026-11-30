/**
 * Sync in the app (docs/specs/SYNC.md §3, §7): the engine's storage, its appliers (each path is
 * changed through the store that owns it), and the refresh after applying.
 *
 * Loaded only when sync is turned on (round 17 adds the switch). Nothing here runs otherwise:
 * the Storage facade only calls sync-hooks.ts, which does nothing until startSync() installs it.
 */
import Storage from '../storage/storage'
import { setSyncHooks, SYNC_DIRTY_KEY } from './sync-hooks'
import { SyncDevice, type ApplySummary, type RelayConnector, type SyncIO, type SyncOptions } from './sync-device'
import { bookIdOfPath, isBookSyncPath, isPluginPrefsPath, isSyncedPath, syncKind } from './sync-paths'
import { applyToFile, isStructuralKey, splitFile } from './sync-items'

const DIRTY_KEY = SYNC_DIRTY_KEY

/** Paths written but not yet checked by sync, kept in localStorage (written synchronously) */
export const localDirty = (storage: Pick<globalThis.Storage, 'getItem' | 'setItem'> = localStorage) => {
  const read = (): Array<string> => {
    try {
      const v = JSON.parse(storage.getItem(DIRTY_KEY) || '[]')
      return Array.isArray(v) ? v : []
    } catch (e) {
      return []
    }
  }
  const write = (list: Array<string>) => storage.setItem(DIRTY_KEY, JSON.stringify(list))
  return {
    add(path: string) {
      const list = read()
      if (!list.includes(path)) write([...list, path])
    },
    remove(path: string) {
      const list = read()
      if (list.includes(path)) write(list.filter((p) => p !== path))
    },
    all: read,
  }
}

/** Log ids removed from books during the current apply; reported once it's done (moves left out) */
const removedLogIds = new Set<string>()

/** Change a synced file through the store that owns it */
export const applyThroughStore = async (path: string, change: (current: any) => any): Promise<void> => {
  if (isBookSyncPath(path)) {
    const { LedgerStore } = await import('../ledger/LedgerStore')
    const { removed } = await LedgerStore.applyRemoteBook(bookIdOfPath(path), change, { deferDeleteHooks: true })
    for (const id of removed) removedLogIds.add(id)
    return
  }
  if (isPluginPrefsPath(path)) {
    const id = path.slice('plugins/'.length, -'/prefs.json'.length)
    return void (await (await import('../plugins/PluginStore')).applyRemotePluginPrefs(id, change))
  }
  switch (path) {
    case 'trackers.json': {
      // Trackers from another device are placed by its tabs, never added to Main here (§24.2):
      // they count as seen before the store shows them
      const { markTrackablesSeen } = await import('../board/UniboardStore')
      return void (await (await import('../tracker/TrackerStore')).TrackerStore.applyRemote((current: any) => {
        const next = change(current)
        if (next && typeof next === 'object' && next !== current)
          markTrackablesSeen(Object.keys(next).filter((k) => !current || !(k in current)).map((k) => `#${k}`))
        return next
      }))
    }
    case 'people.json':
      return void (await (await import('../people/PeopleStore')).PeopleStore.applyRemote(change))
    case 'context.json':
      return void (await (await import('../context/context-store')).ContextStore.applyRemote(change))
    case 'goals.json':
      return void (await (await import('../goals/GoalStore')).GoalStore.applyRemote(change))
    case 'templates.json':
      return void (await (await import('../templates/templates-svelte-helpers')).TemplateStore.applyRemote(change))
    case 'locations.json':
      return void (await (await import('../locations/LocationStore')).LocationStore.applyRemote(change))
    case 'pivots.json':
      return void (await (await import('../analytics/PivotStore')).PivotStore.applyRemote(change))
    case 'plugins.json':
      return void (await (await import('../plugins/PluginStore')).PluginStore.applyRemote(change))
    case 'csv-templates.json':
      return void (await (await import('../import/csv/csv-import-helper')).CsvTemplateStore.applyRemote(change))
    case 'pointers.json':
      return void (await (await import('../pointers/pointer-store')).PointerStore.applyRemote(change))
    case 'boards.json':
      return void (await (await import('../board/UniboardStore')).applyRemoteBoards(change))
    case 'chart-options.json':
      return void (await (await import('../usage/ChartOptionsStore')).applyRemoteChartOptions(change))
    case 'writing-prompts.json':
      return void (await (await import('../writing-prompts/useWritingPrompts')).WritingPromptStore.applyRemote(change))
    case 'dashboards.json':
      return void (await (await import('../dashboard2/DashStore')).applyRemoteDashboards(change))
    case 'plan.json':
      return void (await (await import('../plan/PlanStore')).updatePlan(change))
    case 'exercise.json':
      return void (await (await import('../exercise/ExerciseStore')).updateExercise(change))
  }
  throw new Error(`sync: no store applies ${path}`)
}

/** After incoming changes: what depends on them is brought up to date (never a boot, I38) */
export const refreshAfterApply = async (summary: ApplySummary) => {
  const paths = new Set(summary.paths.map((p) => p.path))
  const books = summary.paths.filter((p) => isBookSyncPath(p.path))
  const trackablesChanged = ['trackers.json', 'people.json', 'context.json', 'pointers.json'].some((p) => paths.has(p))
  const { MasterTrackables, InitTrackableStore } = await import('../trackable/TrackableStore')
  let trackables = MasterTrackables
  if (trackablesChanged) trackables = await InitTrackableStore()
  if (trackablesChanged || paths.has('boards.json')) {
    const { initUniboardStore } = await import('../board/UniboardStore')
    await initUniboardStore(trackables)
  }
  // Deletes are reported after every book was applied: a log moved to another day is in one
  // book's puts and another's deletes, and must not count as deleted (a task it finished stays done)
  if (removedLogIds.size) {
    const { LedgerStore } = await import('../ledger/LedgerStore')
    const stillThere = new Set(books.flatMap((b) => b.puts))
    for (const b of books) for (const id of LedgerStore.getState().books?.[bookIdOfPath(b.path)]?.map((l: any) => l._id) || []) stillThere.add(id)
    const gone = [...removedLogIds].filter((id) => !stillThere.has(id))
    removedLogIds.clear()
    LedgerStore.notifyRemoteDeletes(gone)
  }
  if (books.length) {
    const { LedgerStore } = await import('../ledger/LedgerStore')
    const { updateLastUsed, updateAllLastUsed } = await import('../usage/UsageStore')
    const { loadToday } = await import('../usage/today/TodayStore')
    const { getBookIdFromDate } = await import('../ledger/ledger-books-to-get')
    const puts = books.reduce((n, b) => n + b.puts.length, 0)
    if (puts > 50) {
      await updateAllLastUsed(trackables)
    } else {
      for (const b of books) {
        const rows = LedgerStore.getState().books?.[bookIdOfPath(b.path)] || []
        for (const id of b.puts) {
          const log = rows.find((l: any) => l._id === id)
          if (log) await updateLastUsed(log)
        }
      }
    }
    if (books.some((b) => bookIdOfPath(b.path) === getBookIdFromDate(new Date()))) {
      await loadToday({ knownTrackables: trackables })
    }
  }
}

/** What this device has in its synced files: shown before joining replaces it (§24.5) */
export type LocalDataSummary = {
  trackers: number
  people: number
  entries: number
  tabs: number
  goals: number
  dashboards: number
  plan: number
  workouts: number
  other: number
}

const count = (path: string, value: any): number => {
  try {
    return [...splitFile(syncKind(path)!, value).keys()].filter((k) => !isStructuralKey(k)).length
  } catch (e) {
    return 0
  }
}

export const localDataSummary = async (): Promise<LocalDataSummary> => {
  const s: LocalDataSummary = { trackers: 0, people: 0, entries: 0, tabs: 0, goals: 0, dashboards: 0, plan: 0, workouts: 0, other: 0 }
  const paths: Array<string> = ((await Storage.list()) || []).filter((p: string) => typeof p === 'string' && isSyncedPath(p))
  for (const p of paths) {
    const v = await Storage.getStrict(p)
    if (isBookSyncPath(p)) s.entries += Array.isArray(v) ? v.length : 0
    else if (p === 'trackers.json') s.trackers += count(p, v)
    else if (p === 'people.json') s.people += count(p, v)
    // A tab counts when it holds something (a fresh install has an empty Main)
    else if (p === 'boards.json') s.tabs += Array.isArray(v) ? v.filter((b: any) => b && Array.isArray(b.elements) && b.elements.length).length : 0
    else if (p === 'goals.json') s.goals += count(p, v)
    else if (p === 'dashboards.json') s.dashboards += count(p, v)
    else if (p === 'plan.json') s.plan += count(p, v)
    else if (p === 'exercise.json') s.workouts += count(p, v)
    else s.other += count(p, v)
  }
  return s
}

/** Anything worth asking about before it is replaced (the "other" files alone are defaults and settings) */
export const hasLocalData = (s: LocalDataSummary): boolean =>
  s.trackers + s.people + s.entries + s.tabs + s.goals + s.dashboards + s.plan + s.workouts > 0

/**
 * Joining replaces this device's data (§24.5): every synced file is emptied through the store
 * that owns it, as an incoming change would. Must run before sync is switched on here, so no
 * delete is recorded or sent. Other files (preferences, awards, sync's kept copies) stay.
 */
export const clearSyncedData = async (): Promise<number> => {
  if (running) throw new Error('sync: turn sync off before clearing')
  const paths: Array<string> = ((await Storage.list()) || []).filter((p: string) => typeof p === 'string' && isSyncedPath(p))
  const summary: ApplySummary = { paths: [] }
  let removed = 0
  for (const p of paths.sort()) {
    const kind = syncKind(p)!
    let keys: Array<string> = []
    await applyThroughStore(p, (current: any) => {
      keys = [...splitFile(kind, current).keys()].filter((k) => !isStructuralKey(k))
      if (!keys.length) return current
      return applyToFile(kind, current, new Map(), new Set(keys))
    })
    if (keys.length) {
      removed += keys.length
      summary.paths.push({ path: p, puts: [], deletes: keys })
    }
  }
  // Nothing was deleted by the owner: Plan tasks finished by these entries are cleared with Plan itself
  removedLogIds.clear()
  const { forgetSeenTrackables } = await import('../board/UniboardStore')
  forgetSeenTrackables()
  if (summary.paths.length) {
    await refreshAfterApply(summary)
    const { MasterTrackables } = await import('../trackable/TrackableStore')
    const { updateAllLastUsed } = await import('../usage/UsageStore')
    await updateAllLastUsed(MasterTrackables)
  }
  return removed
}

export const createAppSyncIO = (): SyncIO => ({
  read: (path) => Storage.getStrict(path),
  list: async () => (await Storage.list()) || [],
  apply: applyThroughStore,
  afterApply: refreshAfterApply,
  meta: {
    get: (key) => Storage.getStrict(key),
    put: async (key, value) => {
      await Storage.put(key, value)
    },
    delete: async (key) => {
      await Storage.delete(key)
    },
    list: async (prefix) => ((await Storage.list()) || []).filter((k: string) => typeof k === 'string' && k.startsWith(prefix)),
  },
  dirty: localDirty(),
})

let running: SyncDevice | null = null
let closing: SyncDevice | null = null

/** Open this device's sync engine and let it watch writes */
export const startSync = async (relay: RelayConnector, opts: SyncOptions = {}, io: SyncIO = createAppSyncIO()): Promise<SyncDevice> => {
  // The previous engine finishes what it is doing first: two engines must never write the
  // same outbox numbers (a reused batch id is ignored by the relay as already stored)
  await stopSyncAndWait()
  const device = await SyncDevice.open(io, relay, opts)
  setSyncHooks({ willWrite: (p) => device.willWrite(p), didWrite: (p) => device.didWrite(p) })
  running = device
  return device
}

/** Stop watching writes (sync's data stays; nothing is deleted) */
export const stopSync = () => {
  setSyncHooks(null)
  if (running) {
    running.close()
    closing = running
  }
  running = null
}

/** Stop, and wait until the engine (also one stopped just before) has finished what it was doing */
export const stopSyncAndWait = async () => {
  stopSync()
  const old = closing
  closing = null
  if (old) await old.idle().catch(() => undefined)
}

export const runningSync = () => running
