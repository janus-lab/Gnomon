/**
 * Find the tracker an activity points at. By id first (survives a change of the
 * tag), then by tag (trackers stored without an id). A tracker that was deleted
 * resolves to undefined and the activity is shown as "unavailable", never broken.
 *
 * Build the index once per TrackerStore change (the store mutates its object in
 * place, so it cannot be cached by identity).
 */
import type TrackerClass from '../../modules/tracker/TrackerClass'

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
