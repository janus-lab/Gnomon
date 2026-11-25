/**
 * The trackables shown on one Track tab (board), in display order.
 *
 * Same rules as before (routes/track.svelte setBoardFilters + Uniboard sort):
 * - a board shows the trackables whose tag is in board.elements;
 * - boards whose id starts with "_" (All, People, Context) are sorted by last use, newest first;
 * - other boards keep the order of board.elements.
 *
 * Results are cached: the same inputs return the same array, so a tab that is kept
 * mounted does not re-render its buttons when nothing it shows has changed. The usage
 * map only counts for "_" boards (the only ones sorted by it).
 */
import type { Trackable } from '../trackable/Trackable.class'
import type { ITrackables } from '../trackable/trackable-utils'
import { toTrackableArray } from '../trackable/trackable-utils'

type BoardLike = { id: string; elements?: Array<string> }
type UsageLike = Record<string, { last?: { d?: any } } | undefined>

const sortsByUsage = (board: BoardLike) => `${board?.id || ''}`.substring(0, 1) === '_'

export const computeBoardTrackables = (board: BoardLike, trackables: ITrackables, usage: UsageLike = {}): Array<Trackable> => {
  const elements = board?.elements || []
  const position = new Map<string, number>()
  elements.forEach((tag, i) => {
    if (!position.has(tag)) position.set(tag, i)
  })
  const list = toTrackableArray(trackables || {}).filter((t) => position.has(t.tag))
  if (sortsByUsage(board)) {
    // Same comparison as before: entries without a last-used date go to the end
    return list.sort((a, b) => {
      const aUsage = usage[a.tag]?.last?.d ? new Date(usage[a.tag].last.d) : 1
      const bUsage = usage[b.tag]?.last?.d ? new Date(usage[b.tag].last.d) : 0
      return aUsage > bUsage ? -1 : 1
    })
  }
  return list.sort((a, b) => (position.get(a.tag) as number) - (position.get(b.tag) as number))
}

type CacheEntry = { trackables: ITrackables; elements: string; usage: UsageLike | null; list: Array<Trackable> }
const cache = new Map<string, CacheEntry>()

/** computeBoardTrackables, returning the same array while its inputs are the same objects */
export const getBoardTrackables = (board: BoardLike, trackables: ITrackables, usage: UsageLike = {}): Array<Trackable> => {
  const elements = (board?.elements || []).join('\u0000')
  const usageInput = sortsByUsage(board) ? usage : null
  const hit = cache.get(board?.id)
  if (hit && hit.trackables === trackables && hit.elements === elements && hit.usage === usageInput) return hit.list
  const list = computeBoardTrackables(board, trackables, usage)
  cache.set(board?.id, { trackables, elements, usage: usageInput, list })
  return list
}
