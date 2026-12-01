/**
 * Recording a planned activity = using the tracker exactly as on the Track screen.
 *
 * The tracker's own input opens (getTrackerInputAsString, the same function a tap
 * on Track uses), and its result is saved with the normal saveLog:
 * - tick: no input; one tap saves "#tag" (with the tracker's default value);
 * - value, range, note, picker, habit: the tracker's input screen; Save records;
 * - timer: the tracker's timer screen. Start keeps the timer running (shown on the
 *   card); open it again, Stop, Save records the measured time;
 * - "Insert" (add to the note box) behaves as on Track: the text goes to the note
 *   box and nothing is recorded yet (one-tap trackers save, as they do on Track).
 * Only after saveLog reports the log as stored is the day marked done, with the
 * log's id. If the input is dismissed or the save fails, nothing is marked.
 * The planner never creates a log by itself.
 */
import { writable } from 'svelte/store'
import NomieLog from '../nomie-log/nomie-log'
import { saveLog } from '../ledger/LedgerStore'
import { getTrackerInputAsString } from '../tracker/input/TrackerInputStore'
import { ActiveLogStore } from '../capture-log/CaptureLogStore'
import type TrackerClass from '../../modules/tracker/TrackerClass'
import { markDone, type PlanFile, type PlanOccurrence } from './plan-schedule'
import { updatePlan } from './PlanStore'

export type RecordStatus = 'recorded' | 'cancelled' | 'added-to-note' | 'not-saved' | 'plan-not-updated' | 'unavailable' | 'busy'
export type RecordResult = { status: RecordStatus; logId?: string }

/** Occurrence keys whose log is being written right now */
export const PlanRecording = writable<Record<string, true>>({})

type Deps = {
  getInput: typeof getTrackerInputAsString
  save: (log: any) => Promise<any>
  addToNote: (raw: string) => void
  plan: typeof updatePlan
  now: () => number
  /** What "done" means in the plan (default: this activity's day; a task: its outcome) */
  mark: (plan: PlanFile, occ: PlanOccurrence, done: { at: number; logId?: string; end?: number }) => PlanFile
  /** Still to be finished (a task: not finished meanwhile from its menu); checked before saving */
  stillOpen?: () => boolean
}

const defaultDeps = (): Deps => ({
  getInput: getTrackerInputAsString,
  save: (log) => saveLog(log),
  addToNote: (raw) => ActiveLogStore.addElement(raw),
  plan: updatePlan,
  now: () => Date.now(),
  mark: (p, occ, done) => markDone(p, occ.activityId, occ.date, { at: done.at, logId: done.logId }),
})

/** Occurrence and task keys being saved right now, shared by every way of finishing one
 * (record, Done, Didn't do), so two of them at once can't save two notes */
export const recordingNow = new Set<string>()
const inFlight = recordingNow

/** How the card explains its action button */
export const recordHint = (tracker?: TrackerClass): string => {
  if (!tracker) return ''
  if (tracker.type === 'tick') return 'Tap to record'
  if (tracker.type === 'timer') return tracker.started ? 'Running · tap to stop' : 'Tap to start the timer'
  return 'Tap to enter a value'
}

export const recordOccurrence = async (
  occ: PlanOccurrence,
  tracker: TrackerClass | undefined,
  trackables: any,
  overrides: Partial<Deps> = {}
): Promise<RecordResult> => {
  const deps = { ...defaultDeps(), ...overrides }
  if (!tracker) return { status: 'unavailable' }
  if (inFlight.has(occ.key) || (deps.stillOpen && !deps.stillOpen())) return { status: 'busy' }

  const note = await deps.getInput({
    tracker,
    trackables,
    value: tracker.default,
    allowSave: true,
    expandNote: true,
  })
  if (!note || !note.raw || !note.raw.length) return { status: 'cancelled' }

  const saves = tracker.type === 'tick' || note.action === 'save' || tracker.one_tap
  if (!saves) {
    deps.addToNote(note.raw)
    return { status: 'added-to-note' }
  }

  // Finished another way while its input was open (Didn't do, Done on the card)
  if (inFlight.has(occ.key) || (deps.stillOpen && !deps.stillOpen())) return { status: 'busy' }
  inFlight.add(occ.key)
  PlanRecording.update((s) => ({ ...s, [occ.key]: true }))
  try {
    let saved: any
    try {
      // Exercise trackers: their sets go on the same log
      saved = await deps.save(new NomieLog(note.exercise ? { note: note.raw, exercise: note.exercise } : { note: note.raw }))
    } catch (e) {
      saved = undefined
    }
    if (!saved) return { status: 'not-saved' }
    const logId: string | undefined = saved?.log?._id
    const end: number | undefined = Number(saved?.log?.end) || undefined
    try {
      await deps.plan((p) => deps.mark(p, occ, { at: deps.now(), logId, end }))
    } catch (e) {
      return { status: 'plan-not-updated', logId }
    }
    return { status: 'recorded', logId }
  } finally {
    inFlight.delete(occ.key)
    PlanRecording.update((s) => {
      const { [occ.key]: _, ...rest } = s
      return rest
    })
  }
}
