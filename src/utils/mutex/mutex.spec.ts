import { describe, expect, it } from 'vitest'
import { createMutex } from './mutex'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('createMutex', () => {
  it('runs tasks one at a time, in the order they were queued', async () => {
    const mutex = createMutex()
    const events: Array<string> = []
    const task = (name: string, ms: number) => async () => {
      events.push(`start ${name}`)
      await sleep(ms)
      events.push(`end ${name}`)
      return name
    }
    const results = await Promise.all([mutex.run(task('a', 20)), mutex.run(task('b', 1)), mutex.run(task('c', 5))])
    expect(results).toEqual(['a', 'b', 'c'])
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c'])
  })

  it('keeps running later tasks after a task fails, and passes the error to its caller', async () => {
    const mutex = createMutex()
    const failing = mutex.run(async () => {
      throw new Error('boom')
    })
    const next = mutex.run(async () => 'ok')
    await expect(failing).rejects.toThrow('boom')
    await expect(next).resolves.toBe('ok')
  })

  it('reports pending tasks and becomes idle', async () => {
    const mutex = createMutex()
    mutex.run(() => sleep(10))
    mutex.run(() => sleep(10))
    expect(mutex.pending).toBe(2)
    await mutex.idle()
    await sleep(0)
    expect(mutex.pending).toBe(0)
  })
})
