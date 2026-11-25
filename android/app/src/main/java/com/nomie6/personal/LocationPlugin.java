package com.nomie6.personal;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Location for "Location Lookup" (Settings > Features), straight from Android's
 * LocationManager.
 *
 * Why not navigator.geolocation: in the Android WebView, Chromium uses the platform
 * LocationManager and waits for a brand new fix on every request (it never uses the
 * position Android already has). Indoors that takes seconds or times out, and saving an
 * entry used to wait for it (2-3 s per tap, Nov 2026). Chrome itself uses Google's fused
 * location instead, which is why the web app felt instant.
 *
 * lastKnown: the most recent position any provider already has (no waiting, no battery).
 * current:   one new position (Android may answer from a very recent one), with a timeout.
 * No Google Play Services dependency: works on phones without them.
 */
@CapacitorPlugin(
    name = "NomieLocation",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION })
    }
)
public class LocationPlugin extends Plugin {

    private static final int DEFAULT_TIMEOUT_MS = 15000;

    private boolean hasLocationPermission() {
        Context c = getContext();
        return ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private LocationManager manager() {
        return (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
    }

    private static JSObject toJs(Location l) {
        JSObject r = new JSObject();
        if (l == null) {
            r.put("available", false);
            return r;
        }
        long ageMs = Math.max(0, (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000L);
        r.put("available", true);
        r.put("latitude", l.getLatitude());
        r.put("longitude", l.getLongitude());
        r.put("accuracy", l.hasAccuracy() ? l.getAccuracy() : null);
        r.put("ageMs", ageMs);
        r.put("provider", l.getProvider());
        return r;
    }

    /** Resolves { permission: false } or { available, latitude, longitude, accuracy, ageMs, provider } */
    @PluginMethod
    public void lastKnown(PluginCall call) {
        if (!hasLocationPermission()) {
            JSObject r = new JSObject();
            r.put("permission", false);
            r.put("available", false);
            call.resolve(r);
            return;
        }
        LocationManager lm = manager();
        Location best = null;
        if (lm != null) {
            for (String provider : lm.getAllProviders()) {
                try {
                    Location l = lm.getLastKnownLocation(provider);
                    if (l == null) continue;
                    if (best == null || l.getElapsedRealtimeNanos() > best.getElapsedRealtimeNanos()) best = l;
                } catch (SecurityException | IllegalArgumentException ignored) {
                    // provider not usable with our permission: skip it
                }
            }
        }
        JSObject r = toJs(best);
        r.put("permission", true);
        call.resolve(r);
    }

    /**
     * One new position. Options: timeoutMs (default 15000), prompt (ask for the
     * permission if it is missing; default false). Rejects with code DENIED, OFF or TIMEOUT.
     */
    @PluginMethod
    public void current(PluginCall call) {
        if (hasLocationPermission()) {
            getFix(call);
        } else if (Boolean.TRUE.equals(call.getBoolean("prompt", false))) {
            requestPermissionForAlias("location", call, "afterPermission");
        } else {
            call.reject("Location permission not granted", "DENIED");
        }
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED || hasLocationPermission()) {
            getFix(call);
        } else {
            call.reject("Location permission denied", "DENIED");
        }
    }

    private static String chooseProvider(LocationManager lm) {
        // Android's own fused provider (12+, no Google services needed), then network, then GPS
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && lm.hasProvider(LocationManager.FUSED_PROVIDER)
            && lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)) return LocationManager.FUSED_PROVIDER;
        if (lm.getAllProviders().contains(LocationManager.NETWORK_PROVIDER) && lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) return LocationManager.NETWORK_PROVIDER;
        if (lm.getAllProviders().contains(LocationManager.GPS_PROVIDER) && lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) return LocationManager.GPS_PROVIDER;
        return null;
    }

    private void getFix(PluginCall call) {
        LocationManager lm = manager();
        String provider = lm == null ? null : chooseProvider(lm);
        if (provider == null) {
            call.reject("Location is turned off", "OFF");
            return;
        }
        int timeoutMs = call.getInt("timeoutMs", DEFAULT_TIMEOUT_MS);
        Handler main = new Handler(Looper.getMainLooper());
        AtomicBoolean done = new AtomicBoolean(false);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                CancellationSignal cancel = new CancellationSignal();
                main.postDelayed(() -> {
                    if (done.compareAndSet(false, true)) {
                        cancel.cancel();
                        call.reject("No position within " + timeoutMs + " ms", "TIMEOUT");
                    }
                }, timeoutMs);
                lm.getCurrentLocation(provider, cancel, ContextCompat.getMainExecutor(getContext()), (Location l) -> {
                    if (!done.compareAndSet(false, true)) return;
                    if (l == null) call.reject("No position available", "TIMEOUT");
                    else call.resolve(toJs(l));
                });
            } else {
                LocationListener listener = new LocationListener() {
                    @Override public void onLocationChanged(Location l) {
                        lm.removeUpdates(this);
                        if (done.compareAndSet(false, true)) call.resolve(toJs(l));
                    }
                    @Override public void onStatusChanged(String p, int s, Bundle e) {}
                    @Override public void onProviderEnabled(String p) {}
                    @Override public void onProviderDisabled(String p) {}
                };
                main.postDelayed(() -> {
                    if (done.compareAndSet(false, true)) {
                        lm.removeUpdates(listener);
                        call.reject("No position within " + timeoutMs + " ms", "TIMEOUT");
                    }
                }, timeoutMs);
                lm.requestSingleUpdate(provider, listener, Looper.getMainLooper());
            }
        } catch (SecurityException e) {
            if (done.compareAndSet(false, true)) call.reject("Location permission not granted", "DENIED");
        } catch (IllegalArgumentException e) {
            if (done.compareAndSet(false, true)) call.reject("Location provider unavailable", "OFF");
        }
    }
}
