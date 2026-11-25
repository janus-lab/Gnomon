/**
 * Settings > Full screen (Android app): hide or show the status bar.
 * The mode is stored and applied natively (WindowModePlugin.java), so it holds from
 * the first frame after a restart. Web builds have no status bar to change.
 */
import { registerPlugin } from '@capacitor/core'

export type StatusBarMode = 'shown' | 'hidden'

type NomieWindowPlugin = {
  appReady(): Promise<void>
  systemColors(): Promise<{ available: boolean; accent?: string; neutral?: string }>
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

/**
 * Tell the Android app that the first screen has been drawn, so the launch screen
 * (MainActivity) can go. Without this call it goes after 6 seconds at the latest.
 */
export const notifyAppReady = async (): Promise<void> => {
  try {
    await NomieWindow.appReady()
  } catch (e) {
    console.warn('Could not end the launch screen', e)
  }
}

/** Android 12+ Material You colours (WindowModePlugin.systemColors); unavailable elsewhere */
export const readSystemColors = async (): Promise<{ available: boolean; accent?: string; neutral?: string }> => {
  try {
    return await NomieWindow.systemColors()
  } catch (e) {
    return { available: false }
  }
}
