package com.selo.messenger;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.PowerManager;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SeloNotificationHelper {
    public static final String PREFS_NAME = "selo_native_prefs";
    private static final java.util.Set<MediaPlayer> ACTIVE_LIVE_PLAYERS =
        java.util.Collections.synchronizedSet(new java.util.HashSet<>());
    public static final String KEY_SERVER_URL = "server_url";
    public static final String KEY_TARGETS_JSON = "targets_json";
    public static final String KEY_POLL_TOKEN = "blind_poll_token";
    public static final String KEY_POLL_TOKEN_INVALID = "blind_poll_token_invalid";
    public static final String KEY_FCM_TOKEN = "fcm_push_token";
    public static final String KEY_ENABLED = "blind_alerts_enabled";
    public static final String KEY_LAST_ALERT_COUNT = "last_alert_count";
    public static final String KEY_LAST_ALERT_LATEST_TS = "last_alert_latest_ts";
    public static final String KEY_LAST_ALLOWED_COUNT = "last_allowed_alert_count";
    public static final String KEY_LAST_ALLOWED_TS = "last_allowed_alert_ts";
    public static final String KEY_HAS_UNREAD_ALERT = "has_unread_alert";
    public static final String KEY_LAST_WOKEN_CALL_ID = "last_woken_call_id";
    public static final String KEY_LIVE_KEYS_JSON = "live_keys_json";
    public static final String KEY_LIVE_AUDIO_MODE = "live_audio_mode";
    public static final String KEY_SECRET_PHOTO_B64 = "secret_photo_b64";
    public static final String KEY_LIVE_PHOTO_MODE = "live_photo_mode";
    public static final String KEY_LIVE_PHOTO_SOURCE_MODE = "live_photo_source_mode";
    public static final String EXTRA_INCOMING_CALL_ID = "selo_incoming_call_id";

    public static final String DEFAULT_SERVER_URL = "https://selo-studio-1.ai.studio";
    private static final String REMOVED_PROXY_SERVER_URL = "https://round-flower-89fa.sync-grid-090.workers.dev";
    public static final String CHANNEL_ALERTS = "selo_alerts_channel";
    public static final String CHANNEL_SERVICE = "selo_service_channel";
    public static final String CHANNEL_CALLS = "selo_blind_calls_v2";
    private static final String LEGACY_CHANNEL_CALLS = "selo_calls_channel";
    public static final String CHANNEL_LIVE_FLASH = "selo_live_flash_channel";
    public static final String CHANNEL_LIVE_FLASH_ALERT = "selo_live_flash_blind_v3";
    private static final String LEGACY_CHANNEL_LIVE_FLASH_ALERT = "selo_live_flash_alert_v2";
    public static final int ALERT_NOTIF_ID = 7001;
    public static final int SERVICE_NOTIF_ID = 7002;
    public static final int CALL_NOTIF_ID = 7003;
    public static final int LIVE_NOTIF_ID = 7004;
    public static final int JOB_ID = 7010;

    private SeloNotificationHelper() {}

    public static void ensureChannels(Context ctx) {
        if (ctx == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm == null) return;

            if (nm.getNotificationChannel(CHANNEL_ALERTS) == null) {
                NotificationChannel alerts = new NotificationChannel(
                    CHANNEL_ALERTS,
                    "Alertas do Selo",
                    NotificationManager.IMPORTANCE_HIGH
                );
                alerts.setDescription("Avisos silenciosos de mensagens ou chamadas criptografadas sem expor dados.");
                alerts.enableVibration(true);
                alerts.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
                nm.createNotificationChannel(alerts);
            }

            try {
                if (nm.getNotificationChannel(LEGACY_CHANNEL_CALLS) != null) {
                    nm.deleteNotificationChannel(LEGACY_CHANNEL_CALLS);
                }
            } catch (Throwable ignored) {
            }

            if (nm.getNotificationChannel(CHANNEL_CALLS) == null) {
                NotificationChannel calls = new NotificationChannel(
                    CHANNEL_CALLS,
                    "Chamadas de vídeo criptografadas",
                    NotificationManager.IMPORTANCE_HIGH
                );
                calls.setDescription("Acorda o Selochat para chamadas de vídeo criptografadas sem expor nomes ou remetentes.");
                calls.enableVibration(true);
                calls.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
                nm.createNotificationChannel(calls);
            }

            if (nm.getNotificationChannel(CHANNEL_SERVICE) == null) {
                NotificationChannel service = new NotificationChannel(
                    CHANNEL_SERVICE,
                    "Escuta protegida em segundo plano",
                    NotificationManager.IMPORTANCE_MIN
                );
                service.setDescription("Mantém os alertas de mensagens e chamadas ativos mesmo com o Selo minimizado.");
                service.setShowBadge(false);
                service.setSound(null, null);
                nm.createNotificationChannel(service);
            }

            if (nm.getNotificationChannel(CHANNEL_LIVE_FLASH) == null) {
                NotificationChannel flash = new NotificationChannel(
                    CHANNEL_LIVE_FLASH,
                    "Pulso e Flash ao vivo",
                    NotificationManager.IMPORTANCE_HIGH
                );
                flash.setDescription("Exibe aviso rápido sem interferir no ritmo da vibração.");
                flash.enableVibration(false);
                flash.setSound(null, null);
                flash.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
                nm.createNotificationChannel(flash);
            }

            try {
                if (nm.getNotificationChannel(LEGACY_CHANNEL_LIVE_FLASH_ALERT) != null) {
                    nm.deleteNotificationChannel(LEGACY_CHANNEL_LIVE_FLASH_ALERT);
                }
            } catch (Throwable ignored) {
            }

            if (nm.getNotificationChannel(CHANNEL_LIVE_FLASH_ALERT) == null) {
                NotificationChannel flashAlert = new NotificationChannel(
                    CHANNEL_LIVE_FLASH_ALERT,
                    "Flash ao vivo criptografado",
                    NotificationManager.IMPORTANCE_HIGH
                );
                flashAlert.setDescription("Avisa de flash ao vivo sem expor nome ou foto na notificação ou smartwatch.");
                flashAlert.enableVibration(false);
                flashAlert.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
                nm.createNotificationChannel(flashAlert);
            }
        } catch (Throwable ignored) {
            // Avoid OEM NotificationManager crashes
        }
    }

    public static boolean hasNotificationPermission(Context ctx) {
        if (ctx == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                    return false;
                }
            }
            return NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static PendingIntent createLaunchIntent(Context ctx) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(ctx, 0, intent, flags);
    }

    private static final int ALERT_RED_COLOR = 0xFFDC2626;

    public static Notification buildServiceNotification(Context ctx) {
        ensureChannels(ctx);
        boolean hasUnread = false;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            hasUnread = prefs.getBoolean(KEY_HAS_UNREAD_ALERT, false);
        } catch (Throwable ignored) {
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_selo_notif)
            .setOngoing(true)
            .setSilent(true);

        if (hasUnread) {
            SpannableString redTitle = new SpannableString("Selo • Nova mensagem");
            redTitle.setSpan(new ForegroundColorSpan(ALERT_RED_COLOR), 0, redTitle.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            SpannableString redText = new SpannableString("Você tem novas mensagens aguardando no Selo");
            redText.setSpan(new ForegroundColorSpan(ALERT_RED_COLOR), 0, redText.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            builder
                .setContentTitle(redTitle)
                .setContentText(redText)
                .setColor(ALERT_RED_COLOR)
                .setColorized(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        } else {
            builder
                .setContentTitle("Selo protegido")
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setVisibility(NotificationCompat.VISIBILITY_SECRET);
        }

        try {
            builder.setContentIntent(createLaunchIntent(ctx));
        } catch (Throwable ignored) {
        }
        return builder.build();
    }

    public static void updateServiceNotification(Context ctx) {
        if (ctx == null || !hasNotificationPermission(ctx)) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            if (!prefs.getBoolean(KEY_ENABLED, false)) return;
            NotificationManagerCompat.from(ctx).notify(SERVICE_NOTIF_ID, buildServiceNotification(ctx));
        } catch (Throwable ignored) {
        }
    }

    public static void wakeAppForIncomingCall(Context ctx, String callId) {
        if (ctx == null || SeloNativeBridge.isForegroundActive) return;
        ensureChannels(ctx);

        PowerManager.WakeLock wakeLock = null;
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Selo:IncomingCallWake");
                wakeLock.acquire(6000L);
            }
        } catch (Throwable ignored) {
        }

        try {
            Intent launchIntent = new Intent(ctx, MainActivity.class);
            launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_SINGLE_TOP |
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            launchIntent.putExtra(EXTRA_INCOMING_CALL_ID, callId);

            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent fullScreenPi = PendingIntent.getActivity(ctx, 7003, launchIntent, flags);

            if (hasNotificationPermission(ctx)) {
                NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_CALLS)
                    .setSmallIcon(R.drawable.ic_selo_notif)
                    .setContentTitle("Selo")
                    .setContentText("Chamada de vídeo criptografada no Selochat")
                    .setCategory(NotificationCompat.CATEGORY_CALL)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setDefaults(NotificationCompat.DEFAULT_ALL)
                    .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setAutoCancel(true)
                    .setTimeoutAfter(28_000L)
                    .setContentIntent(fullScreenPi)
                    .setFullScreenIntent(fullScreenPi, true);
                NotificationManagerCompat.from(ctx).notify(CALL_NOTIF_ID, builder.build());
            }

            try {
                ctx.startActivity(launchIntent);
            } catch (Throwable ignored) {
                // FullScreenIntent notification handles wake-up on Android 10+ when direct startActivity is restricted
            }
        } catch (Throwable ignored) {
        } finally {
            try {
                if (wakeLock != null && wakeLock.isHeld()) {
                    wakeLock.release();
                }
            } catch (Throwable ignored) {
            }
        }
    }

    public static void clearIncomingCallNotification(Context ctx) {
        if (ctx == null) return;
        try {
            NotificationManagerCompat.from(ctx).cancel(CALL_NOTIF_ID);
        } catch (Throwable ignored) {
        }
    }

    public static void showBlindAlert(Context ctx, String title, String body) {
        if (ctx == null || !hasNotificationPermission(ctx)) return;
        ensureChannels(ctx);

        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putBoolean(KEY_HAS_UNREAD_ALERT, true).apply();
        } catch (Throwable ignored) {
        }
        updateServiceNotification(ctx);

        String safeTitle = (title == null || title.trim().isEmpty()) ? "Selo" : title.trim();
        String safeBody = (body == null || body.trim().isEmpty())
            ? "Nova atividade criptografada aguardando."
            : body.trim();

        try {
            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ALERTS)
                .setSmallIcon(R.drawable.ic_selo_notif)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                .setColor(ALERT_RED_COLOR)
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE);
            try {
                builder.setContentIntent(createLaunchIntent(ctx));
            } catch (Throwable ignored) {
            }
            NotificationManagerCompat.from(ctx).notify(ALERT_NOTIF_ID, builder.build());
        } catch (Throwable ignored) {
            // Permission revoked concurrently or OEM notification restriction
        }
    }

    public static void clearAlertNotification(Context ctx) {
        if (ctx == null) return;
        try {
            NotificationManagerCompat.from(ctx).cancel(ALERT_NOTIF_ID);
        } catch (Throwable ignored) {
        }
    }

    public static void resetPendingBadge(Context ctx) {
        if (ctx == null) return;
        boolean wasUnread = false;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            wasUnread = prefs.getBoolean(KEY_HAS_UNREAD_ALERT, false);
            prefs.edit()
                .putInt(KEY_LAST_ALERT_COUNT, 0)
                .putLong(KEY_LAST_ALERT_LATEST_TS, 0L)
                .putInt(KEY_LAST_ALLOWED_COUNT, 0)
                .putLong(KEY_LAST_ALLOWED_TS, 0L)
                .putBoolean(KEY_HAS_UNREAD_ALERT, false)
                .apply();
        } catch (Throwable ignored) {
        }
        if (wasUnread) {
            updateServiceNotification(ctx);
        }
        clearAlertNotification(ctx);
        clearIncomingCallNotification(ctx);
    }

    public static void schedulePeriodicJob(Context ctx) {
        if (ctx == null) return;
        try {
            JobScheduler scheduler = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            ComponentName component = new ComponentName(ctx, SeloBackgroundJobService.class);
            JobInfo.Builder builder = new JobInfo.Builder(JOB_ID, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setPeriodic(15 * 60 * 1000L, 5 * 60 * 1000L);
            } else {
                builder.setPeriodic(15 * 60 * 1000L);
            }
            try {
                scheduler.schedule(builder.build());
            } catch (Throwable persistedErr) {
                JobInfo.Builder fallbackBuilder = new JobInfo.Builder(JOB_ID, component)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    fallbackBuilder.setPeriodic(15 * 60 * 1000L, 5 * 60 * 1000L);
                } else {
                    fallbackBuilder.setPeriodic(15 * 60 * 1000L);
                }
                scheduler.schedule(fallbackBuilder.build());
            }
        } catch (Throwable ignored) {
            // Avoid OEM JobScheduler crashes
        }
    }

    public static void cancelPeriodicJob(Context ctx) {
        if (ctx == null) return;
        try {
            JobScheduler scheduler = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler != null) {
                scheduler.cancel(JOB_ID);
            }
        } catch (Throwable ignored) {
        }
    }

    public static void checkPendingFromServer(Context ctx) {
        checkPendingFromServerWithResult(ctx, false);
    }

    private static int checkPendingFromServerWithResult(Context ctx, boolean forceAlertIfPending) {
        if (ctx == null || SeloNativeBridge.isForegroundActive) return -1;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false)) return -1;
        if (!hasNotificationPermission(ctx)) return -1;

        String rawTargets = prefs.getString(KEY_TARGETS_JSON, "[]");
        String baseUrl = prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL);
        if (baseUrl == null || baseUrl.trim().isEmpty()) {
            baseUrl = DEFAULT_SERVER_URL;
        }
        while (baseUrl.endsWith("/")) {
            baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
        }
        if (REMOVED_PROXY_SERVER_URL.equalsIgnoreCase(baseUrl)) {
            baseUrl = DEFAULT_SERVER_URL;
        }

        HttpURLConnection conn = null;
        try {
            JSONArray targetsArr = new JSONArray(rawTargets);
            if (targetsArr.length() == 0) return -1;

            String pollToken = prefs.getString(KEY_POLL_TOKEN, "");
            JSONObject payload = new JSONObject();
            payload.put("targets", targetsArr);
            if (pollToken != null && !pollToken.trim().isEmpty()) {
                payload.put("pollToken", pollToken.trim());
            }
            byte[] bodyBytes = payload.toString().getBytes(StandardCharsets.UTF_8);

            URL url = new URL(baseUrl + "/api/relay/pending-check");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            int timeoutMs = forceAlertIfPending ? 8500 : 4500;
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");

            try (OutputStream os = conn.getOutputStream()) {
                os.write(bodyBytes);
            }

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return -1;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }

            if (SeloNativeBridge.isForegroundActive) return -1;

            JSONObject resp = new JSONObject(sb.toString());
            boolean tokenInvalid = resp.optBoolean("tokenInvalid", false);
            prefs.edit().putBoolean(KEY_POLL_TOKEN_INVALID, tokenInvalid).apply();
            JSONArray livePulses = resp.optJSONArray("livePulses");
            if (livePulses != null && livePulses.length() > 0) {
                handleIncomingLivePulses(ctx, prefs, livePulses);
            }

            JSONObject incomingCall = resp.optJSONObject("incomingCall");
            if (incomingCall != null) {
                String callId = incomingCall.optString("callId", "");
                String toTargetId = incomingCall.optString("toTargetId", "");
                String sealedPayload = incomingCall.optString("sealedPayload", "");
                if (!sealedPayload.isEmpty() && SeloRevokedFilter.isSealedEnvelopeFromRevokedPeer(ctx, toTargetId, sealedPayload)) {
                    clearIncomingCallNotification(ctx);
                } else {
                    String lastWokenId = prefs.getString(KEY_LAST_WOKEN_CALL_ID, "");
                    if (!callId.isEmpty() && !callId.equals(lastWokenId)) {
                        prefs.edit().putString(KEY_LAST_WOKEN_CALL_ID, callId).apply();
                        wakeAppForIncomingCall(ctx, callId);
                    }
                }
            } else {
                clearIncomingCallNotification(ctx);
            }

            int count = resp.optInt("count", 0);
            long latestPendingTs = resp.optLong("latestPendingTs", 0L);
            int lastCount = prefs.getInt(KEY_LAST_ALERT_COUNT, 0);
            long lastLatestTs = prefs.getLong(KEY_LAST_ALERT_LATEST_TS, 0L);
            int lastAllowedCount = prefs.getInt(KEY_LAST_ALLOWED_COUNT, 0);
            long lastAllowedTs = prefs.getLong(KEY_LAST_ALLOWED_TS, 0L);
            boolean hasUnread = prefs.getBoolean(KEY_HAS_UNREAD_ALERT, false);

            if (count > 0 && (forceAlertIfPending || latestPendingTs > lastLatestTs || count > lastCount || !hasUnread)) {
                JSONArray pendingInspect = resp.optJSONArray("pendingInspect");
                SeloRevokedFilter.FilterResult filter = SeloRevokedFilter.inspectPending(
                    ctx,
                    count,
                    pendingInspect
                );

                if (filter.complete) {
                    if (filter.allowedCount == 0) {
                        // 100% of pending items belong to locally revoked senders or muted groups: stay silent.
                        prefs.edit()
                            .putInt(KEY_LAST_ALERT_COUNT, count)
                            .putLong(KEY_LAST_ALERT_LATEST_TS, Math.max(latestPendingTs, lastLatestTs))
                            .apply();
                        return 0;
                    }
                    boolean shouldNotifyAllowed = filter.allowedLatestTs > lastAllowedTs
                        || filter.allowedCount > lastAllowedCount
                        || !hasUnread;
                    prefs.edit()
                        .putInt(KEY_LAST_ALERT_COUNT, count)
                        .putLong(KEY_LAST_ALERT_LATEST_TS, Math.max(latestPendingTs, lastLatestTs))
                        .putInt(KEY_LAST_ALLOWED_COUNT, filter.allowedCount)
                        .putLong(KEY_LAST_ALLOWED_TS, Math.max(filter.allowedLatestTs, lastAllowedTs))
                        .apply();
                    if (shouldNotifyAllowed) {
                        prefs.edit().putBoolean(KEY_HAS_UNREAD_ALERT, true).apply();
                        String msg = filter.allowedCount == 1
                            ? "Nova mensagem criptografada aguardando no Selo."
                            : filter.allowedCount + " novas atividades criptografadas aguardando no Selo.";
                        showBlindAlert(ctx, "Selo", msg);
                    }
                    return filter.allowedCount;
                }

                prefs.edit()
                    .putInt(KEY_LAST_ALERT_COUNT, count)
                    .putLong(KEY_LAST_ALERT_LATEST_TS, Math.max(latestPendingTs, lastLatestTs))
                    .putBoolean(KEY_HAS_UNREAD_ALERT, true)
                    .apply();
                String msg = count == 1
                    ? "Nova mensagem criptografada aguardando no Selo."
                    : count + " novas atividades criptografadas aguardando no Selo.";
                showBlindAlert(ctx, "Selo", msg);
            } else if (count == 0 && (lastCount != 0 || lastLatestTs != 0L || lastAllowedCount != 0 || lastAllowedTs != 0L)) {
                prefs.edit()
                    .putInt(KEY_LAST_ALERT_COUNT, 0)
                    .putLong(KEY_LAST_ALERT_LATEST_TS, 0L)
                    .putInt(KEY_LAST_ALLOWED_COUNT, 0)
                    .putLong(KEY_LAST_ALLOWED_TS, 0L)
                    .apply();
            }
            return count;
        } catch (Exception ignored) {
            return -1;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    public static void handleBlindFcmWakeUp(Context ctx) {
        if (ctx == null || SeloNativeBridge.isForegroundActive) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false)) return;
        if (!hasNotificationPermission(ctx)) return;

        int checkedCount = checkPendingFromServerWithResult(ctx, true);
        boolean tokenInvalid = prefs.getBoolean(KEY_POLL_TOKEN_INVALID, false);

        // If server poll timed out, network is waking from Doze, or poll token rotated after days offline,
        // still surface a blind wake-up alert because FCM was specifically triggered for this device.
        if (!SeloNativeBridge.isForegroundActive && (checkedCount < 0 || tokenInvalid)) {
            prefs.edit().putBoolean(KEY_HAS_UNREAD_ALERT, true).apply();
            showBlindAlert(ctx, "Selo", "Nova atividade criptografada aguardando.");
        }
    }

    private static void cleanupExpiredFlashCacheFiles(Context ctx) {
        try {
            File dir = ctx.getCacheDir();
            if (dir == null) return;
            File[] files = dir.listFiles();
            if (files == null) return;
            long cutoff = System.currentTimeMillis() - 30_000L;
            for (File f : files) {
                if (f != null && f.getName().startsWith("selo_flash_") && f.lastModified() < cutoff) {
                    try {
                        f.delete();
                    } catch (Throwable ignored) {
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static void handleIncomingLivePulses(
        Context ctx,
        SharedPreferences prefs,
        JSONArray livePulses
    ) {
        try {
            cleanupExpiredFlashCacheFiles(ctx);
            String rawKeys = prefs.getString(KEY_LIVE_KEYS_JSON, "[]");
            JSONArray keysArr = new JSONArray(rawKeys);
            if (keysArr.length() == 0) return;

            String audioMode = prefs.getString(KEY_LIVE_AUDIO_MODE, "always");
            String secretPhotoB64 = prefs.getString(KEY_SECRET_PHOTO_B64, "");
            String photoMode = prefs.getString(KEY_LIVE_PHOTO_MODE, "always");
            String photoSourceMode = prefs.getString(KEY_LIVE_PHOTO_SOURCE_MODE, "both");

            for (int p = 0; p < livePulses.length(); p++) {
                JSONObject pulseObj = livePulses.optJSONObject(p);
                if (pulseObj == null) continue;
                String envelope = pulseObj.optString("envelope", "");
                if (!envelope.startsWith("SELO-LP1:")) continue;

                JSONObject decrypted = decryptLivePulse(
                    envelope,
                    keysArr,
                    SeloRevokedFilter.loadRevokedPeerIds(ctx)
                );
                if (decrypted == null) continue;

                JSONArray patternMs = decrypted.optJSONArray("patternMs");
                if (patternMs != null && patternMs.length() > 0) {
                    SeloNativeBridge.triggerTactilePatternStatic(ctx, patternMs);
                }

                String senderName = decrypted.optString("senderName", "Contato");
                String audioB64 = decrypted.optString("audioB64", "");
                String audioMime = decrypted.optString("audioMime", "audio/webm");
                String photoB64 = decrypted.optString("photoB64", "");
                boolean useRecipientPhoto = decrypted.optBoolean("useRecipientPhoto", false);

                boolean playingAudioNow = false;
                if (!audioB64.isEmpty()) {
                    boolean canAutoPlay = "always".equals(audioMode)
                        || ("headset".equals(audioMode) && isAudioOutputHeadsetConnected(ctx));
                    if (canAutoPlay) {
                        playLiveAudioEphemeral(ctx, audioB64, audioMime);
                        playingAudioNow = true;
                    } else if (hasNotificationPermission(ctx)) {
                        showSilentLiveFlashNotification(
                            ctx,
                            "Selochat",
                            "Áudio rápido criptografado · Abra o Selochat para ouvir",
                            null
                        );
                    }
                }

                String allowedSenderPhoto = "secret-only".equals(photoSourceMode) ? "" : photoB64;
                String finalPhotoB64 = !allowedSenderPhoto.isEmpty()
                    ? allowedSenderPhoto
                    : (useRecipientPhoto && !secretPhotoB64.isEmpty() ? secretPhotoB64 : "");

                if (!finalPhotoB64.isEmpty() && "always".equals(photoMode)) {
                    Bitmap bmp = decodeScaledBitmapFromBase64(finalPhotoB64);
                    if (bmp != null) {
                        presentLivePhotoFlashFromBackground(ctx, senderName, bmp, playingAudioNow);
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private static JSONObject decryptLivePulse(
        String envelope,
        JSONArray keysArr,
        java.util.Set<String> revokedPeerIds
    ) {
        try {
            String body = envelope.substring("SELO-LP1:".length());
            int dotIdx = body.indexOf('.');
            if (dotIdx <= 0) return null;
            byte[] iv = Base64.decode(body.substring(0, dotIdx), Base64.DEFAULT);
            byte[] ct = Base64.decode(body.substring(dotIdx + 1), Base64.DEFAULT);
            if (iv.length != 12 || ct.length < 16) return null;

            for (int i = 0; i < keysArr.length(); i++) {
                JSONObject keyObj = keysArr.optJSONObject(i);
                if (keyObj == null) continue;
                String peerId = keyObj.optString("peerId", "").trim();
                if (!peerId.isEmpty() && revokedPeerIds != null && revokedPeerIds.contains(peerId)) {
                    continue;
                }
                String keyB64 = keyObj.optString("keyB64", "");
                if (keyB64.isEmpty()) continue;
                try {
                    byte[] keyBytes = Base64.decode(keyB64, Base64.DEFAULT);
                    if (keyBytes.length != 32) continue;
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    SecretKeySpec keySpec = new SecretKeySpec(keyBytes, "AES");
                    GCMParameterSpec gcmSpec = new GCMParameterSpec(128, iv);
                    cipher.init(Cipher.DECRYPT_MODE, keySpec, gcmSpec);
                    byte[] plain = cipher.doFinal(ct);
                    JSONObject parsed = new JSONObject(new String(plain, StandardCharsets.UTF_8));
                    if (parsed.optInt("v", 0) == 1) {
                        return parsed;
                    }
                } catch (Throwable ignoredKey) {
                    // Try next contact key
                }
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private static boolean isAudioOutputHeadsetConnected(Context ctx) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                AudioDeviceInfo[] devices = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
                for (AudioDeviceInfo dev : devices) {
                    int type = dev.getType();
                    if (type == AudioDeviceInfo.TYPE_WIRED_HEADSET
                        || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                        || type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                        || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
                        || type == AudioDeviceInfo.TYPE_USB_HEADSET) {
                        return true;
                    }
                }
                return false;
            }
            return am.isWiredHeadsetOn() || am.isBluetoothA2dpOn();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void playLiveAudioEphemeral(Context ctx, String audioB64, String mime) {
        File tempFile = null;
        try {
            byte[] bytes = Base64.decode(audioB64, Base64.DEFAULT);
            if (bytes.length == 0 || bytes.length > 800_000) return;

            String ext = ".webm";
            if (mime != null) {
                String lower = mime.toLowerCase();
                if (lower.contains("mp4") || lower.contains("aac") || lower.contains("m4a")) {
                    ext = ".m4a";
                } else if (lower.contains("ogg")) {
                    ext = ".ogg";
                }
            }

            tempFile = File.createTempFile("selo_live_", ext, ctx.getCacheDir());
            try (FileOutputStream fos = new FileOutputStream(tempFile)) {
                fos.write(bytes);
                fos.flush();
            }

            final File cleanupFile = tempFile;
            final MediaPlayer mp = new MediaPlayer();
            ACTIVE_LIVE_PLAYERS.add(mp);
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    mp.setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    );
                }
                mp.setDataSource(tempFile.getAbsolutePath());
                mp.setOnCompletionListener(player -> {
                    ACTIVE_LIVE_PLAYERS.remove(player);
                    try {
                        player.release();
                    } catch (Throwable ignored) {}
                    try {
                        cleanupFile.delete();
                    } catch (Throwable ignored) {}
                });
                mp.setOnErrorListener((player, what, extra) -> {
                    ACTIVE_LIVE_PLAYERS.remove(player);
                    try {
                        player.release();
                    } catch (Throwable ignored) {}
                    try {
                        cleanupFile.delete();
                    } catch (Throwable ignored) {}
                    return true;
                });
                mp.prepare();
                mp.start();
            } catch (Throwable playErr) {
                ACTIVE_LIVE_PLAYERS.remove(mp);
                try {
                    mp.release();
                } catch (Throwable ignored) {}
                throw playErr;
            }
        } catch (Throwable ignored) {
            if (tempFile != null) {
                try {
                    tempFile.delete();
                } catch (Throwable ignoredDel) {}
            }
        }
    }

    private static Bitmap decodeScaledBitmapFromBase64(String rawB64) {
        try {
            String clean = rawB64;
            int commaIdx = clean.indexOf(',');
            if (clean.startsWith("data:") && commaIdx > 0) {
                clean = clean.substring(commaIdx + 1);
            }
            byte[] bytes = Base64.decode(clean, Base64.DEFAULT);
            if (bytes.length == 0 || bytes.length > 450_000) return null;
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp == null) return null;
            int maxDim = 960;
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            if (w > maxDim || h > maxDim) {
                float scale = Math.min((float) maxDim / w, (float) maxDim / h);
                Bitmap scaled = Bitmap.createScaledBitmap(
                    bmp,
                    Math.max(1, Math.round(w * scale)),
                    Math.max(1, Math.round(h * scale)),
                    true
                );
                if (scaled != bmp) bmp.recycle();
                return scaled;
            }
            return bmp;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void presentLivePhotoFlashFromBackground(
        Context ctx,
        String senderName,
        Bitmap photo,
        boolean keepQuietSound
    ) {
        try {
            ensureChannels(ctx);
            File flashFile = File.createTempFile("selo_flash_", ".jpg", ctx.getCacheDir());
            try (FileOutputStream fos = new FileOutputStream(flashFile)) {
                photo.compress(Bitmap.CompressFormat.JPEG, 88, fos);
                fos.flush();
            }

            String safeSender = (senderName != null && !senderName.trim().isEmpty())
                ? senderName.trim()
                : "Contato";

            Intent flashIntent = new Intent(ctx, LivePhotoFlashActivity.class);
            flashIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_NO_HISTORY
            );
            flashIntent.putExtra(LivePhotoFlashActivity.EXTRA_FLASH_FILE, flashFile.getAbsolutePath());
            flashIntent.putExtra(LivePhotoFlashActivity.EXTRA_FLASH_SENDER, safeSender);

            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent flashPi = PendingIntent.getActivity(ctx, LIVE_NOTIF_ID, flashIntent, flags);

            if (hasNotificationPermission(ctx)) {
                NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_LIVE_FLASH_ALERT)
                    .setSmallIcon(R.drawable.ic_selo_notif)
                    .setContentTitle("Selochat")
                    .setContentText("Flash ao vivo criptografado · toque para ver")
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                    .setAutoCancel(true)
                    .setTimeoutAfter(20_000L)
                    .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setLocalOnly(true)
                    .setContentIntent(flashPi)
                    .setFullScreenIntent(flashPi, true);

                if (keepQuietSound) {
                    builder.setSilent(true);
                }

                NotificationManagerCompat.from(ctx).notify(LIVE_NOTIF_ID, builder.build());
            }

            try {
                ctx.startActivity(flashIntent);
            } catch (Throwable ignored) {
                // FullScreenIntent and heads-up notification still surface the photo on Android 10+
            }
        } catch (Throwable ignored) {
        }
    }

    private static void showSilentLiveFlashNotification(
        Context ctx,
        String title,
        String body,
        Bitmap photo
    ) {
        try {
            ensureChannels(ctx);
            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_LIVE_FLASH)
                .setSmallIcon(R.drawable.ic_selo_notif)
                .setContentTitle(title != null && !title.isEmpty() ? title : "Selo")
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setSilent(true)
                .setAutoCancel(true)
                .setTimeoutAfter(20_000L)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setLocalOnly(true);
            try {
                builder.setContentIntent(createLaunchIntent(ctx));
            } catch (Throwable ignored) {}
            NotificationManagerCompat.from(ctx).notify(LIVE_NOTIF_ID, builder.build());
        } catch (Throwable ignored) {
        }
    }
}
