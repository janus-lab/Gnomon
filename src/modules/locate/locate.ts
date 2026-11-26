/**
 * Device location for "Location Lookup" (Settings > Features, on by default).
 *
 * Saving an entry must never wait for a new GPS/network fix (CLAUDE.md I23). In the
 * Android WebView, navigator.geolocation waits for a brand new fix on every request
 * (Chromium's platform provider ignores the position Android already has): 2-3 s per
 * save, or a 3 s timeout, in Preview 3. So:
 *
 * - quickLocation():   a position no older than 2 minutes, without waiting: this module's
 *                      cache, else (Android) the position Android already has.
 * - refreshLocation(): one new fix (Android: NomieLocation, LocationPlugin.java; web:
 *                      navigator.geolocation), one at a time, cached when it arrives.
 * - warmLocation():    refresh in the background unless the cache is younger than a minute
 *                      (app start, coming back to the app, after saves).
 * - locate():          for screens that can wait (log editor, map, plugins): quick, else
 *                      a new fix within 3 s, as before.
 *
 * The cache format in localStorage ("loc-cache") is unchanged.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'
const LOC_CACHE_KEY = 'loc-cache'

/** A position younger than this is used for a new entry as it is (same age as before) */
export const LOCATION_FRESH_MS = 1000 * 60 * 2
/** A cached position younger than this needs no background refresh */
const WARM_MS = 1000 * 60
/** How long a new fix may take (in the background: nothing waits for it) */
const FIX_TIMEOUT_MS = 15000
/** locate(): how long callers that wait for a position wait (as before) */
const LOCATE_WAIT_MS = 3000
/** lastKnown is a quick native call; never let a stuck bridge hold a save */
const LAST_KNOWN_WAIT_MS = 300

export type LocationLookupResponse = {
  time: number
  latitude: number
  longitude: number
}

type NativePosition = { available?: boolean; permission?: boolean; latitude?: number; longitude?: number; ageMs?: number }
type NomieLocationPlugin = {
  lastKnown(): Promise<NativePosition>
  current(options: { timeoutMs: number; prompt?: boolean }): Promise<NativePosition>
}
const NomieLocation = registerPlugin<NomieLocationPlugin>('NomieLocation')
const native = () => Capacitor.isNativePlatform()

const withTimeout = <T>(p: Promise<T>, ms: number, message: string): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject({ code: 3, message }), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e))
    )
  })

const writeCache = (pos: LocationLookupResponse) => {
  try {
    localStorage.setItem(
      LOC_CACHE_KEY,
      JSON.stringify({ ...pos, lat: pos.latitude, lng: pos.longitude })
    )
  } catch (e) {
    // a full localStorage only costs the cache
  }
}

/** The cached position if it is no older than maxAgeMs, else null. Synchronous. */
export const getCachedLocation = (maxAgeMs = LOCATION_FRESH_MS): LocationLookupResponse | null => {
  try {
    const c = JSON.parse(localStorage.getItem(LOC_CACHE_KEY) || 'null')
    if (!c || typeof c.latitude !== 'number' || typeof c.longitude !== 'number' || typeof c.time !== 'number') return null
    const age = Date.now() - c.time
    // a position "from the future" (clock changed) is not trusted
    if (age > maxAgeMs || age < -60000) return null
    return { time: c.time, latitude: c.latitude, longitude: c.longitude }
  } catch (e) {
    return null
  }
}

const fromNative = (r: NativePosition): LocationLookupResponse | null =>
  r && r.available && typeof r.latitude === 'number' && typeof r.longitude === 'number'
    ? { time: Date.now() - Math.max(0, r.ageMs || 0), latitude: r.latitude, longitude: r.longitude }
    : null

/**
 * A position no older than maxAgeMs, without waiting for a new fix (resolves null when
 * there is none). Takes a few ms on Android, nothing on the web.
 */
export const quickLocation = async (maxAgeMs = LOCATION_FRESH_MS): Promise<LocationLookupResponse | null> => {
  const cached = getCachedLocation(maxAgeMs)
  if (cached || !native()) return cached
  try {
    const pos = fromNative(await withTimeout(NomieLocation.lastKnown(), LAST_KNOWN_WAIT_MS, 'lastKnown too slow'))
    if (pos && Date.now() - pos.time <= maxAgeMs) {
      writeCache(pos)
      return pos
    }
  } catch (e) {
    console.warn('Last known position unavailable', (e as any)?.message || e)
  }
  return null
}

const webFix = (): Promise<LocationLookupResponse> =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject({ message: 'No geolocation service found' })
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ time: Date.now(), latitude: p.coords.latitude, longitude: p.coords.longitude }),
      reject,
      { timeout: FIX_TIMEOUT_MS, maximumAge: LOCATION_FRESH_MS }
    )
  })

const nativeFix = async (prompt: boolean): Promise<LocationLookupResponse> => {
  const pos = fromNative(await NomieLocation.current({ timeoutMs: FIX_TIMEOUT_MS, prompt }))
  if (!pos) throw { message: 'No position available' }
  return pos
}

let inflight: Promise<LocationLookupResponse> | null = null
/**
 * One new fix; concurrent callers share it. Cached when it arrives.
 * prompt: on Android, ask for the location permission if it is missing.
 */
export const refreshLocation = (options: { prompt?: boolean } = {}): Promise<LocationLookupResponse> => {
  if (inflight) return inflight
  // Backstop: even if the platform never answers, the request ends (and nothing waiting
  // for it, such as entries waiting for their position, is stuck)
  const fix = withTimeout(native() ? nativeFix(!!options.prompt) : webFix(), FIX_TIMEOUT_MS + 5000, 'No position')
  const p = fix.then((pos) => {
    writeCache(pos)
    return pos
  })
  inflight = p
  const clear = () => {
    if (inflight === p) inflight = null
  }
  p.then(clear, clear)
  return p
}

/**
 * Refresh in the background unless the cache is younger than a minute. Never throws.
 * Android: a position Android already has from the last minute (another app, a recent fix)
 * is used as it is: reading it costs nothing, a new fix wakes the location hardware. This
 * runs on every return to the app (round 10, CLAUDE.md I35).
 */
export const warmLocation = (options: { prompt?: boolean } = {}): void => {
  if (getCachedLocation(WARM_MS)) return
  const refresh = () => {
    refreshLocation(options).catch((e) => console.warn('Location refresh failed', (e as any)?.message || e))
  }
  if (!native()) return refresh()
  quickLocation(WARM_MS).then((pos) => {
    if (!pos) refresh()
  }, refresh)
}

/** For screens that can wait for a position: quick, else a new fix within 3 s */
export default async (): Promise<LocationLookupResponse> => {
  const quick = await quickLocation()
  if (quick) return quick
  // the fix keeps running after the 3 s and is cached for the next caller
  return withTimeout(refreshLocation(), LOCATE_WAIT_MS, 'Timeout expired')
}
