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
