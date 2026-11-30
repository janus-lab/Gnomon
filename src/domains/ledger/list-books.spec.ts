// @vitest-environment jsdom
/**
 * listBooks() feeds the start-up data check, the first-date lookup, CSV export and the mass
 * editor. Sync keeps an index per book under sync/idx/data/books/…: that is never a book.
 */
import { describe, expect, it, vi } from 'vitest'
vi.mock('svelte', async () => await import('../../../node_modules/svelte/src/index-client.js'))
import LedgerTools from './ledger-tools'

describe('listBooks', () => {
  it('lists the books, never _last files or sync bookkeeping', async () => {
    const files = [
      'data/books/2026-11-3',
      'data/books/2026-11-3_last',
      'data/books/2026-12-0',
      'trackers.json',
      'sync/idx/data/books/2026-11-3',
      'sync/idx/data/books/2026-12-0',
      'sync/out/0000000001',
      'sync/kept',
    ]
    const tools = new LedgerTools({ list: async () => files }, () => undefined)
    expect(await tools.listBooks()).toEqual(['data/books/2026-11-3', 'data/books/2026-12-0'])
  })
})
