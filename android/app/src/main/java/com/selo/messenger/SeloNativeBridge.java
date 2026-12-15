package com.selo.messenger;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.JavascriptInterface;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;

public class SeloNativeBridge {
    public static final int REQ_POST_NOTIFICATIONS = 9042;
    public static volatile boolean isForegroundActive = true;

    private final MainActivity activity;

    public SeloNativeBridge(MainActivity activity) {
        this.activity = activity;
    }

    public static void ensureBackgroundWorkersIfEnabled(Context ctx) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            boolean enabled = prefs.getBoolean(SeloNotificationHelper.KEY_ENABLED, false);
            Intent serviceIntent = new Intent(ctx, SeloBackgroundService.class);
            if (enabled && SeloNotificationHelper.hasNotificationPermission(ctx)) {
                SeloNotificationHelper.ensureChannels(ctx);
                if (isForegroundActive) {
                    try {
                        ContextCompat.startForegroundService(ctx, serviceIntent);
                    } catch (Throwable ignored) {
                        // Fallback to periodic JobScheduler when OEM blocks FGS
                    }
                }
                SeloNotificationHelper.schedulePeriodicJob(ctx);
            } else {
                try {
                    ctx.stopService(serviceIntent);
                } catch (Throwable ignored) {
                }
                SeloNotificationHelper.cancelPeriodicJob(ctx);
            }
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return true;
    }

    @JavascriptInterface
    public String getNotificationPermission() {
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                int state = ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS);
                if (state == PackageManager.PERMISSION_GRANTED) {
                    return NotificationManagerCompat.from(activity).areNotificationsEnabled() ? "granted" : "denied";
                }
                if (ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.POST_NOTIFICATIONS)) {
                    return "default";
                }
                SharedPreferences prefs = activity.getSharedPreferences(
                    SeloNotificationHelper.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                boolean askedBefore = prefs.getBoolean("asked_notif_perm", false);
                return askedBefore ? "denied" : "default";
            }
            return NotificationManagerCompat.from(activity).areNotificationsEnabled() ? "granted" : "denied";
        } catch (Throwable ignored) {
            return "default";
        }
    }

    @JavascriptInterface
    public void requestNotificationPermission() {
        try {
            activity.runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 33) {
                        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                            == PackageManager.PERMISSION_GRANTED) {
                            String status = NotificationManagerCompat.from(activity).areNotificationsEnabled()
                                ? "granted"
                                : "denied";
                            activity.dispatchNotificationPermissionResult(status);
                            return;
                        }
                        SharedPreferences prefs = activity.getSharedPreferences(
                            SeloNotificationHelper.PREFS_NAME,
                            Context.MODE_PRIVATE
                        );
                        prefs.edit().putBoolean("asked_notif_perm", true).apply();
                        ActivityCompat.requestPermissions(
                            activity,
                            new String[] { Manifest.permission.POST_NOTIFICATIONS },
                            REQ_POST_NOTIFICATIONS
                        );
                    } else {
                        String status = NotificationManagerCompat.from(activity).areNotificationsEnabled()
                            ? "granted"
                            : "denied";
                        activity.dispatchNotificationPermissionResult(status);
                    }
                } catch (Throwable ignored) {
                    activity.dispatchNotificationPermissionResult("denied");
                }
            });
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void showBlindNotification(String title, String body) {
        try {
            SeloNotificationHelper.showBlindAlert(activity.getApplicationContext(), title, body);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void resetPendingBadge() {
        try {
            SeloNotificationHelper.resetPendingBadge(activity.getApplicationContext());
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public String getAppVersionJson() {
        Context ctx = activity.getApplicationContext();
        try {
            JSONObject obj = new JSONObject();
            obj.put("versionCode", SeloApkUpdater.getVersionCode(ctx));
            obj.put("versionName", SeloApkUpdater.getVersionName(ctx));
            obj.put("otaIndexSha256", SeloOtaManager.getCurrentIndexSha256(ctx));
            obj.put("otaActive", !SeloOtaManager.getActiveServerPath(ctx).isEmpty());
            obj.put("canInstallPackages", SeloApkUpdater.canInstallPackages(ctx));
            return obj.toString();
        } catch (Exception ignored) {
            return "{\"versionCode\":5,\"versionName\":\"1.4\"}";
        }
    }

    @JavascriptInterface
    public void checkOtaUpdate(String serverUrl) {
        SeloOtaManager.checkAndDownload(activity, serverUrl);
    }

    @JavascriptInterface
    public void applyOtaUpdateNow() {
        SeloOtaManager.applyReadyOtaNow(activity);
    }

    @JavascriptInterface
    public void downloadAndInstallApk(String downloadUrl, String expectedSha256) {
        SeloApkUpdater.downloadAndInstall(activity, downloadUrl, expectedSha256);
    }

    @JavascriptInterface
    public boolean canInstallApkPackages() {
        return SeloApkUpdater.canInstallPackages(activity.getApplicationContext());
    }

    @JavascriptInterface
    public void syncBlindConfig(String serverUrl, String targetsJson, boolean enabled) {
        try {
            Context ctx = activity.getApplicationContext();
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String cleanUrl = (serverUrl == null || serverUrl.trim().isEmpty())
                ? SeloNotificationHelper.DEFAULT_SERVER_URL
                : serverUrl.trim();
            String cleanTargets = (targetsJson == null || targetsJson.trim().isEmpty()) ? "[]" : targetsJson;

            prefs.edit()
                .putString(SeloNotificationHelper.KEY_SERVER_URL, cleanUrl)
                .putString(SeloNotificationHelper.KEY_TARGETS_JSON, cleanTargets)
                .putBoolean(SeloNotificationHelper.KEY_ENABLED, enabled)
                .apply();

            activity.runOnUiThread(() -> ensureBackgroundWorkersIfEnabled(ctx));
        } catch (Throwable ignored) {
        }
    }
}
