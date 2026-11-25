import type { Dayjs } from 'dayjs'
import type { ITrackables } from '../trackable/trackable-utils'
import NLog from '../nomie-log/nomie-log'
import type { TrackableUsageMap } from '../usage/trackable-usage.class'

import logsToTrackableUsage from '../usage/usage-utils'

export type TimelineItemType = {
  time: Dayjs
  usage: TrackableUsageMap
  logs: Array<NLog>
}

type TimelineLogChunkType = {
  [key: string]: Array<NLog>
}

export type TimelineFilterProps = {
  notes?: boolean;
  maps?: boolean;
  trackables?: boolean;
  context?: boolean;
  pointers?: boolean;
  search?: string;
}

export const logsToTimeline = (logs: Array<NLog>, knownTrackables: ITrackables): Array<TimelineItemType> => {
  const map: TimelineLogChunkType = {}

  logs.forEach((log: NLog) => {
    // let dayPart = dateToDayPart(log.end)
    let keyTemplate = 'YYYY-MM-DD'
    let key = `${log.endDayjs().format(keyTemplate)}`
    map[key] = map[key] || []
    map[key].push(log)
  })
  return Object.keys(map).map((dateKey: string) => {
    const usage = logsToTrackableUsage(map[dateKey], { trackables: knownTrackables })
    return {
      time: map[dateKey][0].endDayjs(),
      usage,
      logs: map[dateKey],
    }
  })
}




/**
 * The time range a timeline list has loaded so far: from the start of its oldest
 * window to the end of the day it started on.
 */
export type LoadedRange = { start: Date; end: Date }

export const sortNewestFirst = (logs: Array<NLog>): Array<NLog> =>
  logs.sort((a, b) => {
    const diff = new Date(b.end).getTime() - new Date(a.end).getTime()
    return diff !== 0 ? diff : `${a._id}`.localeCompare(`${b._id}`)
  })

const inRange = (log: NLog, range: LoadedRange): boolean => {
  const t = new Date(log.end).getTime()
  return t >= range.start.getTime() && t <= range.end.getTime()
}

/**
 * Apply saved, edited or deleted logs to a loaded timeline list, so that it shows what
 * a fresh load (an app restart) of the same range would show:
 * - every old copy of a changed log is removed, wherever it was;
 * - the stored version is inserted when its time is inside the loaded range and it is
 *   visible (a note or a location); otherwise it appears when that period is loaded;
 * - deleted logs are removed.
 * Used by timeline-loader.svelte after LedgerStore's onLogSaved / onLogUpdate /
 * onLogsDeleted hooks, which run after the write succeeded.
 */
export const applyLogChanges = (
  logs: Array<NLog>,
  change: { upsert?: Array<NLog>; remove?: Array<string> },
  range: LoadedRange
): Array<NLog> => {
  const upsert = (change.upsert || []).filter(Boolean)
  const drop = new Set<string>([...(change.remove || []), ...upsert.map((l) => l._id)])
  const kept = logs.filter((l) => !drop.has(l._id))
  // A copy, so later changes to the editor's object never show unsaved values
  const added = upsert.map((l) => new NLog(l)).filter((l) => l.isValid() && inRange(l, range))
  return sortNewestFirst([...kept, ...added])
}
