/**
 * A minimal async mutex.
 *
 * `run(task)` waits for every earlier task to settle, then runs `task`.
 * A failing task never blocks the tasks queued after it.
 *
 * Used by the ledger so that read-modify-write of a book is never
 * interleaved with another write (see docs/STORAGE_ARCHITECTURE.md).
 * Do not call `run` from inside a running task of the same mutex:
 * the inner task would wait for the outer one, which waits for the inner one.
 */
export type Mutex = {
  run<T>(task: () => Promise<T> | T): Promise<T>
  /** Resolves once every task queued so far has settled */
  idle(): Promise<void>
  /** Number of tasks queued or running */
  readonly pending: number
}

export const createMutex = (): Mutex => {
  let tail: Promise<unknown> = Promise.resolve()
  let pending = 0

  return {
    run<T>(task: () => Promise<T> | T): Promise<T> {
      pending++
      const result = tail.then(() => task())
      // The chain continues whether the task resolves or rejects
      tail = result.then(
        () => undefined,
        () => undefined
      )
      tail.then(() => {
        pending--
      })
      return result
    },
    idle(): Promise<void> {
      return tail.then(() => undefined)
    },
    get pending() {
      return pending
    },
  }
}
