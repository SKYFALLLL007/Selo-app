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
        startForegroundCompat();
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            () -> {
                if (!SeloNativeBridge.isForegroundActive) {
                    SeloNotificationHelper.checkPendingFromServer(getApplicationContext());
                }
            },
            10,
            15,
            TimeUnit.SECONDS
        );
    }

    private void startForegroundCompat() {
        Notification notification = SeloNotificationHelper.buildServiceNotification(this);
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                SeloNotificationHelper.SERVICE_NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
            );
        } else {
            startForeground(SeloNotificationHelper.SERVICE_NOTIF_ID, notification);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = getSharedPreferences(SeloNotificationHelper.PREFS_NAME, MODE_PRIVATE);
        if (!prefs.getBoolean(SeloNotificationHelper.KEY_ENABLED, false)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        startForegroundCompat();
        return START_STICKY;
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
