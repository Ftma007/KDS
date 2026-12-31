package com.sufra.kds;

import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * Screen updates without a new APK (see LiveUpdateCore). Separate from KdsNativePlugin,
 * so the printing code is untouched. Loaded by Capacitor before the screens open.
 *
 * From the screens:
 *   ready()            the screens are up: confirms a new copy on its first start
 *   check({url})       fetches the update list from the live site (no browser CORS rules)
 *   download({baseUrl, id, files, manifest})  fetches and checks a newer copy; used at the next start
 *   status()           what is running and what is waiting
 */
@CapacitorPlugin(name = "KdsUpdate")
public class KdsUpdatePlugin extends Plugin {

    private static final String PREFS = "KdsLiveUpdate";
    private static final String CAP_PREFS = "CapWebViewSettings";   // Capacitor's own (com.getcapacitor.plugin.WebView)
    private static final long WATCHDOG_MS = 45000;

    private LiveUpdateCore core;
    private String lastLaunch = "NONE";

    private static final class Prefs implements LiveUpdateCore.Store {
        private final SharedPreferences p;
        private SharedPreferences.Editor e;
        Prefs(SharedPreferences p) { this.p = p; }
        public String get(String k) { return p.getString(k, null); }
        public void put(String k, String v) {
            if (e == null) e = p.edit();
            if (v == null) e.remove(k); else e.putString(k, v);
        }
        public void save() { if (e != null) { e.commit(); e = null; } }   // commit: written before the screens load
    }

    @Override
    public void load() {
        try {
            core = new LiveUpdateCore(
                new File(getContext().getFilesDir(), "kds-screens"),
                new Prefs(getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE)),
                new Prefs(getContext().getSharedPreferences(CAP_PREFS, Activity.MODE_PRIVATE)));
            LiveUpdateCore.Launch launch = core.onLaunch(apkStamp());
            lastLaunch = launch.name();
            if (launch == LiveUpdateCore.Launch.TRIAL) {
                // If the new copy never says it is up, go back while the app is still open.
                new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                    public void run() {
                        if (!core.trialPending()) return;
                        String back = core.undoTrial();
                        lastLaunch = "UNDONE";
                        if (back == null) return;
                        if (back.isEmpty()) bridge.setServerAssetPath("public");
                        else bridge.setServerBasePath(back);
                    }
                }, WATCHDOG_MS);
            }
        } catch (Throwable t) {
            core = null;   // updates off for this start; the screens still open as usual
        }
    }

    /** Changes whenever an APK is installed, even the same version again. */
    private String apkStamp() {
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return pi.versionName + "|" + pi.lastUpdateTime;
        } catch (Exception e) {
            return "unknown";
        }
    }

    @PluginMethod
    public void ready(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("confirmed", core != null && core.confirm());
        call.resolve(ret);
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", core != null);
        ret.put("launch", lastLaunch);
        if (core != null) {
            ret.put("runningId", core.runningId());
            ret.put("stagedId", core.stagedId());
            ret.put("trialPending", core.trialPending());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void check(final PluginCall call) {
        final String url = call.getString("url");
        if (core == null) { call.reject("Updates are off on this screen."); return; }
        new Thread(new Runnable() {
            public void run() {
                try {
                    JSObject ret = new JSObject();
                    ret.put("text", LiveUpdateCore.fetchText(url, 1024 * 1024));
                    call.resolve(ret);
                } catch (Throwable t) {
                    call.reject(String.valueOf(t.getMessage()));
                }
            }
        }).start();
    }

    @PluginMethod
    public void download(final PluginCall call) {
        if (core == null) { call.reject("Updates are off on this screen."); return; }
        final String baseUrl = call.getString("baseUrl");
        final String id = call.getString("id");
        final String manifest = call.getString("manifest");
        final List<LiveUpdateCore.FileEntry> files = new ArrayList<LiveUpdateCore.FileEntry>();
        try {
            JSArray arr = call.getArray("files");
            if (arr == null) throw new IllegalArgumentException("files is required");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject f = arr.getJSONObject(i);
                files.add(new LiveUpdateCore.FileEntry(f.getString("path"), f.getString("sha256"), f.getLong("size")));
            }
        } catch (Throwable t) {
            call.reject("Bad file list: " + t.getMessage());
            return;
        }
        new Thread(new Runnable() {
            public void run() {
                try {
                    JSObject ret = new JSObject();
                    ret.put("result", core.download(baseUrl, id, files, manifest));
                    call.resolve(ret);
                } catch (Throwable t) {
                    call.reject(String.valueOf(t.getMessage()));
                }
            }
        }).start();
    }
}
