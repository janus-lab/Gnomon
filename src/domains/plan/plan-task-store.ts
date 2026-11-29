/**
 * One-time tasks outside Plan's page:
 * - PlanToday: today's date key, refreshed by the existing new-day check and on return
 *   to the app (no timer of its own, CLAUDE.md I35);
 * - OverdueTaskCount: open tasks from earlier days, for the still dot on Plan's tab;
 * - startPlanTasks(): reads plan.json once after start-up (idle, never before the first
 *   screen) and reopens a task when the note that finished it is deleted (Undo in the
 *   "Saved" toast, Timeline, Reopen): a task counts as finished only while its note exists.
 */
import { derived, get, writable } from 'svelte/store'
import { LedgerStore } from '../ledger/LedgerStore'
import { PlanStore, loadPlan, updatePlan } from './PlanStore'
import { todayKey } from './plan-dates'
import { overdueTasks, reopenByLogIds } from './plan-tasks'

export const PlanToday = writable(todayKey())

export const refreshPlanToday = (now: Date = new Date()) => {
  const key = todayKey(now)
  if (get(PlanToday) !== key) PlanToday.set(key)
}

export const OverdueTaskCount = derived([PlanStore, PlanToday], ([$plan, $today]) =>
  $plan.status === 'ready' ? overdueTasks($plan.plan, $today).length : 0
)

/** Reopen the tasks finished by these notes. Writes only when a task is affected. */
export const reopenTasksForDeletedLogs = async (logIds: Array<string>) => {
  if (!logIds || !logIds.length) return
  const state = get(PlanStore)
  if (state.status === 'ready' && reopenByLogIds(state.plan, logIds) === state.plan) return
  try {
    await updatePlan((plan) => reopenByLogIds(plan, logIds))
  } catch (e) {
    console.error('A task could not be reopened after its note was deleted', e)
  }
}

let started = false
export const startPlanTasks = () => {
  if (started) return
  started = true
  LedgerStore.hook('onLogIdsDeleted', (ids: Array<string>) => {
    reopenTasksForDeletedLogs(ids)
  })
  const load = () => loadPlan().catch(() => {})
  const idle = (window as any).requestIdleCallback
  if (typeof idle === 'function') idle(load, { timeout: 4000 })
  else setTimeout(load, 1500)
}

/** Tests */
export const resetPlanTasksStarted = () => {
  started = false
}
