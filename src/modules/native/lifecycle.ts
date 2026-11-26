/**
 * Android app lifecycle and the hardware back button.
 *
 * - Going to the background (pause, or the page becoming hidden): save pending
 *   inline note edits and the capture draft immediately. Android may kill the
 *   app any time after this without another callback.
 * - Coming back (resume): run the caller's refresh (day change, Today).
 * - Back button (handleBackButton): close an open menu first (they sit above the
 *   sheets), then the top sheet, never the "busy" blocker of a running backup or
 *   import; otherwise go back in the app; on the first screen, move the app to
 *   the background instead of closing it, so nothing being typed is thrown away.
 */
import { App } from '@capacitor/app'
import { get } from 'svelte/store'
import { BackdropStore2, closeModal } from '../../components/backdrop/BackdropStore2'
import { DropdownMenuStore } from '../../components/menu/dropdown-menu.store'
import { MenuBlockerStore, hideMenuBlocker } from '../../components/menu/useDropmenu'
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

/** Header menus (menu-inline) close themselves on this event */
export const CLOSE_MENUS_EVENT = 'nomie:close-menus'

/**
 * What the hardware back button does. Returns what it did (for tests).
 * The blocker (Interact.blocker: backup, import, "Saving…") stays: closing it left
 * the screen usable while the work went on.
 */
export const handleBackButton = (canGoBack: boolean): 'menu' | 'sheet' | 'busy' | 'back' | 'minimize' => {
  if (get(DropdownMenuStore).visible) {
    DropdownMenuStore.cancel()
    return 'menu'
  }
  if (get(MenuBlockerStore)) {
    window.dispatchEvent(new Event(CLOSE_MENUS_EVENT))
    hideMenuBlocker()
    return 'menu'
  }
  const modals = get(BackdropStore2)
  if (modals.length) {
    const top = modals[modals.length - 1]
    if (top.id === 'blocker') return 'busy'
    closeModal(top.id)
    return 'sheet'
  }
  if (canGoBack && window.location.pathname !== '/') {
    window.history.back()
    return 'back'
  }
  flushBeforeBackground().then(() => App.minimizeApp())
  return 'minimize'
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
    handleBackButton(canGoBack)
  })
}
