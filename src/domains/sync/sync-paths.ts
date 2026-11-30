/**
 * Which stored files sync, and how each is split into items (docs/specs/SYNC.md §4, §24).
 * Only listed paths sync. Everything else (book _last times, trackable-usage.json, awards,
 * plugins' own data files, sync/…, and every preference in localStorage) stays on the device.
 *
 * Each file has a level: the round it started syncing in (1: round 15, 2: round 18). A group
 * takes up a new level from its first device (§24.6), so a device that updates first can't
 * replace the others' data with its own.
 */
export type SyncKind =
  | { type: 'book' }
  | { type: 'kv' }
  | { type: 'array'; key: string }
  | { type: 'nested'; maps: Array<string> }

const BOOK = /^data\/books\/\d{4}-\d{2}-\d$/
const PLUGIN_PREFS = /^plugins\/[^/]+\/prefs\.json$/

/** The highest level this app syncs */
export const SYNC_LEVEL = 2

const FILES: { [path: string]: SyncKind } = {
  'trackers.json': { type: 'kv' },
  'people.json': { type: 'kv' },
  'context.json': { type: 'kv' },
  'goals.json': { type: 'array', key: 'id' },
  'templates.json': { type: 'array', key: 'id' },
  'locations.json': { type: 'array', key: 'id' },
  'pivots.json': { type: 'array', key: 'id' },
  'plugins.json': { type: 'array', key: 'id' },
  'csv-templates.json': { type: 'array', key: 'id' },
  'pointers.json': { type: 'array', key: 'tag' },
  'dashboards.json': { type: 'array', key: 'id' },
  'plan.json': { type: 'nested', maps: ['activities', 'tasks'] },
  'exercise.json': { type: 'nested', maps: ['sessions', 'routines', 'recent', 'deletedRoutines'] },
}

/**
 * Level 2 (round 18). The tabs are boards.json: round 15 listed uniboards.json, an old name
 * nothing writes, so tabs never synced.
 */
const FILES_2: { [path: string]: SyncKind } = {
  'boards.json': { type: 'array', key: 'id' },
  'chart-options.json': { type: 'kv' },
  'writing-prompts.json': { type: 'array', key: 'id' },
}

export const syncKind = (path: string): SyncKind | null => {
  if (typeof path !== 'string') return null
  if (BOOK.test(path)) return { type: 'book' }
  if (PLUGIN_PREFS.test(path)) return { type: 'kv' }
  return FILES[path] || FILES_2[path] || null
}

/** The level a synced path belongs to (0: not synced) */
export const syncLevelOf = (path: string): number => {
  if (!syncKind(path)) return 0
  return FILES_2[path] || PLUGIN_PREFS.test(path) ? 2 : 1
}

export const isPluginPrefsPath = (path: string): boolean => PLUGIN_PREFS.test(path)

export const isSyncedPath = (path: string): boolean => !!syncKind(path)

export const isBookSyncPath = (path: string): boolean => BOOK.test(path)

/** Book id ("2026-11-3") of a book path */
export const bookIdOfPath = (path: string): string => path.slice('data/books/'.length)

/** Which group a path counts in for the held-deletes rule (§8) */
export const deleteGroupOf = (path: string): string => (isBookSyncPath(path) ? 'logs' : path)
