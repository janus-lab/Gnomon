// @vitest-environment jsdom
/**
 * "Done, with a note…": the sheet closes before saving (so Nomie's "Saved · Undo" toast
 * is visible); when the note could not be saved, it opens again with the edited text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
const h = vi.hoisted(() => ({ modals: [] as any[], toasts: [] as any[], save: vi.fn() }))
vi.mock('../../components/backdrop/BackdropStore2', () => ({ openModal: (m: any) => h.modals.push(m), closeModal: vi.fn() }))
vi.mock('../../components/toast/ToastStore', () => ({ showToast: (t: any) => h.toasts.push(t) }))
vi.mock('../../store/interact', () => ({ Interact: { alert: vi.fn(), confirm: vi.fn(), popmenu: vi.fn() } }))
vi.mock('../../store/lang', () => ({ Lang: { t: (_k: string, d: string) => d } }))
vi.mock('../ledger/LedgerStore', () => ({ saveLog: (log: any) => h.save(log), LedgerStore: { hook: vi.fn(), deleteLogs: vi.fn() } }))
vi.mock('../preferences/Preferences', async () => ({ Prefs: (await import('svelte/store')).writable({ use24hour: true }) }))
vi.mock('./task-editor.svelte', () => ({ default: {} }))
vi.mock('./task-note-sheet.svelte', () => ({ default: { sheet: true } }))
vi.mock('./task-delay-row.svelte', () => ({ default: {} }))
vi.mock('../tracker/input/TrackerInputStore', () => ({ getTrackerInputAsString: vi.fn() }))
vi.mock('../capture-log/CaptureLogStore', () => ({ ActiveLogStore: { addElement: vi.fn() } }))
vi.mock('../storage/storage', () => ({
  default: {
    getStrict: async () => ({ schema: 1, activities: {}, tasks: { t1: { id: 't1', text: 'Dentist', on: '2026-12-03', created: 1, updated: 1 } } }),
    get: async () => null,
    put: async () => {},
  },
}))

import { doneWithNote } from './plan-task-actions'
import { resetPlanStore } from './PlanStore'

const task = { id: 't1', text: 'Dentist', on: '2026-12-03', created: 1, updated: 1 }

beforeEach(() => {
  h.modals = []
  h.toasts = []
  h.save.mockReset()
  resetPlanStore()
})

describe('"Done, with a note…" never loses the edited text', () => {
  it('a failed save opens the sheet again with the edited text', async () => {
    h.save.mockResolvedValue(undefined) // saveLog could not store it
    doneWithNote(task as any)
    expect(h.modals).toHaveLength(1)
    expect(h.modals[0].componentProps.text).toBe('Dentist')
    const ok = await h.modals[0].componentProps.onSave('Dentist: 2 fillings ')
    expect(ok).toBe(false)
    expect(h.modals).toHaveLength(2)
    expect(h.modals[1].componentProps.text).toBe('Dentist: 2 fillings')
    expect(h.modals[1].id).not.toBe(h.modals[0].id)
  })
  it('a saved note does not open it again', async () => {
    h.save.mockResolvedValue({ log: { _id: 'L', end: 5 } })
    doneWithNote(task as any)
    const ok = await h.modals[0].componentProps.onSave('Dentist done')
    expect(ok).toBe(true)
    expect(h.modals).toHaveLength(1)
    expect(h.save.mock.calls[0][0].note).toBe('Dentist done')
  })
})
