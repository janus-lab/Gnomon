/**
 * Save timings, measured on the device that runs the app (Settings > Data > Save timings).
 *
 * For each save from a tracker tap or the capture box:
 * - prepare: tap until the write starts (location lookup if "always locate" is on,
 *   scoring, waiting for an earlier write)
 * - write: reading the latest stored book and writing it (IndexedDB)
 * - shown: write done until the "Saved" message has been painted
 * - total: tap until the "Saved" message is on screen
 * The last 200 are kept in localStorage. Nothing leaves the device.
 */
const KEY = 'nomie-save-timings'
const MAX = 200

export type SaveTiming = { at: number; kind: string; prepare: number; write: number; shown: number; total: number; bookSize: number }
export type SaveTimingMarks = { kind: string; start: number; writeStart?: number; written?: number; bookSize?: number }

const read = (): Array<SaveTiming> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]')
  } catch (e) {
    return []
  }
}

export const startSaveTiming = (kind: string, start = performance.now()): SaveTimingMarks => ({ kind, start })

/** Call after the "Saved" message was shown: records once the next frame is painted */
export const finishSaveTiming = (marks: SaveTimingMarks | undefined) => {
  if (!marks?.written || typeof requestAnimationFrame === 'undefined') return
  requestAnimationFrame(() =>
    setTimeout(() => {
      const shownAt = performance.now()
      const entry: SaveTiming = {
        at: Date.now(),
        kind: marks.kind,
        prepare: Math.round(marks.writeStart - marks.start),
        write: Math.round(marks.written - marks.writeStart),
        shown: Math.round(shownAt - marks.written),
        total: Math.round(shownAt - marks.start),
        bookSize: marks.bookSize || 0,
      }
      try {
        localStorage.setItem(KEY, JSON.stringify([...read(), entry].slice(-MAX)))
      } catch (e) {
        // diagnostics only
      }
    }, 0)
  )
}

const percentile = (values: Array<number>, p: number) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
}

export const summarizeSaveTimings = (entries: Array<SaveTiming> = read()) => {
  const kinds = Array.from(new Set(entries.map((e) => e.kind)))
  return kinds.map((kind) => {
    const list = entries.filter((e) => e.kind === kind)
    const stat = (k: keyof SaveTiming) => ({ median: percentile(list.map((e) => e[k] as number), 50), p95: percentile(list.map((e) => e[k] as number), 95) })
    return { kind, count: list.length, prepare: stat('prepare'), write: stat('write'), shown: stat('shown'), total: stat('total'), bookSize: stat('bookSize') }
  })
}

export const saveTimingsReport = (): string => {
  const rows = summarizeSaveTimings()
  if (!rows.length) return 'No saves measured yet. Save a few entries, then look again.'
  const ms = (s: { median: number; p95: number }) => `${s.median} / ${s.p95} ms`
  return rows
    .map(
      (r) =>
        `**${r.kind}**, ${r.count} saves (median / 95th percentile)\n\n- tap to write start: ${ms(r.prepare)}\n- write: ${ms(r.write)}\n- write to "Saved" on screen: ${ms(r.shown)}\n- **tap to "Saved" on screen: ${ms(r.total)}**\n- logs in that 10-day book: ${r.bookSize.median} / ${r.bookSize.p95}`
    )
    .join('\n\n')
}

export const clearSaveTimings = () => localStorage.removeItem(KEY)
