package com.nomie6.personal;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Status bar mode for the Android app (Settings > Full screen), and the "app is ready"
 * signal that ends the launch screen (appReady, see MainActivity).
 *
 * "shown"  (default): the status bar is visible; the page keeps clear of it through the
 *                     safe-area insets (see --nomie-safe-* in src/style/main.css).
 * "hidden": the status bar is hidden. A swipe down from the top edge shows it for a
 *           moment over the app (BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE), without moving
 *           the layout. The navigation/gesture bar is not changed.
 *
 * The mode is kept in the app's SharedPreferences, so MainActivity applies it before
 * the page loads (no flash at start) and again whenever the window gets focus back.
 * Edge-to-edge itself is handled by Capacitor's SystemBars (insetsHandling "css").
 */
@CapacitorPlugin(name = "NomieWindow")
public class WindowModePlugin extends Plugin {

    static final String PREFS = "nomie_native";
    static final String KEY = "status_bar_mode";
    static final String SHOWN = "shown";
    static final String HIDDEN = "hidden";

    static String mode(Context context) {
        String value = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, SHOWN);
        return HIDDEN.equals(value) ? HIDDEN : SHOWN;
    }

    /** Apply the saved mode to the activity window. Call on the main thread. */
    static void apply(Activity activity) {
        if (activity == null) return;
        Window window = activity.getWindow();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (HIDDEN.equals(mode(activity))) {
            controller.hide(WindowInsetsCompat.Type.statusBars());
        } else {
            controller.show(WindowInsetsCompat.Type.statusBars());
        }
    }

    /**
     * The page has drawn its first screen: the launch screen may go (MainActivity).
     * Safe to call more than once.
     */
    @PluginMethod
    public void appReady(PluginCall call) {
        MainActivity.markWebAppReady();
        call.resolve();
    }

    /**
     * Android 12+ system colours (Material You, derived from the wallpaper), for the
     * Wallpaper colour scheme: { available, accent, neutral } as #rrggbb (tone 500 of
     * the accent1 and neutral1 palettes). The page builds its own palette from them
     * (src/domains/theme), so contrast stays under Nomie's control.
     */
    @PluginMethod
    public void systemColors(PluginCall call) {
        JSObject out = new JSObject();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            out.put("available", false);
            call.resolve(out);
            return;
        }
        try {
            Context c = getContext();
            out.put("accent", hex(c.getColor(android.R.color.system_accent1_500)));
            out.put("neutral", hex(c.getColor(android.R.color.system_neutral1_500)));
            out.put("available", true);
        } catch (Exception e) {
            out.put("available", false);
        }
        call.resolve(out);
    }

    private static String hex(int color) {
        return String.format("#%06x", color & 0xFFFFFF);
    }

    @PluginMethod
    public void getStatusBar(PluginCall call) {
        JSObject out = new JSObject();
        out.put("mode", mode(getContext()));
        call.resolve(out);
    }

    @PluginMethod
    public void setStatusBar(PluginCall call) {
        String requested = call.getString("mode", SHOWN);
        if (!SHOWN.equals(requested) && !HIDDEN.equals(requested)) {
            call.reject("mode must be 'shown' or 'hidden'");
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!prefs.edit().putString(KEY, requested).commit()) {
            call.reject("The setting could not be saved");
            return;
        }
        getActivity().runOnUiThread(() -> {
            apply(getActivity());
            JSObject out = new JSObject();
            out.put("mode", requested);
            call.resolve(out);
        });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        apply(getActivity());
    }
}
