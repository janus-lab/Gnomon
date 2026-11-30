/**
 * Which stored files sync, and how each is split into items (docs/specs/SYNC.md §4).
 * Only listed paths sync. Everything else (book _last times, trackable-usage.json, awards,
 * saved searches, units, writing prompts, plugin storage, sync/…) stays on the device.
 */
export type SyncKind =
  | { type: 'book' }
  | { type: 'kv' }
  | { type: 'array'; key: string }
  | { type: 'nested'; maps: Array<string> }

const BOOK = /^data\/books\/\d{4}-\d{2}-\d$/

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
  'uniboards.json': { type: 'array', key: 'id' },
  'dashboards.json': { type: 'array', key: 'id' },
  'plan.json': { type: 'nested', maps: ['activities', 'tasks'] },
  'exercise.json': { type: 'nested', maps: ['sessions', 'routines', 'recent', 'deletedRoutines'] },
}

export const syncKind = (path: string): SyncKind | null => {
  if (typeof path !== 'string') return null
  if (BOOK.test(path)) return { type: 'book' }
  return FILES[path] || null
}

export const isSyncedPath = (path: string): boolean => !!syncKind(path)

export const isBookSyncPath = (path: string): boolean => BOOK.test(path)

/** Book id ("2026-11-3") of a book path */
export const bookIdOfPath = (path: string): string => path.slice('data/books/'.length)

/** Which group a path counts in for the held-deletes rule (§8) */
export const deleteGroupOf = (path: string): string => (isBookSyncPath(path) ? 'logs' : path)
