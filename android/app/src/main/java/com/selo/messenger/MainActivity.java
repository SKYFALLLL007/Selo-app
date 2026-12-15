package com.selo.messenger;

import android.content.pm.PackageManager;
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

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == SeloNativeBridge.REQ_POST_NOTIFICATIONS) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            dispatchNotificationPermissionResult(granted ? "granted" : "denied");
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

    public void dispatchCustomEvent(String eventName, String detailJson) {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;
        String safeJson = (detailJson == null || detailJson.trim().isEmpty()) ? "{}" : detailJson;
        String js = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: " + safeJson + " }));";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
