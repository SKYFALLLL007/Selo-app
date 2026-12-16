package com.selo.messenger;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;

public class PrivateSandboxActivity extends AppCompatActivity {
    public static final String EXTRA_SANDBOX_URL = "selo_sandbox_url";
    public static final String EXTRA_SANDBOX_TITLE = "selo_sandbox_title";
    public static final String EXTRA_SANDBOX_EPHEMERAL = "selo_sandbox_ephemeral";
    public static final String EXTRA_SANDBOX_WIPE_ONLY = "selo_sandbox_wipe_only";

    private static boolean dataDirectoryConfigured = false;

    private WebView webView;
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
            wipeSandboxDataOnly();
            if (webView != null) {
                webView.reload();
            }
            Toast.makeText(this, "Dados da sandbox apagados", Toast.LENGTH_SHORT).show();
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

        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(false);
        settings.setGeolocationEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        // Standard mobile browser user agent so social sites render smoothly without wrapper errors
        String baseUa = settings.getUserAgentString();
        if (baseUa != null) {
            settings.setUserAgentString(baseUa.replace("; wv", ""));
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
                String target = request.getUrl().toString();
                if (!isAllowedHttpUrl(target)) {
                    return true;
                }
                updateHostLabel(target);
                return false;
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (!isAllowedHttpUrl(url)) {
                    return true;
                }
                updateHostLabel(url);
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null) {
                    updateHostLabel(url);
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

        if (ephemeralMode) {
            wipeSandboxDataOnly();
        }

        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Espaço Privado";
        titleView.setText(safeTitle);
        updateHostLabel(url);
        webView.loadUrl(url);
    }

    private void updateHostLabel(String url) {
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            String modeSuffix = ephemeralMode ? " · Sandbox apaga ao fechar" : " · Sandbox isolada";
            hostView.setText((host != null ? host : "https") + modeSuffix);
        } catch (Throwable ignored) {
        }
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
            return "https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void wipeSandboxDataOnly() {
        try {
            CookieManager cm = CookieManager.getInstance();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                cm.removeAllCookies(null);
                cm.flush();
            } else {
                cm.removeAllCookie();
            }
        } catch (Throwable ignored) {
        }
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
