package com.selo.messenger;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class PrivateSandboxActivity extends AppCompatActivity {
    public static final String EXTRA_SANDBOX_URL = "selo_sandbox_url";
    public static final String EXTRA_SANDBOX_TITLE = "selo_sandbox_title";
    public static final String EXTRA_SANDBOX_EPHEMERAL = "selo_sandbox_ephemeral";
    public static final String EXTRA_SANDBOX_WIPE_ONLY = "selo_sandbox_wipe_only";

    private static final Pattern CHROME_VERSION_PATTERN = Pattern.compile("Chrome/([0-9.]+)");

    // Sanitizes WebView client hints in JS inside the isolated :sandbox process only
    private static final String DOCUMENT_START_CHROME_SHIM =
        "(function(){"
            + "try{"
            + "if(!window.chrome){"
            + "Object.defineProperty(window,'chrome',{value:{runtime:{}},configurable:true,enumerable:true});"
            + "}"
            + "var orig=navigator.userAgentData;"
            + "if(orig&&Array.isArray(orig.brands)){"
            + "var mapBrands=function(arr){"
            + "return arr.map(function(b){"
            + "return(b&&b.brand==='Android WebView')?{brand:'Google Chrome',version:b.version}:b;"
            + "});"
            + "};"
            + "var brands=mapBrands(orig.brands);"
            + "var shim={"
            + "brands:brands,"
            + "mobile:!!orig.mobile,"
            + "platform:orig.platform||'Android',"
            + "toJSON:function(){return{brands:brands,mobile:!!orig.mobile,platform:orig.platform||'Android'};},"
            + "getHighEntropyValues:function(hints){"
            + "return orig.getHighEntropyValues(hints).then(function(vals){"
            + "if(vals&&Array.isArray(vals.brands)){vals.brands=mapBrands(vals.brands);}"
            + "if(vals&&Array.isArray(vals.fullVersionList)){vals.fullVersionList=mapBrands(vals.fullVersionList);}"
            + "return vals;"
            + "});"
            + "}"
            + "};"
            + "Object.defineProperty(navigator,'userAgentData',{get:function(){return shim;},configurable:true});"
            + "}"
            + "}catch(e){}"
            + "})();";

    private static boolean dataDirectoryConfigured = false;

    private FrameLayout webContainer;
    private WebView webView;
    private LinearLayout popupContainer;
    private WebView popupWebView;
    private ProgressBar progressBar;
    private TextView titleView;
    private TextView hostView;
    private boolean ephemeralMode = true;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        configureSandboxDirectoryIfNeeded();
        super.onCreate(savedInstanceState);

        Intent intent = getIntent();
        if (intent != null && intent.getBooleanExtra(EXTRA_SANDBOX_WIPE_ONLY, false)) {
            wipeSandboxDataOnly();
            finishSilently();
            return;
        }

        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );

        buildLayout();
        loadFromIntent(intent);
    }

    private static synchronized void configureSandboxDirectoryIfNeeded() {
        if (dataDirectoryConfigured) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                WebView.setDataDirectorySuffix("selo_sandbox");
            } catch (Throwable ignored) {
                // Already initialized in this process
            }
        }
        dataDirectoryConfigured = true;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getBooleanExtra(EXTRA_SANDBOX_WIPE_ONLY, false)) {
            wipeSandboxDataOnly();
            finishSilently();
            return;
        }
        loadFromIntent(intent);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildLayout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0F172A"));

        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#0F172A"));
        topBar.setPadding(dp(10), dp(10), dp(10), dp(10));

        Button backBtn = createBarButton("Voltar", "#1E293B");
        backBtn.setOnClickListener(v -> {
            if (popupWebView != null) {
                if (popupWebView.canGoBack()) {
                    popupWebView.goBack();
                } else {
                    closePopupWebView();
                }
                return;
            }
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
            } else {
                closeSandbox();
            }
        });
        topBar.addView(backBtn);

        LinearLayout titleWrap = new LinearLayout(this);
        titleWrap.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams titleWrapLp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        );
        titleWrapLp.leftMargin = dp(10);
        titleWrapLp.rightMargin = dp(8);
        titleWrap.setLayoutParams(titleWrapLp);

        titleView = new TextView(this);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titleWrap.addView(titleView);

        hostView = new TextView(this);
        hostView.setTextColor(Color.parseColor("#94A3B8"));
        hostView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        hostView.setSingleLine(true);
        hostView.setEllipsize(TextUtils.TruncateAt.END);
        titleWrap.addView(hostView);

        topBar.addView(titleWrap);

        Button wipeBtn = createBarButton("Limpar", "#1E293B");
        LinearLayout.LayoutParams wipeLp = (LinearLayout.LayoutParams) wipeBtn.getLayoutParams();
        wipeLp.rightMargin = dp(6);
        wipeBtn.setOnClickListener(v -> {
            closePopupWebView();
            wipeSandboxDataThenRun(() -> {
                if (webView != null && !isFinishing() && !isDestroyed()) {
                    webView.reload();
                    Toast.makeText(this, "Dados da sandbox apagados", Toast.LENGTH_SHORT).show();
                }
            });
        });
        topBar.addView(wipeBtn);

        Button closeBtn = createBarButton("Fechar", "#0F766E");
        closeBtn.setOnClickListener(v -> closeSandbox());
        topBar.addView(closeBtn);

        root.addView(topBar);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(0);
        progressBar.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(3)
        ));
        progressBar.setVisibility(View.GONE);
        root.addView(progressBar);

        webContainer = new FrameLayout(this);
        webContainer.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        configureHardenedWebView(webView);

        webView.setWebViewClient(createSandboxWebViewClient(false));
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (progressBar == null) return;
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                }
            }

            @Override
            public boolean onCreateWindow(
                WebView view,
                boolean isDialog,
                boolean isUserGesture,
                Message resultMsg
            ) {
                if (resultMsg == null || !(resultMsg.obj instanceof WebView.WebViewTransport)) {
                    return false;
                }
                openInSandboxPopupWindow((WebView.WebViewTransport) resultMsg.obj, resultMsg);
                return true;
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                String origin,
                GeolocationPermissions.Callback callback
            ) {
                if (callback != null) {
                    callback.invoke(origin, false, false);
                }
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (request != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    request.deny();
                }
            }
        });

        webContainer.addView(webView);
        root.addView(webContainer);
        setContentView(root);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureHardenedWebView(WebView targetWebView) {
        targetWebView.setFocusable(true);
        targetWebView.setFocusableInTouchMode(true);

        WebSettings settings = targetWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        // Match standard Chrome Mobile reduced UA using the real installed Chromium version
        String baseUa = settings.getUserAgentString();
        if (baseUa != null) {
            Matcher m = CHROME_VERSION_PATTERN.matcher(baseUa);
            if (m.find()) {
                settings.setUserAgentString(
                    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/"
                        + m.group(1)
                        + " Mobile Safari/537.36"
                );
            } else {
                String cleanUa = baseUa
                    .replace("; wv", "")
                    .replace("wv;", "")
                    .replace("wv)", ")")
                    .replace("Version/4.0 ", "")
                    .replace("Version/4.0", "")
                    .replace("  ", " ")
                    .trim();
                settings.setUserAgentString(cleanUa);
            }
        }

        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
                setNoRequestedWithHeader(settings);
            }
        } catch (Throwable ignored) {
        }

        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(
                    targetWebView,
                    DOCUMENT_START_CHROME_SHIM,
                    Collections.singleton("*")
                );
            }
        } catch (Throwable ignored) {
        }

        try {
            CookieManager.getInstance().setAcceptCookie(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                CookieManager.getInstance().setAcceptThirdPartyCookies(targetWebView, true);
            }
        } catch (Throwable ignored) {
        }
    }

    private WebViewClient createSandboxWebViewClient(final boolean isPopup) {
        return new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request == null || request.getUrl() == null) return true;
                return handleNavigationUrl(view, request.getUrl().toString());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNavigationUrl(view, url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!isPopup && url != null && !"about:blank".equals(url)) {
                    updateHostLabel(url);
                }
                if (!ephemeralMode) {
                    try {
                        CookieManager.getInstance().flush();
                    } catch (Throwable ignored) {
                    }
                }
            }

            @Override
            public void onReceivedError(
                WebView view,
                WebResourceRequest request,
                WebResourceError error
            ) {
                super.onReceivedError(view, request, error);
                if (!isPopup && request != null && request.isForMainFrame() && error != null) {
                    int code = error.getErrorCode();
                    // Ignore aborted redirects and custom app-scheme jumps during login flows
                    if (code == WebViewClient.ERROR_UNSUPPORTED_SCHEME || code == -3 || code == -1) {
                        return;
                    }
                    CharSequence desc = error.getDescription();
                    showSandboxLoadError(desc != null ? desc.toString() : "Falha ao carregar");
                }
            }
        };
    }

    private void openInSandboxPopupWindow(WebView.WebViewTransport transport, Message resultMsg) {
        closePopupWebView();

        popupContainer = new LinearLayout(this);
        popupContainer.setOrientation(LinearLayout.VERTICAL);
        popupContainer.setBackgroundColor(Color.parseColor("#0F172A"));
        popupContainer.setLayoutParams(new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        LinearLayout popupBar = new LinearLayout(this);
        popupBar.setOrientation(LinearLayout.HORIZONTAL);
        popupBar.setGravity(Gravity.CENTER_VERTICAL);
        popupBar.setBackgroundColor(Color.parseColor("#1E293B"));
        popupBar.setPadding(dp(10), dp(6), dp(10), dp(6));

        TextView popupTitle = new TextView(this);
        popupTitle.setText("Autenticação na sandbox");
        popupTitle.setTextColor(Color.WHITE);
        popupTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        popupTitle.setTypeface(Typeface.DEFAULT_BOLD);
        popupTitle.setLayoutParams(new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        ));
        popupBar.addView(popupTitle);

        Button closePopupBtn = createBarButton("Fechar janela", "#334155");
        closePopupBtn.setOnClickListener(v -> closePopupWebView());
        popupBar.addView(closePopupBtn);
        popupContainer.addView(popupBar);

        popupWebView = new WebView(this);
        popupWebView.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));
        configureHardenedWebView(popupWebView);
        popupWebView.setWebViewClient(createSandboxWebViewClient(true));
        popupWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onCloseWindow(WebView window) {
                closePopupWebView();
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                String origin,
                GeolocationPermissions.Callback callback
            ) {
                if (callback != null) {
                    callback.invoke(origin, false, false);
                }
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (request != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    request.deny();
                }
            }
        });

        popupContainer.addView(popupWebView);
        if (webContainer != null) {
            webContainer.addView(popupContainer);
        }

        transport.setWebView(popupWebView);
        resultMsg.sendToTarget();
    }

    private void closePopupWebView() {
        if (popupContainer != null && webContainer != null) {
            try {
                webContainer.removeView(popupContainer);
            } catch (Throwable ignored) {
            }
            popupContainer = null;
        }
        if (popupWebView != null) {
            try {
                popupWebView.loadUrl("about:blank");
                popupWebView.stopLoading();
                popupWebView.destroy();
            } catch (Throwable ignored) {
            }
            popupWebView = null;
        }
    }

    @SuppressWarnings("deprecation")
    private static void setNoRequestedWithHeader(WebSettings settings) {
        WebSettingsCompat.setRequestedWithHeaderOriginAllowList(settings, Collections.emptySet());
    }

    private Button createBarButton(String label, String hexBg) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        btn.setBackgroundColor(Color.parseColor(hexBg));
        btn.setPadding(dp(12), dp(6), dp(12), dp(6));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            dp(36)
        );
        btn.setLayoutParams(lp);
        return btn;
    }

    private boolean handleNavigationUrl(WebView view, String target) {
        if (target == null) return true;
        if (isAllowedHttpUrl(target)) {
            updateHostLabel(target);
            return false;
        }
        if (target.toLowerCase(Locale.US).startsWith("intent://")) {
            try {
                Intent parsed = Intent.parseUri(target, Intent.URI_INTENT_SCHEME);
                String fallback = parsed.getStringExtra("browser_fallback_url");
                String candidate = isAllowedHttpUrl(fallback) ? fallback : parsed.getDataString();
                if (isAllowedHttpUrl(candidate) && view != null) {
                    updateHostLabel(candidate);
                    view.loadUrl(candidate);
                }
            } catch (Throwable ignored) {
            }
            return true;
        }
        return true;
    }

    private void showSandboxLoadError(String reason) {
        if (webView == null) return;
        String safeReason = TextUtils.htmlEncode(reason != null ? reason : "Erro de rede");
        String html = "<!doctype html><html><body style=\"background:#0f172a;color:#e2e8f0;font-family:sans-serif;padding:24px;text-align:center;\">"
            + "<h3 style=\"margin-top:40px;\">Não foi possível carregar esta página na sandbox</h3>"
            + "<p style=\"color:#94a3b8;font-size:14px;\">" + safeReason + "</p>"
            + "</body></html>";
        webView.loadDataWithBaseURL("about:blank", html, "text/html", "utf-8", null);
    }

    private void loadFromIntent(Intent intent) {
        if (intent == null) {
            closeSandbox();
            return;
        }
        String url = intent.getStringExtra(EXTRA_SANDBOX_URL);
        String title = intent.getStringExtra(EXTRA_SANDBOX_TITLE);
        ephemeralMode = intent.getBooleanExtra(EXTRA_SANDBOX_EPHEMERAL, true);

        if (!isAllowedHttpUrl(url)) {
            closeSandbox();
            return;
        }

        closePopupWebView();
        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Espaço Privado";
        titleView.setText(safeTitle);
        updateHostLabel(url);

        if (ephemeralMode) {
            wipeSandboxDataThenRun(() -> {
                if (webView != null && !isFinishing() && !isDestroyed()) {
                    webView.loadUrl(url);
                }
            });
        } else if (webView != null) {
            webView.loadUrl(url);
        }
    }

    private void updateHostLabel(String url) {
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            String modeSuffix = ephemeralMode ? " · Apaga ao fechar" : " · Login isolado";
            hostView.setText((host != null ? host : "https") + modeSuffix);
        } catch (Throwable ignored) {
        }
    }

    private static boolean isPrivateOrLocalHost(String host) {
        String lower = host.toLowerCase(Locale.US);
        if (
            "localhost".equals(lower) ||
            lower.endsWith(".local") ||
            "0.0.0.0".equals(lower) ||
            "[::1]".equals(lower) ||
            "::1".equals(lower)
        ) {
            return true;
        }
        String[] parts = lower.split("\\.");
        if (parts.length == 4) {
            try {
                int a = Integer.parseInt(parts[0]);
                int b = Integer.parseInt(parts[1]);
                if (a == 10 || a == 127 || a == 0) return true;
                if (a == 169 && b == 254) return true;
                if (a == 192 && b == 168) return true;
                if (a == 172 && b >= 16 && b <= 31) return true;
            } catch (NumberFormatException ignored) {
            }
        }
        return false;
    }

    public static boolean isAllowedHttpUrl(String raw) {
        if (raw == null) return false;
        String trimmed = raw.trim();
        if (trimmed.isEmpty() || trimmed.length() > 2048) return false;
        try {
            Uri uri = Uri.parse(trimmed);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null || host.trim().isEmpty()) return false;
            if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return false;
            return !isPrivateOrLocalHost(host.trim());
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void wipeSandboxDataOnly() {
        wipeSandboxDataThenRun(null);
    }

    private void wipeSandboxDataThenRun(Runnable afterWipe) {
        try {
            WebStorage.getInstance().deleteAllData();
        } catch (Throwable ignored) {
        }
        if (webView != null) {
            try {
                webView.clearCache(true);
                webView.clearHistory();
                webView.clearFormData();
            } catch (Throwable ignored) {
            }
        }
        try {
            CookieManager cm = CookieManager.getInstance();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                cm.removeAllCookies(ignored -> {
                    try {
                        cm.flush();
                    } catch (Throwable ignoredFlush) {
                    }
                    if (afterWipe != null) {
                        runOnUiThread(afterWipe);
                    }
                });
                return;
            }
            cm.removeAllCookie();
        } catch (Throwable ignored) {
        }
        if (afterWipe != null) {
            runOnUiThread(afterWipe);
        }
    }

    private void closeSandbox() {
        closePopupWebView();
        if (ephemeralMode) {
            wipeSandboxDataOnly();
        }
        if (webView != null) {
            try {
                webView.loadUrl("about:blank");
                webView.stopLoading();
                webView.destroy();
            } catch (Throwable ignored) {
            }
            webView = null;
        }
        finishSilently();
    }

    private void finishSilently() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                finishAndRemoveTask();
            } else {
                finish();
            }
        } catch (Throwable ignored) {
            finish();
        }
    }

    @Override
    protected void onPause() {
        if (!ephemeralMode) {
            try {
                CookieManager.getInstance().flush();
            } catch (Throwable ignored) {
            }
        }
        super.onPause();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (popupWebView != null) {
            if (popupWebView.canGoBack()) {
                popupWebView.goBack();
            } else {
                closePopupWebView();
            }
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        closeSandbox();
    }

    @Override
    protected void onDestroy() {
        closePopupWebView();
        if (ephemeralMode) {
            wipeSandboxDataOnly();
        }
        if (webView != null) {
            try {
                webView.destroy();
            } catch (Throwable ignored) {
            }
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }
}
