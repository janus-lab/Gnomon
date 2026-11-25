/**
 * Removes service workers and their caches. Used only in the Android app, where
 * a service worker has no use (the assets are inside the APK) and could serve
 * the JavaScript of an earlier version. It touches Cache Storage only, never
 * IndexedDB or localStorage, so user data is not affected.
 */
export const removeServiceWorkers = async (): Promise<void> => {
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.map((r) => r.unregister()))
    }
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    }
  } catch (e) {
    console.warn('Could not remove service workers', e)
  }
}
