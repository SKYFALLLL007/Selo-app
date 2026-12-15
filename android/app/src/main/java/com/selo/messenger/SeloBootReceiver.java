package com.selo.messenger;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;

public class SeloBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (
            !Intent.ACTION_BOOT_COMPLETED.equals(action) &&
            !"android.intent.action.QUICKBOOT_POWERON".equals(action) &&
            !"com.htc.intent.action.QUICKBOOT_POWERON".equals(action) &&
            !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
        ) {
            return;
        }
        try {
            SharedPreferences prefs = context.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            if (prefs.getBoolean(SeloNotificationHelper.KEY_ENABLED, false)) {
                SeloNotificationHelper.ensureChannels(context);
                SeloNotificationHelper.schedulePeriodicJob(context);
                if (SeloNotificationHelper.hasNotificationPermission(context)) {
                    try {
                        Intent serviceIntent = new Intent(context, SeloBackgroundService.class);
                        ContextCompat.startForegroundService(context, serviceIntent);
                    } catch (Throwable ignored) {
                        // Android 15+ may defer boot FGS; periodic job remains scheduled
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }
}
