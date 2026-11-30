/**
 * The always-loaded entry to sync (docs/specs/SYNC.md §12, §13). Small on purpose: the engine,
 * the connection and the Sync screen are separate chunks, loaded only when sync is on or the
 * Sync screen is opened.
 */
import Storage from '../storage/storage'
import { openModal } from '../../components/backdrop/BackdropStore2'
import { syncWasOn } from './sync-hooks'

const idle = (fn: () => void) => {
  const ric = (globalThis as any).requestIdleCallback
  if (typeof ric === 'function') ric(fn, { timeout: 3000 })
  else setTimeout(fn, 500)
}

/** After the app is interactive: start sync when it's on for this device. Nothing otherwise */
export const startSyncWhenOn = () => {
  idle(async () => {
    try {
      // The flag is the fast path; the stored setting catches a cleared localStorage
      // (sync/replacing: a replacing join a crash interrupted, finished now)
      if (!syncWasOn() && !(await Storage.get('sync/config')) && !(await Storage.get('sync/replacing'))) return
      const { startFromConfig } = await import('./sync-runner')
      await startFromConfig()
    } catch (e) {
      console.error('sync: could not start', e)
    }
  })
}

export const openSyncScreen = async (props: { mode?: 'join'; relayUrl?: string; code?: string } = {}) => {
  const { default: SyncScreen } = await import('./sync-screen.svelte')
  openModal({ id: 'sync-screen', component: SyncScreen, componentProps: props })
}

/** A pairing link opened Nomie: nomie6sync://join?relay=…&code=… (app) or …#sync-join=<code> (web) */
export const handlePairingUrl = async (url: string): Promise<boolean> => {
  const { parsePairingLink } = await import('./sync-crypto')
  const p = parsePairingLink(url)
  if (!p) return false
  await openSyncScreen({ mode: 'join', relayUrl: p.relayUrl, code: p.code })
  return true
}

/** Listen for pairing links (Android app) and read one the web version was opened with */
export const listenForPairingLinks = async (native: boolean) => {
  if (native) {
    const { App } = await import('@capacitor/app')
    App.addListener('appUrlOpen', ({ url }) => {
      if (typeof url === 'string' && url.startsWith('nomie6sync:')) handlePairingUrl(url)
    })
    // Nomie was not running: the link started it
    const launch = await App.getLaunchUrl().catch(() => undefined)
    if (launch?.url?.startsWith('nomie6sync:')) await handlePairingUrl(launch.url)
    return
  }
  if (typeof location === 'undefined') return
  // #sync-join=<code> from the relay's /join page; or /join#<code> itself, when an installed web
  // version opened the pairing link
  const m = /^#sync-join=([A-Za-z0-9-]+)$/.exec(location.hash) || (/^\/join\/?$/.test(location.pathname) ? /^#([A-Za-z0-9-]{26,31})$/.exec(location.hash) : null)
  if (!m) return
  // The code never stays in the address bar or the history
  history.replaceState(null, '', /^\/join/.test(location.pathname) ? '/' : location.pathname + location.search)
  await handlePairingUrl(`${location.origin}/join#${m[1]}`)
}
