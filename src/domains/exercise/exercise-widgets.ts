/**
 * Dashboard widgets for exercises and workouts.
 *
 * The existing widgets (Display Value, Bar/Line Chart, Min / Max) draw a TrackableUsage:
 * values + dates + a trackable that formats and tallies them. For an Exercise tracker the
 * note value is only its main measurement (total reps, km…), so a widget can choose what to
 * show instead (widget.data.exerciseMetric): the same usage shape is built from the sets on
 * each log, with a stand-in tracker whose unit and tally fit the measure (top weight per day
 * is the heaviest, not a sum; pace is an average). Every widget then works unchanged.
 *
 * The Workouts widget (type 'workouts') does the same for finished workouts: one value per
 * workout (its duration in seconds, unit timer), optionally of one routine.
 */
import dayjs from 'dayjs'
import TrackerClass from '../../modules/tracker/TrackerClass'
import { Trackable } from '../trackable/Trackable.class'
import { TrackableUsage } from '../usage/trackable-usage.class'
import { normalizeExerciseConfig, type ExerciseConfig } from './exercise-model'
import { exerciseSessions, metricValue, metricsFor, type ExerciseMetricId, type ExerciseSession } from './exercise-stats'
import { elapsedMs, pastSessions, type ExerciseFile } from './workout-model'

export type WidgetMetricId = ExerciseMetricId | 'sets'
export type WidgetMetric = { id: WidgetMetricId; label: string }

/** What a widget can show for this exercise (only what it measures) */
export const widgetMetricsFor = (config: ExerciseConfig): Array<WidgetMetric> => {
  const list: Array<WidgetMetric> = metricsFor(config).map((m) => ({ id: m.id, label: m.label }))
  if (config.sets) list.splice(Math.min(list.length, 1), 0, { id: 'sets', label: 'Sets' })
  return list
}

const tally = (id: WidgetMetricId): 'sum' | 'mean' | 'max' => (id === 'topWeight' || id === 'bestReps' ? 'max' : id === 'pace' ? 'mean' : 'sum')

const unitOf = (id: WidgetMetricId, config: ExerciseConfig): string => {
  switch (id) {
    case 'topWeight':
    case 'volume':
      return config.weightUnit === 'lb' ? 'pound' : 'kg'
    case 'distance':
      return config.distanceUnit === 'mi' ? 'mile' : 'km'
    case 'duration':
    case 'pace':
      return 'timer'
    case 'reps':
    case 'bestReps':
      return 'reps'
    default:
      return 'num'
  }
}

const valueOf = (s: ExerciseSession, id: WidgetMetricId): number | undefined => (id === 'sets' ? s.totals.sets : metricValue(s, id))

/** A stand-in tracker that formats and tallies the measure (never stored) */
export const metricTrackable = (tracker: TrackerClass, id: WidgetMetricId): Trackable => {
  const config = normalizeExerciseConfig(tracker.exercise)
  const label = widgetMetricsFor(config).find((m) => m.id === id)?.label || id
  const stand = new TrackerClass({ ...(tracker as any), type: 'value', exercise: undefined, uom: unitOf(id, config), math: tally(id), max: undefined } as any)
  stand.label = `${tracker.label} · ${label}`
  return new Trackable({ type: 'tracker', tracker: stand } as any)
}

/**
 * Usage of one measure of an Exercise tracker over logs (already filtered to the tracker
 * and the widget's time frame). Logs without sets (typed in the note) have no measure and
 * are left out. Undefined when nothing in the period has the measure.
 */
export const exerciseMetricUsage = (logs: Array<any>, tracker: TrackerClass, id: WidgetMetricId): TrackableUsage | undefined => {
  const config = normalizeExerciseConfig(tracker.exercise)
  if (!widgetMetricsFor(config).some((m) => m.id === id)) return undefined
  const byId = new Map(logs.map((l) => [l._id, l]))
  const values: Array<number> = []
  const dates: Array<any> = []
  const hours: Array<number> = []
  const used: Array<any> = []
  for (const s of exerciseSessions(logs, tracker, config)) {
    const v = valueOf(s, id)
    if (v === undefined || !Number.isFinite(v)) continue
    values.push(v)
    dates.push(dayjs(s.at))
    hours.push(new Date(s.at).getHours())
    used.push(byId.get(s.logId))
  }
  if (!values.length) return undefined
  const trackable = metricTrackable(tracker, id)
  const usage = new TrackableUsage({ trackable, values, dates, hours, logs: used, positivity: values.map(() => 0) } as any)
  usage.displayValue = trackable.formatValue(trackable.tallyValues(values))
  ;(usage as any).metric = id
  return usage
}

/** A stand-in Timer tracker for the Workouts widget (named after the routine, if one) */
export const workoutsTrackable = (label: string, color?: string, emoji?: string): Trackable =>
  new Trackable({ type: 'tracker', tracker: new TrackerClass({ tag: 'workouts', label, type: 'value', uom: 'timer', math: 'sum', color, emoji: emoji || '🏋️' } as any) } as any)

export type WorkoutsSummary = { count: number; total: number; average: number; longest: number; usage?: TrackableUsage }

/** Finished workouts ending in [start, end], of one routine or all; durations in seconds */
export const workoutsSummary = (
  file: ExerciseFile,
  range: { start: number; end: number },
  options: { routineId?: string; trackable?: Trackable } = {}
): WorkoutsSummary => {
  const sessions = pastSessions(file)
    .filter((s) => (s.endedAt as number) >= range.start && (s.endedAt as number) <= range.end)
    .filter((s) => !options.routineId || s.routineId === options.routineId)
    .sort((a, b) => (a.endedAt as number) - (b.endedAt as number))
  const secs = sessions.map((s) => Math.round(elapsedMs(s, s.endedAt as number) / 1000))
  const total = secs.reduce((a, b) => a + b, 0)
  const out: WorkoutsSummary = { count: sessions.length, total, average: sessions.length ? Math.round(total / sessions.length) : 0, longest: secs.length ? Math.max(...secs) : 0 }
  if (sessions.length) {
    const trackable = options.trackable || workoutsTrackable('Workouts')
    out.usage = new TrackableUsage({
      trackable,
      values: secs,
      dates: sessions.map((s) => dayjs(s.endedAt)),
      hours: sessions.map((s) => new Date(s.startedAt).getHours()),
      logs: [],
      positivity: secs.map(() => 0),
    } as any)
    out.usage.displayValue = trackable.formatValue(total)
  }
  return out
}
