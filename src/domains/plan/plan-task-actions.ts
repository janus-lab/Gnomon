/**
 * One-time tasks: what the menus, the editor and the cards do (spec: docs/specs/ONE_TIME_TASKS.md).
 * Every change goes through updatePlan (one queue, shown only after the write).
 * Finishing writes an ordinary note first (plan-task-record.ts); its toast is Nomie's own
 * "Saved: … · Undo", and Undo reopens the task (plan-task-store.ts).
 */
import { get } from 'svelte/store'
import { openModal } from '../../components/backdrop/BackdropStore2'
import { showToast } from '../../components/toast/ToastStore'
import { Interact } from '../../store/interact'
import { Lang } from '../../store/lang'
import { LedgerStore } from '../ledger/LedgerStore'
import { Prefs } from '../preferences/Preferences'
import type TrackerClass from '../../modules/tracker/TrackerClass'
import TaskEditor from './task-editor.svelte'
import TaskNoteSheet from './task-note-sheet.svelte'
import TaskDelayRow from './task-delay-row.svelte'
import { updatePlan } from './PlanStore'
import { addDays, formatTime, fromDateKey, todayKey, type DateKey } from './plan-dates'
import type { RecordResult } from './plan-record'
import { doneText, missTask, recordTrackerTask } from './plan-task-record'
import {
  addTask,
  delayTarget,
  delayTask,
  deleteTask,
  isTimed,
  isTrackerTask,
  reopenTask,
  taskEnd,
  todayTarget,
  updateTask,
  type PlanTask,
  type TaskInput,
} from './plan-tasks'

export type TaskEditorPayload = {
  mode: 'create' | 'edit' | 'when'
  initial: Partial<TaskInput>
  onSave: (values: TaskInput) => Promise<any>
  onDelete?: () => Promise<any>
}

const report = (e: any) => Interact.alert(Lang.t('plan.not-saved', 'Not saved'), e?.message || `${e}`)
const use24 = () => !!get(Prefs).use24hour

export const dayLabel = (date: DateKey, today: DateKey = todayKey()) =>
  date === today
    ? Lang.t('general.today', 'Today')
    : date === addDays(today, 1)
      ? Lang.t('general.tomorrow', 'Tomorrow')
      : fromDateKey(date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

export const taskLabel = (task: PlanTask, tracker?: TrackerClass) =>
  isTrackerTask(task) ? tracker?.label || `#${task.trackerTag}` : task.text || ''

const whenLabel = (task: Pick<PlanTask, 'on' | 'start' | 'duration'>) =>
  `${dayLabel(task.on)}${isTimed(task as PlanTask) ? ` · ${formatTime(task.start as number, use24())}` : ''}`

export const openTaskEditor = (payload: TaskEditorPayload) => {
  openModal({
    id: `task-editor-${payload.mode}-${Math.random().toString(36).slice(2, 8)}`,
    component: TaskEditor,
    componentProps: { payload },
    position: window.document.body.clientWidth > 500 ? 'center' : 'bottom',
  })
}

/** New task for `date` (Anytime unless a time is given). From Track: a toast confirms it. */
export const createTask = (date: DateKey, initial: Partial<TaskInput> = {}, options: { fromTrack?: boolean } = {}) => {
  openTaskEditor({
    mode: 'create',
    initial: { on: date, ...initial },
    onSave: async (values) => {
      await updatePlan((plan) => addTask(plan, values).plan)
      if (options.fromTrack) {
        const what = values.text ? values.text : `#${values.tracker?.tag}`
        showToast({ message: `${Lang.t('plan.task-added', 'Task added')}: ${what.length > 40 ? `${what.slice(0, 40)}…` : what} · ${whenLabel(values as any)}`, timeout: 3000 })
      }
    },
  })
}

export const editTask = (task: PlanTask) => {
  openTaskEditor({
    mode: 'edit',
    initial: {
      text: task.text,
      tracker: task.trackerTag ? { id: task.trackerId, tag: task.trackerTag } : undefined,
      on: task.on,
      start: task.start,
      duration: task.duration,
      emoji: task.emoji || '',
      color: task.color || '',
    },
    onSave: (values) => updatePlan((plan) => updateTask(plan, task.id, values)),
    onDelete: () => askDeleteTask(task),
  })
}

/** Delete without any record. Resolves false when the user keeps it. */
export const askDeleteTask = async (task: PlanTask, tracker?: TrackerClass): Promise<boolean> => {
  const ok = await Interact.confirm(
    Lang.t('plan.delete-task-q', 'Delete this task?'),
    `${taskLabel(task, tracker)}\n${Lang.t('plan.delete-task-text', 'Nothing is recorded in your timeline.')}`,
    Lang.t('general.delete', 'Delete')
  )
  if (!ok) return false
  await updatePlan((plan) => deleteTask(plan, task.id))
  return true
}

const moved = (task: PlanTask) => showToast({ message: `${Lang.t('plan.delayed-to', 'Delayed to')} ${whenLabel(task)}`, timeout: 2200 })

export const delayBy = async (task: PlanTask, kind: 'hour' | 'day') => {
  const when = delayTarget(task, kind, new Date())
  try {
    await updatePlan((plan) => delayTask(plan, task.id, when))
    moved({ ...task, ...when })
  } catch (e) {
    report(e)
  }
}

export const delayCustom = (task: PlanTask) => {
  openTaskEditor({
    mode: 'when',
    initial: { text: task.text, tracker: task.trackerTag ? { id: task.trackerId, tag: task.trackerTag } : undefined, on: task.on, start: task.start, duration: task.duration },
    onSave: async (values) => {
      const when = { on: values.on, start: values.start, duration: values.duration }
      await updatePlan((plan) => delayTask(plan, task.id, when))
    },
  })
}

/** "Today" on an overdue task: today's Anytime row (a delay) */
export const backToToday = (task: PlanTask) => updatePlan((plan) => delayTask(plan, task.id, todayTarget(new Date()))).catch(report)

const explain = (result: RecordResult) => {
  switch (result.status) {
    case 'added-to-note':
      showToast({ message: 'Added to the note box. Save it there; the task is finished only when saved from Plan.', timeout: 5000 })
      break
    case 'not-saved':
      showToast({ message: 'Not recorded: the note could not be saved. The task is still open.', type: 'failure' })
      break
    case 'plan-not-updated':
      showToast({ message: 'The note was saved, but the task could not be marked.', type: 'failure', timeout: 6000 })
      break
  }
  return result
}

export const finishTask = async (task: PlanTask, tracker: TrackerClass | undefined, trackables: any) =>
  explain(isTrackerTask(task) ? await recordTrackerTask(task, tracker, trackables) : await doneText(task))

/** The sheet closes before saving (the "Saved · Undo" toast is then visible); if the note
 * could not be saved it opens again with the edited text, which is never lost. */
export const doneWithNote = (task: PlanTask, text: string = task.text || '') => {
  openModal({
    id: `task-note-${task.id}-${Math.random().toString(36).slice(2, 6)}`,
    component: TaskNoteSheet,
    componentProps: {
      text,
      onSave: async (edited: string) => {
        const result = explain(await doneText(task, edited))
        if (result.status === 'not-saved') doneWithNote(task, edited.trim())
        return result.status === 'recorded'
      },
    },
    position: window.document.body.clientWidth > 500 ? 'center' : 'bottom',
  })
}

export const didntDo = async (task: PlanTask, tracker?: TrackerClass) => explain(await missTask(task, tracker?.label))

/** Deletes the note that finished it (after asking); the task then opens again */
export const reopen = async (task: PlanTask, tracker?: TrackerClass) => {
  if (!task.result) return
  if (!task.result.logId) {
    await updatePlan((plan) => reopenTask(plan, task.id)).catch(report)
    return
  }
  const ok = await Interact.confirm(
    Lang.t('plan.reopen-q', 'Reopen this task?'),
    `${Lang.t('plan.reopen-text', 'This deletes its note from your timeline')}: ${taskLabel(task, tracker)}`,
    Lang.t('plan.reopen', 'Reopen')
  )
  if (!ok) return
  try {
    await LedgerStore.deleteLogs([{ _id: task.result.logId, end: task.result.at }])
  } catch (e) {
    // Its note wasn't where the task says (deleted elsewhere, or moved to another day): ask,
    // as reopening silently could leave the note on the timeline and record a second one
    if ((e as any)?.notFound) {
      const anyway = await Interact.confirm(
        Lang.t('plan.reopen-missing-q', 'Note not found'),
        Lang.t('plan.reopen-missing', "This task's note wasn't found where it was saved: it may have been deleted or moved to another day. Reopen the task anyway? A note that still exists stays in your timeline."),
        Lang.t('plan.reopen', 'Reopen')
      )
      if (anyway) await updatePlan((plan) => reopenTask(plan, task.id)).catch(report)
    } else report(e)
  }
}

export const openTaskMenu = (task: PlanTask, tracker: TrackerClass | undefined, trackables: any, today: DateKey = todayKey()) => {
  const label = taskLabel(task, tracker)
  const time = isTimed(task) ? `${formatTime(task.start as number, use24())}–${formatTime(taskEnd(task), use24())}` : Lang.t('plan.anytime', 'anytime')
  const day = fromDateKey(task.on).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  const parts = [day, time]
  if (task.delays) parts.push(`${Lang.t('plan.delayed', 'delayed')} ${task.delays}×`)
  if (task.result) {
    const d = new Date(task.result.at)
    const at = formatTime(d.getHours() * 60 + d.getMinutes(), use24())
    parts.push(task.result.kind === 'done' ? `${Lang.t('plan.done-at', 'done at')} ${at}` : `${Lang.t('plan.didnt-do', "didn't do")}, ${at}`)
  }
  const buttons: Array<any> = []
  if (task.result) {
    buttons.push({ title: `${Lang.t('plan.reopen', 'Reopen')}…`, description: Lang.t('plan.reopen-hint', 'Deletes its note from your timeline'), click: () => reopen(task, tracker) })
  } else {
    if (isTrackerTask(task)) {
      buttons.push({ title: `✓ ${Lang.t('plan.record', 'Record')}`, description: tracker ? undefined : 'The tracker of this task is no longer available.', disabled: !tracker, click: () => finishTask(task, tracker, trackables) })
    } else {
      buttons.push({ title: `✓ ${Lang.t('plan.done', 'Done')}`, click: () => finishTask(task, tracker, trackables) })
      buttons.push({ title: `✎ ${Lang.t('plan.done-note', 'Done, with a note')}…`, click: () => doneWithNote(task) })
    }
    buttons.push({ component: TaskDelayRow, componentProps: { ondelay: (kind: 'hour' | 'day' | 'custom') => (kind === 'custom' ? delayCustom(task) : delayBy(task, kind)) } })
    buttons.push({ title: `✗ ${Lang.t('plan.didnt-do', "Didn't do")}`, description: Lang.t('plan.didnt-do-hint', 'Saved as a note; nothing in it is tracked'), click: () => didntDo(task, tracker) })
  }
  buttons.push({ title: `${Lang.t('general.edit', 'Edit')}…`, click: () => editTask(task) })

  Interact.popmenu({ id: `task-${task.id}`, title: label, description: parts.join(' · '), buttons })
}

/** Plan's + and a tap on free time: a repeating activity or a one-time task */
export const askWhatToPlan = (onActivity: () => void, onTask: () => void) => {
  Interact.popmenu({
    id: 'plan-what',
    title: Lang.t('plan.add-what', 'Add to Plan'),
    buttons: [
      { title: Lang.t('plan.add-task', 'Task'), description: Lang.t('plan.add-task-hint', 'Once, on one day. Anything, or a tracker'), click: onTask },
      { title: Lang.t('plan.add-activity', 'Activity'), description: Lang.t('plan.add-activity-hint', 'A tracker that repeats on chosen weekdays'), click: onActivity },
    ],
  })
}
