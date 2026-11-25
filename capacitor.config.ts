import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Nomie personal Android app.
 *
 * FROZEN VALUES - read docs/ANDROID_BUILD.md before changing any of these:
 * - appId: the Android package. Changing it installs a different app with empty data.
 * - server.androidScheme + server.hostname: together they are the web origin
 *   (https://localhost). IndexedDB and localStorage belong to that origin, so
 *   changing either makes all existing Nomie data invisible to the app.
 */
const config: CapacitorConfig = {
  appId: 'com.nomie6.personal',
  appName: 'Nomie',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
  // android.webContentsDebuggingEnabled is left at its default: on for debug builds, off for release builds
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
    },
  },
}

export default config
