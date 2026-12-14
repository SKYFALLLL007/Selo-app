package com.selo.messenger;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public final class SeloApkUpdater {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);

    private SeloApkUpdater() {}

    public static long getVersionCode(Context ctx) {
        try {
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return PackageInfoCompat.getLongVersionCode(pInfo);
        } catch (Exception ignored) {
            return 1L;
        }
    }

    public static String getVersionName(Context ctx) {
        try {
            PackageInfo pInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pInfo.versionName != null ? pInfo.versionName : "1.0";
        } catch (Exception ignored) {
            return "1.0";
        }
    }

    public static boolean canInstallPackages(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return ctx.getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    public static void cleanupOldCachedApk(Context ctx) {
        try {
            File updatesDir = new File(ctx.getCacheDir(), "updates");
            if (!updatesDir.isDirectory()) return;
            File[] files = updatesDir.listFiles();
            if (files == null) return;
            for (File f : files) {
                f.delete();
            }
        } catch (Exception ignored) {
        }
    }

    public static void downloadAndInstall(
        MainActivity activity,
        String downloadUrl,
        String expectedSha256
    ) {
        if (activity == null) return;
        final Context ctx = activity.getApplicationContext();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstallPackages(ctx)) {
            dispatchApkStatus(
                activity,
                "permission_needed",
                0,
                "Libere 'Instalar apps desconhecidos' para o Selo concluir a atualização."
            );
            activity.runOnUiThread(() -> {
                try {
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(permIntent);
                } catch (Exception ignored) {
                }
            });
            return;
        }

        if (downloadUrl == null || (!downloadUrl.startsWith("https://") && !isLocalHttp(downloadUrl))) {
            dispatchApkStatus(activity, "error", 0, "Endereço de download do APK inválido.");
            return;
        }

        if (!RUNNING.compareAndSet(false, true)) {
            return;
        }

        EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            try {
                dispatchApkStatus(activity, "downloading", 0, "");
                File updatesDir = new File(ctx.getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }
                File apkFile = new File(updatesDir, "Selo.apk");
                if (apkFile.exists()) {
                    apkFile.delete();
                }

                conn = openFollowingRedirects(downloadUrl, 5);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    dispatchApkStatus(activity, "error", 0, "Servidor respondeu com erro (" + code + ").");
                    return;
                }

                long totalBytes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();
                long downloaded = 0L;
                long lastDispatchMs = 0L;
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] buf = new byte[16384];

                try (
                    InputStream is = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream fos = new FileOutputStream(apkFile)
                ) {
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        md.update(buf, 0, n);
                        fos.write(buf, 0, n);
                        downloaded += n;
                        long now = System.currentTimeMillis();
                        if (now - lastDispatchMs >= 160L) {
                            lastDispatchMs = now;
                            int pct = totalBytes > 0
                                ? (int) Math.min(99L, (downloaded * 100L) / totalBytes)
                                : 0;
                            dispatchApkStatus(activity, "downloading", pct, "");
                        }
                    }
                }

                String actualSha = toHex(md.digest());
                String cleanExpected = expectedSha256 != null
                    ? expectedSha256.trim().toLowerCase(Locale.US)
                    : "";
                if (cleanExpected.matches("^[a-f0-9]{64}$") && !cleanExpected.equals(actualSha)) {
                    apkFile.delete();
                    dispatchApkStatus(
                        activity,
                        "error",
                        0,
                        "Assinatura SHA-256 do APK não confere. Download descartado."
                    );
                    return;
                }

                if (!apkFile.isFile() || apkFile.length() < 100_000L) {
                    apkFile.delete();
                    dispatchApkStatus(activity, "error", 0, "Arquivo Selo.apk baixado está incompleto.");
                    return;
                }

                dispatchApkStatus(activity, "installing", 100, "");
                Uri apkUri = FileProvider.getUriForFile(
                    ctx,
                    ctx.getPackageName() + ".fileprovider",
                    apkFile
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK
                );
                activity.runOnUiThread(() -> {
                    try {
                        activity.startActivity(installIntent);
                        dispatchApkStatus(activity, "installer_opened", 100, "");
                    } catch (Exception ex) {
                        dispatchApkStatus(
                            activity,
                            "error",
                            0,
                            "Não foi possível abrir o instalador do Android."
                        );
                    }
                });
            } catch (Exception e) {
                dispatchApkStatus(
                    activity,
                    "error",
                    0,
                    "Falha ao baixar a atualização do APK. Tente novamente."
                );
            } finally {
                if (conn != null) conn.disconnect();
                RUNNING.set(false);
            }
        });
    }

    private static HttpURLConnection openFollowingRedirects(String rawUrl, int maxRedirects)
        throws Exception {
        String current = rawUrl;
        for (int i = 0; i <= maxRedirects; i++) {
            URL url = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15_000);
            conn.setReadTimeout(30_000);
            conn.setRequestProperty("User-Agent", "Selo-Android-Updater");
            int code = conn.getResponseCode();
            if (
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308
            ) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IllegalStateException("Redirect sem destino.");
                }
                URL nextUrl = new URL(url, location);
                current = nextUrl.toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Muitos redirecionamentos.");
    }

    private static boolean isLocalHttp(String url) {
        return (
            url.startsWith("http://localhost") ||
            url.startsWith("http://127.0.0.1") ||
            url.startsWith("http://10.") ||
            url.startsWith("http://192.168.")
        );
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private static void dispatchApkStatus(
        MainActivity activity,
        String status,
        int percent,
        String error
    ) {
        try {
            JSONObject detail = new JSONObject();
            detail.put("status", status);
            detail.put("percent", percent);
            detail.put("error", error);
            activity.dispatchCustomEvent("selo:apk-update-status", detail.toString());
        } catch (Exception ignored) {
        }
    }
}
