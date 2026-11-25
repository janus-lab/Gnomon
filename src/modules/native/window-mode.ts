/**
 * Settings > Full screen (Android app): hide or show the status bar.
 * The mode is stored and applied natively (WindowModePlugin.java), so it holds from
 * the first frame after a restart. Web builds have no status bar to change.
 */
import { registerPlugin } from '@capacitor/core'

export type StatusBarMode = 'shown' | 'hidden'

type NomieWindowPlugin = {
  getStatusBar(): Promise<{ mode: StatusBarMode }>
  setStatusBar(options: { mode: StatusBarMode }): Promise<{ mode: StatusBarMode }>
}
const NomieWindow = registerPlugin<NomieWindowPlugin>('NomieWindow')

export const getStatusBarMode = async (): Promise<StatusBarMode> => {
  try {
    return (await NomieWindow.getStatusBar()).mode === 'hidden' ? 'hidden' : 'shown'
  } catch (e) {
    console.warn('Status bar mode unavailable', e)
    return 'shown'
  }
}

/** Resolves with the mode now in effect (the old one if saving failed) */
export const setStatusBarMode = async (mode: StatusBarMode): Promise<StatusBarMode> => {
  try {
    return (await NomieWindow.setStatusBar({ mode })).mode
  } catch (e) {
    console.error('Could not change the status bar mode', e)
    return getStatusBarMode()
  }
}
