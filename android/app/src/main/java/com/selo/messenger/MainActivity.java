package com.selo.messenger;

import android.app.KeyguardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SeloOtaManager.validateSavedPathBeforeLaunch(getApplicationContext());
        super.onCreate(savedInstanceState);
        // Bloqueio nativo de capturas de tela e prévia na troca de aplicativos
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );
        handleIncomingCallWakeIntent(getIntent());

        SeloNativeBridge.isForegroundActive = true;
        SeloNotificationHelper.ensureChannels(getApplicationContext());
        SeloNotificationHelper.resetPendingBadge(getApplicationContext());
        SeloApkUpdater.cleanupOldCachedApk(getApplicationContext());
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(
                new SeloNativeBridge(this),
                "SeloAndroid"
            );
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingCallWakeIntent(intent);
        SeloNotificationHelper.resetPendingBadge(getApplicationContext());
    }

    @SuppressWarnings("deprecation")
    private void handleIncomingCallWakeIntent(Intent intent) {
        if (intent == null) return;
        String callId = intent.getStringExtra(SeloNotificationHelper.EXTRA_INCOMING_CALL_ID);
        if (callId == null || callId.trim().isEmpty()) return;

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            } else {
                getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                );
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
                if (km != null && km.isKeyguardLocked()) {
                    km.requestDismissKeyguard(this, null);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        SeloNativeBridge.isForegroundActive = true;
        SeloNotificationHelper.resetPendingBadge(getApplicationContext());
        SeloNativeBridge.ensureBackgroundWorkersIfEnabled(getApplicationContext());
        SeloApkUpdater.resumePendingInstallIfPermitted(this);
    }

    @Override
    public void onPause() {
        SeloNativeBridge.isForegroundActive = false;
        super.onPause();
    }

    public static final int REQ_SAVE_DOCUMENT = 9043;
    private static volatile String pendingVaultFilename = null;
    private static volatile byte[] pendingVaultBytes = null;

    public void startCreateDocument(String filename, byte[] bytes) {
        pendingVaultFilename = filename;
        pendingVaultBytes = bytes;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, filename != null ? filename : "selo-backup.selo");
        try {
            startActivityForResult(intent, REQ_SAVE_DOCUMENT);
        } catch (Throwable e) {
            SeloNativeBridge.shareBytesDirect(this, filename, "application/octet-stream", bytes);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_SAVE_DOCUMENT) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                android.net.Uri uri = data.getData();
                byte[] bytes = pendingVaultBytes;
                try {
                    if (bytes != null) {
                        try (java.io.OutputStream os = getContentResolver().openOutputStream(uri)) {
                            if (os != null) {
                                os.write(bytes);
                                os.flush();
                            }
                        }
                    }
                    dispatchCustomEvent("selo:file-saved", "{\"status\":\"saved\",\"location\":\"Documentos / Downloads\"}");
                } catch (Throwable err) {
                    dispatchCustomEvent("selo:file-saved", "{\"status\":\"error\",\"error\":\"" + (err.getMessage() != null ? err.getMessage().replace("\"", "'") : "Erro") + "\"}");
                }
            } else {
                dispatchCustomEvent("selo:file-saved", "{\"status\":\"cancelled\"}");
            }
            pendingVaultFilename = null;
            pendingVaultBytes = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == SeloNativeBridge.REQ_POST_NOTIFICATIONS) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            dispatchNotificationPermissionResult(granted ? "granted" : "denied");
            return;
        }
        if (requestCode == SeloNativeBridge.REQ_RECORD_AUDIO) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            dispatchAudioPermissionResult(granted ? "granted" : "denied");
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    public void dispatchNotificationPermissionResult(String status) {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;
        String safeStatus = "granted".equals(status) ? "granted" : "denied";
        webView.post(() ->
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('selo:native-notif-perm', { detail: '" + safeStatus + "' }));",
                null
            )
        );
    }

    public void dispatchAudioPermissionResult(String status) {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;
        String safeStatus = "granted".equals(status) ? "granted" : "denied";
        webView.post(() ->
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('selo:native-audio-perm', { detail: '" + safeStatus + "' }));",
                null
            )
        );
    }

    public void dispatchCustomEvent(String eventName, String detailJson) {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;
        String safeJson = (detailJson == null || detailJson.trim().isEmpty()) ? "{}" : detailJson;
        String js = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: " + safeJson + " }));";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
