/**
 * Plan screen actions: create, change, remove, record. Each change goes through
 * updatePlan (one queue, written before it is shown); errors are reported, never hidden.
 */
import { get } from 'svelte/store'
import { openModal } from '../../components/backdrop/BackdropStore2'
import { showToast } from '../../components/toast/ToastStore'
import { Interact } from '../../store/interact'
import { Prefs } from '../preferences/Preferences'
import { wait } from '../../utils/tick/tick'
import type TrackerClass from '../../modules/tracker/TrackerClass'
import PlanEditor from './plan-editor.svelte'
import { updatePlan, PlanStore } from './PlanStore'
import {
  addSchedule,
  deleteSchedule,
  describeDays,
  resetOccurrence,
  skipOccurrence,
  unmarkDone,
  updateOccurrence,
  updateSchedule,
  type PlanOccurrence,
  type PlanTrackerRef,
} from './plan-schedule'
import { formatTime, fromDateKey, todayKey, type DateKey } from './plan-dates'
import { recordOccurrence, recordHint } from './plan-record'

export type PlanEditorValues = { tracker: PlanTrackerRef; start: number; duration: number; days: number }
export type PlanEditorPayload = {
  mode: 'create' | 'schedule' | 'day'
  date: DateKey
  activityId?: string
  initial?: Partial<PlanEditorValues>
  onSave: (values: PlanEditorValues) => Promise<void>
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayName = (date: DateKey) => fromDateKey(date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const time = (m: number) => formatTime(m, !!get(Prefs).use24hour)
const report = (e: any) => Interact.error(e?.message || `${e}`)

export const openPlanEditor = (payload: PlanEditorPayload) => {
  openModal({
    id: `plan-editor-${payload.mode}-${payload.activityId || 'new'}-${payload.date}`,
    component: PlanEditor,
    componentProps: { payload },
    position: window.document.body.clientWidth > 500 ? 'center' : 'bottom',
  })
}

/** New activity, first shown on the viewed day (or today, if that is earlier) */
export const createActivity = (date: DateKey, initial: Partial<PlanEditorValues> = {}) => {
  openPlanEditor({
    mode: 'create',
    date,
    initial,
    onSave: async (values) => {
      const today = todayKey()
      let merged = false
      await updatePlan((plan) => {
        const r = addSchedule(plan, values, date < today ? date : today)
        merged = r.merged
        return r.plan
      })
      if (merged) showToast({ message: 'Added to the existing schedule for this tracker and time', timeout: 4000 })
    },
  })
}

const editSchedule = (occ: PlanOccurrence) => {
  const a = get(PlanStore).plan.activities[occ.activityId]
  if (!a) return
  openPlanEditor({
    mode: 'schedule',
    date: occ.date,
    activityId: occ.activityId,
    initial: { tracker: { id: a.trackerId, tag: a.trackerTag }, start: a.start, duration: a.duration, days: a.days },
    onSave: async (values) => {
      await updatePlan((plan) => updateSchedule(plan, occ.activityId, values))
    },
  })
}

const editDay = (occ: PlanOccurrence) => {
  openPlanEditor({
    mode: 'day',
    date: occ.date,
    activityId: occ.activityId,
    initial: { tracker: { id: occ.trackerId, tag: occ.trackerTag }, start: occ.start, duration: occ.duration },
    onSave: async (values) => {
      await updatePlan((plan) => updateOccurrence(plan, occ.activityId, occ.date, values))
    },
  })
}

const askScope = (title: string, onlyDay: string, schedule: string, day: () => any, all: () => any) => {
  Interact.popmenu({
    id: `plan-scope-${title}`,
    title,
    buttons: [
      { title: onlyDay, click: day },
      { title: schedule, click: all },
    ],
  })
}

export const changeOccurrence = async (occ: PlanOccurrence, label: string) => {
  await wait(250)
  const days = describeDays(occ.recurringDays, WEEKDAY_SHORT, get(Prefs).weekStarts)
  askScope(
    `Change ${label}`,
    `Only on ${dayName(occ.date)}`,
    `The schedule (${days})`,
    () => wait(250).then(() => editDay(occ)),
    () => wait(250).then(() => editSchedule(occ))
  )
}

export const removeOccurrence = async (occ: PlanOccurrence, label: string) => {
  await wait(250)
  const days = describeDays(occ.recurringDays, WEEKDAY_SHORT, get(Prefs).weekStarts)
  askScope(
    `Remove ${label}`,
    `Only on ${dayName(occ.date)}`,
    `The whole schedule (${days})`,
    () => updatePlan((plan) => skipOccurrence(plan, occ.activityId, occ.date)).catch(report),
    async () => {
      await wait(250)
      const ok = await Interact.confirm(
        `Remove ${label} from the plan?`,
        `It is removed from every day (${days}). Logs already recorded stay in Nomie.`,
        'Remove'
      )
      if (ok) await updatePlan((plan) => deleteSchedule(plan, occ.activityId)).catch(report)
    }
  )
}

/** Record with the tracker's own input, then mark done (see plan-record.ts) */
export const recordFromPlan = async (occ: PlanOccurrence, tracker: TrackerClass | undefined, trackables: any) => {
  const result = await recordOccurrence(occ, tracker, trackables)
  switch (result.status) {
    case 'added-to-note':
      showToast({ message: 'Added to the note box. Save it there; this plan is marked done only when saved from here.', timeout: 5000 })
      break
    case 'not-saved':
      showToast({ message: 'Not recorded: the log could not be saved.', type: 'failure' })
      break
    case 'plan-not-updated':
      showToast({ message: 'The log was saved, but the plan could not be marked done.', type: 'failure', timeout: 6000 })
      break
  }
  return result
}

export const openOccurrenceMenu = (occ: PlanOccurrence, tracker: TrackerClass | undefined, trackables: any) => {
  const label = tracker?.label || `#${occ.trackerTag}`
  const isToday = occ.date === todayKey()
  const buttons: Array<any> = []
  if (tracker && isToday && !occ.done) {
    buttons.push({ title: tracker.type === 'timer' && tracker.started ? 'Stop and record' : 'Record', description: recordHint(tracker), click: () => wait(250).then(() => recordFromPlan(occ, tracker, trackables)) })
  }
  if (occ.done) {
    buttons.push({
      title: 'Mark as not done',
      description: 'Only the plan changes. The log stays in Nomie.',
      click: () => updatePlan((plan) => unmarkDone(plan, occ.activityId, occ.date)).catch(report),
    })
  }
  if (!tracker) {
    buttons.push({ title: 'Choose another tracker', description: 'The tracker of this activity is no longer available.', click: () => wait(250).then(() => editSchedule(occ)) })
  }
  buttons.push({ title: 'Change time or days…', click: () => changeOccurrence(occ, label) })
  if (occ.changed) {
    buttons.push({ title: 'Back to the usual time', click: () => updatePlan((plan) => resetOccurrence(plan, occ.activityId, occ.date)).catch(report) })
  }
  buttons.push({ title: 'Remove…', click: () => removeOccurrence(occ, label) })

  Interact.popmenu({
    id: `plan-occ-${occ.key}`,
    title: label,
    description: `${dayName(occ.date)} · ${time(occ.start)}–${time(occ.end)} · ${describeDays(occ.recurringDays, WEEKDAY_SHORT, get(Prefs).weekStarts)}${occ.done ? ` · done at ${time(new Date(occ.done.at).getHours() * 60 + new Date(occ.done.at).getMinutes())}` : ''}`,
    buttons,
  })
}
