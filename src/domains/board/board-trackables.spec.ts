import { describe, expect, it } from 'vitest'
import { computeBoardTrackables, getBoardTrackables } from './board-trackables'

const mk = (n: number) => {
  const all: any = {}
  for (let i = 0; i < n; i++) all[`t${i}`] = { tag: `#t${i}`, label: `T ${i}`, type: 'tracker' }
  return all
}
// The previous pipeline: track.svelte setBoardFilters + the sort in Uniboard.svelte
const oldPipeline = (board: any, all: any, usage: any) =>
  Object.keys(all)
    .map((k) => all[k])
    .filter((t) => board.elements.indexOf(t.tag) > -1)
    .sort((a, b) => {
      if ((board?.id || '').substring(0, 1) === '_') {
        const aUsage = usage[a.tag]?.last?.d ? new Date(usage[a.tag].last.d) : 1
        const bUsage = usage[b.tag]?.last?.d ? new Date(usage[b.tag].last.d) : 0
        return aUsage > bUsage ? -1 : 1
      }
      return board.elements.indexOf(a.tag) > board.elements.indexOf(b.tag) ? 1 : -1
    })

describe('board trackables', () => {
  it('matches the previous filter and sort for normal boards', () => {
    const all = mk(60)
    const elements = ['#t42', '#t3', '#t17', '#missing', '#t0', '#t59', '#t8']
    const board = { id: 'food', elements }
    expect(computeBoardTrackables(board, all).map((t) => t.tag)).toEqual(oldPipeline(board, all, {}).map((t) => t.tag))
    expect(computeBoardTrackables(board, all).map((t) => t.tag)).toEqual(['#t42', '#t3', '#t17', '#t0', '#t59', '#t8'])
  })

  it('matches the previous order for "_" boards (by last use)', () => {
    const all = mk(30)
    const usage: any = {}
    for (let i = 0; i < 30; i += 2) usage[`#t${i}`] = { last: { d: new Date(2026, 0, 1 + ((i * 7) % 28)).toISOString() } }
    const board = { id: '_all', elements: Object.keys(all).map((k) => all[k].tag) }
    const now = computeBoardTrackables(board, all, usage).map((t) => t.tag)
    expect(now).toEqual(oldPipeline(board, all, usage).map((t) => t.tag))
    expect(now.slice(0, 15).every((tag) => usage[tag])).toBe(true)
  })

  it('returns the same array while nothing it shows changed', () => {
    const all = mk(10)
    const board = { id: 'b', elements: ['#t1', '#t2'] }
    const first = getBoardTrackables(board, all, {})
    expect(getBoardTrackables(board, all, { other: 'usage object' } as any)).toBe(first)
    expect(getBoardTrackables({ ...board }, all, {})).toBe(first)
    expect(getBoardTrackables({ id: 'b', elements: ['#t2', '#t1'] }, all, {})).not.toBe(first)
  })

  it('"_" boards follow usage changes', () => {
    const all = mk(4)
    const board = { id: '_all', elements: ['#t0', '#t1', '#t2', '#t3'] }
    const a = getBoardTrackables(board, all, {})
    const b = getBoardTrackables(board, all, { '#t3': { last: { d: '2026-01-01' } } })
    expect(b).not.toBe(a)
    expect(b[0].tag).toBe('#t3')
  })
})
