package com.selo.messenger;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Zero-Knowledge Blind FCM wake-up receiver.
 * Receives strictly empty wake-up pings (no sender, contact, message, or media)
 * and surfaces a generic alert even if Android suspended background services.
 */
public class SeloFcmService extends FirebaseMessagingService {

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        try {
            String clean = token.trim();
            if (clean.length() < 32 || clean.length() > 4096) return;
            SharedPreferences prefs = getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            prefs.edit()
                .putString(SeloNotificationHelper.KEY_FCM_TOKEN, clean)
                .apply();
            SeloNativeBridge.notifyJsFcmTokenUpdated();
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        try {
            if (SeloNativeBridge.isForegroundActive) return;
            Context ctx = getApplicationContext();
            SeloNotificationHelper.handleBlindFcmWakeUp(ctx);
        } catch (Throwable ignored) {
        }
    }
}
