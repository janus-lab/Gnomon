/**
 * Exercise actions outside a tap: change the sets of a stored entry (from Timeline).
 */
import NomieLog from '../nomie-log/nomie-log'
import { LedgerStore } from '../ledger/LedgerStore'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { openLogger } from './exercise-input'
import { cleanSets, normalizeExerciseConfig, primaryValue, readEntry, summaryText, formatNumber, type ExerciseEntry, type ExerciseSet } from './exercise-model'

/** The Exercise tracker of an entry: by id, then by tag */
export const trackerOfEntry = (trackers: { [tag: string]: any }, entry: Pick<ExerciseEntry, 'trackerId' | 'tag'>): TrackerClass | undefined => {
  const all = Object.values(trackers || {})
  return (all.find((t: any) => t?.id === entry.trackerId) || all.find((t: any) => t?.tag === entry.tag)) as TrackerClass | undefined
}

const tokenOf = (tag: string, entry: ExerciseEntry) => `#${tag}(${formatNumber(primaryValue(entry), 3)})`

/**
 * The note after changing an entry's sets: the generated part (`#tag(value) summary`) is
 * replaced; anything the user wrote around it stays. If the user changed that part, only
 * the tracker's value is updated.
 */
export const noteWithEntry = (note: string, tag: string, before: ExerciseEntry, after: ExerciseEntry): string => {
  const oldChunk = `${tokenOf(tag, before)} ${summaryText(before)}`.trim()
  const newChunk = `${tokenOf(tag, after)} ${summaryText(after)}`.trim()
  if (note.includes(oldChunk)) return note.replace(oldChunk, newChunk)
  const token = new RegExp(`#${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\([^)]*\\)`)
  if (token.test(note)) return note.replace(token, tokenOf(tag, after))
  return `${note} ${newChunk}`.trim()
}

/** Store changed sets on an existing log (same id, same time) */
export const updateEntrySets = async (log: any, items: Array<ExerciseSet>): Promise<NomieLog> => {
  const before = readEntry(log.exercise)
  if (!before) throw new Error('This log has no exercise sets')
  const after: ExerciseEntry = { ...log.exercise, items: cleanSets(items, before) }
  if (!after.items.length) throw new Error('Enter at least one set.')
  const next = new NomieLog({ ...log, note: noteWithEntry(log.note || '', before.tag, before, after), exercise: after })
  // updateLog throws when the book cannot be written; false = writing is blocked
  const ok = await LedgerStore.updateLog(next, log.end)
  if (ok === false) throw new Error('Not saved. The entry is unchanged.')
  return next
}

/** Timeline → "Change sets": the logger with this entry's sets */
export const editExerciseLog = async (log: any, trackers: { [tag: string]: any }) => {
  const entry = readEntry(log?.exercise)
  if (!entry) return
  const tracker = trackerOfEntry(trackers, entry) || new TrackerClass({ tag: entry.tag, type: 'exercise', exercise: { measures: entry.measures, sets: entry.sets } })
  const config = normalizeExerciseConfig({ ...(tracker.exercise || {}), measures: entry.measures, sets: entry.sets })
  await openLogger({
    tracker,
    config,
    mode: 'edit',
    entry,
    onSave: (items) => updateEntrySets(log, items),
  })
}
