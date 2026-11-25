/**
 * Ledger query benchmark: npm run bench
 * One year of data at 10 and 20 logs a day, and five years at 10 a day (the
 * size of the usage rebuild). Compare runs before and after changes to
 * ledger-tools.ts (see docs/TESTING.md).
 */
import { bench, describe } from 'vitest'
import dayjs from 'dayjs'
import LedgerTools from './ledger-tools'
import { getBookIdFromDate } from './ledger-books-to-get'

const makeTools = (days: number, perDay: number) => {
  const files = new Map<string, string>()
  const books = new Map<string, Array<any>>()
  for (let d = 0; d < days; d++) {
    const t = dayjs().subtract(d, 'day')
    const path = `data/books/${getBookIdFromDate(t.valueOf())}`
    const book = books.get(path) || []
    for (let i = 0; i < perDay; i++) {
      book.push({ _id: `${d}-${i}`, note: `#mood(${i % 5}) #water(${i}) @bob +home walked`, end: t.valueOf() - i * 60000 })
    }
    books.set(path, book)
  }
  books.forEach((book, path) => files.set(path, JSON.stringify(book)))
  const storage: any = {
    // parsing a stored string each time, like the LocalForage engine
    get: async (p: string) => (files.has(p) ? JSON.parse(files.get(p) as string) : null),
    local: { get: () => null, put: () => null },
  }
  return new LedgerTools(storage, (id: string) => `data/books/${id}`)
}

const cases: Array<[number, number]> = [
  [365, 10],
  [365, 20],
  [365 * 5, 10],
]

for (const [days, perDay] of cases) {
  describe(`query ${days} days x ${perDay} logs/day (${days * perDay} logs)`, () => {
    const tools = makeTools(days, perDay)
    bench(
      'ledgerTools.query',
      async () => {
        await tools.query({ start: dayjs().subtract(days, 'day'), end: dayjs() })
      },
      { iterations: 3, warmupIterations: 1, time: 0 }
    )
  })
}
