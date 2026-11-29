/**
 * PlanStore: the planner's one file, plan.json, in the normal storage engine.
 *
 * - Separate from the logs and from trackers.json: planning never changes either.
 * - Loaded once (lazily, when Plan is first opened); switching days reads memory only.
 * - Every change runs through one queue, so two quick edits can never overwrite
 *   each other, and is shown only after the write succeeded (no false "saved").
 *   A failed write leaves both the file and the screen as they were.
 * - One put of one document: an interrupted write leaves the previous version.
 * - If the file cannot be read, or holds something that is not a plan, writes are
 *   refused, so it is never replaced by an empty plan.
 * - Part of backups and snapshots automatically (they contain every storage file);
 *   older backups have no plan.json and leave the plan as it is.
 */
import { get, writable } from 'svelte/store'
import Storage from '../storage/storage'
import NPaths from '../../paths'
import { emptyPlan, normalizePlanFile, type PlanFile } from './plan-schedule'

export type PlanStoreState = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  plan: PlanFile
  error?: string
}

export const planPath = () => NPaths.storage.plan()

export const PlanStore = writable<PlanStoreState>({ status: 'idle', plan: emptyPlan() })

let loading: Promise<PlanFile> | undefined
let queue: Promise<any> = Promise.resolve()

/** Load plan.json once. Later calls reuse the loaded copy. */
export const loadPlan = async (force: boolean = false): Promise<PlanFile> => {
  const state = get(PlanStore)
  if (!force && state.status === 'ready') return state.plan
  if (!force && loading) return loading
  PlanStore.update((s) => ({ ...s, status: 'loading' }))
  loading = (async () => {
    try {
      const raw = await Storage.getStrict(planPath())
      const plan = normalizePlanFile(raw)
      PlanStore.set({ status: 'ready', plan })
      return plan
    } catch (e: any) {
      const error = `The plan could not be loaded (${e?.message || e}). Nothing was changed.`
      PlanStore.set({ status: 'error', plan: emptyPlan(), error })
      throw new Error(error)
    } finally {
      loading = undefined
    }
  })()
  return loading
}

/**
 * Change the plan. `change` gets the current plan and returns the next one
 * (the reducers in plan-schedule.ts never modify their input).
 * Resolves with the stored plan; rejects, with nothing changed, if it could not be written.
 */
export const updatePlan = (change: (plan: PlanFile) => PlanFile): Promise<PlanFile> => {
  const run = async () => {
    await loadPlan()
    const state = get(PlanStore)
    if (state.status !== 'ready') throw new Error(state.error || 'The plan is not loaded')
    const next = change(state.plan)
    // Nothing changed (a reducer that found nothing to do returns its input): no write
    if (next === state.plan) return next
    await Storage.put(planPath(), next)
    PlanStore.set({ status: 'ready', plan: next })
    return next
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}

/** Tests: forget the loaded copy (as after a restart) */
export const resetPlanStore = () => {
  loading = undefined
  queue = Promise.resolve()
  PlanStore.set({ status: 'idle', plan: emptyPlan() })
}
