package com.selo.messenger;

import android.Manifest;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.webkit.JavascriptInterface;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

public class SeloNativeBridge {
    public static final int REQ_POST_NOTIFICATIONS = 9042;
    public static final int REQ_RECORD_AUDIO = 9044;
    public static final int REQ_CAMERA_AND_AUDIO = 9046;
    public static volatile boolean isForegroundActive = false;
    private static volatile WeakReference<MainActivity> activeActivityRef = null;

    private final MainActivity activity;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final SeloNativeVoiceEngine nativeVoiceEngine;
    private AudioFocusRequest voiceCallFocusRequest;
    private volatile boolean voiceCallActive = false;
    private volatile boolean desiredSpeakerOn = false;
    private final AudioManager.OnAudioFocusChangeListener noopFocusListener = focusChange -> {};
    private final Runnable reassertRoutingTask = new Runnable() {
        @Override
        public void run() {
            reassertRoutingNow();
        }
    };

    public SeloNativeBridge(MainActivity activity) {
        this.activity = activity;
        activeActivityRef = new WeakReference<>(activity);
        this.nativeVoiceEngine = new SeloNativeVoiceEngine(activity, this);
    }

    public static void notifyJsFcmTokenUpdated() {
        try {
            WeakReference<MainActivity> ref = activeActivityRef;
            MainActivity act = ref != null ? ref.get() : null;
            if (act != null && !act.isFinishing()) {
                act.dispatchCustomEvent("selo:fcm-token", "{}");
            }
        } catch (Throwable ignored) {
        }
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
    public void notifyAppReady() {
        try {
            if (activity != null && !activity.isFinishing()) {
                activity.dismissLaunchOverlay();
            }
        } catch (Throwable ignored) {
        }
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
            return "{\"versionCode\":7,\"versionName\":\"1.6\"}";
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

    @JavascriptInterface
    public void syncRevokedFilterConfig(String revokedIdsJson, String identitiesJson) {
        try {
            Context ctx = activity.getApplicationContext();
            SeloRevokedFilter.syncConfig(ctx, revokedIdsJson, identitiesJson);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void syncNotificationFilterConfig(
        String revokedIdsJson,
        String mutedGroupTagsJson,
        String identitiesJson
    ) {
        try {
            Context ctx = activity.getApplicationContext();
            SeloRevokedFilter.syncConfig(ctx, revokedIdsJson, mutedGroupTagsJson, identitiesJson);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void syncMutedDirectPeerIds(String mutedDirectIdsJson) {
        try {
            Context ctx = activity.getApplicationContext();
            SeloRevokedFilter.syncMutedDirectPeerIds(ctx, mutedDirectIdsJson);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void setBlindPollToken(String token) {
        try {
            Context ctx = activity.getApplicationContext();
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String cleanToken = (token != null) ? token.trim() : "";
            prefs.edit()
                .putString(SeloNotificationHelper.KEY_POLL_TOKEN, cleanToken)
                .putBoolean(SeloNotificationHelper.KEY_POLL_TOKEN_INVALID, false)
                .apply();
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public boolean consumePollTokenInvalidFlag() {
        try {
            Context ctx = activity.getApplicationContext();
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            boolean invalid = prefs.getBoolean(SeloNotificationHelper.KEY_POLL_TOKEN_INVALID, false);
            if (invalid) {
                prefs.edit().putBoolean(SeloNotificationHelper.KEY_POLL_TOKEN_INVALID, false).apply();
            }
            return invalid;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public String getUsbSecurityStatus() {
        try {
            Context ctx = activity.getApplicationContext();
            boolean adbEnabled = false;
            try {
                adbEnabled = android.provider.Settings.Global.getInt(
                    ctx.getContentResolver(),
                    android.provider.Settings.Global.ADB_ENABLED,
                    0
                ) == 1;
            } catch (Throwable ignored) {
            }

            boolean debuggerConnected = android.os.Debug.isDebuggerConnected() || android.os.Debug.waitingForDebugger();

            boolean usbConnected = false;
            try {
                Intent batteryIntent = ctx.registerReceiver(
                    null,
                    new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED)
                );
                if (batteryIntent != null) {
                    int plugged = batteryIntent.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, -1);
                    usbConnected = (plugged == android.os.BatteryManager.BATTERY_PLUGGED_USB);
                }
            } catch (Throwable ignored) {
            }

            JSONObject res = new JSONObject();
            res.put("adbEnabled", adbEnabled);
            res.put("debuggerConnected", debuggerConnected);
            res.put("usbConnected", usbConnected);
            res.put("threatDetected", debuggerConnected || (adbEnabled && usbConnected));
            return res.toString();
        } catch (Throwable ignored) {
            return "{\"adbEnabled\":false,\"debuggerConnected\":false,\"usbConnected\":false,\"threatDetected\":false}";
        }
    }

    @JavascriptInterface
    public String getFcmToken() {
        try {
            Context ctx = activity.getApplicationContext();
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String cached = prefs.getString(SeloNotificationHelper.KEY_FCM_TOKEN, "");
            if (cached == null) cached = "";
            // Best-effort refresh via FirebaseMessaging (no-op if google-services.json not configured)
            try {
                com.google.firebase.messaging.FirebaseMessaging.getInstance()
                    .getToken()
                    .addOnSuccessListener(fresh -> {
                        if (fresh != null) {
                            String clean = fresh.trim();
                            if (clean.length() >= 32 && clean.length() <= 4096) {
                                String prev = prefs.getString(SeloNotificationHelper.KEY_FCM_TOKEN, "");
                                prefs.edit()
                                    .putString(SeloNotificationHelper.KEY_FCM_TOKEN, clean)
                                    .apply();
                                if (!clean.equals(prev)) {
                                    notifyJsFcmTokenUpdated();
                                }
                            }
                        }
                    });
            } catch (Throwable ignoredNoFcm) {
            }
            return cached.trim();
        } catch (Throwable ignored) {
            return "";
        }
    }

    @JavascriptInterface
    public void setFcmAutoInitEnabled(boolean enabled) {
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance()
                .setAutoInitEnabled(enabled);
        } catch (Throwable ignoredNoFcm) {
        }
    }

    private static String sanitizeExportFilename(String rawName) {
        if (rawName == null) return "selo-backup.selo";
        String normalized = rawName.trim().replace('\\', '/');
        int lastSlash = normalized.lastIndexOf('/');
        String base = lastSlash >= 0 ? normalized.substring(lastSlash + 1) : normalized;
        String safe = base.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.length() > 80) {
            safe = safe.substring(0, 80);
        }
        if (safe.isEmpty() || ".".equals(safe) || "..".equals(safe) || safe.startsWith(".")) {
            return "selo-backup.selo";
        }
        return safe;
    }

    private static boolean isInsideDirectory(File dir, File target) {
        try {
            String dirPath = dir.getCanonicalPath() + File.separator;
            String targetPath = target.getCanonicalPath();
            return targetPath.startsWith(dirPath);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public String saveFileToDevice(String filename, String mimeType, String base64Data) {
        try {
            byte[] bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT);
            String safeName = sanitizeExportFilename(filename);
            String safeMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType : "application/octet-stream";

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, safeMime);
                    values.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);

                    android.content.ContentResolver resolver = activity.getContentResolver();
                    android.net.Uri uri = null;
                    try {
                        uri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    } catch (Throwable t) {
                        values.remove(android.provider.MediaStore.MediaColumns.RELATIVE_PATH);
                        uri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    }

                    if (uri != null) {
                        try (java.io.OutputStream os = resolver.openOutputStream(uri)) {
                            if (os != null) {
                                os.write(bytes);
                                os.flush();
                                return "{\"status\":\"saved\",\"location\":\"Downloads/" + safeName + "\"}";
                            }
                        }
                    }
                } catch (Throwable ignored) {
                }
            }

            try {
                File downloadsDir = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS);
                if (downloadsDir != null) {
                    if (!downloadsDir.exists()) downloadsDir.mkdirs();
                    File outFile = new File(downloadsDir, safeName);
                    if (!isInsideDirectory(downloadsDir, outFile)) {
                        return "{\"status\":\"error\",\"error\":\"Nome de arquivo inválido\"}";
                    }
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    android.media.MediaScannerConnection.scanFile(
                        activity,
                        new String[] { outFile.getAbsolutePath() },
                        new String[] { safeMime },
                        null
                    );
                    return "{\"status\":\"saved\",\"location\":\"Downloads/" + safeName + "\"}";
                }
            } catch (Throwable ignored) {
            }

            activity.runOnUiThread(() -> activity.startCreateDocument(safeName, bytes));
            return "{\"status\":\"picker\"}";
        } catch (Throwable e) {
            return "{\"status\":\"error\",\"error\":\"" + (e.getMessage() != null ? e.getMessage().replace("\"", "'") : "Erro") + "\"}";
        }
    }

    @JavascriptInterface
    public String shareFileFromDevice(String filename, String mimeType, String base64Data) {
        try {
            byte[] bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT);
            String safeName = sanitizeExportFilename(filename);
            shareBytesDirect(activity, safeName, mimeType, bytes);
            return "{\"status\":\"shared\"}";
        } catch (Throwable e) {
            return "{\"status\":\"error\",\"error\":\"" + (e.getMessage() != null ? e.getMessage().replace("\"", "'") : "Erro") + "\"}";
        }
    }

    public static void shareBytesDirect(Context ctx, String filename, String mimeType, byte[] bytes) {
        try {
            String safeName = sanitizeExportFilename(filename);
            File cacheDir = new File(ctx.getCacheDir(), "exports");
            if (!cacheDir.exists()) cacheDir.mkdirs();
            File outFile = new File(cacheDir, safeName);
            if (!isInsideDirectory(cacheDir, outFile)) {
                return;
            }
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
                fos.flush();
            }
            android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(
                ctx,
                ctx.getPackageName() + ".fileprovider",
                outFile
            );
            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType(mimeType != null ? mimeType : "application/octet-stream");
            intent.putExtra(Intent.EXTRA_STREAM, uri);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(intent, "Compartilhar Cofre do Selo");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(chooser);
        } catch (Throwable ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void applyVoiceCallRouting(AudioManager am, boolean speakerEnabled) {
        if (am == null) return;
        try {
            boolean routedViaCommunicationDevice = false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                List<AudioDeviceInfo> devices = am.getAvailableCommunicationDevices();
                if (devices != null) {
                    AudioDeviceInfo target = null;
                    if (speakerEnabled) {
                        for (AudioDeviceInfo dev : devices) {
                            if (dev.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                                target = dev;
                                break;
                            }
                        }
                    } else {
                        int[] preferredTypes = new int[] {
                            AudioDeviceInfo.TYPE_BLE_HEADSET,
                            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                            AudioDeviceInfo.TYPE_USB_HEADSET,
                            AudioDeviceInfo.TYPE_WIRED_HEADSET,
                            AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE,
                        };
                        for (int prefType : preferredTypes) {
                            for (AudioDeviceInfo dev : devices) {
                                if (dev.getType() == prefType) {
                                    target = dev;
                                    break;
                                }
                            }
                            if (target != null) break;
                        }
                    }
                    if (target != null) {
                        AudioDeviceInfo currentDev = am.getCommunicationDevice();
                        if (currentDev != null && currentDev.getId() == target.getId()) {
                            routedViaCommunicationDevice = true;
                        } else {
                            routedViaCommunicationDevice = am.setCommunicationDevice(target);
                        }
                    }
                }
            }
            if (!routedViaCommunicationDevice) {
                if (am.isSpeakerphoneOn() != speakerEnabled) {
                    am.setSpeakerphoneOn(speakerEnabled);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private void reassertRoutingNow() {
        if (!voiceCallActive) return;
        try {
            AudioManager am = (AudioManager) activity.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            if (am.getMode() != AudioManager.MODE_IN_COMMUNICATION) {
                am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            }
            applyVoiceCallRouting(am, desiredSpeakerOn);
        } catch (Throwable ignored) {
        }
    }

    private void scheduleRoutingReassertions() {
        mainHandler.removeCallbacks(reassertRoutingTask);
        if (!voiceCallActive) return;
        mainHandler.postDelayed(reassertRoutingTask, 220L);
        mainHandler.postDelayed(reassertRoutingTask, 750L);
        mainHandler.postDelayed(reassertRoutingTask, 1600L);
    }

    @SuppressWarnings("deprecation")
    @JavascriptInterface
    public void setVoiceCallAudioMode(boolean active) {
        voiceCallActive = active;
        if (!active) {
            desiredSpeakerOn = false;
        }
        mainHandler.removeCallbacks(reassertRoutingTask);
        mainHandler.post(() -> {
            try {
                try {
                    activity.setVolumeControlStream(
                        active ? AudioManager.STREAM_VOICE_CALL : AudioManager.USE_DEFAULT_STREAM_TYPE
                    );
                } catch (Throwable ignored) {
                }
                AudioManager am = (AudioManager) activity.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;
                if (active) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build();
                        voiceCallFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                            .setAudioAttributes(attrs)
                            .setAcceptsDelayedFocusGain(false)
                            .setOnAudioFocusChangeListener(noopFocusListener)
                            .build();
                        am.requestAudioFocus(voiceCallFocusRequest);
                    } else {
                        am.requestAudioFocus(
                            noopFocusListener,
                            AudioManager.STREAM_VOICE_CALL,
                            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                        );
                    }
                    am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    applyVoiceCallRouting(am, desiredSpeakerOn);
                    scheduleRoutingReassertions();
                } else {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        try {
                            am.clearCommunicationDevice();
                        } catch (Throwable ignored) {
                        }
                    }
                    am.setSpeakerphoneOn(false);
                    am.setMode(AudioManager.MODE_NORMAL);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && voiceCallFocusRequest != null) {
                        am.abandonAudioFocusRequest(voiceCallFocusRequest);
                        voiceCallFocusRequest = null;
                    } else {
                        am.abandonAudioFocus(noopFocusListener);
                    }
                }
            } catch (Throwable ignored) {
            }
        });
    }

    @JavascriptInterface
    public void reassertVoiceCallAudioRouting() {
        if (!voiceCallActive) return;
        mainHandler.post(() -> {
            reassertRoutingNow();
            scheduleRoutingReassertions();
        });
    }

    @JavascriptInterface
    public void setVoiceCallSpeakerphone(boolean enabled) {
        desiredSpeakerOn = enabled;
        mainHandler.post(() -> {
            try {
                AudioManager am = (AudioManager) activity.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;
                if (voiceCallActive && am.getMode() != AudioManager.MODE_IN_COMMUNICATION) {
                    am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                }
                applyVoiceCallRouting(am, enabled);
                scheduleRoutingReassertions();
            } catch (Throwable ignored) {
            }
        });
    }

    @JavascriptInterface
    public boolean hasRecordAudioPermission() {
        try {
            return ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public void requestRecordAudioPermission() {
        try {
            activity.runOnUiThread(() -> {
                try {
                    if (ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED) {
                        activity.dispatchAudioPermissionResult("granted");
                        return;
                    }
                    ActivityCompat.requestPermissions(
                        activity,
                        new String[] { Manifest.permission.RECORD_AUDIO },
                        REQ_RECORD_AUDIO
                    );
                } catch (Throwable ignored) {
                    activity.dispatchAudioPermissionResult("denied");
                }
            });
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public boolean hasCameraAndAudioPermission() {
        try {
            boolean hasAudio = ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
            boolean hasCamera = ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED;
            return hasAudio && hasCamera;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public void requestCameraAndAudioPermission() {
        try {
            activity.runOnUiThread(() -> {
                try {
                    List<String> needPerms = new ArrayList<>();
                    if (ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
                        needPerms.add(Manifest.permission.RECORD_AUDIO);
                    }
                    if (ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA)
                        != PackageManager.PERMISSION_GRANTED) {
                        needPerms.add(Manifest.permission.CAMERA);
                    }
                    if (needPerms.isEmpty()) {
                        activity.dispatchCameraAndAudioPermissionResult("granted");
                        return;
                    }
                    ActivityCompat.requestPermissions(
                        activity,
                        needPerms.toArray(new String[0]),
                        REQ_CAMERA_AND_AUDIO
                    );
                } catch (Throwable ignored) {
                    activity.dispatchCameraAndAudioPermissionResult("denied");
                }
            });
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public boolean isNativeVoiceEngineAvailable() {
        return nativeVoiceEngine != null;
    }

    @JavascriptInterface
    public boolean startNativeVoiceCall(
        String callId,
        boolean isOfferer,
        String remoteOfferSdp,
        String iceServersJson
    ) {
        try {
            if (!hasRecordAudioPermission()) {
                return false;
            }
            return nativeVoiceEngine.startCall(callId, isOfferer, remoteOfferSdp, iceServersJson);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public void handleNativeVoiceCallAnswer(String callId, String answerSdp) {
        try {
            nativeVoiceEngine.handleAnswer(callId, answerSdp);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void addNativeVoiceCallIceCandidate(
        String callId,
        String sdpMid,
        int sdpMLineIndex,
        String candidateSdp
    ) {
        try {
            nativeVoiceEngine.addIceCandidate(callId, sdpMid, sdpMLineIndex, candidateSdp);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void setNativeVoiceCallMuted(boolean muted) {
        try {
            nativeVoiceEngine.setMuted(muted);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void endNativeVoiceCall(String callId) {
        try {
            nativeVoiceEngine.endCall(callId);
        } catch (Throwable ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    private static Vibrator getVibratorInstance(Context ctx) {
        try {
            if (ctx == null) return null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    return vm.getDefaultVibrator();
                }
            }
            return (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        } catch (Throwable ignored) {
            return null;
        }
    }

    @JavascriptInterface
    public boolean hasVibratorHardware() {
        try {
            Vibrator vibrator = getVibratorInstance(activity.getApplicationContext());
            return vibrator != null && vibrator.hasVibrator();
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean triggerTactilePattern(String patternJson) {
        try {
            if (patternJson == null || patternJson.trim().isEmpty()) {
                return false;
            }
            JSONArray arr = new JSONArray(patternJson);
            return triggerTactilePatternStatic(activity.getApplicationContext(), arr);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    public static boolean triggerTactilePatternStatic(Context ctx, JSONArray arr) {
        try {
            if (ctx == null || arr == null) return false;
            Vibrator vibrator = getVibratorInstance(ctx.getApplicationContext());
            if (vibrator == null || !vibrator.hasVibrator()) {
                return false;
            }

            int count = Math.min(arr.length(), 32);
            if (count <= 0) {
                return false;
            }

            long[] raw = new long[count];
            long totalMs = 0L;
            int validCount = 0;
            for (int i = 0; i < count; i++) {
                long val = arr.optLong(i, 0L);
                long minStep = (i % 2 == 1) ? 140L : 40L;
                if (val < minStep) val = minStep;
                if (val > 1500L) val = 1500L;
                if (totalMs + val > 12000L) break;
                raw[validCount++] = val;
                totalMs += val;
            }

            if (validCount <= 0) {
                return false;
            }

            // Android waveform starts with initial delay = 0ms followed by [vibrate, pause, vibrate, ...]
            long[] timings = new long[validCount + 1];
            int[] amplitudes = new int[validCount + 1];
            timings[0] = 0L;
            amplitudes[0] = 0;
            for (int i = 0; i < validCount; i++) {
                timings[i + 1] = raw[i];
                amplitudes[i + 1] = (i % 2 == 0) ? 255 : 0;
            }

            try {
                vibrator.cancel();
            } catch (Throwable ignored) {
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = VibrationEffect.createWaveform(timings, amplitudes, -1);
                vibrator.vibrate(effect);
            } else {
                vibrator.vibrate(timings, -1);
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public void syncLiveSignalConfig(String liveKeysJson, String audioMode, String secretPhotoB64) {
        try {
            Context ctx = activity.getApplicationContext();
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String cleanKeys = (liveKeysJson == null || liveKeysJson.trim().isEmpty()) ? "[]" : liveKeysJson;
            String cleanMode = ("headset".equals(audioMode) || "off".equals(audioMode)) ? audioMode : "always";
            String cleanPhoto = secretPhotoB64 != null ? secretPhotoB64 : "";
            if (cleanPhoto.length() > 350000) {
                cleanPhoto = "";
            }
            prefs.edit()
                .putString(SeloNotificationHelper.KEY_LIVE_KEYS_JSON, cleanKeys)
                .putString(SeloNotificationHelper.KEY_LIVE_AUDIO_MODE, cleanMode)
                .putString(SeloNotificationHelper.KEY_SECRET_PHOTO_B64, cleanPhoto)
                .apply();
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void syncLivePhotoPrivacy(String photoMode, String photoSourceMode) {
        try {
            Context ctx = activity.getApplicationContext();
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String cleanPhotoMode = ("open-only".equals(photoMode) || "off".equals(photoMode))
                ? photoMode
                : "always";
            String cleanSourceMode = "secret-only".equals(photoSourceMode)
                ? "secret-only"
                : "both";
            prefs.edit()
                .putString(SeloNotificationHelper.KEY_LIVE_PHOTO_MODE, cleanPhotoMode)
                .putString(SeloNotificationHelper.KEY_LIVE_PHOTO_SOURCE_MODE, cleanSourceMode)
                .apply();
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void setSystemBarsTheme(boolean isDark) {
        try {
            activity.runOnUiThread(() -> activity.applySystemBarsTheme(isDark));
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public boolean secureStorageAvailable() {
        return SeloSecureStorage.isAvailable();
    }

    @JavascriptInterface
    public String secureEncrypt(String plaintext) {
        return SeloSecureStorage.encrypt(plaintext);
    }

    @JavascriptInterface
    public String secureDecrypt(String envelope) {
        return SeloSecureStorage.decrypt(envelope);
    }

    @JavascriptInterface
    public void secureWipeKey() {
        try {
            SeloRevokedFilter.clear(activity.getApplicationContext());
        } catch (Throwable ignored) {
        }
        SeloSecureStorage.wipeKey();
    }

    @JavascriptInterface
    public boolean copySensitiveText(String text) {
        if (text == null) return false;
        try {
            ClipboardManager clipboard =
                (ClipboardManager) activity.getApplicationContext().getSystemService(Context.CLIPBOARD_SERVICE);
            if (clipboard == null) return false;
            ClipData clip = ClipData.newPlainText("SeloChat", text);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                PersistableBundle extras = new PersistableBundle();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
                } else {
                    extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
                }
                clip.getDescription().setExtras(extras);
            }
            mainHandler.post(() -> {
                try {
                    clipboard.setPrimaryClip(clip);
                } catch (Throwable ignored) {
                }
            });
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public String getHardeningStatusJson() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("keystore", SeloSecureStorage.isAvailable());
            obj.put("webviewHardened", true);
            obj.put("otaSignaturePinned", SeloOtaManager.hasPinnedPublicKey(activity.getApplicationContext()));
            obj.put("flagSecure", true);
            obj.put("incognitoKeyboard", true);
            return obj.toString();
        } catch (Throwable ignored) {
            return "{\"keystore\":false,\"webviewHardened\":true,\"otaSignaturePinned\":false,\"flagSecure\":true,\"incognitoKeyboard\":true}";
        }
    }
}
