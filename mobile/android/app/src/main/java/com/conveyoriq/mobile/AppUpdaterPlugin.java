package com.conveyoriq.mobile;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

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
            call.reject("Unable to read installed app version: " + e.getMessage());
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String downloadUrl = call.getString("url", "");
        String expectedSha256 = call.getString("sha256", "");

        if (downloadUrl == null || (!downloadUrl.startsWith("http://") && !downloadUrl.startsWith("https://"))) {
            call.reject("Invalid update download URL.");
            return;
        }

        executor.execute(() -> {
            HttpURLConnection conn = null;
            File apkFile = null;
            try {
                Context ctx = getContext();
                File updatesDir = new File(ctx.getCacheDir(), "updates");
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    call.reject("Unable to create update cache directory.");
                    return;
                }
                apkFile = new File(updatesDir, "ConveyorIQ-update.apk");
                if (apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }

                emitProgress("downloading", 0, 0, 0);

                URL url = new URL(downloadUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                conn.setInstanceFollowRedirects(true);
                conn.connect();

                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    call.reject("Update server returned HTTP " + code);
                    return;
                }

                long totalBytes = conn.getContentLengthLong();
                long receivedBytes = 0;
                int lastPercent = -1;

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(apkFile)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                        receivedBytes += read;
                        if (totalBytes > 0) {
                            int percent = (int) Math.min(100, (receivedBytes * 100L) / totalBytes);
                            if (percent != lastPercent && (percent % 5 == 0 || percent == 100)) {
                                lastPercent = percent;
                                emitProgress("downloading", percent, receivedBytes, totalBytes);
                            }
                        }
                    }
                    out.flush();
                }

                emitProgress("verifying", 100, receivedBytes, totalBytes);
                String actualSha = bytesToHex(digest.digest());
                if (expectedSha256 != null && !expectedSha256.trim().isEmpty()) {
                    if (!actualSha.equalsIgnoreCase(expectedSha256.trim())) {
                        //noinspection ResultOfMethodCallIgnored
                        apkFile.delete();
                        call.reject("APK checksum mismatch. Update aborted for security.");
                        return;
                    }
                }

                PackageManager pm = ctx.getPackageManager();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !pm.canRequestPackageInstalls()) {
                    Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    permIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(permIntent);

                    JSObject res = new JSObject();
                    res.put("status", "permission_required");
                    res.put("message", "Enable 'Install unknown apps' for ConveyorIQ, then tap Update Now again.");
                    res.put("sha256", actualSha);
                    call.resolve(res);
                    return;
                }

                emitProgress("installing", 100, receivedBytes, totalBytes);
                Uri apkUri = FileProvider.getUriForFile(
                    ctx,
                    ctx.getPackageName() + ".fileprovider",
                    apkFile
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(installIntent);

                JSObject res = new JSObject();
                res.put("status", "installer_opened");
                res.put("message", "Android installer opened. Tap Update to install.");
                res.put("sha256", actualSha);
                call.resolve(res);
            } catch (Exception e) {
                if (apkFile != null && apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }
                call.reject("Update failed: " + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    private void emitProgress(String stage, int percent, long receivedBytes, long totalBytes) {
        JSObject payload = new JSObject();
        payload.put("stage", stage);
        payload.put("percent", percent);
        payload.put("receivedBytes", receivedBytes);
        payload.put("totalBytes", totalBytes);
        notifyListeners("downloadProgress", payload);
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b));
        }
        return sb.toString();
    }
}
