/**
 * bootNomie: runs once storage is ready (also when asked after it already was, as at a
 * day change), and a failure rejects instead of leaving the start-up spinner forever.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ ready: true, waiting: [] as Function[], initTrackables: vi.fn() }))
vi.mock('./domains/storage/storage', () => ({
  default: { onReady: (fn: Function) => (h.ready ? fn() : h.waiting.push(fn)) },
}))
vi.mock('./domains/trackable/TrackableStore', () => ({ InitTrackableStore: () => h.initTrackables() }))
vi.mock('./domains/ledger/LedgerStore', () => ({ LedgerStore: { init: async () => true } }))
const { stub } = vi.hoisted(() => ({ stub: { init: () => undefined } }))
vi.mock('./store/device-store', () => ({ Device: stub }))
vi.mock('./domains/goals/GoalStore', () => ({ GoalStore: stub }))
vi.mock('./domains/analytics/PivotStore', () => ({ PivotStore: stub }))
vi.mock('./store/interact', () => ({ Interact: { error: vi.fn() } }))
vi.mock('./domains/locations/LocationStore', () => ({ LocationStore: stub }))
vi.mock('./domains/templates/templates-svelte-helpers', () => ({ TemplateStore: stub }))
vi.mock('./domains/search/search-store', () => ({ SearchStore: stub }))
vi.mock('./domains/usage/UsageStore', () => ({ UsageStore: stub }))
vi.mock('./domains/usage/usage-rebuild-on-upgrade', () => ({ rebuildUsageOnNewVersion: vi.fn() }))
vi.mock('./components/backdrop/BackdropStore2', () => ({ closeModal: vi.fn() }))
vi.mock('./domains/awards/AwardsStore', () => ({ initAwardStore: vi.fn() }))
vi.mock('./domains/board/UniboardStore', () => ({ initUniboardStore: vi.fn() }))
vi.mock('./domains/usage/today/TodayStore', () => ({ loadToday: vi.fn() }))
vi.mock('./domains/pin-lock/pin-helper', () => ({ openPinLock: vi.fn() }))
vi.mock('./domains/writing-prompts/useWritingPrompts', () => ({ WritingPromptStore: stub }))

import { bootNomie } from './BootStore'

beforeEach(() => {
  h.ready = true
  h.waiting = []
  h.initTrackables.mockReset()
})

describe('bootNomie', () => {
  it('resolves when storage is already ready', async () => {
    h.initTrackables.mockResolvedValue({})
    await expect(bootNomie({} as any)).resolves.toBe(true)
  })
  it('rejects when loading the trackers fails (no endless spinner)', async () => {
    h.initTrackables.mockRejectedValue(new Error('trackers.json could not be read'))
    await expect(bootNomie({} as any)).rejects.toThrow('trackers.json could not be read')
  })
})
