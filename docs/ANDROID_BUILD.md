# Android build, signing and installation

## 1. The two apps

| Build type | App id | Label | Signed with | Use |
|---|---|---|---|---|
| **release** | `io.github.janus_lab.gnomon` | Gnomon | **the release key** (§3, `docs/RELEASING.md`) | the public app: GitHub Releases, or your own build |
| **preview** | `com.nomie6.personal.preview` | Gnomon (was "Nomie Preview" up to Preview 23) | the pinned preview key (a debug key) | **the owner's everyday app** (all previews and the ready build; app ID and key frozen; never published) |
| debug | `io.github.janus_lab.gnomon.debug` | Gnomon Debug | debug key | development, Chrome remote debugging |

The public ID is `applicationId` in `android/app/build.gradle`; the preview build's ID is set exactly in its `androidComponents` block, not as a suffix (`android-app-ids.spec.ts`). Until 1.0.0 the release type was `com.nomie6.personal`, which was never installed.

**The preview key.** The preview app accepts updates only when they are signed with the key that signed the first preview APK (certificate SHA-256 `F8:C4:B4:15:29:18:B7:74:6F:67:1B:CB:C0:AB:15:15:04:0F:60:DB:47:D2:29:83:94:BB:59:1A:2E:3B:70:F2`). That key is a standard Android debug key (passwords `android`), pinned to `~/.nomie/preview-debug.keystore` (or `NOMIE_PREVIEW_KEYSTORE`; set it explicitly when Java's home folder differs from your shell's, otherwise Gradle looks in the wrong place and stops). Keep a copy of that file: without it, a new preview build cannot update the installed preview app, and the build stops with an error instead of signing with another key. It is not secret in the way your personal key is, but keep it out of the repository anyway.

Each app id has its own data. **Never** sign a release with any key other than the release key. Android only installs an update when it is signed with the same key as the installed app. If the key differs, the update is refused, and the only way out is to uninstall, which deletes the app's data and its on-device snapshots.

Frozen forever: the app IDs `com.nomie6.personal.preview` and (from its first release) `io.github.janus_lab.gnomon`, and in `capacitor.config.ts` `server.androidScheme: 'https'` and `server.hostname: 'localhost'`. The WebView data (all Nomie data) belongs to that origin.

## 2. Toolchain (one-time)

- Node 22 or later (`.nvmrc`), npm.
- JDK 21 (Android Studio bundles one), Android SDK platform 36 and build-tools 36. Command-line only: install the Android command-line tools, then `sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0"`.
- Set `JAVA_HOME` and `ANDROID_HOME` (or open `android/` once in Android Studio, which writes `android/local.properties`).
- About 4 GB of free RAM for the web build.

## 3. The release signing key (one-time)

Published releases are signed by GitHub Actions with the key in the repository's secrets: how to create it (with `openssl`, no Java needed) and add it is in `docs/RELEASING.md`. To sign a release build on your own computer with it, either set

```bash
export GNOMON_RELEASE_KEYSTORE=~/.gnomon/gnomon-release.p12 GNOMON_RELEASE_KEY_ALIAS=gnomon
export GNOMON_RELEASE_STORE_PASSWORD=…   # better: read it from your password manager
```

or create `~/.nomie/keystore.properties` (`chmod 600`; a `.p12` or `.jks` file):

```properties
storeFile=/Users/YOU/.gnomon/gnomon-release.p12
storePassword=…
keyAlias=gnomon
keyPassword=…
```

`android/app/build.gradle` reads the environment variables first, then that file (or the path in `NOMIE_KEYSTORE_PROPERTIES`). Without a key, `assembleRelease` produces an unsigned APK that Android will not install; on CI it stops instead. If you build Gnomon for yourself only, any key of your own works the same way.

Protect the key:
- Keep at least two copies of the key file and its password offline (for example an encrypted USB stick and a password manager). **If you lose the key you can never update the installed app again**, so you would have to back up, uninstall and restore.
- Never commit it. `*.jks`, `*.keystore` and `keystore.properties` are git-ignored. Never paste it or its passwords into a chat, an issue or another agent.

## 4. Build

```bash
npm ci
npm run build:native          # web bundle without service worker → dist/
npx cap sync android          # copies dist/ into android/app/src/main/assets/public
cd android
./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk  (release key)
./gradlew assemblePreview     # → app/build/outputs/apk/preview/app-preview.apk  (the owner's app)
```

Before **every** APK you install over an earlier one, raise `versionCode` in `android/app/version.properties` (and usually `versionName`). Android refuses to install an equal or lower code over the installed one.

## 5. Install

- USB: enable Developer options → USB debugging, then `adb install -r app-release.apk` (`-r` keeps the data).
- Without a computer: copy the APK to the phone, open it, allow "Install unknown apps" for your file manager.
- First install of the daily app: open it. If you used Nomie in a browser before, make a backup there first (Settings → Backup Data), then in the app use Settings → Import Data. A new install never sees browser data, because the origin is different.

## 6. Updating the app safely

1. In the installed app: Settings → Backup Data → save the file outside the phone.
2. Raise `versionCode`, build `assembleRelease` with your key, `adb install -r`.
3. Open the app and check your latest logs are there.

Android-only settings: Settings > Full screen (hide the status bar; stored natively, applied before the page loads). Backups: Settings > Backup Data offers "Save to a folder" (document picker; the saved copy is read back and checked) or "Share with an app" (Android cannot report whether that app kept it, so Nomie asks).

On the first start after an update, the app (a) clears the WebView's HTTP resource cache once (`MainActivity.clearWebCacheAfterUpdate`), so no old asset can be used with the new code, and (b) contains no service worker. Neither touches IndexedDB or localStorage. On the first start after each version, a 5-year usage rebuild also runs in the background.

## 7. What not to do

- Don't change the app id, `androidScheme` or `hostname`.
- Don't enable `allowBackup` without understanding §6 of STORAGE_ARCHITECTURE.md.
- Don't use "Clear storage" in Android settings unless you have a backup file outside the phone: it deletes everything, snapshots included.
- Don't install a preview or debug APK expecting it to update the real app. They are separate apps.

## 8. Troubleshooting

| Symptom | Check |
|---|---|
| "App not installed" on update | versionCode not raised, or a different signing key |
| Blank screen | `adb logcat \| grep -i -E "capacitor\|chromium\|nomie"`. With a debug build: `chrome://inspect` on a computer |
| Out of memory during `npm run build:native` | close other programs; the build needs about 3 GB of heap |
| Gradle cannot download (behind a TLS-intercepting proxy) | import the proxy's CA into the JDK: `keytool -importcert -cacerts -alias proxy -file ca.pem` |
| "Preview keystore not found" | set `NOMIE_PREVIEW_KEYSTORE=/path/to/preview-debug.keystore` (§1) |

## 9. Launch screen and icons

- **Launch screen:** Android 12+ SplashScreen API (`androidx.core:core-splashscreen`). Theme `AppTheme.NoActionBarLaunch` in `res/values/styles.xml`: night navy background (`@color/nomie_launch_background`, `#1A2D44`), Gnomon's mark (`res/drawable-nodpi/splash_icon.png`, with its ground clipped to the disc) on a dusk navy disc (`@color/nomie_launch_icon_background`, `#2A4664`). `MainActivity` calls `installSplashScreen()` before `super.onCreate()` and keeps the launch screen until the page calls `NomieWindow.appReady` (from `hideSplashScreen()` in `App.svelte`, one painted frame after the web loading screen is removed), at most 6 s. The web loading screen shows the same disc and mark at the same size, so the hand-over doesn't jump.
- **Never** put `android:background` in a theme (every view would get it; this caused the first-start square in Nov 2026), and never build views with the activity before `super.onCreate()` (CLAUDE.md I21).
- **Icons:** all made by `scripts/brand.mjs` (`docs/BRANDING.md`); never edit the PNGs by hand. Adaptive icon `res/mipmap-anydpi-v26/ic_gnomon.xml` and `ic_gnomon_round.xml` = `mipmap-*/ic_gnomon_background.png` (sky and ground) + `ic_gnomon_foreground.png` (sun, shadow, gnomon) + `ic_gnomon_monochrome.png` (themed icons, Android 13+); legacy `mipmap-*/ic_gnomon.png` and `ic_gnomon_round.png`.
- **Launcher entry:** the `<activity-alias android:name=".GnomonLauncher">` in `AndroidManifest.xml` (it opens `MainActivity`). Launchers cache an entry's icon across updates (build 24 kept showing Nomie's icon on ColorOS), so the entry got a new component name in build 25. Don't rename it again: launchers drop a renamed entry from the home screen. `node scripts/apk-check.mjs <apk>` checks the label, version name, entry, icons and key in a built APK.
- **Version:** `android/app/version.properties` (`versionName` is what people see: Android's App info and the app's Settings; raise `versionCode` for every APK).

## 10. Location

- Location Lookup uses the app's own plugin `NomieLocation` (`LocationPlugin.java`): `lastKnown` (the position Android already has, instant) and `current` (one new fix, platform fused provider on Android 12+, else network, else GPS; timeout 15 s). It uses Android's `LocationManager` only, so it needs no Google Play Services.
- Do not use `navigator.geolocation` on a path the user waits for: in the WebView it waits for a brand new fix on every request (Chromium's platform provider); Chrome uses Google's fused location instead. That difference made every save take 2-3 s in Preview 3 (CLAUDE.md I23).
- Permissions: `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION` in the manifest (unchanged). The prompt appears at start-up when Location Lookup is on and the permission is missing; approximate location is enough.

## 11. Wallpaper colours (Material You)

- `NomieWindow.systemColors` (`WindowModePlugin.java`) reads `android.R.color.system_accent1_500` and `system_neutral1_500` on Android 12+ (API 31) and returns `{ available, accent, neutral }`; older versions return `available: false` and the Wallpaper choice is not shown.
- No library is involved (no Material Components). The web side builds its own palette from those two colours (`src/domains/theme/color-schemes.ts`, `seedFromSystemColors`), so contrast stays under the app's control. The colours are read at start and when coming back to the app (a new wallpaper shows after returning to Nomie).
- The launch screen stays Nomie blue in every scheme (it is drawn by Android before the page loads).
