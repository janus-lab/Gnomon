/**
 * Exercise trackers: configuration, entries and their arithmetic (pure, no storage, no UI).
 *
 * - An Exercise tracker is a normal tracker (trackers.json) with type 'exercise' and an
 *   `exercise` config: which measurements it uses (reps, weight, duration, distance),
 *   whether it is done in sets, its units and its defaults.
 * - An entry is one normal log. Its note holds the tracker tag with a main value plus a
 *   readable summary (`#curls(51) 3 × 17 reps, 10 kg`), so Timeline, search and the
 *   existing charts work; the structured sets are on the same log in `log.exercise`.
 * - Entries keep the units they were recorded in; statistics convert.
 */

export type ExerciseMeasure = 'reps' | 'weight' | 'duration' | 'distance'
export type WeightUnit = 'kg' | 'lb'
export type DistanceUnit = 'km' | 'mi'

export const MEASURES: Array<ExerciseMeasure> = ['reps', 'weight', 'distance', 'duration']

export type ExerciseDefaults = { sets?: number; reps?: number; weight?: number; duration?: number; distance?: number }

export type ExerciseConfig = {
  measures: Array<ExerciseMeasure>
  /** Logged as separate sets (curls, push-ups, plank) or as one activity (running) */
  sets: boolean
  weightUnit: WeightUnit
  distanceUnit: DistanceUnit
  defaults: ExerciseDefaults
  /** When the tracker became an Exercise tracker (ms); the earliest date analytics look at */
  since?: number
}

/** One set (or the single activity); duration in seconds, weight and distance in the entry's units */
export type ExerciseSet = { reps?: number; weight?: number; duration?: number; distance?: number }

export type ExerciseEntry = {
  v: 1
  trackerId: string
  tag: string
  measures: Array<ExerciseMeasure>
  sets: boolean
  units: { weight?: WeightUnit; distance?: DistanceUnit }
  items: Array<ExerciseSet>
  /** Workout session id, when recorded during a workout */
  workout?: string
}

export const EXERCISE_PRESETS: Array<{ id: string; label: string; example: string; measures: Array<ExerciseMeasure>; sets: boolean }> = [
  { id: 'weights', label: 'Weights', example: 'Curls, bench press', measures: ['reps', 'weight'], sets: true },
  { id: 'bodyweight', label: 'Bodyweight', example: 'Push-ups, pull-ups', measures: ['reps'], sets: true },
  { id: 'hold', label: 'Timed', example: 'Plank, wall sit', measures: ['duration'], sets: true },
  { id: 'cardio', label: 'Distance', example: 'Running, cycling', measures: ['distance', 'duration'], sets: false },
]

const BUILT_IN_DEFAULTS: Required<ExerciseDefaults> = { sets: 3, reps: 10, weight: 0, duration: 60, distance: 5 }
const LIMITS = { reps: 100000, weight: 10000, duration: 7 * 24 * 3600, distance: 100000, sets: 100 }

const num = (v: any): number | undefined => {
  if (v === '' || v === null || v === undefined) return undefined
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : undefined
}
const round = (n: number, digits: number) => {
  const f = Math.pow(10, digits)
  return Math.round(n * f) / f
}

/** A usable config from anything stored (unknown fields kept, wrong ones repaired) */
export const normalizeExerciseConfig = (raw: any): ExerciseConfig => {
  const src = raw && typeof raw === 'object' ? raw : {}
  let measures: Array<ExerciseMeasure> = Array.isArray(src.measures) ? MEASURES.filter((m) => src.measures.includes(m)) : []
  if (!measures.length) measures = ['reps', 'weight']
  const defaults: ExerciseDefaults = {}
  const d = src.defaults && typeof src.defaults === 'object' ? src.defaults : {}
  ;(['sets', 'reps', 'weight', 'duration', 'distance'] as const).forEach((k) => {
    const n = num(d[k])
    if (n !== undefined && n >= 0) defaults[k] = n
  })
  return {
    ...src,
    measures,
    sets: src.sets === undefined ? !measures.includes('distance') : src.sets === true,
    weightUnit: src.weightUnit === 'lb' ? 'lb' : 'kg',
    distanceUnit: src.distanceUnit === 'mi' ? 'mi' : 'km',
    defaults,
    since: typeof src.since === 'number' ? src.since : undefined,
  }
}

export const hasMeasure = (c: { measures: Array<ExerciseMeasure> }, m: ExerciseMeasure) => c.measures.includes(m)

/* ---------- units ---------- */

const KG_PER_LB = 0.45359237
const KM_PER_MI = 1.609344

export const convertWeight = (v: number, from: WeightUnit, to: WeightUnit) =>
  from === to ? v : from === 'kg' ? v / KG_PER_LB : v * KG_PER_LB
export const convertDistance = (v: number, from: DistanceUnit, to: DistanceUnit) =>
  from === to ? v : from === 'km' ? v / KM_PER_MI : v * KM_PER_MI

/** Weight step for the − / + buttons */
export const weightStep = (unit: WeightUnit) => (unit === 'kg' ? 2.5 : 5)

/* ---------- sets ---------- */

/** Keep only the measured fields, as clean numbers; undefined when nothing was entered */
export const cleanSet = (set: any, measures: Array<ExerciseMeasure>): ExerciseSet | undefined => {
  const out: ExerciseSet = {}
  measures.forEach((m) => {
    let n = num(set?.[m])
    if (n === undefined || n < 0) return
    n = Math.min(n, LIMITS[m])
    out[m] = m === 'reps' || m === 'duration' ? Math.round(n) : round(n, m === 'distance' ? 3 : 2)
  })
  // A set counts when one of its counting measurements is above zero (a weight alone is not a set)
  const counts = (out.reps || 0) > 0 || (out.duration || 0) > 0 || (out.distance || 0) > 0 || (measures.length === 1 && (out.weight || 0) > 0)
  return counts ? out : undefined
}

export const cleanSets = (sets: Array<any>, config: Pick<ExerciseConfig, 'measures' | 'sets'>): Array<ExerciseSet> => {
  const clean = (sets || []).map((s) => cleanSet(s, config.measures)).filter(Boolean) as Array<ExerciseSet>
  return config.sets ? clean.slice(0, LIMITS.sets) : clean.slice(0, 1)
}

/** One set filled from the tracker's defaults */
export const defaultSet = (config: ExerciseConfig): ExerciseSet => {
  const d = { ...BUILT_IN_DEFAULTS, ...config.defaults }
  const s: ExerciseSet = {}
  config.measures.forEach((m) => {
    if (m === 'weight') s.weight = config.defaults.weight
    else s[m] = d[m]
  })
  return s
}

/**
 * The sets the logger starts with: the previous session when there is one (converted to
 * the tracker's current units, only its current measurements), otherwise the defaults.
 */
export const startingSets = (config: ExerciseConfig, previous?: ExerciseEntry | null, useDefaults = false): Array<ExerciseSet> => {
  if (previous && !useDefaults && Array.isArray(previous.items) && previous.items.length) {
    const fromW = previous.units?.weight || config.weightUnit
    const fromD = previous.units?.distance || config.distanceUnit
    const items = previous.items.map((p) => {
      const s: ExerciseSet = {}
      config.measures.forEach((m) => {
        let v = p[m]
        if (v === undefined) v = defaultSet(config)[m]
        else if (m === 'weight') v = round(convertWeight(v, fromW, config.weightUnit), 2)
        else if (m === 'distance') v = round(convertDistance(v, fromD, config.distanceUnit), 3)
        if (v !== undefined) s[m] = v
      })
      return s
    })
    return config.sets ? items : items.slice(0, 1)
  }
  const n = config.sets ? Math.max(1, Math.min(LIMITS.sets, Math.round(config.defaults.sets ?? BUILT_IN_DEFAULTS.sets))) : 1
  return Array.from({ length: n }, () => defaultSet(config))
}

/** A new set for "Add set": a copy of the last one (or the defaults) */
export const nextSet = (config: ExerciseConfig, sets: Array<ExerciseSet>): ExerciseSet =>
  sets.length ? { ...sets[sets.length - 1] } : defaultSet(config)

/* ---------- entries ---------- */

export const makeEntry = (tracker: { id: string; tag: string }, config: ExerciseConfig, items: Array<ExerciseSet>, workout?: string): ExerciseEntry => {
  const entry: ExerciseEntry = {
    v: 1,
    trackerId: tracker.id,
    tag: tracker.tag,
    measures: [...config.measures],
    sets: config.sets,
    units: {},
    items: cleanSets(items, config),
  }
  if (hasMeasure(config, 'weight')) entry.units.weight = config.weightUnit
  if (hasMeasure(config, 'distance')) entry.units.distance = config.distanceUnit
  if (workout) entry.workout = workout
  return entry
}

/** A stored entry in a usable shape, or undefined */
export const readEntry = (raw: any): ExerciseEntry | undefined => {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return undefined
  const measures = Array.isArray(raw.measures) ? MEASURES.filter((m) => raw.measures.includes(m)) : []
  if (!measures.length) return undefined
  const items = raw.items.map((s: any) => cleanSet(s, measures)).filter(Boolean)
  return { ...raw, measures, sets: raw.sets !== false, units: raw.units || {}, items }
}

export type ExerciseTotals = {
  sets: number
  reps?: number
  /** Weight × reps summed over sets (only for exercises with both) */
  volume?: number
  maxWeight?: number
  /** The heaviest set (then most reps); for unweighted: most reps, longest, farthest */
  bestSet?: ExerciseSet
  duration?: number
  distance?: number
  /** Seconds per distance unit */
  pace?: number
}

const better = (a: ExerciseSet, b: ExerciseSet, measures: Array<ExerciseMeasure>): boolean => {
  const order: Array<ExerciseMeasure> = measures.includes('weight')
    ? ['weight', 'reps', 'duration', 'distance']
    : measures.includes('reps')
      ? ['reps', 'duration', 'distance']
      : measures.includes('distance')
        ? ['distance', 'duration']
        : ['duration']
  for (const m of order) {
    const x = a[m] ?? -1
    const y = b[m] ?? -1
    if (x !== y) return x > y
  }
  return false
}

export const entryTotals = (entry: Pick<ExerciseEntry, 'measures' | 'items'>): ExerciseTotals => {
  const m = entry.measures
  const items = entry.items || []
  const t: ExerciseTotals = { sets: items.length }
  const sum = (k: ExerciseMeasure) => round(items.reduce((a, s) => a + (s[k] || 0), 0), 3)
  if (m.includes('reps')) t.reps = sum('reps')
  if (m.includes('duration')) t.duration = sum('duration')
  if (m.includes('distance')) t.distance = sum('distance')
  if (m.includes('weight')) {
    const ws = items.map((s) => s.weight).filter((w) => w !== undefined) as Array<number>
    if (ws.length) t.maxWeight = Math.max(...ws)
    if (m.includes('reps')) t.volume = round(items.reduce((a, s) => a + (s.weight || 0) * (s.reps || 0), 0), 2)
  }
  items.forEach((s) => {
    if (!t.bestSet || better(s, t.bestSet, m)) t.bestSet = s
  })
  if (t.distance && t.duration) t.pace = Math.round(t.duration / t.distance)
  return t
}

/**
 * The number written in the note (`#tag(value)`), which Nomie's normal charts and today's
 * button value use: total reps; otherwise distance; otherwise time; otherwise top weight.
 */
export const primaryMeasure = (config: Pick<ExerciseConfig, 'measures'>): ExerciseMeasure =>
  hasMeasure(config, 'reps') ? 'reps' : hasMeasure(config, 'distance') ? 'distance' : hasMeasure(config, 'duration') ? 'duration' : 'weight'

export const primaryValue = (entry: Pick<ExerciseEntry, 'measures' | 'items'>): number => {
  const t = entryTotals(entry)
  switch (primaryMeasure(entry)) {
    case 'reps':
      return t.reps || 0
    case 'distance':
      return t.distance || 0
    case 'duration':
      return t.duration || 0
    default:
      return t.maxWeight || 0
  }
}

/**
 * How Nomie combines a day's entries of this exercise (tracker math: 'sum' | 'mean').
 * Reps, distance and time add up. A weight-only exercise's note value is the top weight
 * of the entry: adding those made two 80 kg entries show 160 kg on the Track button, in
 * Goals and in the default charts. The day's mean keeps a weight a weight (80 + 90 -> 85;
 * Dash's 'top weight' measure still shows the day's best, 90).
 */
export const primaryMath = (config: Pick<ExerciseConfig, 'measures'>): 'sum' | 'mean' =>
  primaryMeasure(config) === 'weight' ? 'mean' : 'sum'

/** The tracker's unit of measure (uom.config keys) for its main value */
export const primaryUom = (config: ExerciseConfig): string => {
  switch (primaryMeasure(config)) {
    case 'reps':
      return 'reps'
    case 'distance':
      return config.distanceUnit === 'mi' ? 'mile' : 'km'
    case 'duration':
      return 'timer'
    default:
      return config.weightUnit === 'lb' ? 'pound' : 'kg'
  }
}

/* ---------- text ---------- */

export const formatClock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export const formatNumber = (n: number | undefined, digits = 2): string => {
  if (n === undefined || n === null || !Number.isFinite(n)) return ''
  return String(round(n, digits))
}

const unitLabel = (m: ExerciseMeasure, units: ExerciseEntry['units']) =>
  m === 'weight' ? ` ${units.weight || 'kg'}` : m === 'distance' ? ` ${units.distance || 'km'}` : m === 'reps' ? ' reps' : ''

export const formatMeasure = (m: ExerciseMeasure, v: number | undefined, units: ExerciseEntry['units']): string => {
  if (v === undefined) return ''
  if (m === 'duration') return formatClock(v)
  return `${formatNumber(v, m === 'distance' ? 2 : 2)}${unitLabel(m, units)}`
}

/** A set as a short chip: "17 × 10 kg", "1:00", "5.2 km · 28:30" */
export const formatSet = (s: ExerciseSet, measures: Array<ExerciseMeasure>, units: ExerciseEntry['units']): string => {
  if (measures.includes('reps') && measures.includes('weight')) {
    const rest = measures.filter((m) => m !== 'reps' && m !== 'weight').map((m) => formatMeasure(m, s[m], units)).filter(Boolean)
    const head = s.weight !== undefined ? `${s.reps ?? 0} × ${formatMeasure('weight', s.weight, units)}` : `${s.reps ?? 0} reps`
    return [head, ...rest].join(' · ')
  }
  return measures.map((m) => formatMeasure(m, s[m], units)).filter(Boolean).join(' · ')
}

/**
 * The readable part of the note after `#tag(value)`. Only letters, digits and
 * punctuation that Nomie's note parser treats as text (no # @ + ^ and no brackets).
 */
export const summaryText = (entry: Pick<ExerciseEntry, 'measures' | 'items' | 'units' | 'sets'>): string => {
  const items = entry.items || []
  if (!items.length) return ''
  const m = entry.measures
  const t = entryTotals(entry)
  if (!entry.sets) {
    const parts = m.map((k) => formatMeasure(k, items[0][k], entry.units)).filter(Boolean)
    let text = parts.join(' in ')
    if (t.pace && m.includes('distance')) text += `, ${formatClock(t.pace)} per ${entry.units.distance || 'km'}`
    return text
  }
  const same = (k: ExerciseMeasure) => items.every((s) => s[k] === items[0][k])
  const all = (k: ExerciseMeasure) => items.map((s) => (k === 'duration' ? formatClock(s[k] || 0) : formatNumber(s[k] ?? 0))).join('/')
  const describe = (k: ExerciseMeasure) => {
    if (same(k)) return items[0][k] === undefined ? '' : formatMeasure(k, items[0][k], entry.units)
    return `${all(k)}${unitLabel(k, entry.units)}`
  }
  const allSame = m.every(same)
  const parts = m.map(describe).filter(Boolean)
  if (allSame) return `${items.length} × ${parts.join(', ')}`
  return `${items.length} sets, ${parts.join(', ')}`
}

/** The note text for an entry, built like any tracker's: `#tag(value) summary` */
export const entryNoteChunk = (tag: string, entry: ExerciseEntry): string => {
  const summary = summaryText(entry)
  return `#${tag}(${formatNumber(primaryValue(entry), 3)})${summary ? ` ${summary}` : ''}`
}

export const describeConfig = (c: ExerciseConfig): string => {
  const names: Record<ExerciseMeasure, string> = { reps: 'reps', weight: c.weightUnit, duration: 'time', distance: c.distanceUnit }
  return `${c.sets ? 'Sets of ' : ''}${c.measures.map((m) => names[m]).join(' + ')}`
}
