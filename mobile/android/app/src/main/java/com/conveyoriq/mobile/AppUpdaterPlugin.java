package com.conveyoriq.mobile;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject result = new JSObject();
            result.put("versionName", info.versionName != null ? info.versionName : "0.0.0");
            result.put("versionCode", versionCode);
            result.put("packageName", ctx.getPackageName());
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Unable to read installed app version.");
        }
    }

    @PluginMethod
    public void openUpdateUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String expectedOrigin = call.getString("expectedOrigin", "");

        if (rawUrl == null || (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://"))) {
            call.reject("Invalid update download URL.");
            return;
        }
        try {
            Uri uri = Uri.parse(rawUrl);
            String host = uri.getHost();
            if (host == null || host.trim().isEmpty()) {
                call.reject("Update URL is missing a valid host.");
                return;
            }
            if (expectedOrigin != null && !expectedOrigin.trim().isEmpty()) {
                Uri expected = Uri.parse(expectedOrigin.trim());
                boolean sameHost = host.equalsIgnoreCase(expected.getHost());
                boolean sameScheme = uri.getScheme() != null && uri.getScheme().equalsIgnoreCase(expected.getScheme());
                if (!sameHost || !sameScheme) {
                    call.reject("Blocked untrusted update URL origin.");
                    return;
                }
            }

            Intent browserIntent = new Intent(Intent.ACTION_VIEW, uri);
            browserIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(browserIntent);

            JSObject res = new JSObject();
            res.put("status", "download_started");
            res.put("message", "Update download opened safely in your browser. Verify and tap Install.");
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Unable to open update URL.");
        }
    }
}
