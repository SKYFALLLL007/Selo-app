package com.selo.messenger;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.text.InputType;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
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
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;
import java.util.Locale;

public class PrivateSandboxActivity extends AppCompatActivity {
    public static final String EXTRA_SANDBOX_URL = "selo_sandbox_url";
    public static final String EXTRA_SANDBOX_TITLE = "selo_sandbox_title";
    public static final String EXTRA_SANDBOX_EPHEMERAL = "selo_sandbox_ephemeral";
    public static final String EXTRA_SANDBOX_WIPE_ONLY = "selo_sandbox_wipe_only";

    private static final String DUCKDUCKGO_HOME = "https://duckduckgo.com/";
    private static final String DUCKDUCKGO_SEARCH_PREFIX = "https://duckduckgo.com/?q=";

    private static boolean dataDirectoryConfigured = false;

    private WebView webView;
    private ProgressBar progressBar;
    private TextView titleView;
    private TextView hostView;
    private EditText addressBar;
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
        topBar.setPadding(dp(10), dp(10), dp(10), dp(6));

        Button backBtn = createBarButton("Voltar", "#1E293B");
        backBtn.setOnClickListener(v -> {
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
        titleWrapLp.leftMargin = dp(8);
        titleWrapLp.rightMargin = dp(6);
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

        Button ddgBtn = createBarButton("DDG", "#C2410C");
        LinearLayout.LayoutParams ddgLp = (LinearLayout.LayoutParams) ddgBtn.getLayoutParams();
        ddgLp.rightMargin = dp(5);
        ddgBtn.setOnClickListener(v -> {
            if (webView != null) {
                titleView.setText("DuckDuckGo");
                updateHostLabel(DUCKDUCKGO_HOME);
                syncSearchInputWithUrl(DUCKDUCKGO_HOME);
                webView.loadUrl(DUCKDUCKGO_HOME);
            }
        });
        topBar.addView(ddgBtn);

        Button wipeBtn = createBarButton("Limpar", "#1E293B");
        LinearLayout.LayoutParams wipeLp = (LinearLayout.LayoutParams) wipeBtn.getLayoutParams();
        wipeLp.rightMargin = dp(5);
        wipeBtn.setOnClickListener(v -> wipeSandboxDataThenRun(() -> {
            if (webView != null && !isFinishing() && !isDestroyed()) {
                webView.reload();
                Toast.makeText(this, "Dados da sandbox apagados", Toast.LENGTH_SHORT).show();
            }
        }));
        topBar.addView(wipeBtn);

        Button closeBtn = createBarButton("Fechar", "#0F766E");
        closeBtn.setOnClickListener(v -> closeSandbox());
        topBar.addView(closeBtn);

        root.addView(topBar);

        // Integrated DuckDuckGo search + safe address bar
        LinearLayout searchBar = new LinearLayout(this);
        searchBar.setOrientation(LinearLayout.HORIZONTAL);
        searchBar.setGravity(Gravity.CENTER_VERTICAL);
        searchBar.setBackgroundColor(Color.parseColor("#0F172A"));
        searchBar.setPadding(dp(10), 0, dp(10), dp(8));

        addressBar = new EditText(this);
        addressBar.setHint("Pesquisar no DuckDuckGo ou site...");
        addressBar.setHintTextColor(Color.parseColor("#64748B"));
        addressBar.setTextColor(Color.WHITE);
        addressBar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        addressBar.setBackgroundColor(Color.parseColor("#1E293B"));
        addressBar.setPadding(dp(10), dp(6), dp(10), dp(6));
        addressBar.setSingleLine(true);
        addressBar.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        addressBar.setImeOptions(EditorInfo.IME_ACTION_GO);
        LinearLayout.LayoutParams addrLp = new LinearLayout.LayoutParams(
            0,
            dp(36),
            1f
        );
        addrLp.rightMargin = dp(6);
        addressBar.setLayoutParams(addrLp);
        addressBar.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_SEARCH || actionId == EditorInfo.IME_ACTION_DONE) {
                navigateFromBar(addressBar.getText() != null ? addressBar.getText().toString() : "");
                return true;
            }
            return false;
        });
        searchBar.addView(addressBar);

        Button goBtn = createBarButton("Ir", "#0F766E");
        goBtn.setOnClickListener(v -> navigateFromBar(addressBar.getText() != null ? addressBar.getText().toString() : ""));
        searchBar.addView(goBtn);

        root.addView(searchBar);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(0);
        progressBar.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(3)
        ));
        progressBar.setVisibility(View.GONE);
        root.addView(progressBar);

        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        WebSettings settings = webView.getSettings();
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        // Strip WebView markers from User-Agent and suppress X-Requested-With package header
        String baseUa = settings.getUserAgentString();
        if (baseUa != null) {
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

        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
                setNoRequestedWithHeader(settings);
            }
        } catch (Throwable ignored) {
        }

        try {
            CookieManager.getInstance().setAcceptCookie(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
            }
        } catch (Throwable ignored) {
        }

        webView.setWebViewClient(new WebViewClient() {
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
                if (url != null && !"about:blank".equals(url)) {
                    updateHostLabel(url);
                    syncSearchInputWithUrl(url);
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
                if (request != null && request.isForMainFrame() && error != null) {
                    int code = error.getErrorCode();
                    // Ignore aborted redirects and custom app-scheme jumps during login flows
                    if (code == WebViewClient.ERROR_UNSUPPORTED_SCHEME || code == -3 || code == -1) {
                        return;
                    }
                    CharSequence desc = error.getDescription();
                    showSandboxLoadError(desc != null ? desc.toString() : "Falha ao carregar");
                }
            }
        });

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
                WebView tempWebView = new WebView(view.getContext());
                tempWebView.getSettings().setJavaScriptEnabled(true);
                tempWebView.setWebViewClient(new WebViewClient() {
                    private boolean routed = false;

                    private void forwardAndDispose(WebView temp, String targetUrl) {
                        if (routed) return;
                        routed = true;
                        if (isAllowedHttpUrl(targetUrl) && webView != null && !isFinishing() && !isDestroyed()) {
                            updateHostLabel(targetUrl);
                            webView.loadUrl(targetUrl);
                        }
                        try {
                            temp.stopLoading();
                            temp.destroy();
                        } catch (Throwable ignored) {
                        }
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView temp, WebResourceRequest req) {
                        String u = (req != null && req.getUrl() != null) ? req.getUrl().toString() : null;
                        forwardAndDispose(temp, u);
                        return true;
                    }

                    @SuppressWarnings("deprecation")
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView temp, String u) {
                        forwardAndDispose(temp, u);
                        return true;
                    }

                    @Override
                    public void onPageStarted(WebView temp, String u, android.graphics.Bitmap favicon) {
                        if (u != null && !"about:blank".equals(u)) {
                            forwardAndDispose(temp, u);
                        }
                    }
                });
                tempWebView.postDelayed(() -> {
                    try {
                        tempWebView.destroy();
                    } catch (Throwable ignored) {
                    }
                }, 15000);
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(tempWebView);
                resultMsg.sendToTarget();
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

        root.addView(webView);
        setContentView(root);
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
        btn.setPadding(dp(10), dp(4), dp(10), dp(4));
        btn.setMinWidth(0);
        btn.setMinimumWidth(0);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            dp(34)
        );
        btn.setLayoutParams(lp);
        return btn;
    }

    private void navigateFromBar(String rawInput) {
        hideKeyboard();
        if (webView == null) return;
        String trimmed = rawInput != null ? rawInput.trim() : "";
        String targetUrl;

        if (trimmed.isEmpty()) {
            targetUrl = DUCKDUCKGO_HOME;
        } else if (looksLikeUrl(trimmed)) {
            String candidate = trimmed.toLowerCase(Locale.US).startsWith("http://")
                || trimmed.toLowerCase(Locale.US).startsWith("https://")
                ? trimmed
                : "https://" + trimmed;
            if (!isAllowedHttpUrl(candidate)) {
                Toast.makeText(this, "Endereço não permitido na sandbox", Toast.LENGTH_SHORT).show();
                return;
            }
            targetUrl = candidate;
        } else {
            targetUrl = DUCKDUCKGO_SEARCH_PREFIX + Uri.encode(trimmed);
            titleView.setText("DuckDuckGo");
        }

        updateHostLabel(targetUrl);
        syncSearchInputWithUrl(targetUrl);
        webView.requestFocus();
        webView.loadUrl(targetUrl);
    }

    private static boolean looksLikeUrl(String input) {
        if (input.contains(" ")) return false;
        String lower = input.toLowerCase(Locale.US);
        if (lower.startsWith("http://") || lower.startsWith("https://")) return true;
        int dot = input.indexOf('.');
        return dot > 0 && dot < input.length() - 1;
    }

    private void syncSearchInputWithUrl(String url) {
        if (addressBar == null || addressBar.hasFocus() || url == null) return;
        addressBar.setText(url);
    }

    private void hideKeyboard() {
        try {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            View focused = getCurrentFocus();
            if (imm != null && focused != null) {
                imm.hideSoftInputFromWindow(focused.getWindowToken(), 0);
            }
        } catch (Throwable ignored) {
        }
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

        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Espaço Privado";
        titleView.setText(safeTitle);
        updateHostLabel(url);
        syncSearchInputWithUrl(url);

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
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        closeSandbox();
    }

    @Override
    protected void onDestroy() {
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
