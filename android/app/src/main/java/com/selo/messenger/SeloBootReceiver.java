package com.selo.messenger;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

public class SeloBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(
            SeloNotificationHelper.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        if (prefs.getBoolean(SeloNotificationHelper.KEY_ENABLED, false)) {
            SeloNotificationHelper.schedulePeriodicJob(context);
        }
    }
}
