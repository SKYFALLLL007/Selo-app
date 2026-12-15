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
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SeloNotificationHelper {
    public static final String PREFS_NAME = "selo_native_prefs";
    public static final String KEY_SERVER_URL = "server_url";
    public static final String KEY_TARGETS_JSON = "targets_json";
    public static final String KEY_ENABLED = "blind_alerts_enabled";
    public static final String KEY_LAST_ALERT_COUNT = "last_alert_count";

    public static final String DEFAULT_SERVER_URL = "https://selo-studio-1.ai.studio";
    public static final String CHANNEL_ALERTS = "selo_alerts_channel";
    public static final String CHANNEL_SERVICE = "selo_service_channel";
    public static final int ALERT_NOTIF_ID = 7001;
    public static final int SERVICE_NOTIF_ID = 7002;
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

            if (nm.getNotificationChannel(CHANNEL_SERVICE) == null) {
                NotificationChannel service = new NotificationChannel(
                    CHANNEL_SERVICE,
                    "Escuta protegida em segundo plano",
                    NotificationManager.IMPORTANCE_MIN
                );
                service.setDescription("Mantém os alertas de mensagens ativos mesmo com o Selo minimizado.");
                service.setShowBadge(false);
                service.setSound(null, null);
                nm.createNotificationChannel(service);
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

    public static Notification buildServiceNotification(Context ctx) {
        ensureChannels(ctx);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_selo_notif)
            .setContentTitle("Selo protegido")
            .setContentText("Aguardando mensagens cifradas em segundo plano")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET);
        try {
            builder.setContentIntent(createLaunchIntent(ctx));
        } catch (Throwable ignored) {
        }
        return builder.build();
    }

    public static void showBlindAlert(Context ctx, String title, String body) {
        if (ctx == null || !hasNotificationPermission(ctx)) return;
        ensureChannels(ctx);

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
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putInt(KEY_LAST_ALERT_COUNT, 0).apply();
        } catch (Throwable ignored) {
        }
        clearAlertNotification(ctx);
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
        if (ctx == null || SeloNativeBridge.isForegroundActive) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean(KEY_ENABLED, false)) return;
        if (!hasNotificationPermission(ctx)) return;

        String rawTargets = prefs.getString(KEY_TARGETS_JSON, "[]");
        String baseUrl = prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL);
        if (baseUrl == null || baseUrl.trim().isEmpty()) {
            baseUrl = DEFAULT_SERVER_URL;
        }
        while (baseUrl.endsWith("/")) {
            baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
        }

        HttpURLConnection conn = null;
        try {
            JSONArray targetsArr = new JSONArray(rawTargets);
            if (targetsArr.length() == 0) return;

            JSONObject payload = new JSONObject();
            payload.put("targets", targetsArr);
            byte[] bodyBytes = payload.toString().getBytes(StandardCharsets.UTF_8);

            URL url = new URL(baseUrl + "/api/relay/pending-check");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");

            try (OutputStream os = conn.getOutputStream()) {
                os.write(bodyBytes);
            }

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }

            if (SeloNativeBridge.isForegroundActive) return;

            JSONObject resp = new JSONObject(sb.toString());
            int count = resp.optInt("count", 0);
            int lastCount = prefs.getInt(KEY_LAST_ALERT_COUNT, 0);

            if (count > 0 && count > lastCount) {
                prefs.edit().putInt(KEY_LAST_ALERT_COUNT, count).apply();
                String msg = count == 1
                    ? "Nova mensagem criptografada aguardando no Selo."
                    : count + " novas atividades criptografadas aguardando no Selo.";
                showBlindAlert(ctx, "Selo", msg);
            } else if (count == 0 && lastCount != 0) {
                prefs.edit().putInt(KEY_LAST_ALERT_COUNT, 0).apply();
            }
        } catch (Exception ignored) {
            // Silent retry on next cycle
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }
}
