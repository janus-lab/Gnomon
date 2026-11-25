import Location from '../locations/LocationClass'
import type NLog from '../nomie-log/nomie-log'

import { findNearestLocationHeavy } from '../locations/LocationStore'
import { quickLocation, refreshLocation, warmLocation, type LocationLookupResponse } from '../../modules/locate/locate'
import { getRawPrefs } from '../preferences/Preferences'

/** The location fields of a log */
export type LogLocation = { lat: number; lng: number; location?: string }

/** Logs saved without a position because none was known yet (see logAppendLocationIfNeeded) */
const awaitingLocation = new WeakSet<NLog>()

/** A position as log fields, named after a saved location close by */
export const toLogLocation = (pos: LocationLookupResponse): LogLocation => {
  const location = new Location({ lat: pos.latitude, lng: pos.longitude })
  const nearest = findNearestLocationHeavy(location)
  return { lat: location.lat, lng: location.lng, location: nearest && nearest.name ? nearest.name : location.name }
}

/**
 * "Location Lookup" for a new log. Never waits for a new fix (CLAUDE.md I23):
 * - a position from the last 2 minutes (cache, or the one Android already has) is
 *   added at once;
 * - otherwise the log is saved without it and marked: saveLog then asks
 *   LedgerStore to add the position as soon as a new fix arrives
 *   (needsLocationAfterSave / whenLocated).
 * A log that already has a position keeps it.
 * @param {NLog} log - The log we're appending the location to
 * @returns A Promise that resolves to the log
 */
export async function logAppendLocationIfNeeded(log: NLog): Promise<NLog> {
  if (!getRawPrefs().alwaysLocate || log.lat) return log
  try {
    const pos = await quickLocation()
    if (pos) {
      const loc = toLogLocation(pos)
      log.lat = loc.lat
      log.lng = loc.lng
      log.location = loc.location
      // keep the position current for the next save
      warmLocation()
      return log
    }
  } catch (e) {
    console.error(`Non-fatal location error`, (e as any)?.message)
  }
  awaitingLocation.add(log)
  return log
}

/** Carry the mark over to a copy of the log (prepareLogForSave returns a new object) */
export const markAwaitingLocation = (log: NLog): void => {
  awaitingLocation.add(log)
}

/** True when this log was saved without a position that should be added later */
export const needsLocationAfterSave = (log: NLog): boolean => awaitingLocation.has(log)

/** Resolves with the next position as log fields (a fresh cached one at once). Rejects if none comes. */
export const whenLocated = async (): Promise<LogLocation> => {
  const quick = await quickLocation()
  return toLogLocation(quick || (await refreshLocation()))
}
