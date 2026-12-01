import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Nomie personal Android app.
 *
 * FROZEN VALUES - read docs/ANDROID_BUILD.md before changing any of these:
 * - appId: only used by Capacitor's tooling. The real app IDs are set in
 *   android/app/build.gradle: io.github.janus_lab.gnomon (public release) and
 *   com.nomie6.personal.preview (the owner's install, frozen). Changing an installed app's ID
 *   installs a different app with empty data.
 * - server.androidScheme + server.hostname: together they are the web origin
 *   (https://localhost). IndexedDB and localStorage belong to that origin, so
 *   changing either makes all existing Nomie data invisible to the app.
 */
const config: CapacitorConfig = {
  appId: 'com.nomie6.personal',
  appName: 'Gnomon',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
  // android.webContentsDebuggingEnabled is left at its default: on for debug builds, off for release builds
  plugins: {
    SystemBars: {
      // Edge to edge; the page pads itself with the --nomie-safe-* variables (src/style/main.css)
      insetsHandling: 'css',
      // index.html has viewport-fit=cover: start edge to edge instead of switching after load
      initialViewportFitValueHint: 'cover',
    },
  },
}

export default config
