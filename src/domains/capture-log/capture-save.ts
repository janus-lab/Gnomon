/**
 * Save, then clear the input only if the save worked.
 *
 * saveLog() resolves undefined when a log could not be stored. Every place that
 * clears what the user typed after saving must go through this, so a failed
 * save never throws the user's text away.
 */
export const saveThenClear = async (save: () => Promise<any>, clear: () => void): Promise<boolean> => {
  let saved: any
  try {
    saved = await save()
  } catch (e) {
    console.error('Save failed; the input is kept', e)
    return false
  }
  if (!saved) return false
  clear()
  return true
}

type TakeableStore = {
  take: (element?: string) => { log: any; taken: any }
  restore: (taken: any) => void
}

/**
 * One-tap save: take the capture box plus `element` as one log, empty the box at once,
 * then write. Resolves true only after the write succeeded. On failure the text goes
 * back into the capture box (nothing lost, nothing falsely acknowledged).
 *
 * Every call is one save: rapid taps are never dropped or merged, and a tap never
 * saves an earlier tap's text again.
 */
export const takeAndSave = async (store: TakeableStore, element: string, save: (log: any) => Promise<any>): Promise<boolean> => {
  const { log, taken } = store.take(element)
  let saved: any
  try {
    saved = await save(log)
  } catch (e) {
    console.error('Save failed; the text is back in the capture box', e)
  }
  if (!saved) {
    store.restore(taken)
    return false
  }
  return true
}
