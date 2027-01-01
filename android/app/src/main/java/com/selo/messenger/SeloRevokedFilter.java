package com.selo.messenger;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPrivateKeySpec;
import java.security.spec.ECPublicKeySpec;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.bouncycastle.pqc.crypto.mlkem.MLKEMExtractor;
import org.bouncycastle.pqc.crypto.mlkem.MLKEMParameters;
import org.bouncycastle.pqc.crypto.mlkem.MLKEMPrivateKeyParameters;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Device-local revoked-sender filter for Android background notifications.
 * Keeps all revoked peer IDs and local receiving private keys encrypted inside
 * Android Keystore (via SeloSecureStorage) and never sends them to the server.
 * Always fails safe: if any pending item cannot be verified locally, normal
 * blind notifications are preserved untouched.
 */
public final class SeloRevokedFilter {
    private static final String KEY_REVOKED_IDS_ENC = "revoked_filter_ids_enc";
    private static final String KEY_MUTED_GROUP_TAGS_ENC = "muted_group_tags_enc";
    private static final String KEY_MUTED_DIRECT_IDS_ENC = "muted_direct_ids_enc";
    private static final String KEY_IDENTITIES_ENC = "revoked_filter_identities_enc";

    private static final int PQ_SECRET_KEY_BYTES = 2400;
    private static final int PQ_CIPHERTEXT_BYTES = 1088;

    private static final byte[] SS1_SALT = "selo-ss-salt-v1".getBytes(StandardCharsets.UTF_8);
    private static final byte[] SS2_SALT = "selo-ss-salt-v2".getBytes(StandardCharsets.UTF_8);

    private SeloRevokedFilter() {}

    public static final class FilterResult {
        public final boolean complete;
        public final int allowedCount;
        public final long allowedLatestTs;

        private FilterResult(boolean complete, int allowedCount, long allowedLatestTs) {
            this.complete = complete;
            this.allowedCount = allowedCount;
            this.allowedLatestTs = allowedLatestTs;
        }

        public static FilterResult incomplete() {
            return new FilterResult(false, 0, 0L);
        }

        public static FilterResult complete(int allowedCount, long allowedLatestTs) {
            return new FilterResult(true, Math.max(0, allowedCount), Math.max(0L, allowedLatestTs));
        }
    }

    private static final class LocalIdentityKey {
        final Set<String> routingIds;
        final String dB64;
        final String pqSecretKeyB64;

        LocalIdentityKey(Set<String> routingIds, String dB64, String pqSecretKeyB64) {
            this.routingIds = routingIds;
            this.dB64 = dB64;
            this.pqSecretKeyB64 = pqSecretKeyB64;
        }
    }

    private static final class UnsealedMeta {
        final String senderPeerId;
        final String groupTag;

        UnsealedMeta(String senderPeerId, String groupTag) {
            this.senderPeerId = senderPeerId;
            this.groupTag = groupTag != null ? groupTag : "";
        }
    }

    public static void syncConfig(Context ctx, String revokedIdsJson, String identitiesJson) {
        if (ctx == null) return;
        // Preserve any previously synced muted group tags when invoked by the legacy 3-arg bridge.
        String existingMutedJson = "[]";
        try {
            Set<String> existingMuted = loadMutedGroupTags(ctx);
            if (!existingMuted.isEmpty()) {
                JSONArray arr = new JSONArray();
                for (String tag : existingMuted) {
                    arr.put(tag);
                }
                existingMutedJson = arr.toString();
            }
        } catch (Throwable ignored) {
        }
        syncConfig(ctx, revokedIdsJson, existingMutedJson, identitiesJson);
    }

    public static void syncConfig(
        Context ctx,
        String revokedIdsJson,
        String mutedGroupTagsJson,
        String identitiesJson
    ) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String cleanRevoked = (revokedIdsJson == null || revokedIdsJson.trim().isEmpty())
                ? "[]"
                : revokedIdsJson.trim();
            String cleanMuted = (mutedGroupTagsJson == null || mutedGroupTagsJson.trim().isEmpty())
                ? "[]"
                : mutedGroupTagsJson.trim();
            String cleanIdentities = (identitiesJson == null || identitiesJson.trim().isEmpty())
                ? "[]"
                : identitiesJson.trim();

            JSONArray revokedArr = new JSONArray(cleanRevoked);
            JSONArray mutedArr = new JSONArray(cleanMuted);
            boolean hasMutedDirect = !loadMutedDirectPeerIds(ctx).isEmpty();
            if (revokedArr.length() == 0 && mutedArr.length() == 0 && !hasMutedDirect) {
                // No revoked contacts or muted chats/groups: keep zero private keys cached locally.
                clear(ctx);
                return;
            }

            if (!SeloSecureStorage.isAvailable()) {
                clear(ctx);
                return;
            }

            String encRevoked = SeloSecureStorage.encrypt(cleanRevoked);
            String encMuted = SeloSecureStorage.encrypt(cleanMuted);
            String encIdentities = SeloSecureStorage.encrypt(cleanIdentities);
            if (encRevoked.isEmpty() || encMuted.isEmpty() || encIdentities.isEmpty()) {
                clear(ctx);
                return;
            }

            prefs.edit()
                .putString(KEY_REVOKED_IDS_ENC, encRevoked)
                .putString(KEY_MUTED_GROUP_TAGS_ENC, encMuted)
                .putString(KEY_IDENTITIES_ENC, encIdentities)
                .apply();
        } catch (Throwable ignored) {
            // Never crash or break normal notifications
        }
    }

    public static void syncMutedDirectPeerIds(Context ctx, String mutedDirectIdsJson) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String clean = (mutedDirectIdsJson == null || mutedDirectIdsJson.trim().isEmpty())
                ? "[]"
                : mutedDirectIdsJson.trim();
            JSONArray arr = new JSONArray(clean);
            if (arr.length() == 0) {
                prefs.edit().remove(KEY_MUTED_DIRECT_IDS_ENC).apply();
                return;
            }
            if (!SeloSecureStorage.isAvailable()) {
                prefs.edit().remove(KEY_MUTED_DIRECT_IDS_ENC).apply();
                return;
            }
            String enc = SeloSecureStorage.encrypt(clean);
            if (enc.isEmpty()) {
                prefs.edit().remove(KEY_MUTED_DIRECT_IDS_ENC).apply();
                return;
            }
            prefs.edit().putString(KEY_MUTED_DIRECT_IDS_ENC, enc).apply();
        } catch (Throwable ignored) {
        }
    }

    public static void clear(Context ctx) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            prefs.edit()
                .remove(KEY_REVOKED_IDS_ENC)
                .remove(KEY_MUTED_GROUP_TAGS_ENC)
                .remove(KEY_MUTED_DIRECT_IDS_ENC)
                .remove(KEY_IDENTITIES_ENC)
                .apply();
        } catch (Throwable ignored) {
        }
    }

    public static Set<String> loadRevokedPeerIds(Context ctx) {
        return loadEncryptedStringSet(ctx, KEY_REVOKED_IDS_ENC);
    }

    public static Set<String> loadMutedGroupTags(Context ctx) {
        return loadEncryptedStringSet(ctx, KEY_MUTED_GROUP_TAGS_ENC);
    }

    public static Set<String> loadMutedDirectPeerIds(Context ctx) {
        return loadEncryptedStringSet(ctx, KEY_MUTED_DIRECT_IDS_ENC);
    }

    private static Set<String> loadEncryptedStringSet(Context ctx, String prefKey) {
        Set<String> out = new HashSet<>();
        if (ctx == null) return out;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String enc = prefs.getString(prefKey, "");
            if (enc == null || enc.isEmpty()) return out;
            String raw = SeloSecureStorage.decrypt(enc);
            if (raw.isEmpty()) return out;
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                String val = arr.optString(i, "").trim();
                if (!val.isEmpty()) {
                    out.add(val);
                }
            }
        } catch (Throwable ignored) {
            return new HashSet<>();
        }
        return out;
    }

    public static boolean isPeerRevoked(Context ctx, String peerId) {
        if (ctx == null || peerId == null) return false;
        String clean = peerId.trim();
        if (clean.isEmpty()) return false;
        return loadRevokedPeerIds(ctx).contains(clean);
    }

    public static boolean isSealedEnvelopeFromRevokedPeer(
        Context ctx,
        String routingId,
        String sealedEnvelope
    ) {
        if (ctx == null || routingId == null || sealedEnvelope == null) return false;
        String cleanRouting = routingId.trim();
        if (cleanRouting.isEmpty() || sealedEnvelope.isEmpty()) return false;
        try {
            Set<String> revokedSet = loadRevokedPeerIds(ctx);
            if (revokedSet.isEmpty()) return false;
            List<LocalIdentityKey> identities = loadLocalIdentities(ctx);
            if (identities.isEmpty()) return false;
            UnsealedMeta meta = extractVerifiedSealedMeta(
                identities,
                cleanRouting,
                sealedEnvelope
            );
            return meta != null && !meta.senderPeerId.isEmpty() && revokedSet.contains(meta.senderPeerId);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static List<LocalIdentityKey> loadLocalIdentities(Context ctx) {
        List<LocalIdentityKey> list = new ArrayList<>();
        if (ctx == null) return list;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(
                SeloNotificationHelper.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String enc = prefs.getString(KEY_IDENTITIES_ENC, "");
            if (enc == null || enc.isEmpty()) return list;
            String raw = SeloSecureStorage.decrypt(enc);
            if (raw.isEmpty()) return list;
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String dB64 = obj.optString("d", "").trim();
                if (dB64.isEmpty()) continue;
                JSONArray routingArr = obj.optJSONArray("routingIds");
                Set<String> routingIds = new HashSet<>();
                if (routingArr != null) {
                    for (int r = 0; r < routingArr.length(); r++) {
                        String rid = routingArr.optString(r, "").trim();
                        if (!rid.isEmpty()) routingIds.add(rid);
                    }
                }
                if (routingIds.isEmpty()) continue;
                String pqSk = obj.optString("pqSk", "").trim();
                list.add(new LocalIdentityKey(routingIds, dB64, pqSk));
            }
        } catch (Throwable ignored) {
            return new ArrayList<>();
        }
        return list;
    }

    public static FilterResult inspectPending(
        Context ctx,
        int totalCount,
        JSONArray pendingInspect
    ) {
        if (ctx == null || totalCount <= 0) {
            return FilterResult.incomplete();
        }
        Set<String> revokedSet = loadRevokedPeerIds(ctx);
        Set<String> mutedGroupTags = loadMutedGroupTags(ctx);
        Set<String> mutedDirectSet = loadMutedDirectPeerIds(ctx);
        if (revokedSet.isEmpty() && mutedGroupTags.isEmpty() && mutedDirectSet.isEmpty()) {
            // Fast path: nothing revoked or muted, let normal notification flow run untouched.
            return FilterResult.incomplete();
        }
        if (pendingInspect == null || pendingInspect.length() < totalCount) {
            // Server did not provide full inspectable list (older server or truncated): fail safe.
            return FilterResult.incomplete();
        }

        List<LocalIdentityKey> identities = null;
        int allowedCount = 0;
        long allowedLatestTs = 0L;

        for (int i = 0; i < pendingInspect.length(); i++) {
            JSONObject item = pendingInspect.optJSONObject(i);
            if (item == null) {
                return FilterResult.incomplete();
            }
            String kind = item.optString("kind", "");
            long ts = item.optLong("ts", 0L);

            if ("handshake".equals(kind) || "direct".equals(kind)) {
                String fromPeerId = item.optString("fromPeerId", "").trim();
                if (fromPeerId.isEmpty()) {
                    return FilterResult.incomplete();
                }
                if (!revokedSet.contains(fromPeerId) && !mutedDirectSet.contains(fromPeerId)) {
                    allowedCount++;
                    if (ts > allowedLatestTs) allowedLatestTs = ts;
                }
            } else if ("sealed".equals(kind)) {
                String toTargetId = item.optString("toTargetId", "").trim();
                String sealedEnvelope = item.optString("sealedEnvelope", "");
                if (toTargetId.isEmpty() || sealedEnvelope.isEmpty()) {
                    return FilterResult.incomplete();
                }
                if (identities == null) {
                    identities = loadLocalIdentities(ctx);
                    if (identities.isEmpty()) {
                        return FilterResult.incomplete();
                    }
                }
                UnsealedMeta meta = extractVerifiedSealedMeta(
                    identities,
                    toTargetId,
                    sealedEnvelope
                );
                if (meta == null || meta.senderPeerId == null || meta.senderPeerId.isEmpty()) {
                    // Could not decrypt or verify locally: fail safe and keep notification visible.
                    return FilterResult.incomplete();
                }
                boolean isRevokedSender = revokedSet.contains(meta.senderPeerId);
                boolean isMutedGroup = !meta.groupTag.isEmpty() && mutedGroupTags.contains(meta.groupTag);
                boolean isMutedDirect = meta.groupTag.isEmpty() && mutedDirectSet.contains(meta.senderPeerId);
                if (!isRevokedSender && !isMutedGroup && !isMutedDirect) {
                    allowedCount++;
                    if (ts > allowedLatestTs) allowedLatestTs = ts;
                }
            } else {
                // Unknown or oversized payload: fail safe and notify normally.
                return FilterResult.incomplete();
            }
        }

        return FilterResult.complete(allowedCount, allowedLatestTs);
    }

    private static UnsealedMeta extractVerifiedSealedMeta(
        List<LocalIdentityKey> identities,
        String routingId,
        String sealedEnvelope
    ) {
        // Try identities registered for this exact routingId first, then fall back to remaining keys.
        List<LocalIdentityKey> ordered = new ArrayList<>(identities.size());
        for (LocalIdentityKey k : identities) {
            if (k.routingIds.contains(routingId)) ordered.add(k);
        }
        for (LocalIdentityKey k : identities) {
            if (!k.routingIds.contains(routingId)) ordered.add(k);
        }

        for (LocalIdentityKey candidate : ordered) {
            UnsealedMeta meta = tryUnsealEnvelopeMeta(candidate, routingId, sealedEnvelope);
            if (meta != null && meta.senderPeerId != null && !meta.senderPeerId.isEmpty()) {
                return meta;
            }
        }
        return null;
    }

    private static UnsealedMeta tryUnsealEnvelopeMeta(
        LocalIdentityKey candidate,
        String routingId,
        String sealedEnvelope
    ) {
        byte[] ecdhShared = null;
        byte[] pqShared = null;
        byte[] ikm = null;
        byte[] aesKeyBytes = null;
        try {
            boolean isV2 = sealedEnvelope.startsWith("SELO-SS2:");
            boolean isV1 = sealedEnvelope.startsWith("SELO-SS1:");
            if (!isV2 && !isV1) return null;

            AlgorithmParameters ecParams = AlgorithmParameters.getInstance("EC");
            ecParams.init(new ECGenParameterSpec("secp256r1"));
            ECParameterSpec ecSpec = ecParams.getParameterSpec(ECParameterSpec.class);
            KeyFactory keyFactory = KeyFactory.getInstance("EC");

            byte[] dBytes = b64UrlDecode(candidate.dB64);
            if (dBytes.length == 0) return null;
            PrivateKey myPrivKey = keyFactory.generatePrivate(
                new ECPrivateKeySpec(new BigInteger(1, dBytes), ecSpec)
            );
            Arrays.fill(dBytes, (byte) 0);

            byte[] plain;
            if (isV2) {
                if (candidate.pqSecretKeyB64 == null || candidate.pqSecretKeyB64.isEmpty()) {
                    return null;
                }
                String[] parts = sealedEnvelope.substring("SELO-SS2:".length()).split("\\.", -1);
                if (parts.length != 4) return null;
                String epkB64 = parts[0];
                String pqCtB64 = parts[1];
                byte[] ephPubRaw = b64UrlDecode(epkB64);
                byte[] pqCtBytes = b64UrlDecode(pqCtB64);
                byte[] iv = b64UrlDecode(parts[2]);
                byte[] ct = b64UrlDecode(parts[3]);
                byte[] pqSkBytes = b64UrlDecode(candidate.pqSecretKeyB64);
                if (
                    ephPubRaw.length != 65 ||
                    ephPubRaw[0] != 0x04 ||
                    pqCtBytes.length != PQ_CIPHERTEXT_BYTES ||
                    pqSkBytes.length != PQ_SECRET_KEY_BYTES ||
                    iv.length != 12 ||
                    ct.length < 16
                ) {
                    Arrays.fill(pqSkBytes, (byte) 0);
                    return null;
                }

                PublicKey ephPub = importRawP256PublicKey(keyFactory, ecSpec, ephPubRaw);
                ecdhShared = deriveEcdhSecret(myPrivKey, ephPub);
                try {
                    MLKEMPrivateKeyParameters pqPriv = new MLKEMPrivateKeyParameters(
                        MLKEMParameters.ml_kem_768,
                        pqSkBytes
                    );
                    MLKEMExtractor extractor = new MLKEMExtractor(pqPriv);
                    pqShared = extractor.extractSecret(pqCtBytes);
                } finally {
                    Arrays.fill(pqSkBytes, (byte) 0);
                }

                ikm = new byte[ecdhShared.length + pqShared.length];
                System.arraycopy(ecdhShared, 0, ikm, 0, ecdhShared.length);
                System.arraycopy(pqShared, 0, ikm, ecdhShared.length, pqShared.length);

                byte[] info = ("selo-ss-v2|" + routingId).getBytes(StandardCharsets.UTF_8);
                byte[] aad = ("selo-ss2|" + routingId + "|" + epkB64 + "|" + pqCtB64)
                    .getBytes(StandardCharsets.UTF_8);
                aesKeyBytes = hkdfSha256(ikm, SS2_SALT, info);
                plain = aesGcmDecrypt(aesKeyBytes, iv, aad, ct);
            } else {
                String[] parts = sealedEnvelope.substring("SELO-SS1:".length()).split("\\.", -1);
                if (parts.length != 3) return null;
                String epkB64 = parts[0];
                byte[] ephPubRaw = b64UrlDecode(epkB64);
                byte[] iv = b64UrlDecode(parts[1]);
                byte[] ct = b64UrlDecode(parts[2]);
                if (ephPubRaw.length != 65 || ephPubRaw[0] != 0x04 || iv.length != 12 || ct.length < 16) {
                    return null;
                }

                PublicKey ephPub = importRawP256PublicKey(keyFactory, ecSpec, ephPubRaw);
                ecdhShared = deriveEcdhSecret(myPrivKey, ephPub);
                byte[] info = ("selo-ss-v1|" + routingId).getBytes(StandardCharsets.UTF_8);
                byte[] aad = ("selo-ss1|" + routingId + "|" + epkB64)
                    .getBytes(StandardCharsets.UTF_8);
                aesKeyBytes = hkdfSha256(ecdhShared, SS1_SALT, info);
                plain = aesGcmDecrypt(aesKeyBytes, iv, aad, ct);
            }

            if (plain == null || plain.length < 4) return null;
            int jsonLen = ((plain[0] & 0xFF) << 24)
                | ((plain[1] & 0xFF) << 16)
                | ((plain[2] & 0xFF) << 8)
                | (plain[3] & 0xFF);
            if (jsonLen <= 0 || 4 + jsonLen > plain.length) return null;

            String jsonText = new String(plain, 4, jsonLen, StandardCharsets.UTF_8);
            JSONObject inner = new JSONObject(jsonText);
            if (inner.optInt("v", 0) != 1) return null;

            String fp = inner.optString("fp", "").trim();
            JSONObject fk = inner.optJSONObject("fk");
            if (fp.isEmpty() || fk == null) return null;

            String derived = derivePeerIdFromJwk(fk);
            if (!fp.equals(derived)) return null;
            String gt = inner.optString("gt", "").trim();
            return new UnsealedMeta(fp, gt);
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (ecdhShared != null) Arrays.fill(ecdhShared, (byte) 0);
            if (pqShared != null) Arrays.fill(pqShared, (byte) 0);
            if (ikm != null) Arrays.fill(ikm, (byte) 0);
            if (aesKeyBytes != null) Arrays.fill(aesKeyBytes, (byte) 0);
        }
    }

    private static PublicKey importRawP256PublicKey(
        KeyFactory kf,
        ECParameterSpec ecSpec,
        byte[] uncompressed
    ) throws Exception {
        byte[] x = Arrays.copyOfRange(uncompressed, 1, 33);
        byte[] y = Arrays.copyOfRange(uncompressed, 33, 65);
        ECPoint point = new ECPoint(new BigInteger(1, x), new BigInteger(1, y));
        return kf.generatePublic(new ECPublicKeySpec(point, ecSpec));
    }

    private static byte[] deriveEcdhSecret(PrivateKey priv, PublicKey pub) throws Exception {
        KeyAgreement ka = KeyAgreement.getInstance("ECDH");
        ka.init(priv);
        ka.doPhase(pub, true);
        return ka.generateSecret();
    }

    private static byte[] hkdfSha256(byte[] ikm, byte[] salt, byte[] info) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(salt, "HmacSHA256"));
        byte[] prk = mac.doFinal(ikm);
        try {
            mac.init(new SecretKeySpec(prk, "HmacSHA256"));
            mac.update(info);
            mac.update((byte) 0x01);
            return mac.doFinal();
        } finally {
            Arrays.fill(prk, (byte) 0);
        }
    }

    private static byte[] aesGcmDecrypt(
        byte[] keyBytes,
        byte[] iv,
        byte[] aad,
        byte[] ct
    ) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(
            Cipher.DECRYPT_MODE,
            new SecretKeySpec(keyBytes, "AES"),
            new GCMParameterSpec(128, iv)
        );
        cipher.updateAAD(aad);
        return cipher.doFinal(ct);
    }

    private static String derivePeerIdFromJwk(JSONObject fk) throws Exception {
        String kty = fk.optString("kty", "");
        String crv = fk.optString("crv", "");
        String x = fk.optString("x", "");
        String y = fk.optString("y", "");
        if (!"EC".equals(kty) || !"P-256".equals(crv) || x.isEmpty() || y.isEmpty()) {
            return "";
        }
        String canonical = kty + ":" + crv + ":" + x + ":" + y;
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] digest = sha.digest(canonical.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(16);
        for (int i = 0; i < 8; i++) {
            hex.append(String.format(Locale.US, "%02x", digest[i] & 0xFF));
        }
        return "selo_" + hex.toString();
    }

    private static byte[] b64UrlDecode(String input) {
        String s = input.replace('-', '+').replace('_', '/');
        int mod = s.length() % 4;
        if (mod == 2) s += "==";
        else if (mod == 3) s += "=";
        else if (mod == 1) throw new IllegalArgumentException("Invalid base64url length");
        return Base64.decode(s, Base64.NO_WRAP);
    }
}
