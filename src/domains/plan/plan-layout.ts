/**
 * Plan timeline layout (pure).
 *
 * The day is cut at every activity start and end. Each piece gets a height:
 * - busy pieces grow with their length, but long ones are compressed
 *   (an 8 h work block is not 8 screens tall), and a piece where an activity
 *   starts is at least one card tall, so every card is readable;
 * - free pieces are compact rows with their length written on them,
 *   whatever their length (7 free hours do not become blank space).
 * Times map to heights through one increasing function (yOf), so the order of
 * everything, including the current-time line, is always the clock's order.
 * Overlapping activities are placed side by side in lanes, each at its own time;
 * nothing is moved to make room.
 */
import { MINUTES_IN_DAY } from './plan-dates'
import type { PlanOccurrence } from './plan-schedule'

export const CARD_MIN = 58 // px, smallest card
export const BUSY_PX_PER_MIN = 1.5 // first hour of a piece
export const BUSY_PX_PER_MIN_LONG = 0.45 // after the first hour
export const BUSY_MAX = 380
export const FREE_MIN = 40
export const FREE_MAX = 72
export const SLIVER = 10 // free pieces shorter than this (min) are a thin spacer
export const SLIVER_PX = 10

export type LayoutItem = {
  occ: PlanOccurrence
  top: number
  height: number
  lane: number
  lanes: number
}

export type LayoutSegment = {
  start: number
  end: number
  top: number
  height: number
  free: boolean
}

export type PlanLayout = {
  items: Array<LayoutItem>
  gaps: Array<LayoutSegment> // free pieces worth a label
  segments: Array<LayoutSegment>
  height: number
  dayEnd: number
  yOf: (minutes: number) => number
}

export const busyHeight = (minutes: number): number => {
  const first = Math.min(minutes, 60) * BUSY_PX_PER_MIN
  const rest = Math.max(0, minutes - 60) * BUSY_PX_PER_MIN_LONG
  return Math.min(BUSY_MAX, first + rest)
}

export const freeHeight = (minutes: number): number => {
  if (minutes < SLIVER) return SLIVER_PX
  return Math.round(Math.min(FREE_MAX, Math.max(FREE_MIN, 26 + Math.sqrt(minutes) * 2.4)))
}

export const layoutDay = (occurrences: Array<PlanOccurrence>): PlanLayout => {
  const occs = [...occurrences].sort((a, b) => a.start - b.start || a.end - b.end)
  const dayEnd = Math.max(MINUTES_IN_DAY, ...occs.map((o) => o.end))
  const points = Array.from(new Set([0, dayEnd, ...occs.map((o) => o.start), ...occs.map((o) => o.end)])).sort((a, b) => a - b)
  const starts = new Set(occs.map((o) => o.start))

  const segments: Array<LayoutSegment> = []
  let top = 0
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    // Items are sorted by start; stop scanning once they start after this piece
    let covered = false
    for (const o of occs) {
      if (o.start >= b) break
      if (o.end > a) {
        covered = true
        break
      }
    }
    const height = covered ? Math.max(busyHeight(b - a), starts.has(a) ? CARD_MIN : 0) : freeHeight(b - a)
    segments.push({ start: a, end: b, top, height, free: !covered })
    top += height
  }

  const yOf = (minutes: number): number => {
    if (!segments.length) return 0
    if (minutes <= 0) return 0
    // Binary search the piece holding this minute
    let lo = 0
    let hi = segments.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (segments[mid].end <= minutes) lo = mid + 1
      else hi = mid
    }
    const s = segments[lo]
    if (minutes >= s.end) return s.top + s.height
    return s.top + ((minutes - s.start) / (s.end - s.start)) * s.height
  }

  // Lanes: overlapping activities share a cluster and get one column each
  const items: Array<LayoutItem> = []
  let cluster: Array<LayoutItem> = []
  let clusterEnd = -1
  let laneEnds: Array<number> = []
  const closeCluster = () => {
    const lanes = Math.max(1, laneEnds.length)
    cluster.forEach((it) => (it.lanes = lanes))
    cluster = []
    laneEnds = []
  }
  for (const occ of occs) {
    if (occ.start >= clusterEnd) closeCluster()
    let lane = laneEnds.findIndex((end) => end <= occ.start)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(occ.end)
    } else {
      laneEnds[lane] = occ.end
    }
    const itemTop = yOf(occ.start)
    const item: LayoutItem = { occ, top: itemTop, height: Math.max(CARD_MIN, yOf(occ.end) - itemTop), lane, lanes: 1 }
    cluster.push(item)
    items.push(item)
    clusterEnd = Math.max(clusterEnd, occ.end)
  }
  closeCluster()

  return {
    items,
    segments,
    gaps: segments.filter((s) => s.free && s.end - s.start >= SLIVER),
    height: top,
    dayEnd,
    yOf,
  }
}
