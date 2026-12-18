package com.selo.messenger;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public final class SeloApkUpdater {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);
    private static final long STALE_APK_AGE_MS = 2L * 60L * 60L * 1000L;

    private static volatile MainActivity pendingActivity = null;
    private static volatile String pendingDownloadUrl = null;
    private static volatile String pendingExpectedSha256 = null;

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
            File legacyCacheDir = new File(ctx.getCacheDir(), "updates");
            if (legacyCacheDir.isDirectory()) {
                File[] legacyFiles = legacyCacheDir.listFiles();
                if (legacyFiles != null) {
                    for (File f : legacyFiles) {
                        f.delete();
                    }
                }
            }

            File updatesDir = new File(ctx.getFilesDir(), "updates");
            if (!updatesDir.isDirectory()) return;
            File[] files = updatesDir.listFiles();
            if (files == null) return;
            long cutoff = System.currentTimeMillis() - STALE_APK_AGE_MS;
            for (File f : files) {
                if (f.lastModified() < cutoff) {
                    f.delete();
                }
            }
        } catch (Exception ignored) {
        }
    }

    public static void resumePendingInstallIfPermitted(MainActivity activity) {
        if (activity == null) return;
        String url = pendingDownloadUrl;
        String sha = pendingExpectedSha256;
        if (url != null && canInstallPackages(activity.getApplicationContext())) {
            pendingActivity = null;
            pendingDownloadUrl = null;
            pendingExpectedSha256 = null;
            downloadAndInstall(activity, url, sha);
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
            pendingActivity = activity;
            pendingDownloadUrl = downloadUrl;
            pendingExpectedSha256 = expectedSha256;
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
                File updatesDir = new File(ctx.getFilesDir(), "updates");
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
                    fos.getFD().sync();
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

                if (!apkFile.isFile() || apkFile.length() < 100_000L || !hasZipMagicHeader(apkFile)) {
                    apkFile.delete();
                    dispatchApkStatus(
                        activity,
                        "error",
                        0,
                        "Arquivo Selo.apk baixado está corrompido ou incompleto."
                    );
                    return;
                }

                String validationError = validateInstallableApk(ctx, apkFile);
                if (validationError != null) {
                    apkFile.delete();
                    dispatchApkStatus(activity, "error", 0, validationError);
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
                    Intent.FLAG_GRANT_READ_URI_PERMISSION |
                    Intent.FLAG_ACTIVITY_NEW_TASK |
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
                );
                installIntent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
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

    private static boolean hasZipMagicHeader(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] header = new byte[4];
            if (fis.read(header) != 4) return false;
            return (
                header[0] == 0x50 &&
                header[1] == 0x4B &&
                header[2] == 0x03 &&
                header[3] == 0x04
            );
        } catch (Exception ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private static String validateInstallableApk(Context ctx, File apkFile) {
        try {
            PackageManager pm = ctx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;

            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archiveInfo == null) {
                return "O arquivo Selo.apk baixado não pôde ser lido pelo sistema Android.";
            }
            if (!ctx.getPackageName().equals(archiveInfo.packageName)) {
                return "O pacote baixado não pertence ao Selo (" + archiveInfo.packageName + ").";
            }

            long archiveCode = PackageInfoCompat.getLongVersionCode(archiveInfo);
            long installedCode = getVersionCode(ctx);
            if (archiveCode < installedCode) {
                return "O APK baixado é mais antigo (v" + archiveCode + ") que o instalado.";
            }

            PackageInfo installedInfo = pm.getPackageInfo(ctx.getPackageName(), flags);
            if (!hasMatchingSigningCertificate(installedInfo, archiveInfo)) {
                return "A assinatura deste APK difere da versão instalada. Exporte seu cofre (.selo), desinstale o Selo antigo e instale o novo APK.";
            }
            return null;
        } catch (Exception ignored) {
            return "Não foi possível validar a assinatura do APK baixado.";
        }
    }

    @SuppressWarnings("deprecation")
    private static boolean hasMatchingSigningCertificate(PackageInfo installed, PackageInfo archive) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                if (installed.signingInfo == null || archive.signingInfo == null) return false;
                Signature[] instSigs = installed.signingInfo.getApkContentsSigners();
                Signature[] archSigs = archive.signingInfo.getApkContentsSigners();
                if (instSigs == null || archSigs == null || instSigs.length == 0 || archSigs.length == 0) {
                    return false;
                }
                for (Signature a : archSigs) {
                    for (Signature b : instSigs) {
                        if (Arrays.equals(a.toByteArray(), b.toByteArray())) return true;
                    }
                }
                return false;
            } else {
                if (installed.signatures == null || archive.signatures == null ||
                    installed.signatures.length == 0 || archive.signatures.length == 0) {
                    return false;
                }
                for (Signature a : archive.signatures) {
                    for (Signature b : installed.signatures) {
                        if (Arrays.equals(a.toByteArray(), b.toByteArray())) return true;
                    }
                }
                return false;
            }
        } catch (Exception ignored) {
            return false;
        }
    }

    private static HttpURLConnection openFollowingRedirects(String rawUrl, int maxRedirects)
        throws Exception {
        String current = rawUrl;
        for (int i = 0; i <= maxRedirects; i++) {
            URL url = new URL(current);
            if (!"https".equalsIgnoreCase(url.getProtocol()) && !isLocalHttp(current)) {
                throw new SecurityException("Esquema de URL inseguro bloqueado.");
            }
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
                String nextStr = nextUrl.toString();
                boolean downgrade = "https".equalsIgnoreCase(url.getProtocol()) && !"https".equalsIgnoreCase(nextUrl.getProtocol());
                if (downgrade || (!"https".equalsIgnoreCase(nextUrl.getProtocol()) && !isLocalHttp(nextStr))) {
                    throw new SecurityException("Redirecionamento inseguro bloqueado.");
                }
                current = nextStr;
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
