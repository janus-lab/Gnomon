/**
 * Find the tracker an activity points at. By id first (survives a change of the
 * tag), then by tag (trackers stored without an id). A tracker that was deleted
 * resolves to undefined and the activity is shown as "unavailable", never broken.
 *
 * Build the index once per TrackerStore change (the store mutates its object in
 * place, so it cannot be cached by identity).
 */
import type TrackerClass from '../../modules/tracker/TrackerClass'
import { tokenizeLite } from '../../modules/tokenizer/lite'

export type TrackerMap = { [tag: string]: TrackerClass }
export type TrackerIndex = { byId: Map<string, TrackerClass>; byTag: TrackerMap }

export const trackerIndex = (map: TrackerMap): TrackerIndex => {
  const byId = new Map<string, TrackerClass>()
  Object.keys(map || {}).forEach((tag) => {
    const t = map[tag]
    if (t && t.id) byId.set(t.id, t)
  })
  return { byId, byTag: map || {} }
}

export const resolveTracker = (ref: { trackerId?: string; trackerTag: string }, index: TrackerIndex): TrackerClass | undefined => {
  if (ref.trackerId) {
    const found = index.byId.get(ref.trackerId)
    if (found) return found
  }
  return index.byTag[ref.trackerTag] || undefined
}

/**
 * The tracker a task shows: a tracker task's own tracker; a text task's first #tracker
 * in its text (its emoji and colour only). Nothing is copied into the task.
 */
export const trackerForTask = (task: { text?: string; trackerId?: string; trackerTag?: string }, index: TrackerIndex): TrackerClass | undefined => {
  if (task.text && task.text.trim()) {
    // Nomie's own tokenizer: tags are lower case, "#Coffee's" is coffee (as when it is saved)
    const first = tokenizeLite(task.text.replace(/\n/g, ' ')).find((w) => w.type === 'tracker')
    return first ? index.byTag[first.id] || undefined : undefined
  }
  if (task.trackerTag) return resolveTracker({ trackerId: task.trackerId, trackerTag: task.trackerTag }, index)
  return undefined
}
