import { describe, expect, it } from 'vitest'
import NLog from './nomie-log'

describe('derived fields are never stored (ready build review)', () => {
  it('an expanded log (Pin/Unpin, the editor) stores no parsed tokens', () => {
    const log = new NLog({ _id: 'a', note: '#egg #protein(6)', end: 1764500000000 })
    log.expanded()
    const stored = JSON.parse(JSON.stringify(log))
    expect(stored.tokens).toBeUndefined()
    expect(stored.note).toBe('#egg #protein(6)')
    // a row that already has stale tokens loses them at its next rewrite
    expect(JSON.parse(JSON.stringify(new NLog({ ...stored, tokens: [{ id: 'old' }] }))).tokens).toBeUndefined()
  })
})
