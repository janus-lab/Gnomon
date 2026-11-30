/**
 * A relay that lives in memory, with the same behaviour the real relays must have
 * (docs/specs/SYNC.md §10): numbered batches, idempotent by batch id, paged reads.
 * Used by the tests and the two-device simulation; it can fail on purpose.
 */
import { jsonCopy } from './sync-hash'
import type { BatchData, RelayBatch, RelayConnector } from './sync-device'

export class MemoryRelay implements RelayConnector {
  batches: Array<RelayBatch & { at: number }> = []
  private ids = new Map<string, number>()
  /** Fail the next n pushes before storing anything (relay unreachable) */
  failPushes = 0
  /** Store the next n pushes but fail the reply (the device can't know it arrived) */
  loseReplies = 0
  /** Fail the next n pulls */
  failPulls = 0

  async push(batches: Array<{ id: string; data: BatchData }>): Promise<Array<number>> {
    if (this.failPushes > 0) {
      this.failPushes--
      throw new Error('relay unreachable')
    }
    const seqs = batches.map((b) => {
      const known = this.ids.get(b.id)
      if (known) return known
      const seq = this.batches.length + 1
      this.batches.push({ seq, id: b.id, data: jsonCopy(b.data), at: Date.now() })
      this.ids.set(b.id, seq)
      return seq
    })
    if (this.loseReplies > 0) {
      this.loseReplies--
      throw new Error('reply lost')
    }
    return seqs
  }

  async pull(after: number, limit: number): Promise<{ batches: Array<RelayBatch>; more: boolean }> {
    if (this.failPulls > 0) {
      this.failPulls--
      throw new Error('relay unreachable')
    }
    const newer = this.batches.filter((b) => b.seq > after)
    return {
      batches: newer.slice(0, limit).map((b) => ({ seq: b.seq, id: b.id, data: jsonCopy(b.data) })),
      more: newer.length > limit,
    }
  }
}
