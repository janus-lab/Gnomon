// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { saveTimingsReport, summarizeSaveTimings, type SaveTiming } from './save-timings'

const t = (total: number, kind = 'Save-on-tap tracker'): SaveTiming => ({ at: 0, kind, prepare: 1, write: total - 2, shown: 1, total, bookSize: 10 })

beforeEach(() => localStorage.clear())

describe('save timings', () => {
  it('median and 95th percentile per kind', () => {
    const entries = [...Array.from({ length: 19 }, (_, i) => t(10 + i)), t(500), t(40, 'Capture box')]
    const [tap, box] = summarizeSaveTimings(entries)
    expect(tap.count).toBe(20)
    expect(tap.total.median).toBe(19)
    expect(tap.total.p95).toBe(28)
    expect(box.total).toEqual({ median: 40, p95: 40 })
  })
  it('says so when nothing was measured', () => {
    expect(saveTimingsReport()).toMatch(/No saves measured/)
  })
})

describe('save steps', () => {
  it('splits a save into its steps, with the input delay before the handler', async () => {
    const { startSaveTiming, markSaveStep, stepsFromMarks } = await import('./save-timings')
    const t = startSaveTiming('Save-on-tap tracker', 1000, 980)
    markSaveStep(t, 'build', 1002)
    markSaveStep(t, 'take', 1003)
    markSaveStep(t, 'locate', 1003)
    markSaveStep(t, 'score', 1005)
    markSaveStep(t, 'prepare', 1006)
    markSaveStep(t, 'queue', 1010)
    markSaveStep(t, 'read', 1030)
    markSaveStep(t, 'write', 1050)
    markSaveStep(t, 'state', 1051)
    markSaveStep(t, 'after', 1060)
    markSaveStep(t, 'paint', 1080)
    expect(stepsFromMarks(t)).toEqual({ input: 20, build: 2, take: 1, locate: 0, score: 2, prepare: 1, queue: 4, read: 20, write: 20, state: 1, after: 9, paint: 20 })
  })

  it('ignores an event time that cannot belong to this tap', async () => {
    const { startSaveTiming, stepsFromMarks } = await import('./save-timings')
    expect(stepsFromMarks(startSaveTiming('x', 1000, 2000))).toEqual({})
    expect(stepsFromMarks(startSaveTiming('x', 50000, 10))).toEqual({})
    expect(stepsFromMarks(startSaveTiming('x', 1000))).toEqual({})
  })

  it('reports step medians per kind, and old entries without steps still count', async () => {
    const { summarizeSaveTimings } = await import('./save-timings')
    const base = { at: 1, kind: 'k', prepare: 1, write: 2, shown: 3, total: 10, bookSize: 5 }
    const rows = summarizeSaveTimings([base, { ...base, steps: { read: 10, write: 30 } }, { ...base, steps: { read: 20, write: 40 } }])
    expect(rows[0].count).toBe(3)
    expect(rows[0].steps).toEqual([
      { step: 'read', median: 10, p95: 20 },
      { step: 'write', median: 30, p95: 40 },
    ])
  })
})
