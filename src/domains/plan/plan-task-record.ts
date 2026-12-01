/**
 * Finishing a one-time task = saving an ordinary Nomie note through the normal saveLog
 * (so Nomie's own "Saved · Undo" toast, instant save, location and pending-save rules
 * apply as for any entry). Only after the note is stored is the task marked, with the
 * note's id. If the save fails nothing is marked and the task stays open.
 * - done, text task: the task text exactly (or the edited text from "Done, with a note…");
 * - done, tracker task: the tracker's own input, as for planned activities (plan-record.ts);
 * - didn't do: "✗ Didn't do: …" with nothing that counts (plan-tasks.ts missedNote).
 * The planner never writes a note by itself: these run only from the user's tap.
 */
import NomieLog from '../nomie-log/nomie-log'
import { saveLog } from '../ledger/LedgerStore'
import type TrackerClass from '../../modules/tracker/TrackerClass'
import { Lang } from '../../store/lang'
import { get } from 'svelte/store'
import { PlanStore, updatePlan } from './PlanStore'
import { PlanRecording, recordOccurrence, recordingNow, type RecordResult } from './plan-record'
import { allTasks, finishTask, isOpen, missedNote, taskOccurrence, DEFAULT_MISSED_LABELS, type PlanTask } from './plan-tasks'
import { todayKey } from './plan-dates'

type Deps = {
  save: (log: any) => Promise<any>
  plan: typeof updatePlan
  now: () => number
  today: () => string
  /** The task is still open in the loaded plan (a card or menu can be older than the plan) */
  stillOpen: (id: string) => boolean
}

export const taskStillOpen = (id: string): boolean => {
  const state = get(PlanStore)
  if (state.status !== 'ready') return true // not loaded: updatePlan decides
  const t = allTasks(state.plan).find((x) => x.id === id)
  return !!t && isOpen(t)
}

const defaultDeps = (): Deps => ({
  save: (log) => saveLog(log),
  plan: updatePlan,
  now: () => Date.now(),
  today: () => todayKey(),
  stillOpen: taskStillOpen,
})

// Shared with recordOccurrence: a tracker task's record and its Didn't do are one finish
const inFlight = recordingNow
export const taskKey = (task: PlanTask) => `task:${task.id}`

export const missedLabels = () => ({
  ...DEFAULT_MISSED_LABELS,
  didntDo: Lang.t('plan.didnt-do', "Didn't do"),
  planned: Lang.t('plan.planned', 'planned'),
})

/** Save `note` and record the outcome. One at a time per task (a double tap gives one note). */
export const recordTaskNote = async (task: PlanTask, kind: 'done' | 'missed', note: string, overrides: Partial<Deps> = {}): Promise<RecordResult> => {
  const deps = { ...defaultDeps(), ...overrides }
  const text = `${note || ''}`.trim()
  if (!text) return { status: 'cancelled' }
  const key = taskKey(task)
  if (inFlight.has(key) || !deps.stillOpen(task.id)) return { status: 'busy' }
  inFlight.add(key)
  PlanRecording.update((s) => ({ ...s, [key]: true }))
  try {
    let saved: any
    try {
      saved = await deps.save(new NomieLog({ note: text }))
    } catch (e) {
      saved = undefined
    }
    if (!saved) return { status: 'not-saved' }
    const logId: string | undefined = saved?.log?._id
    const at = Number(saved?.log?.end) || deps.now()
    try {
      await deps.plan((p) => finishTask(p, task.id, { kind, at, logId }, deps.now()))
    } catch (e) {
      return { status: 'plan-not-updated', logId }
    }
    return { status: 'recorded', logId }
  } finally {
    inFlight.delete(key)
    PlanRecording.update((s) => {
      const { [key]: _, ...rest } = s
      return rest
    })
  }
}

export const doneText = (task: PlanTask, text?: string, overrides: Partial<Deps> = {}) => recordTaskNote(task, 'done', text ?? task.text ?? '', overrides)

export const missTask = (task: PlanTask, trackerLabel?: string, overrides: Partial<Deps> = {}) => {
  const deps = { ...defaultDeps(), ...overrides }
  return recordTaskNote(task, 'missed', missedNote(task, trackerLabel, deps.today(), missedLabels()), overrides)
}

/** A tracker task: the tracker's own input; its log is the outcome */
export const recordTrackerTask = (task: PlanTask, tracker: TrackerClass | undefined, trackables: any, overrides: any = {}) => {
  const { stillOpen = taskStillOpen, ...rest } = overrides
  return recordOccurrence(taskOccurrence(task), tracker, trackables, {
    mark: (p, _occ, done) => finishTask(p, task.id, { kind: 'done', at: done.end || done.at, logId: done.logId }, done.at),
    ...rest,
    stillOpen: () => stillOpen(task.id),
  })
}
