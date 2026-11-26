/**
 * Exercise analytics from the structured entries on logs (pure).
 * Everything is converted to the tracker's current units. Volume (weight × reps, summed
 * over sets) only exists for exercises that have both weight and reps.
 */
import {
  convertDistance,
  convertWeight,
  entryTotals,
  formatClock,
  formatNumber,
  formatSet,
  readEntry,
  type ExerciseConfig,
  type ExerciseEntry,
  type ExerciseSet,
  type ExerciseTotals,
} from './exercise-model'

export type ExerciseSession = { logId: string; at: number; entry: ExerciseEntry; totals: ExerciseTotals }

const toUnits = (entry: ExerciseEntry, config: ExerciseConfig): ExerciseEntry => {
  const fw = entry.units?.weight || config.weightUnit
  const fd = entry.units?.distance || config.distanceUnit
  if (fw === config.weightUnit && fd === config.distanceUnit) return entry
  return {
    ...entry,
    units: { weight: entry.units.weight ? config.weightUnit : undefined, distance: entry.units.distance ? config.distanceUnit : undefined },
    items: entry.items.map((s) => ({
      ...s,
      ...(s.weight !== undefined ? { weight: Math.round(convertWeight(s.weight, fw, config.weightUnit) * 100) / 100 } : {}),
      ...(s.distance !== undefined ? { distance: Math.round(convertDistance(s.distance, fd, config.distanceUnit) * 1000) / 1000 } : {}),
    })),
  }
}

/** The tracker's entries among logs (by tracker id, or tag for entries whose tracker id changed), oldest first */
export const exerciseSessions = (logs: Array<any>, tracker: { id?: string; tag: string }, config: ExerciseConfig): Array<ExerciseSession> => {
  const out: Array<ExerciseSession> = []
  for (const log of logs || []) {
    const raw = readEntry(log?.exercise)
    if (!raw || !raw.items.length) continue
    if (raw.trackerId !== tracker.id && raw.tag !== tracker.tag) continue
    const entry = toUnits(raw, config)
    out.push({ logId: log._id, at: new Date(log.end).getTime(), entry, totals: entryTotals(entry) })
  }
  return out.sort((a, b) => a.at - b.at)
}

const dayKey = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

export type ExerciseSummary = {
  sessions: number
  days: number
  perWeek?: number
  sets: number
  reps?: number
  volume?: number
  distance?: number
  duration?: number
  maxWeight?: number
}

export const summarize = (sessions: Array<ExerciseSession>, config: ExerciseConfig, range?: { start: number; end: number }): ExerciseSummary => {
  const m = config.measures
  const sum = (k: keyof ExerciseTotals) => Math.round(sessions.reduce((a, s) => a + ((s.totals[k] as number) || 0), 0) * 100) / 100
  const s: ExerciseSummary = { sessions: sessions.length, days: new Set(sessions.map((x) => dayKey(x.at))).size, sets: sum('sets') }
  if (range && range.end > range.start) {
    const weeks = Math.max(1, (range.end - range.start) / (7 * 86400000))
    s.perWeek = Math.round((s.days / weeks) * 10) / 10
  }
  if (m.includes('reps')) s.reps = sum('reps')
  if (m.includes('weight') && m.includes('reps')) s.volume = sum('volume')
  if (m.includes('distance')) s.distance = sum('distance')
  if (m.includes('duration')) s.duration = sum('duration')
  if (m.includes('weight')) {
    const w = sessions.map((x) => x.totals.maxWeight).filter((v) => v !== undefined) as Array<number>
    if (w.length) s.maxWeight = Math.max(...w)
  }
  return s
}

export type ExerciseMetricId = 'topWeight' | 'volume' | 'reps' | 'bestReps' | 'duration' | 'distance' | 'pace'
export type ExerciseMetric = { id: ExerciseMetricId; label: string; lowerIsBetter?: boolean; format: (v: number) => string }

export const metricsFor = (config: ExerciseConfig): Array<ExerciseMetric> => {
  const m = config.measures
  const w = config.weightUnit
  const d = config.distanceUnit
  const out: Array<ExerciseMetric> = []
  if (m.includes('weight')) out.push({ id: 'topWeight', label: 'Top weight', format: (v) => `${formatNumber(v)} ${w}` })
  if (m.includes('weight') && m.includes('reps')) out.push({ id: 'volume', label: 'Volume', format: (v) => `${formatNumber(v, 0)} ${w}` })
  if (m.includes('reps')) out.push({ id: 'reps', label: 'Total reps', format: (v) => `${formatNumber(v, 0)}` })
  if (m.includes('reps') && config.sets) out.push({ id: 'bestReps', label: 'Best set reps', format: (v) => `${formatNumber(v, 0)}` })
  if (m.includes('distance')) out.push({ id: 'distance', label: 'Distance', format: (v) => `${formatNumber(v)} ${d}` })
  if (m.includes('duration')) out.push({ id: 'duration', label: 'Time', format: (v) => formatClock(v) })
  if (m.includes('distance') && m.includes('duration')) out.push({ id: 'pace', label: 'Pace', lowerIsBetter: true, format: (v) => `${formatClock(v)} /${d}` })
  return out
}

export const metricValue = (s: ExerciseSession, id: ExerciseMetricId): number | undefined => {
  const t = s.totals
  switch (id) {
    case 'topWeight':
      return t.maxWeight
    case 'volume':
      return t.volume
    case 'reps':
      return t.reps
    case 'bestReps':
      return s.entry.items.reduce((a, x) => Math.max(a, x.reps || 0), 0) || undefined
    case 'duration':
      return t.duration
    case 'distance':
      return t.distance
    case 'pace':
      return t.pace
  }
}

/** One point per session for a chart */
export const progression = (sessions: Array<ExerciseSession>, id: ExerciseMetricId): Array<{ at: number; value: number; logId: string }> =>
  sessions
    .map((s) => ({ at: s.at, value: metricValue(s, id) as number, logId: s.logId }))
    .filter((p) => p.value !== undefined && Number.isFinite(p.value) && p.value > 0)

export type PersonalRecord = { id: string; label: string; value: string; at: number; logId: string }

const bestBy = (sessions: Array<ExerciseSession>, pick: (s: ExerciseSession) => number | undefined, lower = false) => {
  let best: ExerciseSession | undefined
  let bestValue: number | undefined
  for (const s of sessions) {
    const v = pick(s)
    if (v === undefined || !Number.isFinite(v) || v <= 0) continue
    // Ties: the first time it was reached is the record
    if (bestValue === undefined || (lower ? v < bestValue : v > bestValue)) {
      best = s
      bestValue = v
    }
  }
  return best && bestValue !== undefined ? { session: best, value: bestValue } : undefined
}

/** The heaviest set (then the most reps at that weight) across sessions */
const heaviestSet = (sessions: Array<ExerciseSession>) => {
  let best: { session: ExerciseSession; set: ExerciseSet } | undefined
  for (const s of sessions)
    for (const set of s.entry.items) {
      if (set.weight === undefined) continue
      if (!best || set.weight > (best.set.weight as number) || (set.weight === best.set.weight && (set.reps || 0) > (best.set.reps || 0))) best = { session: s, set }
    }
  return best
}

export const personalRecords = (sessions: Array<ExerciseSession>, config: ExerciseConfig): Array<PersonalRecord> => {
  const m = config.measures
  const units = { weight: config.weightUnit, distance: config.distanceUnit }
  const out: Array<PersonalRecord> = []
  const add = (id: string, label: string, r: { session: ExerciseSession; value: number } | undefined, text: (v: number) => string) => {
    if (r) out.push({ id, label, value: text(r.value), at: r.session.at, logId: r.session.logId })
  }
  if (m.includes('weight')) {
    const h = heaviestSet(sessions)
    if (h) out.push({ id: 'heaviest', label: 'Heaviest set', value: formatSet(h.set, m, units), at: h.session.at, logId: h.session.logId })
  }
  if (m.includes('weight') && m.includes('reps')) add('volume', 'Most volume', bestBy(sessions, (s) => s.totals.volume), (v) => `${formatNumber(v, 0)} ${units.weight}`)
  if (m.includes('reps') && config.sets) add('bestReps', 'Most reps in a set', bestBy(sessions, (s) => metricValue(s, 'bestReps')), (v) => `${v} reps`)
  if (m.includes('reps')) add('reps', 'Most reps in a session', bestBy(sessions, (s) => s.totals.reps), (v) => `${v} reps`)
  if (m.includes('distance')) add('distance', 'Longest distance', bestBy(sessions, (s) => s.totals.distance), (v) => `${formatNumber(v)} ${units.distance}`)
  if (m.includes('duration'))
    add(
      'duration',
      config.sets ? 'Longest set' : 'Longest time',
      bestBy(sessions, (s) => (config.sets ? s.entry.items.reduce((a, x) => Math.max(a, x.duration || 0), 0) : s.totals.duration)),
      formatClock
    )
  if (m.includes('distance') && m.includes('duration')) add('pace', 'Fastest pace', bestBy(sessions, (s) => s.totals.pace, true), (v) => `${formatClock(v)} /${units.distance}`)
  return out
}
