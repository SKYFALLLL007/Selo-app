package com.selo.messenger;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class SeloBackgroundService extends Service {
    private ScheduledExecutorService scheduler;
    private ExecutorService checkExecutor;
    private final AtomicBoolean checkInFlight = new AtomicBoolean(false);
    private final AtomicBoolean recheckRequested = new AtomicBoolean(false);
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    @Override
    public void onCreate() {
        super.onCreate();
        if (!startForegroundCompat()) {
            stopSelf();
            return;
        }
        checkExecutor = Executors.newSingleThreadExecutor();
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            () -> {
                if (!SeloNativeBridge.isForegroundActive) {
                    dispatchPendingCheck(false);
                }
            },
            1000L,
            2000L,
            TimeUnit.MILLISECONDS
        );
        registerReconnectCallback();
    }

    private void dispatchPendingCheck(boolean urgent) {
        ExecutorService exec = checkExecutor;
        if (exec == null || exec.isShutdown() || SeloNativeBridge.isForegroundActive) {
            return;
        }
        if (!checkInFlight.compareAndSet(false, true)) {
            if (urgent) {
                recheckRequested.set(true);
            }
            return;
        }
        try {
            exec.execute(() -> {
                try {
                    if (!SeloNativeBridge.isForegroundActive) {
                        SeloNotificationHelper.checkPendingFromServer(getApplicationContext());
                    }
                } finally {
                    checkInFlight.set(false);
                    if (recheckRequested.compareAndSet(true, false) && !SeloNativeBridge.isForegroundActive) {
                        dispatchPendingCheck(false);
                    }
                }
            });
        } catch (Throwable ignored) {
            checkInFlight.set(false);
        }
    }

    private void registerReconnectCallback() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    triggerImmediateCheck();
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Throwable ignored) {
            // Best-effort instant check; periodic scheduler still runs
        }
    }

    private void triggerImmediateCheck() {
        try {
            ScheduledExecutorService exec = scheduler;
            if (exec != null && !exec.isShutdown() && !SeloNativeBridge.isForegroundActive) {
                exec.schedule(() -> dispatchPendingCheck(true), 350L, TimeUnit.MILLISECONDS);
                exec.schedule(() -> dispatchPendingCheck(true), 2200L, TimeUnit.MILLISECONDS);
            }
        } catch (Throwable ignored) {
        }
    }

    private void unregisterReconnectCallback() {
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Throwable ignored) {
            }
        }
        networkCallback = null;
        connectivityManager = null;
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
        unregisterReconnectCallback();
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        if (checkExecutor != null) {
            checkExecutor.shutdownNow();
            checkExecutor = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
