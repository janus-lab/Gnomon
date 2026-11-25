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

export type SaveTiming = {
  at: number
  kind: string
  prepare: number
  write: number
  shown: number
  total: number
  bookSize: number
  /** Milliseconds per step of the save, in order (see SAVE_STEPS) */
  steps?: Record<string, number>
  /** Location Lookup: off, position added at once, or added after saving (none known yet) */
  location?: SaveLocationMode
}
export type SaveLocationMode = 'off' | 'now' | 'later'
export type SaveTimingMarks = {
  kind: string
  start: number
  writeStart?: number
  written?: number
  bookSize?: number
  /** performance.now() at each step mark, in the order they happened */
  marks?: Array<[string, number]>
  location?: SaveLocationMode
}

/**
 * Steps of a save, in order. Each mark ends the step of the same name.
 * input: browser received the touch until Nomie's handler ran (main thread busy)
 * build: tracker note built (tags, value, included tags)
 * take: capture box emptied and turned into a log
 * locate: location lookup ("always locate" only; never waits for a new fix, I23)
 * score: positivity score of the note
 * prepare: log cleaned for storage
 * queue: waiting for an earlier write to finish (ledger lock)
 * read: latest stored book read (IndexedDB)
 * write: book written (IndexedDB)
 * state: in-memory ledger updated (and everything subscribed to it)
 * after: last-used values, "Saved" message, save hooks (timeline etc.)
 * paint: until the next frame with the result is on screen
 */
export const SAVE_STEPS = ['input', 'build', 'take', 'locate', 'score', 'prepare', 'queue', 'read', 'write', 'state', 'after', 'paint'] as const

/** Record that a step of the save ended now. No-op without timing marks. */
export const markSaveStep = (marks: SaveTimingMarks | undefined, step: (typeof SAVE_STEPS)[number], at = performance.now()) => {
  if (!marks) return
  ;(marks.marks = marks.marks || []).push([step, at])
}

/** Step durations from the marks: each step lasts from the previous mark (or the start) to its own mark */
export const stepsFromMarks = (marks: SaveTimingMarks): Record<string, number> => {
  const steps: Record<string, number> = {}
  let previous = marks.start
  for (const [step, at] of marks.marks || []) {
    if (step === 'input') {
      // The input step ends at the start (the handler): its mark holds the event's own time
      steps.input = Math.max(0, Math.round(marks.start - at))
      continue
    }
    steps[step] = Math.round((steps[step] || 0) + Math.max(0, at - previous))
    previous = at
  }
  return steps
}

const read = (): Array<SaveTiming> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]')
  } catch (e) {
    return []
  }
}

export const startSaveTiming = (kind: string, start = performance.now(), eventTime?: number): SaveTimingMarks => {
  const marks: SaveTimingMarks = { kind, start }
  // Event.timeStamp uses the same clock as performance.now(); ignore values that cannot be right
  if (typeof eventTime === 'number' && eventTime > 0 && eventTime <= start && start - eventTime < 10000) {
    marks.marks = [['input', eventTime]]
  }
  return marks
}

/** Call after the "Saved" message was shown: records once the next frame is painted */
export const finishSaveTiming = (marks: SaveTimingMarks | undefined) => {
  if (!marks?.written || typeof requestAnimationFrame === 'undefined') return
  requestAnimationFrame(() =>
    setTimeout(() => {
      const shownAt = performance.now()
      markSaveStep(marks, 'paint', shownAt)
      const entry: SaveTiming = {
        at: Date.now(),
        kind: marks.kind,
        prepare: Math.round(marks.writeStart - marks.start),
        write: Math.round(marks.written - marks.writeStart),
        shown: Math.round(shownAt - marks.written),
        total: Math.round(shownAt - marks.start),
        bookSize: marks.bookSize || 0,
        steps: stepsFromMarks(marks),
        ...(marks.location ? { location: marks.location } : {}),
      }
      // Input delay belongs to the total the user feels
      if (entry.steps.input) entry.total += entry.steps.input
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
    const withSteps = list.filter((e) => e.steps)
    const steps = SAVE_STEPS.filter((step) => withSteps.some((e) => step in e.steps)).map((step) => {
      const values = withSteps.map((e) => e.steps[step] || 0)
      return { step, median: percentile(values, 50), p95: percentile(values, 95) }
    })
    const located = { off: 0, now: 0, later: 0 }
    for (const e of list) if (e.location) located[e.location]++
    return {
      kind,
      count: list.length,
      located,
      prepare: stat('prepare'),
      write: stat('write'),
      shown: stat('shown'),
      total: stat('total'),
      bookSize: stat('bookSize'),
      steps,
    }
  })
}

export const saveTimingsReport = (): string => {
  const rows = summarizeSaveTimings()
  if (!rows.length) return 'No saves measured yet. Save a few entries, then look again.'
  const ms = (s: { median: number; p95: number }) => `${s.median} / ${s.p95} ms`
  return rows
    .map(
      (r) =>
        `**${r.kind}**, ${r.count} saves (median / 95th percentile)\n\n- **tap to "Saved" on screen: ${ms(r.total)}**\n- tap to write start: ${ms(r.prepare)}\n- write: ${ms(r.write)}\n- write to "Saved" on screen: ${ms(r.shown)}\n- logs in that 10-day book: ${r.bookSize.median} / ${r.bookSize.p95}` +
        (r.located.now + r.located.later + r.located.off
          ? `\n- location: added at once ${r.located.now}, added after saving ${r.located.later}, lookup off ${r.located.off}`
          : '') +
        (r.steps.length ? `\n\nSteps:\n${r.steps.map((s) => `- ${s.step}: ${s.median} / ${s.p95} ms`).join('\n')}` : '')
    )
    .join('\n\n')
}

export const clearSaveTimings = () => localStorage.removeItem(KEY)
