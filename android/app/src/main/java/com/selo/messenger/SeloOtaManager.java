package com.selo.messenger;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.plugin.WebView;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SeloOtaManager {
    private static final String PREFS_OTA = "selo_ota_prefs";
    private static final String KEY_READY_HASH = "ota_ready_bundle_hash";
    private static final String KEY_READY_VERSION = "ota_ready_version_name";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);

    private SeloOtaManager() {}

    public static void validateSavedPathBeforeLaunch(Context ctx) {
        try {
            SharedPreferences webPrefs = ctx.getSharedPreferences(
                WebView.WEBVIEW_PREFS_NAME,
                Activity.MODE_PRIVATE
            );
            String savedPath = webPrefs.getString(WebView.CAP_SERVER_PATH, "");
            if (savedPath != null && !savedPath.isEmpty()) {
                File indexFile = new File(savedPath, "index.html");
                if (!indexFile.isFile() || indexFile.length() == 0) {
                    webPrefs.edit().putString(WebView.CAP_SERVER_PATH, "").apply();
                }
            }
        } catch (Exception ignored) {
        }
    }

    public static String getActiveServerPath(Context ctx) {
        SharedPreferences webPrefs = ctx.getSharedPreferences(
            WebView.WEBVIEW_PREFS_NAME,
            Activity.MODE_PRIVATE
        );
        String saved = webPrefs.getString(WebView.CAP_SERVER_PATH, "");
        if (saved != null && !saved.isEmpty() && new File(saved, "index.html").isFile()) {
            return saved;
        }
        return "";
    }

    public static String getCurrentIndexSha256(Context ctx) {
        try {
            String activePath = getActiveServerPath(ctx);
            if (!activePath.isEmpty()) {
                File activeIndex = new File(activePath, "index.html");
                if (activeIndex.isFile()) {
                    try (InputStream is = new FileInputStream(activeIndex)) {
                        return sha256Hex(is);
                    }
                }
            }
            try (InputStream assetStream = ctx.getAssets().open("public/index.html")) {
                return sha256Hex(assetStream);
            }
        } catch (Exception ignored) {
            return "";
        }
    }

    public static void checkAndDownload(MainActivity activity, String rawServerUrl) {
        if (activity == null || !RUNNING.compareAndSet(false, true)) {
            return;
        }

        final Context ctx = activity.getApplicationContext();
        final String baseUrl = normalizeBaseUrl(rawServerUrl);
        if (!isSafeServerUrl(baseUrl)) {
            RUNNING.set(false);
            dispatchStatus(activity, "error", "", "", "URL de servidor inválida para atualização.");
            return;
        }

        EXECUTOR.execute(() -> {
            try {
                dispatchStatus(activity, "checking", "", "", "");
                String manifestJson = fetchText(baseUrl + "/api/ota/manifest", 8000);
                JSONObject manifest = new JSONObject(manifestJson);
                if (!manifest.optBoolean("available", false)) {
                    dispatchStatus(activity, "up_to_date", "", "", "");
                    return;
                }

                String remoteIndexSha = manifest.optString("indexSha256", "").trim().toLowerCase(Locale.US);
                String bundleHash = manifest.optString("bundleHash", "").trim().toLowerCase(Locale.US);
                int versionCode = manifest.optInt("versionCode", 0);
                String versionName = manifest.optString("versionName", "1.2").trim();
                String signatureB64 = manifest.optString("signature", "").trim();
                JSONArray files = manifest.optJSONArray("files");

                if (
                    !isValidSha256(remoteIndexSha) ||
                    !isValidSha256(bundleHash) ||
                    files == null ||
                    files.length() == 0
                ) {
                    dispatchStatus(activity, "up_to_date", "", "", "");
                    return;
                }

                if (hasPinnedPublicKey(ctx)) {
                    String canonicalPayload = versionCode + "|" + versionName + "|" + remoteIndexSha + "|" + bundleHash;
                    if (!verifyManifestSignature(ctx, canonicalPayload, signatureB64)) {
                        dispatchStatus(activity, "error", versionName, bundleHash, "Assinatura digital da atualização inválida ou ausente.");
                        return;
                    }
                }

                String currentIndexSha = getCurrentIndexSha256(ctx);
                if (remoteIndexSha.equals(currentIndexSha)) {
                    dispatchStatus(activity, "up_to_date", versionName, bundleHash, "");
                    return;
                }

                File activeTarget = new File(new File(ctx.getFilesDir(), "selo_ota_active"), bundleHash);
                if (new File(activeTarget, "index.html").isFile()) {
                    persistReadyBundle(ctx, activeTarget.getAbsolutePath(), bundleHash, versionName);
                    dispatchStatus(activity, "ready", versionName, bundleHash, "");
                    return;
                }

                dispatchStatus(activity, "downloading", versionName, bundleHash, "");

                File stagingRoot = new File(ctx.getFilesDir(), "selo_ota_staging");
                File stagingDir = new File(stagingRoot, bundleHash);
                deleteRecursive(stagingDir);
                if (!stagingDir.mkdirs() && !stagingDir.isDirectory()) {
                    dispatchStatus(activity, "error", versionName, bundleHash, "Não foi possível preparar pasta temporária.");
                    return;
                }

                for (int i = 0; i < files.length(); i++) {
                    JSONObject item = files.getJSONObject(i);
                    String relPath = item.optString("path", "").trim();
                    String expectedSha = item.optString("sha256", "").trim().toLowerCase(Locale.US);
                    if (!isSafeRelPath(relPath) || !isValidSha256(expectedSha)) {
                        deleteRecursive(stagingDir);
                        dispatchStatus(activity, "error", versionName, bundleHash, "Manifesto OTA inválido.");
                        return;
                    }

                    File outFile = new File(stagingDir, relPath);
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) {
                        deleteRecursive(stagingDir);
                        dispatchStatus(activity, "error", versionName, bundleHash, "Falha ao criar subpasta de atualização.");
                        return;
                    }

                    String encodedPath = URLEncoder.encode(relPath, "UTF-8");
                    String fileUrl = baseUrl + "/api/ota/file?path=" + encodedPath;
                    String actualSha = downloadFileWithSha256(fileUrl, outFile);
                    if (!expectedSha.equals(actualSha)) {
                        deleteRecursive(stagingDir);
                        dispatchStatus(activity, "error", versionName, bundleHash, "Verificação de integridade falhou.");
                        return;
                    }
                }

                File stagedIndex = new File(stagingDir, "index.html");
                if (!stagedIndex.isFile() || stagedIndex.length() == 0) {
                    deleteRecursive(stagingDir);
                    dispatchStatus(activity, "error", versionName, bundleHash, "Pacote de atualização incompleto.");
                    return;
                }

                File activeRoot = new File(ctx.getFilesDir(), "selo_ota_active");
                if (!activeRoot.exists()) {
                    activeRoot.mkdirs();
                }
                deleteRecursive(activeTarget);
                if (!stagingDir.renameTo(activeTarget)) {
                    deleteRecursive(stagingDir);
                    dispatchStatus(activity, "error", versionName, bundleHash, "Não foi possível ativar o pacote atualizado.");
                    return;
                }

                cleanupOldActiveBundles(activeRoot, bundleHash);
                persistReadyBundle(ctx, activeTarget.getAbsolutePath(), bundleHash, versionName);
                dispatchStatus(activity, "ready", versionName, bundleHash, "");
            } catch (Exception e) {
                dispatchStatus(activity, "error", "", "", "Não foi possível verificar atualizações agora.");
            } finally {
                RUNNING.set(false);
            }
        });
    }

    public static boolean applyReadyOtaNow(MainActivity activity) {
        if (activity == null) return false;
        String activePath = getActiveServerPath(activity.getApplicationContext());
        if (activePath.isEmpty()) return false;

        activity.runOnUiThread(() -> {
            if (activity.getBridge() != null) {
                activity.getBridge().setServerBasePath(activePath);
            }
        });
        return true;
    }

    private static void persistReadyBundle(
        Context ctx,
        String activePath,
        String bundleHash,
        String versionName
    ) {
        SharedPreferences webPrefs = ctx.getSharedPreferences(
            WebView.WEBVIEW_PREFS_NAME,
            Activity.MODE_PRIVATE
        );
        webPrefs.edit().putString(WebView.CAP_SERVER_PATH, activePath).apply();

        SharedPreferences otaPrefs = ctx.getSharedPreferences(PREFS_OTA, Context.MODE_PRIVATE);
        otaPrefs.edit()
            .putString(KEY_READY_HASH, bundleHash)
            .putString(KEY_READY_VERSION, versionName)
            .apply();
    }

    private static void cleanupOldActiveBundles(File activeRoot, String keepName) {
        File[] children = activeRoot.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (!child.getName().equals(keepName)) {
                deleteRecursive(child);
            }
        }
    }

    private static void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        target.delete();
    }

    private static boolean isSafeRelPath(String rel) {
        if (rel == null || rel.isEmpty() || rel.startsWith("/") || rel.contains("\\")) {
            return false;
        }
        String[] parts = rel.split("/");
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part) || "..".equals(part)) {
                return false;
            }
        }
        return true;
    }

    private static boolean isValidSha256(String hex) {
        return hex != null && hex.matches("^[a-f0-9]{64}$");
    }

    public static boolean hasPinnedPublicKey(Context ctx) {
        if (ctx == null) return false;
        try {
            int resId = ctx.getResources().getIdentifier(
                "ota_signing_public_key_b64",
                "string",
                ctx.getPackageName()
            );
            if (resId == 0) return false;
            String val = ctx.getString(resId);
            return val != null && !val.trim().isEmpty();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static boolean verifyManifestSignature(
        Context ctx,
        String canonicalPayload,
        String signatureB64
    ) {
        if (ctx == null || signatureB64 == null || signatureB64.isEmpty()) {
            return false;
        }
        try {
            int resId = ctx.getResources().getIdentifier(
                "ota_signing_public_key_b64",
                "string",
                ctx.getPackageName()
            );
            if (resId == 0) return false;
            String pubKeyB64 = ctx.getString(resId).trim();
            if (pubKeyB64.isEmpty()) return false;

            byte[] keyBytes = Base64.decode(pubKeyB64, Base64.DEFAULT);
            byte[] sigBytes = Base64.decode(signatureB64, Base64.DEFAULT);
            X509EncodedKeySpec keySpec = new X509EncodedKeySpec(keyBytes);
            KeyFactory keyFactory = KeyFactory.getInstance("EC");
            PublicKey publicKey = keyFactory.generatePublic(keySpec);

            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(publicKey);
            verifier.update(canonicalPayload.getBytes(StandardCharsets.UTF_8));
            return verifier.verify(sigBytes);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static String normalizeBaseUrl(String raw) {
        String url = (raw == null || raw.trim().isEmpty())
            ? SeloNotificationHelper.DEFAULT_SERVER_URL
            : raw.trim();
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }

    private static boolean isSafeServerUrl(String url) {
        if (url.startsWith("https://")) return true;
        return (
            url.startsWith("http://localhost") ||
            url.startsWith("http://127.0.0.1") ||
            url.startsWith("http://10.") ||
            url.startsWith("http://192.168.")
        );
    }

    private static String fetchText(String urlStr, int timeoutMs) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("HTTP " + code);
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }
            return sb.toString();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String downloadFileWithSha256(String urlStr, File dest) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(15_000);
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("HTTP " + code);
            }

            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[8192];
            try (
                InputStream is = new BufferedInputStream(conn.getInputStream());
                FileOutputStream fos = new FileOutputStream(dest)
            ) {
                int n;
                while ((n = is.read(buf)) != -1) {
                    md.update(buf, 0, n);
                    fos.write(buf, 0, n);
                }
            }
            return toHex(md.digest());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String sha256Hex(InputStream is) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) != -1) {
            md.update(buf, 0, n);
        }
        return toHex(md.digest());
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private static void dispatchStatus(
        MainActivity activity,
        String status,
        String versionName,
        String bundleHash,
        String error
    ) {
        try {
            JSONObject detail = new JSONObject();
            detail.put("status", status);
            detail.put("versionName", versionName);
            detail.put("bundleHash", bundleHash);
            detail.put("error", error);
            activity.dispatchCustomEvent("selo:ota-status", detail.toString());
        } catch (Exception ignored) {
        }
    }
}
