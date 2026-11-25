/**
 * The text in the capture box survives the app being closed or killed.
 *
 * The note is written to localStorage shortly after each change and at once
 * when the app goes to the background; it is removed when the capture box is
 * cleared (after a successful save). On start, a draft younger than 3 days is
 * put back into the capture box.
 */
const KEY = 'capture-draft'
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000
const DELAY_MS = 400

let pendingNote: string | null = null
let timer: any = null

const write = (note: string) => {
  try {
    if (note.trim()) localStorage.setItem(KEY, JSON.stringify({ note, saved: Date.now() }))
    else localStorage.removeItem(KEY)
  } catch (e) {
    console.warn('Could not keep the capture draft', e)
  }
}

export const rememberCaptureDraft = (note: string | undefined) => {
  pendingNote = note || ''
  clearTimeout(timer)
  timer = setTimeout(flushCaptureDraft, DELAY_MS)
}

export const flushCaptureDraft = () => {
  clearTimeout(timer)
  if (pendingNote !== null) write(pendingNote)
  pendingNote = null
}

export const clearCaptureDraft = () => {
  clearTimeout(timer)
  pendingNote = null
  try {
    localStorage.removeItem(KEY)
  } catch (e) {}
}

export const readCaptureDraft = (): string | undefined => {
  try {
    const draft = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (draft && typeof draft.note === 'string' && Date.now() - draft.saved < MAX_AGE_MS) return draft.note
  } catch (e) {}
  return undefined
}
