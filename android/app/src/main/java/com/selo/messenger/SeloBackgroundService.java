package com.selo.messenger;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public class SeloBackgroundService extends Service {
    private ScheduledExecutorService scheduler;

    @Override
    public void onCreate() {
        super.onCreate();
        if (!startForegroundCompat()) {
            stopSelf();
            return;
        }
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            () -> {
                if (!SeloNativeBridge.isForegroundActive) {
                    SeloNotificationHelper.checkPendingFromServer(getApplicationContext());
                }
            },
            1500L,
            2500L,
            TimeUnit.MILLISECONDS
        );
    }

    private boolean startForegroundCompat() {
        try {
            Notification notification = SeloNotificationHelper.buildServiceNotification(this);
            if (Build.VERSION.SDK_INT >= 34) {
                try {
                    startForeground(
                        SeloNotificationHelper.SERVICE_NOTIF_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
                    );
                    return true;
                } catch (Throwable primaryErr) {
                    startForeground(SeloNotificationHelper.SERVICE_NOTIF_ID, notification);
                    return true;
                }
            }
            startForeground(SeloNotificationHelper.SERVICE_NOTIF_ID, notification);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            SharedPreferences prefs = getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                MODE_PRIVATE
            );
            boolean enabled = prefs.getBoolean(SeloNotificationHelper.KEY_ENABLED, false);
            if (!enabled || !SeloNotificationHelper.hasNotificationPermission(this)) {
                stopSelf();
                return START_NOT_STICKY;
            }
            if (!startForegroundCompat()) {
                stopSelf();
                return START_NOT_STICKY;
            }
            return START_STICKY;
        } catch (Throwable ignored) {
            stopSelf();
            return START_NOT_STICKY;
        }
    }

    @Override
    public void onDestroy() {
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
