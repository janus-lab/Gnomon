package com.nomie6.personal;

import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebView;

import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String PREFS = "nomie_native";
    private static final String CACHE_MARKER = "web_cache_cleared_for_install";

    /** The launch screen never stays longer than this, even if the page never reports in */
    private static final long MAX_LAUNCH_SCREEN_MS = 6000;
    /** Set by the page (NomieWindow.appReady) once its first screen has been drawn */
    private static volatile boolean webAppReady = false;

    static void markWebAppReady() {
        webAppReady = true;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Launch screen (styles.xml AppTheme.NoActionBarLaunch): stays until the web app has
        // drawn its first screen, so the app appears in one step, with no blank WebView or
        // second loading screen in between. Must run before super.onCreate().
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        final long shownAt = SystemClock.uptimeMillis();
        splash.setKeepOnScreenCondition(() -> !webAppReady && SystemClock.uptimeMillis() - shownAt < MAX_LAUNCH_SCREEN_MS);

        registerPlugin(DocumentSaverPlugin.class); // "Save backup to..." (DocumentSaverPlugin.java)
        registerPlugin(WindowModePlugin.class); // Settings > Full screen (WindowModePlugin.java)
        registerPlugin(LocationPlugin.class); // Location Lookup without the WebView's slow geolocation (LocationPlugin.java)
        clearWebCacheAfterUpdate();
        super.onCreate(savedInstanceState);
        WindowModePlugin.apply(this); // before the page shows: no status bar flash in full screen mode
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Dialogs, the share sheet and other apps can bring the status bar back
        if (hasFocus) WindowModePlugin.apply(this);
    }

    /**
     * After every install or update of the APK, clear the WebView's HTTP resource
     * cache once, before the app loads, so a cached index.html or script from the
     * previous version can never be used with the new one.
     *
     * WebView.clearCache only clears the resource cache. It does NOT touch
     * IndexedDB, localStorage or any other web storage, where Nomie keeps its data.
     */
    private void clearWebCacheAfterUpdate() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            String marker = info.lastUpdateTime + ":" + info.versionName;
            SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
            if (marker.equals(prefs.getString(CACHE_MARKER, null))) return;

            // Application context on purpose: built with the activity (still on its launch
            // theme here), this WebView inherited that theme. Together with the old theme-wide
            // android:background that is the most likely source of the square shown on the
            // first start after installing (device test, Nov 2026). Nothing here needs the
            // activity: the cache is shared by every WebView of the app.
            WebView temporary = new WebView(getApplicationContext());
            temporary.clearCache(true); // the cache is shared by every WebView of the app
            temporary.destroy();
            prefs.edit().putString(CACHE_MARKER, marker).commit();
            Log.i("Nomie", "WebView resource cache cleared after install/update " + marker);
        } catch (Exception e) {
            Log.w("Nomie", "Could not clear the WebView cache after an update", e);
        }
    }
}
