package com.selo.messenger;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public final class SeloSecureStorage {
    private static final String KEY_ALIAS = "selo_local_vault_key_v1";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String PREFIX = "SELO-AKS1:";
    private static final int GCM_TAG_BITS = 128;

    private SeloSecureStorage() {}

    public static boolean isAvailable() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return false;
        }
        try {
            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            return getOrCreateKey(ks) != null;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static synchronized SecretKey getOrCreateKey(KeyStore ks) {
        try {
            if (ks.containsAlias(KEY_ALIAS)) {
                KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
                if (entry instanceof KeyStore.SecretKeyEntry) {
                    return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
                }
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                return null;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                try {
                    KeyGenerator kgStrongBox = KeyGenerator.getInstance(
                        KeyProperties.KEY_ALGORITHM_AES,
                        ANDROID_KEYSTORE
                    );
                    KeyGenParameterSpec.Builder sbBuilder = new KeyGenParameterSpec.Builder(
                        KEY_ALIAS,
                        KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
                    )
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .setRandomizedEncryptionRequired(true)
                        .setIsStrongBoxBacked(true);

                    kgStrongBox.init(sbBuilder.build());
                    return kgStrongBox.generateKey();
                } catch (Throwable ignoredStrongBox) {
                    // StrongBox não suportado neste aparelho; prossegue para o AndroidKeyStore TEE padrão abaixo
                }
            }

            KeyGenerator kg = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                ANDROID_KEYSTORE
            );
            KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true);

            kg.init(builder.build());
            return kg.generateKey();
        } catch (Throwable ignored) {
            return null;
        }
    }

    public static String encrypt(String plaintext) {
        if (plaintext == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return "";
        }
        try {
            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            SecretKey key = getOrCreateKey(ks);
            if (key == null) return "";

            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            String ivB64 = Base64.encodeToString(iv, Base64.NO_WRAP);
            String ctB64 = Base64.encodeToString(ct, Base64.NO_WRAP);
            return PREFIX + ivB64 + ":" + ctB64;
        } catch (Throwable ignored) {
            return "";
        }
    }

    public static String decrypt(String envelope) {
        if (envelope == null || !envelope.startsWith(PREFIX) || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return "";
        }
        try {
            String body = envelope.substring(PREFIX.length());
            int sep = body.indexOf(':');
            if (sep <= 0 || sep >= body.length() - 1) return "";
            byte[] iv = Base64.decode(body.substring(0, sep), Base64.NO_WRAP);
            byte[] ct = Base64.decode(body.substring(sep + 1), Base64.NO_WRAP);

            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            if (!ks.containsAlias(KEY_ALIAS)) return "";
            KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
            if (!(entry instanceof KeyStore.SecretKeyEntry)) return "";
            SecretKey key = ((KeyStore.SecretKeyEntry) entry).getSecretKey();

            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] pt = cipher.doFinal(ct);
            return new String(pt, StandardCharsets.UTF_8);
        } catch (Throwable ignored) {
            return "";
        }
    }

    public static void wipeKey() {
        try {
            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) {
                ks.deleteEntry(KEY_ALIAS);
            }
        } catch (Throwable ignored) {
        }
    }
}
