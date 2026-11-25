/**
 * Android app lifecycle and the hardware back button.
 *
 * - Going to the background (pause, or the page becoming hidden): save pending
 *   inline note edits and the capture draft immediately. Android may kill the
 *   app any time after this without another callback.
 * - Coming back (resume): run the caller's refresh (day change, Today).
 * - Back button: close the top sheet or menu; otherwise go back in the app;
 *   on the first screen, move the app to the background instead of closing it,
 *   so nothing being typed is thrown away.
 */
import { App } from '@capacitor/app'
import { get } from 'svelte/store'
import { BackdropStore2, closeModal } from '../../components/backdrop/BackdropStore2'
import { flushPendingNoteChanges } from '../../domains/ledger/LedgerStore'
import { flushCaptureDraft } from '../../domains/capture-log/capture-draft'
import { isNative } from './native'

let started = false

export const flushBeforeBackground = async (): Promise<void> => {
  flushCaptureDraft()
  try {
    await flushPendingNoteChanges()
  } catch (e) {
    console.error('Flush before background failed', e)
  }
}

export const startLifecycle = (options: { onResume: () => void }) => {
  if (started) return
  started = true

  // Works on the web as well: a hidden tab is often the last chance to save
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushBeforeBackground()
  })

  if (!isNative()) return

  App.addListener('pause', () => {
    flushBeforeBackground()
  })
  App.addListener('resume', () => {
    try {
      options.onResume()
    } catch (e) {
      console.error('Resume refresh failed', e)
    }
  })
  App.addListener('backButton', ({ canGoBack }) => {
    const modals = get(BackdropStore2)
    if (modals.length) {
      closeModal(modals[modals.length - 1].id)
      return
    }
    if (canGoBack && window.location.pathname !== '/') {
      window.history.back()
      return
    }
    flushBeforeBackground().then(() => App.minimizeApp())
  })
}
