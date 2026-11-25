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
