package com.selo.messenger;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import android.content.BroadcastReceiver;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Debug;
import android.provider.Settings;
import com.getcapacitor.BridgeActivity;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends BridgeActivity {
    private View launchOverlayView = null;
    private volatile boolean launchOverlayDismissed = false;
    private final Handler launchOverlayHandler = new Handler(Looper.getMainLooper());
    private final Runnable launchOverlayFailsafe = this::dismissLaunchOverlay;

    private boolean isUsbReceiverRegistered = false;
    private ConnectivityManager connectivityManager = null;
    private ConnectivityManager.NetworkCallback networkCallback = null;
    private final BroadcastReceiver usbSecurityReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            checkAndNotifyUsbSecurityThreat();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        SeloOtaManager.validateSavedPathBeforeLaunch(getApplicationContext());
        super.onCreate(savedInstanceState);
        // Bloqueio nativo de capturas de tela, prévia na troca de aplicativos e teclado externo do sistema (IME)
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE |
            WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM,
            WindowManager.LayoutParams.FLAG_SECURE |
            WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM
        );
        handleIncomingCallWakeIntent(getIntent());

        SeloNotificationHelper.ensureChannels(getApplicationContext());
        SeloNotificationHelper.resetPendingBadge(getApplicationContext());
        SeloApkUpdater.cleanupOldCachedApk(getApplicationContext());
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            hardenWebViewSettings(webView);
            webView.addJavascriptInterface(
                new SeloNativeBridge(this),
                "SeloAndroid"
            );
        }

        configureSystemBarInsets();
        attachLaunchOverlay();
        warmUpRelayServerAsync();

        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_POWER_CONNECTED);
            filter.addAction(Intent.ACTION_POWER_DISCONNECTED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(usbSecurityReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(usbSecurityReceiver, filter);
            }
            isUsbReceiverRegistered = true;
        } catch (Throwable ignored) {
        }
        registerNetworkMonitor();
    }

    private void attachLaunchOverlay() {
        try {
            View content = findViewById(android.R.id.content);
            if (!(content instanceof ViewGroup)) return;
            ViewGroup contentGroup = (ViewGroup) content;

            FrameLayout overlay = new FrameLayout(this);
            overlay.setBackgroundColor(Color.parseColor("#F6F7F9"));
            overlay.setClickable(true);
            overlay.setFocusable(true);

            int sizePx = Math.round(
                TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_DIP,
                    288f,
                    getResources().getDisplayMetrics()
                )
            );
            ImageView logo = new ImageView(this);
            logo.setImageResource(R.drawable.selo_splash_v31);
            logo.setScaleType(ImageView.ScaleType.FIT_CENTER);

            FrameLayout.LayoutParams logoParams = new FrameLayout.LayoutParams(
                sizePx,
                sizePx,
                Gravity.CENTER
            );
            overlay.addView(logo, logoParams);

            FrameLayout.LayoutParams overlayParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            );
            contentGroup.addView(overlay, overlayParams);
            this.launchOverlayView = overlay;
            this.launchOverlayDismissed = false;
            this.launchOverlayHandler.postDelayed(this.launchOverlayFailsafe, 2400L);
        } catch (Throwable ignored) {
        }
    }

    private void warmUpRelayServerAsync() {
        final Context ctx = getApplicationContext();
        Thread t = new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                SharedPreferences prefs = ctx.getSharedPreferences(
                    SeloNotificationHelper.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                String rawUrl = prefs.getString(
                    SeloNotificationHelper.KEY_SERVER_URL,
                    SeloNotificationHelper.DEFAULT_SERVER_URL
                );
                String baseUrl = (rawUrl == null || rawUrl.trim().isEmpty())
                    ? SeloNotificationHelper.DEFAULT_SERVER_URL
                    : rawUrl.trim().replaceAll("/+$", "");
                URL url = new URL(baseUrl + "/api/health");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setUseCaches(false);
                conn.setConnectTimeout(4500);
                conn.setReadTimeout(4500);
                conn.getResponseCode();
            } catch (Throwable ignored) {
                // Best-effort early connection warm-up during splash overlay
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {
                    }
                }
            }
        }, "selo-relay-warmup");
        t.setDaemon(true);
        t.start();
    }

    public void dismissLaunchOverlay() {
        if (this.launchOverlayDismissed) return;
        this.launchOverlayDismissed = true;
        this.launchOverlayHandler.removeCallbacks(this.launchOverlayFailsafe);
        runOnUiThread(() -> {
            View overlay = this.launchOverlayView;
            if (overlay == null) return;
            this.launchOverlayView = null;
            try {
                overlay
                    .animate()
                    .alpha(0f)
                    .setDuration(150L)
                    .withEndAction(() -> {
                        try {
                            if (overlay.getParent() instanceof ViewGroup) {
                                ((ViewGroup) overlay.getParent()).removeView(overlay);
                            }
                        } catch (Throwable ignored) {
                        }
                    })
                    .start();
            } catch (Throwable ignored) {
                try {
                    if (overlay.getParent() instanceof ViewGroup) {
                        ((ViewGroup) overlay.getParent()).removeView(overlay);
                    }
                } catch (Throwable ignored2) {
                }
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void hardenWebViewSettings(WebView webView) {
        try {
            boolean isDebuggable =
                (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                WebView.setWebContentsDebuggingEnabled(isDebuggable);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                webView.setForceDarkAllowed(false);
            }
            WebSettings settings = webView.getSettings();
            if (settings != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                }
                settings.setAllowFileAccessFromFileURLs(false);
                settings.setAllowUniversalAccessFromFileURLs(false);
                settings.setGeolocationEnabled(false);
                settings.setSaveFormData(false);
                settings.setTextZoom(100);
            }
            // Bloqueia preenchimento automático e aprendizado de sistema nos campos do WebView (API 26+)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            }
        } catch (Throwable ignored) {
        }
    }

    public static final String PREFS_UI = "selo_ui_prefs";
    public static final String KEY_IS_DARK = "is_dark_theme";

    private void configureSystemBarInsets() {
        try {
            Window window = getWindow();
            WindowCompat.setDecorFitsSystemWindows(window, false);

            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                    Insets sysBars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    int bottomInset = Math.max(sysBars.bottom, ime.bottom);
                    view.setPadding(sysBars.left, sysBars.top, sysBars.right, bottomInset);
                    return WindowInsetsCompat.CONSUMED;
                });
                ViewCompat.requestApplyInsets(contentView);
            }

            SharedPreferences prefs = getSharedPreferences(PREFS_UI, Context.MODE_PRIVATE);
            boolean isDark = prefs.getBoolean(KEY_IS_DARK, false);
            applySystemBarsTheme(isDark);
        } catch (Throwable ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    public void applySystemBarsTheme(boolean isDark) {
        try {
            getSharedPreferences(PREFS_UI, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_IS_DARK, isDark)
                .apply();

            int barColor = Color.parseColor(isDark ? "#0F172A" : "#F6F7F9");
            int webBgColor = Color.parseColor(isDark ? "#020617" : "#F6F7F9");
            Window window = getWindow();
            View decorView = window.getDecorView();
            decorView.setBackgroundColor(barColor);

            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                contentView.setBackgroundColor(barColor);
            }

            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().setBackgroundColor(webBgColor);
            }

            if (Build.VERSION.SDK_INT < 35) {
                window.setStatusBarColor(barColor);
                window.setNavigationBarColor(barColor);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.setNavigationBarContrastEnforced(false);
                window.setStatusBarContrastEnforced(false);
            }

            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, decorView);
            if (controller != null) {
                controller.setAppearanceLightStatusBars(!isDark);
                controller.setAppearanceLightNavigationBars(!isDark);
            }
        } catch (Throwable ignored) {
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
        checkAndNotifyUsbSecurityThreat();
        if (SeloNotificationHelper.hasNotificationPermission(getApplicationContext())) {
            dispatchNotificationPermissionResult("granted");
        }
        syncWebViewNetworkState();
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                InputMethodManager imm =
                    (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.hideSoftInputFromWindow(this.bridge.getWebView().getWindowToken(), 0);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onPause() {
        SeloNativeBridge.isForegroundActive = false;
        super.onPause();
    }

    @Override
    public void onStop() {
        SeloNativeBridge.isForegroundActive = false;
        super.onStop();
    }

    @Override
    public void onDestroy() {
        SeloNativeBridge.isForegroundActive = false;
        unregisterNetworkMonitor();
        if (isUsbReceiverRegistered) {
            try {
                unregisterReceiver(usbSecurityReceiver);
            } catch (Throwable ignored) {
            }
            isUsbReceiverRegistered = false;
        }
        super.onDestroy();
    }

    private void registerNetworkMonitor() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    syncWebViewNetworkState();
                }

                @Override
                public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                    if (caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                        syncWebViewNetworkState();
                    }
                }

                @Override
                public void onLost(Network network) {
                    launchOverlayHandler.postDelayed(() -> syncWebViewNetworkState(), 350L);
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Throwable ignored) {
        }
    }

    private void unregisterNetworkMonitor() {
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Throwable ignored) {
            }
        }
        networkCallback = null;
        connectivityManager = null;
    }

    private boolean hasActiveInternetConnection() {
        try {
            ConnectivityManager cm =
                (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            }
            android.net.NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Throwable ignored) {
            return true;
        }
    }

    private void syncWebViewNetworkState() {
        try {
            if (this.bridge == null || this.bridge.getWebView() == null) return;
            final WebView webView = this.bridge.getWebView();
            final boolean hasNet = hasActiveInternetConnection();
            webView.post(() -> {
                try {
                    webView.setNetworkAvailable(hasNet);
                    if (hasNet) {
                        webView.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('selo:network-online'));",
                            null
                        );
                    }
                } catch (Throwable ignored) {
                }
            });
        } catch (Throwable ignored) {
        }
    }

    public void checkAndNotifyUsbSecurityThreat() {
        try {
            boolean adbEnabled = false;
            try {
                adbEnabled = Settings.Global.getInt(
                    getContentResolver(),
                    Settings.Global.ADB_ENABLED,
                    0
                ) == 1;
            } catch (Throwable ignored) {
            }

            boolean debuggerConnected = Debug.isDebuggerConnected() || Debug.waitingForDebugger();

            boolean usbConnected = false;
            try {
                Intent batteryIntent = registerReceiver(
                    null,
                    new IntentFilter(Intent.ACTION_BATTERY_CHANGED)
                );
                if (batteryIntent != null) {
                    int plugged = batteryIntent.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1);
                    usbConnected = (plugged == BatteryManager.BATTERY_PLUGGED_USB);
                }
            } catch (Throwable ignored) {
            }

            if (debuggerConnected || (adbEnabled && usbConnected)) {
                dispatchCustomEvent(
                    "selo:usb-security-threat",
                    "{\"threat\":\"adb_usb_active\",\"debugger\":" + debuggerConnected + ",\"usbConnected\":" + usbConnected + "}"
                );
            }
        } catch (Throwable ignored) {
        }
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
        if (requestCode == SeloNativeBridge.REQ_CAMERA_AND_AUDIO) {
            boolean allGranted = true;
            if (grantResults.length == 0) {
                allGranted = false;
            } else {
                for (int res : grantResults) {
                    if (res != PackageManager.PERMISSION_GRANTED) {
                        allGranted = false;
                        break;
                    }
                }
            }
            dispatchCameraAndAudioPermissionResult(allGranted ? "granted" : "denied");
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

    public void dispatchCameraAndAudioPermissionResult(String status) {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;
        String safeStatus = "granted".equals(status) ? "granted" : "denied";
        webView.post(() ->
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('selo:native-camera-audio-perm', { detail: '" + safeStatus + "' }));",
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
