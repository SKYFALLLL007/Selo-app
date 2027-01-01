import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import type webpushTypes from 'web-push';
import { WebSocketServer, WebSocket } from 'ws';
import zlib from 'zlib';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webpushTypes;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface PublicKeyJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  ext?: boolean;
}

interface ConnectedPeer {
  ws: WebSocket;
  peerId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  discoverable: boolean;
  presenceHidden?: boolean;
  connectedAt: number;
}

function isValidPublicKeyJwk(value: unknown): value is PublicKeyJwk {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.kty === 'EC' &&
    obj.crv === 'P-256' &&
    typeof obj.x === 'string' &&
    /^[A-Za-z0-9_-]{32,128}$/.test(obj.x) &&
    typeof obj.y === 'string' &&
    /^[A-Za-z0-9_-]{32,128}$/.test(obj.y)
  );
}

function sanitizeDisplayName(name: unknown): string {
  if (typeof name !== 'string') return 'Anônimo';
  const cleaned = name.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 40);
  return cleaned || 'Anônimo';
}

function isSeloPeerId(id: unknown): id is string {
  return typeof id === 'string' && /^selo_[a-f0-9]{16}$/.test(id);
}

function isDisposableMailboxId(id: unknown): id is string {
  return typeof id === 'string' && /^mbox_[a-f0-9]{16,64}$/.test(id);
}

function isValidPeerId(id: unknown): id is string {
  return isSeloPeerId(id) || isDisposableMailboxId(id);
}

function derivePeerIdFromPublicKeyJwk(pub: PublicKeyJwk): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${pub.kty}:${pub.crv}:${pub.x}:${pub.y}`)
    .digest('hex')
    .slice(0, 16)
    .toLowerCase();
  return `selo_${digest}`;
}

function constantTimeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '::' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  // IPv4 private / loopback / link-local / CGNAT
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  // IPv6 ULA / link-local
  if (lower.includes(':') && /^(fc|fd|fe8|fe9|fea|feb)/i.test(lower)) {
    return true;
  }
  return false;
}

interface ValidPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

function parseValidPushSubscription(raw: unknown): ValidPushSubscription | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.endpoint !== 'string' || obj.endpoint.length < 16 || obj.endpoint.length > 2048) {
    return null;
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(obj.endpoint);
  } catch {
    return null;
  }
  if (
    parsedUrl.protocol !== 'https:' ||
    Boolean(parsedUrl.username) ||
    Boolean(parsedUrl.password) ||
    !parsedUrl.hostname ||
    isPrivateOrLocalHostname(parsedUrl.hostname)
  ) {
    return null;
  }

  if (!obj.keys || typeof obj.keys !== 'object') return null;
  const keys = obj.keys as Record<string, unknown>;
  if (
    typeof keys.p256dh !== 'string' ||
    !/^[A-Za-z0-9_-]{32,256}={0,2}$/.test(keys.p256dh) ||
    typeof keys.auth !== 'string' ||
    !/^[A-Za-z0-9_-]{12,64}={0,2}$/.test(keys.auth)
  ) {
    return null;
  }

  return {
    endpoint: obj.endpoint,
    keys: {
      p256dh: keys.p256dh,
      auth: keys.auth,
    },
  };
}

function loadOrCreateVapidKeys(): { publicKey: string; privateKey: string; subject: string } {
  const subject =
    typeof process.env.VAPID_SUBJECT === 'string' && process.env.VAPID_SUBJECT.trim()
      ? process.env.VAPID_SUBJECT.trim()
      : 'mailto:noreply@selo.local';

  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv, subject };
  }

  const vapidFile = path.resolve(__dirname, '.selo-vapid.json');
  try {
    if (fs.existsSync(vapidFile)) {
      const parsed = JSON.parse(fs.readFileSync(vapidFile, 'utf8')) as {
        publicKey?: string;
        privateKey?: string;
      };
      if (
        typeof parsed.publicKey === 'string' &&
        parsed.publicKey.length > 30 &&
        typeof parsed.privateKey === 'string' &&
        parsed.privateKey.length > 20
      ) {
        return { publicKey: parsed.publicKey, privateKey: parsed.privateKey, subject };
      }
    }
  } catch {
    // Regenerate below if unreadable
  }

  const generated = webpush.generateVAPIDKeys();
  try {
    fs.writeFileSync(
      vapidFile,
      JSON.stringify({ publicKey: generated.publicKey, privateKey: generated.privateKey }, null, 2),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // Fallback to in-memory keys if filesystem is read-only
  }

  return { publicKey: generated.publicKey, privateKey: generated.privateKey, subject };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const server = http.createServer(app);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  const PORT = Number(process.env.PORT) || 3000;

  let vapidConfig = loadOrCreateVapidKeys();
  webpush.setVapidDetails(vapidConfig.subject, vapidConfig.publicKey, vapidConfig.privateKey);

  app.disable('x-powered-by');

  const serverAuthKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const rawServerAuthPub = serverAuthKeys.publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
  const serverAuthPublicKeyJwk: PublicKeyJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: String(rawServerAuthPub.x || ''),
    y: String(rawServerAuthPub.y || ''),
    ext: true,
  };
  const hasExplicitPollSecret = Boolean(process.env.SELO_POLL_TOKEN_SECRET?.trim());
  const hasExplicitVapidKeys = Boolean(
    process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim()
  );
  let pollTokenSecret = hasExplicitPollSecret
    ? crypto
        .createHash('sha256')
        .update(process.env.SELO_POLL_TOKEN_SECRET!.trim())
        .digest()
    : crypto
        .createHmac('sha256', vapidConfig.privateKey)
        .update('selo-poll-token-v1')
        .digest();
  const sentinelTokenSecret = crypto.randomBytes(32);

  interface FcmServiceAccountConfig {
    projectId: string;
    clientEmail: string;
    privateKeyPem: string;
  }

  type FcmConfigStatus = 'ok' | 'missing' | 'parse_error' | 'invalid_fields' | 'invalid_key';

  function loadFcmServiceAccount(): { config: FcmServiceAccountConfig | null; status: FcmConfigStatus } {
    const rawJsonEnv = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim() || '';
    const rawB64Env = process.env.FCM_SERVICE_ACCOUNT_BASE64?.trim() || '';
    let jsonStr = rawJsonEnv;
    if (!jsonStr && rawB64Env) {
      try {
        jsonStr = Buffer.from(rawB64Env.replace(/\s+/g, ''), 'base64').toString('utf8');
      } catch {
        return { config: null, status: 'parse_error' };
      }
    }
    if (!jsonStr) return { config: null, status: 'missing' };

    // Strip BOM, zero-width chars, and optional outer matching quotes added by env serializers.
    jsonStr = jsonStr.replace(/^\uFEFF/, '').trim();
    if (
      (jsonStr.startsWith('"') && jsonStr.endsWith('"')) ||
      (jsonStr.startsWith("'") && jsonStr.endsWith("'"))
    ) {
      jsonStr = jsonStr.slice(1, -1).trim();
    }

    const candidates = [
      jsonStr,
      jsonStr.replace(/\\"/g, '"').replace(/\\\\n/g, '\\n'),
      jsonStr.replace(/\r\n/g, '\\n').replace(/\n/g, '\\n').replace(/\r/g, '\\n'),
      jsonStr.replace(/\u00a0/g, ' ').replace(/\r\n/g, '\\n').replace(/\n/g, '\\n').replace(/\r/g, '\\n'),
    ];

    let parsed: { project_id?: unknown; client_email?: unknown; private_key?: unknown } | null = null;
    for (const candidate of candidates) {
      try {
        const obj = JSON.parse(candidate);
        if (obj && typeof obj === 'object') {
          parsed = obj as { project_id?: unknown; client_email?: unknown; private_key?: unknown };
          break;
        }
      } catch {
        // Try next normalized candidate
      }
    }

    // Fallback safe extraction if Cloud Run collapsed/corrupted JSON escaping around private_key
    if (!parsed) {
      const normalized = jsonStr.replace(/\u00a0/g, ' ').replace(/\\"/g, '"');
      const projectMatch = normalized.match(/"project_id"\s*:\s*"([^"]+)"/);
      const emailMatch = normalized.match(/"client_email"\s*:\s*"([^"]+)"/);
      const keyMatch = normalized.match(/"private_key"\s*:\s*"([\s\S]*?)"\s*,?\s*"(?:client_email|client_id|auth_uri|token_uri|project_id)"/);
      const keyMatchEnd = normalized.match(/(-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----)/);
      const rawKey = keyMatch?.[1] || keyMatchEnd?.[1] || '';
      if (projectMatch && emailMatch && rawKey) {
        parsed = {
          project_id: projectMatch[1],
          client_email: emailMatch[1],
          private_key: rawKey,
        };
      }
    }

    if (!parsed) return { config: null, status: 'parse_error' };

    const envProjectId = process.env.FCM_PROJECT_ID?.trim() || '';
    const projectId = (typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '') || envProjectId;
    const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    let privateKeyPem =
      typeof parsed.private_key === 'string'
        ? parsed.private_key
            .replace(/\\\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '')
            .replace(/\r/g, '')
            .trim() + '\n'
        : '';

    const pemMatch = privateKeyPem.match(
      /-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/
    );
    if (pemMatch) {
      const b64Body = pemMatch[1].replace(/\s+/g, '');
      const wrapped = b64Body.match(/.{1,64}/g)?.join('\n') || '';
      if (wrapped) {
        privateKeyPem = `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----\n`;
      }
    }

    if (
      !/^[a-z0-9-]{4,64}$/.test(projectId) ||
      !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(clientEmail) ||
      !privateKeyPem.includes('BEGIN PRIVATE KEY') ||
      !privateKeyPem.includes('END PRIVATE KEY')
    ) {
      return { config: null, status: 'invalid_fields' };
    }

    try {
      crypto.createPrivateKey(privateKeyPem);
    } catch {
      return { config: null, status: 'invalid_key' };
    }

    return { config: { projectId, clientEmail, privateKeyPem }, status: 'ok' };
  }

  const fcmLoadResult = loadFcmServiceAccount();
  const fcmConfig = fcmLoadResult.config;
  const fcmStatus = fcmLoadResult.status;
  let cachedFcmAccessToken: { token: string; expiresAt: number } | null = null;
  let fcmTokenPromise: Promise<string | null> | null = null;

  async function getFcmAccessToken(): Promise<string | null> {
    if (!fcmConfig) return null;
    const now = Date.now();
    if (cachedFcmAccessToken && cachedFcmAccessToken.expiresAt > now + 60_000) {
      return cachedFcmAccessToken.token;
    }
    if (fcmTokenPromise) return fcmTokenPromise;

    fcmTokenPromise = (async () => {
      try {
        const iat = Math.floor(Date.now() / 1000);
        const exp = iat + 3600;
        const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' }), 'utf8').toString('base64url');
        const payload = Buffer.from(
          JSON.stringify({
            iss: fcmConfig.clientEmail,
            scope: 'https://www.googleapis.com/auth/firebase.messaging',
            aud: 'https://oauth2.googleapis.com/token',
            iat,
            exp,
          }),
          'utf8'
        ).toString('base64url');
        const unsigned = `${header}.${payload}`;
        const signer = crypto.createSign('RSA-SHA256');
        signer.update(unsigned);
        signer.end();
        const sig = signer.sign(fcmConfig.privateKeyPem, 'base64url');
        const assertion = `${unsigned}.${sig}`;

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
          }).toString(),
          signal: AbortSignal.timeout(10_000),
        });
        if (!tokenRes.ok) return null;
        const data = (await tokenRes.json().catch(() => ({}))) as {
          access_token?: unknown;
          expires_in?: unknown;
        };
        if (typeof data.access_token !== 'string' || !data.access_token) return null;
        const expiresInSec = typeof data.expires_in === 'number' && data.expires_in > 120 ? data.expires_in : 3600;
        cachedFcmAccessToken = {
          token: data.access_token,
          expiresAt: Date.now() + expiresInSec * 1000,
        };
        return cachedFcmAccessToken.token;
      } catch {
        return null;
      } finally {
        fcmTokenPromise = null;
      }
    })();

    return fcmTokenPromise;
  }

  type FirestoreStatus = 'ok' | 'pending_setup' | 'permission_denied' | 'disabled' | 'error';
  const FIRESTORE_COLLECTION = 'selo_relay_v1';
  const FIRESTORE_VAULTS_COLLECTION = 'selo_zk_vaults_v1';
  const FIRESTORE_CHUNK_CHARS = 700_000;
  const MAX_ZK_VAULT_FIRESTORE_CHUNKS = 12;
  const PUSH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days (matches QUEUE_TTL_MS)
  const stateEncryptionKey = process.env.SELO_STATE_ENCRYPTION_KEY?.trim()
    ? crypto.createHash('sha256').update(process.env.SELO_STATE_ENCRYPTION_KEY.trim()).digest()
    : fcmConfig
    ? crypto.createHmac('sha256', fcmConfig.privateKeyPem).update('selo-firestore-state-v1').digest()
    : null;
  let firestoreStatus: FirestoreStatus = fcmConfig && stateEncryptionKey ? 'pending_setup' : 'disabled';
  let cachedFirestoreAccessToken: { token: string; expiresAt: number } | null = null;
  let firestoreTokenPromise: Promise<string | null> | null = null;
  let lastWrittenFirestoreChunkCount = 0;
  let firestoreMetaWritten = false;

  async function getFirestoreAccessToken(): Promise<string | null> {
    if (!fcmConfig) return null;
    const now = Date.now();
    if (cachedFirestoreAccessToken && cachedFirestoreAccessToken.expiresAt > now + 60_000) {
      return cachedFirestoreAccessToken.token;
    }
    if (firestoreTokenPromise) return firestoreTokenPromise;

    firestoreTokenPromise = (async () => {
      try {
        const iat = Math.floor(Date.now() / 1000);
        const exp = iat + 3600;
        const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' }), 'utf8').toString('base64url');
        const payload = Buffer.from(
          JSON.stringify({
            iss: fcmConfig.clientEmail,
            scope: 'https://www.googleapis.com/auth/datastore',
            aud: 'https://oauth2.googleapis.com/token',
            iat,
            exp,
          }),
          'utf8'
        ).toString('base64url');
        const unsigned = `${header}.${payload}`;
        const signer = crypto.createSign('RSA-SHA256');
        signer.update(unsigned);
        signer.end();
        const sig = signer.sign(fcmConfig.privateKeyPem, 'base64url');
        const assertion = `${unsigned}.${sig}`;

        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion,
          }).toString(),
          signal: AbortSignal.timeout(8_000),
        });
        if (!tokenRes.ok) return null;
        const data = (await tokenRes.json().catch(() => ({}))) as {
          access_token?: unknown;
          expires_in?: unknown;
        };
        if (typeof data.access_token !== 'string' || !data.access_token) return null;
        const expiresInSec = typeof data.expires_in === 'number' && data.expires_in > 120 ? data.expires_in : 3600;
        cachedFirestoreAccessToken = {
          token: data.access_token,
          expiresAt: Date.now() + expiresInSec * 1000,
        };
        return cachedFirestoreAccessToken.token;
      } catch {
        return null;
      } finally {
        firestoreTokenPromise = null;
      }
    })();

    return firestoreTokenPromise;
  }

  function encryptStateForFirestore(plaintext: string): string | null {
    if (!stateEncryptionKey) return null;
    const compressed = zlib.gzipSync(Buffer.from(plaintext, 'utf8'));
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', stateEncryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]).toString('base64');
  }

  function decryptStateFromFirestore(encoded: string): string | null {
    if (!stateEncryptionKey) return null;
    try {
      const buf = Buffer.from(encoded, 'base64');
      if (buf.length < 29) return null;
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const ciphertext = buf.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', stateEncryptionKey, iv);
      decipher.setAuthTag(tag);
      const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return zlib.gunzipSync(compressed).toString('utf8');
    } catch {
      return null;
    }
  }

  function getFirestoreDocUrl(docId: string): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(fcmConfig!.projectId)}/databases/(default)/documents/${FIRESTORE_COLLECTION}/${encodeURIComponent(docId)}`;
  }

  function getFirestoreVaultDocUrl(docId: string): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(fcmConfig!.projectId)}/databases/(default)/documents/${FIRESTORE_VAULTS_COLLECTION}/${encodeURIComponent(docId)}`;
  }

  function classifyFirestoreError(status: number, bodyText: string): FirestoreStatus {
    const lower = bodyText.toLowerCase();
    if (status === 404 && lower.includes('database') && lower.includes('does not exist')) {
      return 'pending_setup';
    }
    if (status === 403) {
      if (lower.includes('not been used') || lower.includes('disabled')) {
        return 'pending_setup';
      }
      return 'permission_denied';
    }
    return 'error';
  }

  interface ZkVaultEntry {
    authHash: string;
    blob: string;
    size: number;
    updatedAt: number;
    chunkCount?: number;
  }

  async function loadZkVaultFromFirestore(
    vaultId: string
  ): Promise<{ entry: ZkVaultEntry; chunkCount: number } | null> {
    if (!fcmConfig || !stateEncryptionKey || firestoreStatus === 'disabled') return null;
    const accessToken = await getFirestoreAccessToken();
    if (!accessToken) return null;

    try {
      const rootRes = await fetch(getFirestoreVaultDocUrl(vaultId), {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (!rootRes.ok) {
        if (rootRes.status !== 404) {
          const errText = await rootRes.text().catch(() => '');
          firestoreStatus = classifyFirestoreError(rootRes.status, errText);
        }
        return null;
      }

      firestoreStatus = 'ok';
      const rootJson = (await rootRes.json().catch(() => null)) as {
        fields?: {
          chunkCount?: { integerValue?: string };
          enc?: { stringValue?: string };
        };
      } | null;
      const rootEnc = rootJson?.fields?.enc?.stringValue || '';
      const rawChunks = Number(rootJson?.fields?.chunkCount?.integerValue || '1');
      const chunkCount =
        Number.isFinite(rawChunks) && rawChunks >= 1 && rawChunks <= MAX_ZK_VAULT_FIRESTORE_CHUNKS
          ? rawChunks
          : 1;
      if (!rootEnc) return null;

      const parts: string[] = [rootEnc];
      if (chunkCount > 1) {
        const restParts = await Promise.all(
          Array.from({ length: chunkCount - 1 }, async (_unused, idx) => {
            const cRes = await fetch(getFirestoreVaultDocUrl(`${vaultId}_c${idx + 1}`), {
              method: 'GET',
              headers: { Authorization: `Bearer ${accessToken}` },
              signal: AbortSignal.timeout(8_000),
            });
            if (!cRes.ok) return null;
            const cJson = (await cRes.json().catch(() => null)) as {
              fields?: { enc?: { stringValue?: string } };
            } | null;
            return cJson?.fields?.enc?.stringValue || null;
          })
        );
        if (restParts.some((p) => !p)) return null;
        for (const p of restParts) parts.push(p!);
      }

      const decrypted = decryptStateFromFirestore(parts.join(''));
      if (!decrypted) return null;
      const parsed = JSON.parse(decrypted) as Partial<ZkVaultEntry>;
      if (
        !parsed ||
        typeof parsed.authHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(parsed.authHash) ||
        typeof parsed.blob !== 'string' ||
        parsed.blob.length < 40
      ) {
        return null;
      }
      return {
        chunkCount,
        entry: {
          authHash: parsed.authHash,
          blob: parsed.blob,
          size: parsed.blob.length,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          chunkCount,
        },
      };
    } catch {
      return null;
    }
  }

  async function saveZkVaultToFirestore(
    vaultId: string,
    entry: ZkVaultEntry,
    prevChunkCount = 0
  ): Promise<'ok' | 'unavailable' | 'error'> {
    if (!fcmConfig || !stateEncryptionKey || firestoreStatus === 'disabled') return 'unavailable';
    if (firestoreStatus === 'pending_setup' && Date.now() - lastFirestoreRetryAt < 60_000) {
      return 'unavailable';
    }
    const accessToken = await getFirestoreAccessToken();
    if (!accessToken) return 'error';

    const serialized = JSON.stringify({
      v: 1,
      authHash: entry.authHash,
      size: entry.size,
      updatedAt: entry.updatedAt,
      blob: entry.blob,
    });
    const encrypted = encryptStateForFirestore(serialized);
    if (!encrypted) return 'error';

    const chunks: string[] = [];
    for (let i = 0; i < encrypted.length; i += FIRESTORE_CHUNK_CHARS) {
      chunks.push(encrypted.slice(i, i + FIRESTORE_CHUNK_CHARS));
    }
    if (chunks.length === 0) chunks.push('');
    if (chunks.length > MAX_ZK_VAULT_FIRESTORE_CHUNKS) return 'error';

    try {
      // Write trailing chunks first so root document commits atomically last.
      for (let i = 1; i < chunks.length; i++) {
        const cRes = await fetch(getFirestoreVaultDocUrl(`${vaultId}_c${i}`), {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              v: { integerValue: '1' },
              enc: { stringValue: chunks[i] },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!cRes.ok) {
          const errText = await cRes.text().catch(() => '');
          firestoreStatus = classifyFirestoreError(cRes.status, errText);
          return firestoreStatus === 'pending_setup' ? 'unavailable' : 'error';
        }
      }

      const rootRes = await fetch(getFirestoreVaultDocUrl(vaultId), {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            v: { integerValue: '1' },
            chunkCount: { integerValue: String(chunks.length) },
            updatedAt: { integerValue: String(entry.updatedAt) },
            enc: { stringValue: chunks[0] },
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!rootRes.ok) {
        const errText = await rootRes.text().catch(() => '');
        firestoreStatus = classifyFirestoreError(rootRes.status, errText);
        return firestoreStatus === 'pending_setup' ? 'unavailable' : 'error';
      }

      for (let i = chunks.length; i < prevChunkCount; i++) {
        await fetch(getFirestoreVaultDocUrl(`${vaultId}_c${i}`), {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(5_000),
        }).catch(() => {});
      }

      firestoreStatus = 'ok';
      entry.chunkCount = chunks.length;
      return 'ok';
    } catch {
      return 'error';
    }
  }

  async function deleteZkVaultFromFirestore(vaultId: string, chunkCountHint = 1): Promise<boolean> {
    if (!fcmConfig || !stateEncryptionKey || firestoreStatus === 'disabled') return true;
    const accessToken = await getFirestoreAccessToken();
    if (!accessToken) return false;

    try {
      const rootRes = await fetch(getFirestoreVaultDocUrl(vaultId), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (!rootRes.ok && rootRes.status !== 404) {
        return false;
      }
      const total = Math.max(1, Math.min(MAX_ZK_VAULT_FIRESTORE_CHUNKS, chunkCountHint));
      for (let i = 1; i < total; i++) {
        await fetch(getFirestoreVaultDocUrl(`${vaultId}_c${i}`), {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(5_000),
        }).catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  function verifyRelayAuthProof(
    clientPublicKeyJwk: PublicKeyJwk,
    nonce: unknown,
    targetId: string,
    proof: unknown
  ): boolean {
    if (typeof nonce !== 'string' || nonce.length < 16 || nonce.length > 128) return false;
    if (typeof proof !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(proof)) return false;
    try {
      const clientPubKey = crypto.createPublicKey({
        key: {
          kty: 'EC',
          crv: 'P-256',
          x: clientPublicKeyJwk.x,
          y: clientPublicKeyJwk.y,
        },
        format: 'jwk',
      });
      const sharedBits = crypto.diffieHellman({
        privateKey: serverAuthKeys.privateKey,
        publicKey: clientPubKey,
      });
      const expected = crypto
        .createHmac('sha256', sharedBits)
        .update(`selo-auth-v1|${nonce}|${targetId}`)
        .digest('base64url');
      return constantTimeEqualStr(expected, proof);
    } catch {
      return false;
    }
  }

  function issueSignedPollToken(seloTargets: string[]): string {
    const payload = JSON.stringify({
      t: seloTargets,
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });
    const encoded = Buffer.from(payload, 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', pollTokenSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifySignedPollToken(token: unknown): Set<string> | null {
    if (typeof token !== 'string' || token.length < 20 || token.length > 8192) return null;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return null;
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', pollTokenSecret)
      .update(encoded)
      .digest('base64url');
    if (!constantTimeEqualStr(expectedSig, sig)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
        t?: unknown;
        exp?: unknown;
      };
      if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
      if (!Array.isArray(parsed.t)) return null;
      const set = new Set<string>();
      for (const item of parsed.t) {
        if (isSeloPeerId(item)) set.add(item);
      }
      return set;
    } catch {
      return null;
    }
  }

  function issueSignedSentinelToken(peerId: string): string {
    const payload = JSON.stringify({
      sub: peerId,
      scope: 'sentinel',
      exp: Date.now() + 10 * 60 * 1000,
    });
    const encoded = Buffer.from(payload, 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', sentinelTokenSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifySignedSentinelToken(token: unknown): string | null {
    if (typeof token !== 'string' || token.length < 20 || token.length > 2048) return null;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return null;
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', sentinelTokenSecret)
      .update(encoded)
      .digest('base64url');
    if (!constantTimeEqualStr(expectedSig, sig)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
        sub?: unknown;
        scope?: unknown;
        exp?: unknown;
      };
      if (parsed.scope !== 'sentinel') return null;
      if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
      if (!isSeloPeerId(parsed.sub)) return null;
      return parsed.sub;
    } catch {
      return null;
    }
  }

  const httpAuthChallenges = new Map<string, number>();

  function issueHttpChallenge(): string {
    const now = Date.now();
    if (httpAuthChallenges.size >= 4000) {
      for (const [k, exp] of httpAuthChallenges.entries()) {
        if (exp <= now || httpAuthChallenges.size >= 4000) {
          httpAuthChallenges.delete(k);
        }
        if (httpAuthChallenges.size < 3500) break;
      }
    }
    const nonce = crypto.randomBytes(24).toString('base64url');
    httpAuthChallenges.set(nonce, now + 90_000);
    return nonce;
  }

  function consumeHttpChallenge(nonce: unknown): boolean {
    if (typeof nonce !== 'string' || nonce.length < 16 || nonce.length > 128) return false;
    const exp = httpAuthChallenges.get(nonce);
    if (!exp) return false;
    httpAuthChallenges.delete(nonce);
    return exp > Date.now();
  }

  function getClientIp(req: express.Request): string {
    const raw = req.ip || req.socket?.remoteAddress || 'unknown';
    return String(raw).split(',')[0].trim().slice(0, 64) || 'unknown';
  }

  interface ServerSecurityEvent {
    id: string;
    timestamp: number;
    type:
      | 'ANOMALY_DETECTED'
      | 'RATE_LIMIT_TRIGGERED'
      | 'CRYPTO_HANDSHAKE_ATTEMPT'
      | 'REPLAY_PREVENTED'
      | 'HONEYPOT_TRAP';
    severity: 'low' | 'medium' | 'high' | 'critical';
    source: string;
    description: string;
    mitigationAction: string;
  }

  const serverSecurityEvents: ServerSecurityEvent[] = [];
  const serverEventDedupe = new Map<string, number>();
  const quarantinedIps = new Map<string, number>(); // ip -> expiresAt

  function maskIpTag(ip: string): string {
    const hash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 8);
    return `Origem #${hash}`;
  }

  function recordServerSecurityEvent(
    ev: Omit<ServerSecurityEvent, 'id' | 'timestamp'>,
    dedupeKey?: string
  ): void {
    const now = Date.now();
    if (dedupeKey) {
      const prev = serverEventDedupe.get(dedupeKey) || 0;
      if (now - prev < 20_000) return;
      serverEventDedupe.set(dedupeKey, now);
      if (serverEventDedupe.size > 500) {
        for (const [k, ts] of serverEventDedupe.entries()) {
          if (now - ts > 60_000) serverEventDedupe.delete(k);
        }
      }
    }
    serverSecurityEvents.unshift({
      ...ev,
      id: `srv-${now}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: now,
    });
    if (serverSecurityEvents.length > 60) {
      serverSecurityEvents.length = 60;
    }
  }

  function createRateLimiter(maxRequests: number, windowMs: number) {
    const hits = new Map<string, { count: number; resetAt: number }>();
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const now = Date.now();
      if (hits.size > 5000) {
        for (const [k, v] of hits.entries()) {
          if (v.resetAt <= now) hits.delete(k);
        }
      }
      const key = getClientIp(req);
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        next();
        return;
      }
      if (entry.count >= maxRequests) {
        const tag = maskIpTag(key);
        recordServerSecurityEvent(
          {
            type: 'RATE_LIMIT_TRIGGERED',
            severity: 'high',
            source: `${tag} (${req.path})`,
            description: `Excesso de requisições HTTP bloqueado em ${req.path} (${entry.count}/${maxRequests}).`,
            mitigationAction: 'Tráfego excedente bloqueado com HTTP 429 pelo limite de taxa.',
          },
          `rl:${key}:${req.path}`
        );
        res.status(429).json({ ok: false, error: 'Muitas requisições em pouco tempo. Aguarde alguns segundos.' });
        return;
      }
      entry.count += 1;
      next();
    };
  }

  const rateLimitAuth = createRateLimiter(45, 60_000);
  const rateLimitNamesWrite = createRateLimiter(20, 60_000);
  const rateLimitNamesCheck = createRateLimiter(60, 60_000);
  const rateLimitPush = createRateLimiter(30, 60_000);
  const rateLimitPendingCheck = createRateLimiter(90, 60_000);
  const rateLimitMedia = createRateLimiter(25, 60_000);
  const rateLimitOta = createRateLimiter(120, 60_000);

  function isAllowedCorsOrigin(origin: string, req: express.Request): boolean {
    if (
      origin === 'https://localhost' ||
      origin === 'http://localhost' ||
      origin === 'capacitor://localhost' ||
      origin === 'ionic://localhost' ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(origin)
    ) {
      return true;
    }
    const envOrigin = process.env.SELO_ALLOWED_ORIGIN?.trim();
    if (envOrigin && origin === envOrigin) return true;

    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    try {
      const parsed = new URL(origin);
      if (reqHost && parsed.host.toLowerCase() === reqHost) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  const isProdServer = process.env.NODE_ENV === 'production';
  const cspHeaderValue = isProdServer
    ? [
        "default-src 'self'",
        "script-src 'self' https://www.youtube.com https://s.ytimg.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob: https:",
        "connect-src 'self' wss: https:",
        "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
    : [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.youtube.com https://s.ytimg.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob: https:",
        "connect-src 'self' ws: wss: http: https:",
        "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Content-Security-Policy', cspHeaderValue);
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (req.secure || forwardedProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (origin && isAllowedCorsOrigin(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Selo-Delete-Token'
      );
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const HONEYPOT_DECOY_PATHS = new Set([
    '/.env',
    '/.git/config',
    '/wp-login.php',
    '/wp-admin',
    '/phpmyadmin',
    '/admin',
    '/admin/login',
    '/api/admin',
    '/api/internal/dump',
  ]);

  app.use((req, res, next) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const qExp = quarantinedIps.get(ip);
    if (qExp && qExp > now) {
      res.status(403).json({ ok: false, error: 'Acesso bloqueado por quarentena de segurança.' });
      return;
    } else if (qExp) {
      quarantinedIps.delete(ip);
    }

    const lowerPath = req.path.toLowerCase();
    if (HONEYPOT_DECOY_PATHS.has(lowerPath)) {
      quarantinedIps.set(ip, now + 15 * 60_000);
      if (quarantinedIps.size > 2000) {
        for (const [k, exp] of quarantinedIps.entries()) {
          if (exp <= now) quarantinedIps.delete(k);
        }
      }
      const tag = maskIpTag(ip);
      recordServerSecurityEvent(
        {
          type: 'HONEYPOT_TRAP',
          severity: 'critical',
          source: `Honeypot · ${tag}`,
          description: `Sondagem externa interceptada na rota armadilha "${req.path}".`,
          mitigationAction: 'Origem colocada em quarentena automática por 15 minutos (HTTP 403).',
        },
        `hp:${ip}:${lowerPath}`
      );
      res.status(403).json({ ok: false, error: 'Forbidden' });
      return;
    }

    next();
  });

  app.use('/api/vault/zk', express.json({ limit: '6mb' }));
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/sentinel/token', rateLimitAuth, (req, res) => {
    const body = req.body as {
      peerId?: unknown;
      publicKeyJwk?: unknown;
      nonce?: unknown;
      proof?: unknown;
    } | undefined;
    if (!consumeHttpChallenge(body?.nonce)) {
      res.status(403).json({ ok: false, error: 'Desafio criptográfico inválido ou expirado.' });
      return;
    }
    if (
      !isSeloPeerId(body?.peerId) ||
      !isValidPublicKeyJwk(body?.publicKeyJwk) ||
      derivePeerIdFromPublicKeyJwk(body.publicKeyJwk) !== body.peerId ||
      !verifyRelayAuthProof(body.publicKeyJwk, body.nonce, body.peerId, body.proof)
    ) {
      res.status(403).json({ ok: false, error: 'Falha ao autenticar identidade para o Sentinel.' });
      return;
    }
    res.json({ ok: true, token: issueSignedSentinelToken(body.peerId) });
  });

  app.get('/api/sentinel/events', rateLimitNamesCheck, (req, res) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
    const verifiedPeerId = verifySignedSentinelToken(token);
    if (!verifiedPeerId) {
      res.status(401).json({ ok: false, error: 'Autenticação necessária para acessar eventos do Sentinel.' });
      return;
    }
    const adminPeers = new Set(
      (process.env.SELO_ADMIN_PEER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    );
    const isAdmin = adminPeers.size > 0 && adminPeers.has(verifiedPeerId);
    const eventsToReturn = isAdmin
      ? serverSecurityEvents
      : serverSecurityEvents.map((ev) => ({
          id: ev.id,
          timestamp: ev.timestamp,
          type: ev.type,
          severity: ev.severity,
          source: 'Relay Protegido',
          description: 'Atividade anômala interceptada e bloqueada automaticamente pelo relay.',
          mitigationAction: ev.mitigationAction,
        }));
    res.json({
      ok: true,
      events: eventsToReturn,
    });
  });


  app.get('/api/auth/challenge', rateLimitAuth, (_req, res) => {
    res.json({
      ok: true,
      nonce: issueHttpChallenge(),
      serverPublicKeyJwk: serverAuthPublicKeyJwk,
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'local-relay' });
  });

  interface IceServerEntry {
    urls: string | string[];
    username?: string;
    credential?: string;
  }

  let cachedIceConfig: { expiresAt: number; iceServers: IceServerEntry[] } | null = null;

  app.get('/api/rtc/ice-config', rateLimitMedia, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const now = Date.now();
    if (cachedIceConfig && cachedIceConfig.expiresAt > now) {
      res.json({ iceServers: cachedIceConfig.iceServers });
      return;
    }

    const baseServers: IceServerEntry[] = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:stun.nextcloud.com:443' },
    ];

    const turnUrlsRaw = process.env.TURN_URLS?.trim();
    const turnUser = process.env.TURN_USERNAME?.trim();
    const turnCred = process.env.TURN_CREDENTIAL?.trim();
    if (turnUrlsRaw) {
      const urls = turnUrlsRaw
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean);
      if (urls.length > 0) {
        baseServers.push({
          urls,
          ...(turnUser ? { username: turnUser } : {}),
          ...(turnCred ? { credential: turnCred } : {}),
        });
      }
    }

    const cfTokenId = process.env.CLOUDFLARE_TURN_TOKEN_ID?.trim();
    const cfApiToken = process.env.CLOUDFLARE_TURN_API_TOKEN?.trim();
    if (cfTokenId && cfApiToken) {
      try {
        const cfRes = await fetch(
          `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfTokenId)}/credentials/generate-ice-servers`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${cfApiToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ttl: 3600 }),
            signal: AbortSignal.timeout(4000),
          }
        );
        if (cfRes.ok) {
          const cfJson = (await cfRes.json()) as { iceServers?: IceServerEntry | IceServerEntry[] };
          const list = Array.isArray(cfJson.iceServers)
            ? cfJson.iceServers
            : cfJson.iceServers
            ? [cfJson.iceServers]
            : [];
          baseServers.push(...list);
        }
      } catch {
        // Fallback cleanly to configured STUN/TURN servers
      }
    }

    cachedIceConfig = {
      expiresAt: now + 5 * 60_000,
      iceServers: baseServers,
    };
    res.json({ iceServers: baseServers });
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({ publicKey: vapidConfig.publicKey });
  });

  app.get('/api/push/capabilities', (_req, res) => {
    res.json({
      ok: true,
      webPush: true,
      fcm: Boolean(fcmConfig),
      fcmStatus,
      firestore: firestoreStatus === 'ok',
      firestoreStatus,
      pushTtlSeconds: PUSH_TTL_SECONDS,
    });
  });

  app.get('/api/youtube/search', rateLimitMedia, async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!rawQuery) {
      res.status(400).json({ error: 'Informe um termo para buscar no YouTube.' });
      return;
    }

    try {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(rawQuery)}`;
      const upstream = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(7500),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: 'YouTube indisponível no momento.' });
        return;
      }

      const html = await upstream.text();
      if (html.length > 4 * 1024 * 1024) {
        res.json({ results: [] });
        return;
      }
      const marker = 'var ytInitialData = ';
      const markerIdx = html.indexOf(marker);
      if (markerIdx === -1) {
        res.json({ results: [] });
        return;
      }
      const jsonStart = markerIdx + marker.length;
      const scriptEnd = html.indexOf(';</script>', jsonStart);
      if (scriptEnd === -1 || scriptEnd - jsonStart > 2 * 1024 * 1024) {
        res.json({ results: [] });
        return;
      }

      const data = JSON.parse(html.slice(jsonStart, scriptEnd)) as {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: {
                contents?: Array<{
                  itemSectionRenderer?: {
                    contents?: Array<{
                      videoRenderer?: {
                        videoId?: string;
                        title?: { runs?: Array<{ text?: string }> };
                        ownerText?: { runs?: Array<{ text?: string }> };
                        lengthText?: { simpleText?: string };
                      };
                    }>;
                  };
                }>;
              };
            };
          };
        };
      };

      const sections =
        data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];

      const results: Array<{
        videoId: string;
        title: string;
        channel: string;
        duration: string;
        thumbnail: string;
      }> = [];
      const seen = new Set<string>();

      for (const sec of sections) {
        const items = sec?.itemSectionRenderer?.contents || [];
        for (const item of items) {
          const vr = item.videoRenderer;
          if (!vr || typeof vr.videoId !== 'string') continue;
          if (!/^[A-Za-z0-9_-]{11}$/.test(vr.videoId) || seen.has(vr.videoId)) continue;
          seen.add(vr.videoId);

          const title = (vr.title?.runs || []).map((r) => r.text || '').join('').trim() || 'Vídeo do YouTube';
          const channel = vr.ownerText?.runs?.[0]?.text?.trim() || 'YouTube';
          const duration = vr.lengthText?.simpleText?.trim() || 'Ao vivo';

          results.push({
            videoId: vr.videoId,
            title: title.slice(0, 140),
            channel: channel.slice(0, 80),
            duration: duration.slice(0, 24),
            thumbnail: `https://i.ytimg.com/vi/${vr.videoId}/mqdefault.jpg`,
          });

          if (results.length >= 12) break;
        }
        if (results.length >= 12) break;
      }

      res.json({ results });
    } catch {
      res.status(502).json({ error: 'Não foi possível buscar vídeos agora. Tente novamente.' });
    }
  });

  app.post('/api/vault/download', rateLimitMedia, (req, res) => {
    try {
      const { filename, base64 } = (req.body || {}) as { filename?: string; base64?: string };
      if (!base64 || typeof base64 !== 'string' || base64.length > 64_000) {
        res.status(400).send('Dados ausentes ou inválidos');
        return;
      }
      const rawName = typeof filename === 'string' && filename.trim() ? path.basename(filename.trim()) : 'selo-backup.selo';
      const safeName = rawName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'selo-backup.selo';
      const buffer = Buffer.from(base64, 'base64');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Content-Length', buffer.length);
      res.send(buffer);
    } catch {
      res.status(500).send('Erro no download');
    }
  });

  const zkVaults = new Map<string, ZkVaultEntry>();
  const ZK_VAULT_ID_RE = /^[a-f0-9]{64}$/;
  const ZK_AUTH_TOKEN_RE = /^[a-f0-9]{64}$/;
  const MAX_ZK_VAULT_BLOB_CHARS = 5 * 1024 * 1024;
  const MAX_ZK_VAULTS_MEMORY_CACHE = 400;
  const rateLimitZkVaultWrite = createRateLimiter(8, 60_000);
  const rateLimitZkVaultRead = createRateLimiter(6, 60_000);

  function cacheZkVault(vaultId: string, entry: ZkVaultEntry) {
    zkVaults.delete(vaultId);
    zkVaults.set(vaultId, entry);
    if (firestoreStatus === 'ok') {
      while (zkVaults.size > MAX_ZK_VAULTS_MEMORY_CACHE) {
        const oldestKey = zkVaults.keys().next().value;
        if (!oldestKey) break;
        zkVaults.delete(oldestKey);
      }
    }
  }

  async function resolveZkVault(
    vaultId: string
  ): Promise<{ entry: ZkVaultEntry; chunkCount: number } | null> {
    const cached = zkVaults.get(vaultId);
    if (cached) {
      cacheZkVault(vaultId, cached);
      return { entry: cached, chunkCount: cached.chunkCount || 1 };
    }
    const remote = await loadZkVaultFromFirestore(vaultId);
    if (remote) {
      cacheZkVault(vaultId, remote.entry);
      return remote;
    }
    return null;
  }

  function hashZkAuthToken(token: string): Buffer {
    return crypto.createHash('sha256').update(token, 'utf8').digest();
  }

  function verifyZkAuthToken(token: string, expectedHexHash: string): boolean {
    if (!ZK_AUTH_TOKEN_RE.test(token) || !ZK_AUTH_TOKEN_RE.test(expectedHexHash)) return false;
    const a = hashZkAuthToken(token);
    const b = Buffer.from(expectedHexHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  app.put('/api/vault/zk', rateLimitZkVaultWrite, async (req, res) => {
    const body = req.body as { vaultId?: unknown; authToken?: unknown; blob?: unknown } | undefined;
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authToken = typeof body?.authToken === 'string' ? body.authToken : '';
    const blob = typeof body?.blob === 'string' ? body.blob : '';

    if (!ZK_VAULT_ID_RE.test(vaultId) || !ZK_AUTH_TOKEN_RE.test(authToken)) {
      res.status(400).json({ ok: false, error: 'Identificadores criptográficos inválidos.' });
      return;
    }
    if (
      blob.length < 40 ||
      blob.length > MAX_ZK_VAULT_BLOB_CHARS ||
      !blob.trimStart().startsWith('{')
    ) {
      res.status(400).json({ ok: false, error: 'Tamanho ou formato do cofre inválido (máximo 5 MB).' });
      return;
    }

    const existingFound = await resolveZkVault(vaultId);
    if (existingFound && !verifyZkAuthToken(authToken, existingFound.entry.authHash)) {
      res.status(403).json({ ok: false, error: 'Não autorizado a atualizar este cofre.' });
      return;
    }

    const now = Date.now();
    const authHash = hashZkAuthToken(authToken).toString('hex');
    const newEntry: ZkVaultEntry = {
      authHash,
      blob,
      size: blob.length,
      updatedAt: now,
    };

    const saveStatus = await saveZkVaultToFirestore(
      vaultId,
      newEntry,
      existingFound?.chunkCount || 0
    );
    if (saveStatus === 'error') {
      res.status(503).json({
        ok: false,
        error: 'Não foi possível confirmar o salvamento seguro no banco. Tente novamente.',
      });
      return;
    }

    cacheZkVault(vaultId, newEntry);
    if (saveStatus === 'unavailable') {
      schedulePersistState();
    }
    res.json({
      ok: true,
      updatedAt: now,
      size: blob.length,
      persisted: saveStatus === 'ok',
    });
  });

  app.post('/api/vault/zk/get', rateLimitZkVaultRead, async (req, res) => {
    const body = req.body as { vaultId?: unknown } | undefined;
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    if (!ZK_VAULT_ID_RE.test(vaultId)) {
      res.status(404).json({ ok: false, error: 'Cofre não encontrado.' });
      return;
    }
    const found = await resolveZkVault(vaultId);
    if (!found) {
      res.status(404).json({ ok: false, error: 'Cofre não encontrado.' });
      return;
    }
    res.json({
      ok: true,
      blob: found.entry.blob,
      size: found.entry.size,
      updatedAt: found.entry.updatedAt,
    });
  });

  app.delete('/api/vault/zk', rateLimitZkVaultRead, async (req, res) => {
    const body = req.body as { vaultId?: unknown; authToken?: unknown } | undefined;
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authToken = typeof body?.authToken === 'string' ? body.authToken : '';
    if (!ZK_VAULT_ID_RE.test(vaultId) || !ZK_AUTH_TOKEN_RE.test(authToken)) {
      res.status(404).json({ ok: false, error: 'Cofre não encontrado.' });
      return;
    }
    const found = await resolveZkVault(vaultId);
    if (!found || !verifyZkAuthToken(authToken, found.entry.authHash)) {
      res.status(404).json({ ok: false, error: 'Cofre não encontrado ou credenciais inválidas.' });
      return;
    }

    const remoteDeleted = await deleteZkVaultFromFirestore(vaultId, found.chunkCount || 1);
    if (!remoteDeleted) {
      res.status(503).json({ ok: false, error: 'Falha ao apagar o cofre no banco seguro.' });
      return;
    }
    const existedInRelayMap = zkVaults.delete(vaultId);
    if (existedInRelayMap && firestoreStatus !== 'ok') {
      schedulePersistState();
    }
    res.json({ ok: true });
  });

  // Zero-knowledge streaming encrypted attachment relay (Signal-style, auto-deleted after download or 48h TTL).
  const ATTACHMENTS_DIR_PRIMARY = path.resolve(__dirname, '.selo-attachments');
  const ATTACHMENTS_DIR_FALLBACK = '/tmp/.selo-attachments';
  let activeAttachmentsDir = ATTACHMENTS_DIR_PRIMARY;
  try {
    fs.mkdirSync(activeAttachmentsDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(activeAttachmentsDir, 0o700);
    fs.accessSync(activeAttachmentsDir, fs.constants.W_OK);
  } catch {
    activeAttachmentsDir = ATTACHMENTS_DIR_FALLBACK;
    try {
      fs.mkdirSync(activeAttachmentsDir, { recursive: true, mode: 0o700 });
      fs.chmodSync(activeAttachmentsDir, 0o700);
    } catch {
      // Directory error handled per request
    }
  }
  const ATTACHMENTS_INDEX_FILE = () => path.join(activeAttachmentsDir, 'index.json');
  const ATTACHMENT_ID_RE = /^[a-f0-9]{64}$/;
  const MAX_ENCRYPTED_ATTACHMENT_BYTES = 100 * 1024 * 1024 + 4096; // 100 MB plaintext + GCM tag/overhead
  const MAX_TOTAL_ATTACHMENT_STORAGE_BYTES = 600 * 1024 * 1024; // 600 MB disk cap
  const MAX_CONCURRENT_ATTACHMENT_UPLOADS = 12;
  const ATTACHMENT_TTL_MS = 48 * 60 * 60 * 1000;
  const rateLimitAttachmentUpload = createRateLimiter(15, 5 * 60_000);
  const rateLimitAttachmentDownload = createRateLimiter(60, 60_000);

  interface StoredEncryptedAttachment {
    deleteHash: string;
    size: number;
    createdAt: number;
    expiresAt: number;
  }

  const encryptedAttachments = new Map<string, StoredEncryptedAttachment>();
  let totalEncryptedAttachmentBytes = 0;
  let inFlightAttachmentBytes = 0;
  let activeAttachmentUploads = 0;

  function persistAttachmentsIndex() {
    try {
      const payload = JSON.stringify(Array.from(encryptedAttachments.entries()));
      const tmp = `${ATTACHMENTS_INDEX_FILE()}.tmp`;
      fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, ATTACHMENTS_INDEX_FILE());
    } catch {
      // Best-effort persistence
    }
  }

  function removeEncryptedAttachmentFile(id: string) {
    const existing = encryptedAttachments.get(id);
    if (existing) {
      totalEncryptedAttachmentBytes = Math.max(0, totalEncryptedAttachmentBytes - existing.size);
      encryptedAttachments.delete(id);
    }
    if (ATTACHMENT_ID_RE.test(id)) {
      const filePath = path.join(activeAttachmentsDir, `${id}.enc`);
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // Ignore unlink errors
      }
    }
  }

  function sweepExpiredAttachments() {
    const now = Date.now();
    let changed = false;
    for (const [id, entry] of encryptedAttachments.entries()) {
      const filePath = path.join(activeAttachmentsDir, `${id}.enc`);
      if (entry.expiresAt <= now || !fs.existsSync(filePath)) {
        removeEncryptedAttachmentFile(id);
        changed = true;
      }
    }
    // Clean any orphan .enc files on disk not tracked in index
    try {
      for (const name of fs.readdirSync(activeAttachmentsDir)) {
        if (!name.endsWith('.enc')) continue;
        const id = name.slice(0, -4);
        if (!ATTACHMENT_ID_RE.test(id) || !encryptedAttachments.has(id)) {
          try {
            fs.unlinkSync(path.join(activeAttachmentsDir, name));
          } catch {
            // Ignore
          }
        }
      }
    } catch {
      // Ignore
    }
    if (changed) persistAttachmentsIndex();
  }

  // Load persisted attachment index on startup
  try {
    const idxFile = ATTACHMENTS_INDEX_FILE();
    if (fs.existsSync(idxFile)) {
      const parsed = JSON.parse(fs.readFileSync(idxFile, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            Array.isArray(item) &&
            item.length === 2 &&
            typeof item[0] === 'string' &&
            ATTACHMENT_ID_RE.test(item[0]) &&
            item[1] &&
            typeof item[1].deleteHash === 'string' &&
            ATTACHMENT_ID_RE.test(item[1].deleteHash) &&
            typeof item[1].size === 'number' &&
            item[1].size > 0 &&
            typeof item[1].expiresAt === 'number'
          ) {
            encryptedAttachments.set(item[0], {
              deleteHash: item[1].deleteHash,
              size: item[1].size,
              createdAt: typeof item[1].createdAt === 'number' ? item[1].createdAt : Date.now(),
              expiresAt: item[1].expiresAt,
            });
            totalEncryptedAttachmentBytes += item[1].size;
          }
        }
      }
    }
  } catch {
    // Ignore corrupted index
  }
  sweepExpiredAttachments();
  const attachmentSweepTimer = setInterval(sweepExpiredAttachments, 10 * 60_000);
  attachmentSweepTimer.unref?.();

  app.post('/api/attachments/upload', rateLimitAttachmentUpload, (req, res) => {
    sweepExpiredAttachments();

    if (activeAttachmentUploads >= MAX_CONCURRENT_ATTACHMENT_UPLOADS) {
      res.status(503).json({ ok: false, error: 'Muitos envios simultâneos. Tente novamente em instantes.' });
      return;
    }

    const contentLenHeader = req.headers['content-length'];
    if (typeof contentLenHeader === 'string') {
      const declared = Number(contentLenHeader);
      if (Number.isFinite(declared) && declared > MAX_ENCRYPTED_ATTACHMENT_BYTES) {
        res.status(413).json({ ok: false, error: 'Arquivo cifrado excede o limite de 100 MB.' });
        return;
      }
      if (
        Number.isFinite(declared) &&
        totalEncryptedAttachmentBytes + inFlightAttachmentBytes + declared > MAX_TOTAL_ATTACHMENT_STORAGE_BYTES
      ) {
        res.status(507).json({ ok: false, error: 'Armazenamento temporário cheio. Tente novamente mais tarde.' });
        return;
      }
    }

    const id = crypto.randomBytes(32).toString('hex');
    const deleteToken = crypto.randomBytes(32).toString('hex');
    const deleteHash = crypto.createHash('sha256').update(deleteToken, 'utf8').digest('hex');
    const targetPath = path.join(activeAttachmentsDir, `${id}.enc`);

    let writeStream: fs.WriteStream;
    try {
      fs.mkdirSync(activeAttachmentsDir, { recursive: true, mode: 0o700 });
      writeStream = fs.createWriteStream(targetPath, { flags: 'wx', mode: 0o600 });
    } catch {
      res.status(500).json({ ok: false, error: 'Não foi possível preparar o armazenamento temporário.' });
      return;
    }

    activeAttachmentUploads += 1;
    let slotReleased = false;
    let bytesReceived = 0;
    let aborted = false;

    const releaseReservation = () => {
      if (slotReleased) return;
      slotReleased = true;
      activeAttachmentUploads = Math.max(0, activeAttachmentUploads - 1);
      inFlightAttachmentBytes = Math.max(0, inFlightAttachmentBytes - bytesReceived);
    };

    const abortUpload = (status: number, errorMsg: string) => {
      if (aborted) return;
      aborted = true;
      releaseReservation();
      writeStream.destroy();
      try {
        if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      } catch {
        // Ignore
      }
      if (!res.headersSent) {
        res.status(status).json({ ok: false, error: errorMsg });
      }
    };

    req.setTimeout(30_000, () => {
      abortUpload(408, 'Envio demorou demais sem resposta.');
      req.destroy();
    });

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      const nextBytes = bytesReceived + chunk.length;
      if (nextBytes > MAX_ENCRYPTED_ATTACHMENT_BYTES) {
        abortUpload(413, 'Arquivo cifrado excede o limite de 100 MB.');
        req.destroy();
        return;
      }
      if (totalEncryptedAttachmentBytes + inFlightAttachmentBytes + chunk.length > MAX_TOTAL_ATTACHMENT_STORAGE_BYTES) {
        abortUpload(507, 'Armazenamento temporário cheio. Tente novamente mais tarde.');
        req.destroy();
        return;
      }
      bytesReceived = nextBytes;
      inFlightAttachmentBytes += chunk.length;
      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => {
          if (!aborted) req.resume();
        });
      }
    });

    req.on('aborted', () => abortUpload(400, 'Envio interrompido.'));
    res.on('close', () => {
      if (!aborted && !res.writableFinished) {
        abortUpload(499, 'Conexão encerrada.');
      }
    });
    req.on('error', () => abortUpload(400, 'Falha na transmissão do arquivo.'));
    writeStream.on('error', () => abortUpload(500, 'Erro ao gravar arquivo cifrado.'));

    req.on('end', () => {
      if (aborted) return;
      if (bytesReceived < 17) {
        abortUpload(400, 'Arquivo vazio ou inválido.');
        return;
      }
      writeStream.end(() => {
        if (aborted) return;
        const finalBytes = bytesReceived;
        releaseReservation();
        const now = Date.now();
        const expiresAt = now + ATTACHMENT_TTL_MS;
        encryptedAttachments.set(id, {
          deleteHash,
          size: finalBytes,
          createdAt: now,
          expiresAt,
        });
        totalEncryptedAttachmentBytes += finalBytes;
        persistAttachmentsIndex();
        res.json({ ok: true, id, deleteToken, size: finalBytes, expiresAt });
      });
    });
  });

  app.get('/api/attachments/:id', rateLimitAttachmentDownload, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    if (!ATTACHMENT_ID_RE.test(id)) {
      res.status(404).json({ ok: false, error: 'Arquivo não encontrado.' });
      return;
    }
    const entry = encryptedAttachments.get(id);
    if (!entry || entry.expiresAt <= Date.now()) {
      removeEncryptedAttachmentFile(id);
      persistAttachmentsIndex();
      res.status(404).json({ ok: false, error: 'Arquivo expirado ou já removido.' });
      return;
    }
    const filePath = path.join(activeAttachmentsDir, `${id}.enc`);
    if (!fs.existsSync(filePath)) {
      removeEncryptedAttachmentFile(id);
      persistAttachmentsIndex();
      res.status(404).json({ ok: false, error: 'Arquivo não encontrado.' });
      return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(entry.size));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    stream.pipe(res);
  });

  app.delete('/api/attachments/:id', rateLimitAttachmentDownload, (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const tokenHeader = req.headers['x-selo-delete-token'];
    const token = typeof tokenHeader === 'string' ? tokenHeader.trim() : '';
    if (!ATTACHMENT_ID_RE.test(id) || !ATTACHMENT_ID_RE.test(token)) {
      res.status(404).json({ ok: false, error: 'Arquivo não encontrado.' });
      return;
    }
    const entry = encryptedAttachments.get(id);
    if (!entry) {
      res.json({ ok: true, alreadyRemoved: true });
      return;
    }
    const actualHash = crypto.createHash('sha256').update(token, 'utf8').digest();
    const expectedHash = Buffer.from(entry.deleteHash, 'hex');
    if (actualHash.length !== expectedHash.length || !crypto.timingSafeEqual(actualHash, expectedHash)) {
      res.status(403).json({ ok: false, error: 'Não autorizado.' });
      return;
    }
    removeEncryptedAttachmentFile(id);
    persistAttachmentsIndex();
    res.json({ ok: true });
  });

  const GITHUB_REPO = process.env.SELO_GITHUB_REPO?.trim() || 'SKYFALLLL007/Selo-app';
  const GITHUB_RELEASES_FALLBACK_URL = `https://github.com/${GITHUB_REPO}/releases/download/latest-apk/Selo.apk`;

  function readLocalGradleApkVersion(): { versionCode: number; versionName: string } {
    const gradlePath = path.resolve(__dirname, 'android/app/build.gradle');
    try {
      const content = fs.readFileSync(gradlePath, 'utf8');
      const codeMatch = content.match(/\bversionCode\s+(\d+)/);
      const nameMatch = content.match(/\bversionName\s+["']([^"']+)["']/);
      return {
        versionCode: codeMatch ? Number(codeMatch[1]) : 3,
        versionName: nameMatch ? nameMatch[1] : '1.2',
      };
    } catch {
      return { versionCode: 3, versionName: '1.2' };
    }
  }

  interface OtaFileEntry {
    path: string;
    sha256: string;
    size: number;
    absPath: string;
  }

  interface OtaSnapshot {
    builtAt: number;
    indexMtimeMs: number;
    indexSha256: string;
    bundleHash: string;
    totalBytes: number;
    files: Array<{ path: string; sha256: string; size: number }>;
    fileMap: Map<string, OtaFileEntry>;
  }

  let cachedOtaSnapshot: OtaSnapshot | null = null;

  const ALLOWED_OTA_EXT = new Set([
    '.html',
    '.js',
    '.css',
    '.png',
    '.svg',
    '.ico',
    '.webmanifest',
    '.json',
    '.woff',
    '.woff2',
  ]);

  function getDistOtaSnapshot(): OtaSnapshot | null {
    const distDir = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexPath)) return null;

    const indexStat = fs.statSync(indexPath);
    const now = Date.now();
    if (
      cachedOtaSnapshot &&
      cachedOtaSnapshot.indexMtimeMs === indexStat.mtimeMs &&
      now - cachedOtaSnapshot.builtAt < 15_000
    ) {
      return cachedOtaSnapshot;
    }

    const entries: OtaFileEntry[] = [];
    const walk = (dir: string, prefix: string) => {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const rel = prefix ? `${prefix}/${item.name}` : item.name;
        const abs = path.join(dir, item.name);
        if (item.isDirectory()) {
          if (rel === 'assets/aistudio' || rel.startsWith('assets/aistudio/')) continue;
          walk(abs, rel);
          continue;
        }
        if (
          rel === 'selo-codigo-fonte.zip' ||
          rel === 'sw.js' ||
          rel === 'sw.mjs' ||
          rel === 'registerSW.js' ||
          rel.startsWith('workbox-')
        ) {
          continue;
        }
        const ext = path.extname(item.name).toLowerCase();
        if (!ALLOWED_OTA_EXT.has(ext)) continue;

        const buf = fs.readFileSync(abs);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        entries.push({ path: rel, sha256, size: buf.length, absPath: abs });
      }
    };

    walk(distDir, '');
    entries.sort((a, b) => a.path.localeCompare(b.path));

    const indexEntry = entries.find((e) => e.path === 'index.html');
    if (!indexEntry) return null;

    const bundleHasher = crypto.createHash('sha256');
    let totalBytes = 0;
    const fileMap = new Map<string, OtaFileEntry>();
    for (const entry of entries) {
      bundleHasher.update(`${entry.path}:${entry.sha256}:${entry.size}\n`);
      totalBytes += entry.size;
      fileMap.set(entry.path, entry);
    }

    cachedOtaSnapshot = {
      builtAt: now,
      indexMtimeMs: indexStat.mtimeMs,
      indexSha256: indexEntry.sha256,
      bundleHash: bundleHasher.digest('hex'),
      totalBytes,
      files: entries.map(({ path: p, sha256, size }) => ({ path: p, sha256, size })),
      fileMap,
    };
    return cachedOtaSnapshot;
  }

  function normalizePemPrivateKey(raw: string): string {
    let cleaned = raw
      .trim()
      .replace(/^SELO_OTA_SIGNING_PRIVATE_KEY_PEM\s*=\s*/i, '')
      .trim()
      .replace(/^(['"])([\s\S]*)\1$/, '$2')
      .trim()
      .replace(/\\r\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n');

    const match = cleaned.match(
      /(-----BEGIN [A-Z0-9 ]+-----)([\s\S]*?)(-----END [A-Z0-9 ]+-----)/
    );
    if (match) {
      const header = match[1].trim();
      const body = match[2].replace(/\s+/g, '');
      const footer = match[3].trim();
      const wrapped = body.match(/.{1,64}/g)?.join('\n') || body;
      cleaned = `${header}\n${wrapped}\n${footer}\n`;
    }
    return cleaned;
  }

  function signOtaManifestPayload(payload: string): {
    signature: string | null;
    status: 'signed' | 'missing_env' | 'invalid_key';
  } {
    const rawPem = (process.env.SELO_OTA_SIGNING_PRIVATE_KEY_PEM || '').trim();
    if (!rawPem) {
      return { signature: null, status: 'missing_env' };
    }
    try {
      const normalizedPem = normalizePemPrivateKey(rawPem);
      const sig = crypto.sign('sha256', Buffer.from(payload, 'utf8'), normalizedPem);
      return { signature: sig.toString('base64'), status: 'signed' };
    } catch (err) {
      console.warn(
        '[OTA] Falha ao assinar manifesto com SELO_OTA_SIGNING_PRIVATE_KEY_PEM:',
        (err as Error).message
      );
      return { signature: null, status: 'invalid_key' };
    }
  }

  app.get('/api/ota/manifest', rateLimitOta, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const localVer = readLocalGradleApkVersion();
    const snapshot = getDistOtaSnapshot();
    if (!snapshot) {
      res.json({
        ok: true,
        available: false,
        versionCode: localVer.versionCode,
        versionName: localVer.versionName,
      });
      return;
    }

    const canonicalPayload = `${localVer.versionCode}|${localVer.versionName}|${snapshot.indexSha256}|${snapshot.bundleHash}`;
    const { signature, status: signingStatus } = signOtaManifestPayload(canonicalPayload);

    res.json({
      ok: true,
      available: true,
      versionCode: localVer.versionCode,
      versionName: localVer.versionName,
      indexSha256: snapshot.indexSha256,
      bundleHash: snapshot.bundleHash,
      totalBytes: snapshot.totalBytes,
      files: snapshot.files,
      signed: Boolean(signature),
      signingStatus,
      signatureAlgorithm: 'SHA256withECDSA',
      ...(signature ? { signature } : {}),
    });
  });

  app.get('/api/ota/file', rateLimitOta, (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
    const snapshot = getDistOtaSnapshot();
    if (!snapshot || !relPath) {
      res.status(404).json({ error: 'Arquivo de atualização não encontrado.' });
      return;
    }
    const entry = snapshot.fileMap.get(relPath);
    if (!entry || !fs.existsSync(entry.absPath)) {
      res.status(404).json({ error: 'Arquivo não listado no manifesto.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(entry.absPath);
  });

  interface ResolvedApkRelease {
    versionCode: number;
    versionName: string;
    sizeBytes: number | null;
    sha256: string | null;
    builtAt: string | null;
    directDownloadReady: boolean;
    downloadUrl: string;
    fallbackUrl: string;
    needsRepoPublicOrToken: boolean;
    sourceType: 'local' | 'custom-url' | 'github-asset' | 'none';
    upstreamUrl?: string;
    upstreamAuthToken?: string;
    localFilePath?: string;
  }

  function validateSafeExternalHttpsUrl(rawUrl: string): URL | null {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return null;
      if (isPrivateOrLocalHostname(parsed.hostname)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function fetchAssetWithSafeRedirect(
    url: string,
    authToken: string | undefined,
    timeoutMs: number
  ): Promise<globalThis.Response> {
    const initial = validateSafeExternalHttpsUrl(url);
    if (!initial) {
      throw new Error('URL externa não permitida para download.');
    }
    let currentUrl = initial.toString();
    let sendAuth = Boolean(authToken);
    for (let hop = 0; hop < 6; hop++) {
      const headers: Record<string, string> = {
        Accept: 'application/octet-stream',
        'User-Agent': 'Selo-Relay-Server',
      };
      if (sendAuth && authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const response = await fetch(currentUrl, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308
      ) {
        const nextLocation = response.headers.get('location');
        if (!nextLocation) return response;
        const resolved = validateSafeExternalHttpsUrl(new URL(nextLocation, currentUrl).toString());
        if (!resolved) {
          throw new Error('Redirecionamento externo bloqueado por segurança.');
        }
        sendAuth = resolved.origin === new URL(currentUrl).origin && Boolean(authToken);
        currentUrl = resolved.toString();
        continue;
      }
      return response;
    }
    throw new Error('Muitos redirecionamentos ao baixar ativo.');
  }

  let cachedApkInfo: { fetchedAt: number; data: ResolvedApkRelease } | null = null;

  async function resolveLatestApkRelease(): Promise<ResolvedApkRelease> {
    const now = Date.now();
    if (cachedApkInfo && now - cachedApkInfo.fetchedAt < 60_000) {
      return cachedApkInfo.data;
    }

    const localVer = readLocalGradleApkVersion();
    const localApkPath = path.resolve(__dirname, 'public/downloads/Selo.apk');
    if (fs.existsSync(localApkPath)) {
      const stat = fs.statSync(localApkPath);
      const buf = fs.readFileSync(localApkPath);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const result: ResolvedApkRelease = {
        versionCode: localVer.versionCode,
        versionName: localVer.versionName,
        sizeBytes: stat.size,
        sha256,
        builtAt: stat.mtime.toISOString(),
        directDownloadReady: true,
        downloadUrl: '/api/apk/download',
        fallbackUrl: GITHUB_RELEASES_FALLBACK_URL,
        needsRepoPublicOrToken: false,
        sourceType: 'local',
        localFilePath: localApkPath,
      };
      cachedApkInfo = { fetchedAt: now, data: result };
      return result;
    }

    const customUrl = process.env.SELO_APK_DOWNLOAD_URL?.trim();
    if (customUrl && validateSafeExternalHttpsUrl(customUrl)) {
      const result: ResolvedApkRelease = {
        versionCode: localVer.versionCode,
        versionName: localVer.versionName,
        sizeBytes: null,
        sha256: null,
        builtAt: null,
        directDownloadReady: true,
        downloadUrl: '/api/apk/download',
        fallbackUrl: customUrl,
        needsRepoPublicOrToken: false,
        sourceType: 'custom-url',
        upstreamUrl: customUrl,
      };
      cachedApkInfo = { fetchedAt: now, data: result };
      return result;
    }

    const ghToken = (process.env.GITHUB_APK_TOKEN || process.env.GITHUB_TOKEN || '').trim();
    const ghHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Selo-Relay-Server',
    };
    if (ghToken) {
      ghHeaders.Authorization = `Bearer ${ghToken}`;
    }

    let needsRepoPublicOrToken = false;
    try {
      const releaseRes = await fetch(
        `https://api.github.com/repos/${GITHUB_REPO}/releases/tags/latest-apk`,
        { headers: ghHeaders, signal: AbortSignal.timeout(5500) }
      );

      if (releaseRes.ok) {
        const releaseJson = (await releaseRes.json()) as {
          published_at?: string;
          assets?: Array<{
            id: number;
            name: string;
            size: number;
            url: string;
            browser_download_url: string;
          }>;
        };
        const assets = Array.isArray(releaseJson.assets) ? releaseJson.assets : [];
        const apkAsset = assets.find((a) => a.name.toLowerCase() === 'selo.apk');
        const manifestAsset = assets.find((a) => a.name.toLowerCase() === 'apk-manifest.json');

        let remoteCode = localVer.versionCode;
        let remoteName = localVer.versionName;
        let remoteSha256: string | null = null;
        let remoteBuiltAt: string | null = releaseJson.published_at || null;

        if (manifestAsset) {
          try {
            const manRes = await fetchAssetWithSafeRedirect(
              manifestAsset.url,
              ghToken || undefined,
              4500
            );
            if (manRes.ok) {
              const manData = (await manRes.json()) as {
                versionCode?: number;
                versionName?: string;
                sha256?: string;
                builtAt?: string;
              };
              if (typeof manData.versionCode === 'number') remoteCode = manData.versionCode;
              if (typeof manData.versionName === 'string' && manData.versionName) {
                remoteName = manData.versionName;
              }
              if (typeof manData.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(manData.sha256)) {
                remoteSha256 = manData.sha256.toLowerCase();
              }
              if (typeof manData.builtAt === 'string') remoteBuiltAt = manData.builtAt;
            }
          } catch {
            // Optional manifest asset
          }
        }

        if (apkAsset) {
          const directAssetDownloadUrl =
            apkAsset.browser_download_url || GITHUB_RELEASES_FALLBACK_URL;
          const result: ResolvedApkRelease = {
            versionCode: remoteCode,
            versionName: remoteName,
            sizeBytes: typeof apkAsset.size === 'number' ? apkAsset.size : null,
            sha256: remoteSha256,
            builtAt: remoteBuiltAt,
            directDownloadReady: true,
            downloadUrl: directAssetDownloadUrl,
            fallbackUrl: directAssetDownloadUrl,
            needsRepoPublicOrToken: false,
            sourceType: 'github-asset',
            upstreamUrl: apkAsset.url,
            ...(ghToken ? { upstreamAuthToken: ghToken } : {}),
          };
          cachedApkInfo = { fetchedAt: now, data: result };
          return result;
        }
      } else if (releaseRes.status === 404 || releaseRes.status === 401 || releaseRes.status === 403) {
        needsRepoPublicOrToken = !ghToken;
      }
    } catch {
      // GitHub unreachable or timeout; return fallback info
    }

    const fallback: ResolvedApkRelease = {
      versionCode: localVer.versionCode,
      versionName: localVer.versionName,
      sizeBytes: null,
      sha256: null,
      builtAt: null,
      directDownloadReady: false,
      downloadUrl: GITHUB_RELEASES_FALLBACK_URL,
      fallbackUrl: GITHUB_RELEASES_FALLBACK_URL,
      needsRepoPublicOrToken,
      sourceType: 'none',
    };
    cachedApkInfo = { fetchedAt: now, data: fallback };
    return fallback;
  }

  app.get('/api/apk/latest', rateLimitOta, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const info = await resolveLatestApkRelease();
    res.json({
      ok: true,
      versionCode: info.versionCode,
      versionName: info.versionName,
      sizeBytes: info.sizeBytes,
      sha256: info.sha256,
      builtAt: info.builtAt,
      directDownloadReady: info.directDownloadReady,
      downloadUrl: info.downloadUrl,
      fallbackUrl: info.fallbackUrl,
      needsRepoPublicOrToken: info.needsRepoPublicOrToken,
    });
  });

  app.get('/api/apk/download', rateLimitOta, async (_req, res) => {
    const info = await resolveLatestApkRelease();
    if (info.sourceType === 'local' && info.localFilePath && fs.existsSync(info.localFilePath)) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.download(info.localFilePath, 'Selo.apk');
      return;
    }

    const safeRedirectUrl =
      info.fallbackUrl && validateSafeExternalHttpsUrl(info.fallbackUrl)
        ? info.fallbackUrl
        : GITHUB_RELEASES_FALLBACK_URL;
    res.redirect(302, safeRedirectUrl);
  });


  // WebSocket local-network relay: ephemeral zero-knowledge delivery queue (auto-deleted upon delivery or TTL).
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 8 * 1024 * 1024,
  });

  const QUEUE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const DIRECTORY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_DIRECTORY_ENTRIES = 5000;
  const MAX_PENDING_PER_PEER = 120;
  const MAX_PENDING_BYTES_PER_PEER = 24 * 1024 * 1024;
  const MAX_TOTAL_PENDING_BYTES = 180 * 1024 * 1024;
  const MAX_PENDING_HANDSHAKES_PER_PEER = 40;
  const MAX_PENDING_ACKS_PER_PEER = 200;

  interface DirectoryEntry {
    peerId: string;
    displayName: string;
    publicKeyJwk: PublicKeyJwk;
    lastSeenAt: number;
  }

  interface RegisteredNameEntry {
    peerId: string;
    displayName: string;
    publicKeyJwk: PublicKeyJwk;
    updatedAt: number;
  }

  interface ActiveRingingCall {
    callId: string;
    targets: string[];
    toTargetId: string;
    signalType?: 'vcall:offer';
    sealedPayload: string;
    timestamp: number;
    expiresAt: number;
    deliveredSockets: WeakSet<WebSocket>;
  }

  interface QueuedRelayMessage {
    id: string;
    fromPeerId: string;
    fromName: string;
    fromPublicKeyJwk: PublicKeyJwk;
    ciphertext: string;
    iv: string;
    timestamp: number;
    expiresAt: number;
    byteSize: number;
    silent?: boolean;
  }

  interface QueuedHandshake {
    type: 'relay:request' | 'relay:accept';
    fromPeerId: string;
    fromName: string;
    fromPublicKeyJwk: PublicKeyJwk;
    timestamp: number;
    expiresAt: number;
    silent?: boolean;
  }

  interface QueuedAck {
    messageId: string;
    status: 'delivered';
    expiresAt: number;
  }

  interface QueuedSealedMessage {
    id: string;
    toTargetId: string;
    sealedEnvelope: string;
    timestamp: number;
    expiresAt: number;
    byteSize: number;
    silent?: boolean;
  }

  interface QueuedLivePulse {
    id: string;
    toTargetId: string;
    envelope: string;
    timestamp: number;
    expiresAt: number;
  }

  const peers = new Map<string, ConnectedPeer>();
  const socketToPeerId = new Map<WebSocket, string>();
  const socketChallenges = new Map<WebSocket, string>();
  const socketWatchList = new Map<WebSocket, Set<string>>();
  const socketMailboxes = new Map<WebSocket, Set<string>>();
  const mailboxToSockets = new Map<string, Set<WebSocket>>();
  const socketPongAlive = new WeakMap<WebSocket, boolean>();
  const socketLastAlive = new WeakMap<WebSocket, number>();
  const WS_HEARTBEAT_INTERVAL_MS = 5_000;
  const WS_STALE_TIMEOUT_MS = 12_000;
  const directory = new Map<string, DirectoryEntry>();
  const registeredNames = new Map<string, RegisteredNameEntry>();
  const peerIdToNameKey = new Map<string, string>();
  const activeRingingCalls = new Map<string, ActiveRingingCall>();
  const recentBackgroundPollTargets = new Map<string, number>();
  const pendingMessages = new Map<string, QueuedRelayMessage[]>();
  const pendingSealedMessages = new Map<string, QueuedSealedMessage[]>();
  const pendingLivePulses = new Map<string, QueuedLivePulse[]>();
  const pendingHandshakes = new Map<string, QueuedHandshake[]>();
  const pendingAcks = new Map<string, QueuedAck[]>();
  let totalPendingBytes = 0;

  interface StoredPushSubscription {
    subscription: ValidPushSubscription;
    updatedAt: number;
  }

  interface StoredFcmToken {
    token: string;
    updatedAt: number;
  }

  const FCM_TOKEN_RE = /^[A-Za-z0-9:_-]{32,4096}$/;
  function isValidFcmToken(value: unknown): value is string {
    return typeof value === 'string' && FCM_TOKEN_RE.test(value);
  }

  const PUSH_SUB_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const PUSH_COOLDOWN_MS = 3000;
  const MAX_PUSH_SUBS_PER_TARGET = 5;
  const MAX_PUSH_TARGETS_PER_REQ = 200;
  const BLIND_PUSH_PAYLOAD = JSON.stringify({ v: 1, kind: 'blind-activity' });

  const pushSubscriptionsByTarget = new Map<string, Map<string, StoredPushSubscription>>();
  const pushLastSentByEndpoint = new Map<string, number>();
  const fcmTokensByTarget = new Map<string, Map<string, StoredFcmToken>>();
  const fcmLastSentByToken = new Map<string, number>();

  const STATE_FILE_PRIMARY = path.resolve(__dirname, '.selo-relay-state.json');
  const STATE_FILE_FALLBACK = '/tmp/.selo-relay-state.json';
  let activeStateFile = STATE_FILE_PRIMARY;
  let persistTimer: NodeJS.Timeout | null = null;

  interface PersistedRelayState {
    v: number;
    directory: Array<[string, DirectoryEntry]>;
    registeredNames?: Array<[string, RegisteredNameEntry]>;
    pendingMessages: Array<[string, QueuedRelayMessage[]]>;
    pendingSealedMessages: Array<[string, QueuedSealedMessage[]]>;
    pendingHandshakes: Array<[string, QueuedHandshake[]]>;
    pendingAcks: Array<[string, QueuedAck[]]>;
    pushSubscriptions: Array<[string, Array<[string, StoredPushSubscription]>]>;
    fcmTokens?: Array<[string, Array<[string, StoredFcmToken]>]>;
    zkVaults?: Array<[string, ZkVaultEntry]>;
  }

  function normalizeUniqueNameKey(name: string): string {
    return name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function suggestAvailableUniqueName(baseName: string): string {
    const clean = sanitizeDisplayName(baseName).slice(0, 26) || 'Selo';
    for (let i = 1; i <= 999; i++) {
      const candidate = `${clean}${i}`.slice(0, 32);
      if (!registeredNames.has(normalizeUniqueNameKey(candidate))) {
        return candidate;
      }
    }
    return `${clean.slice(0, 24)}_${crypto.randomBytes(2).toString('hex')}`;
  }

  function samePublicKeyJwk(a: PublicKeyJwk, b: PublicKeyJwk): boolean {
    return a.kty === b.kty && a.crv === b.crv && a.x === b.x && a.y === b.y;
  }

  function reserveUniqueName(
    peerId: string,
    rawName: unknown,
    publicKeyJwk: PublicKeyJwk
  ): { ok: true; displayName: string } | { ok: false; displayName: string; suggestion: string; error: string } {
    const displayName = sanitizeDisplayName(rawName);
    const key = normalizeUniqueNameKey(displayName);
    if (key.length < 2) {
      return {
        ok: false,
        displayName,
        suggestion: suggestAvailableUniqueName(displayName || 'Selo'),
        error: 'Digite um nome com pelo menos 2 caracteres.',
      };
    }

    const existing = registeredNames.get(key);
    if (existing && existing.peerId !== peerId) {
      const suggestion = suggestAvailableUniqueName(displayName);
      return {
        ok: false,
        displayName,
        suggestion,
        error: `O nome "${displayName}" já está registrado no servidor. Escolha outro (ex: ${suggestion}).`,
      };
    }

    const prevKey = peerIdToNameKey.get(peerId);
    if (prevKey && prevKey !== key) {
      const prevEntry = registeredNames.get(prevKey);
      if (prevEntry && prevEntry.peerId === peerId) {
        registeredNames.delete(prevKey);
      }
    }

    registeredNames.set(key, {
      peerId,
      displayName,
      publicKeyJwk,
      updatedAt: Date.now(),
    });
    peerIdToNameKey.set(peerId, key);
    schedulePersistState();
    return { ok: true, displayName };
  }

  let isAsyncPersistRunning = false;
  let pendingAsyncPersist = false;
  let firestoreWritePromise: Promise<boolean> | null = null;
  let lastFirestoreRetryAt = 0;

  function buildRelayStateJson(): string {
    const payload: PersistedRelayState = {
      v: 2,
      directory: Array.from(directory.entries()),
      registeredNames: Array.from(registeredNames.entries()),
      pendingMessages: Array.from(pendingMessages.entries()),
      pendingSealedMessages: Array.from(pendingSealedMessages.entries()),
      pendingHandshakes: Array.from(pendingHandshakes.entries()),
      pendingAcks: Array.from(pendingAcks.entries()),
      pushSubscriptions: Array.from(pushSubscriptionsByTarget.entries()).map(([k, map]) => [
        k,
        Array.from(map.entries()),
      ]),
      fcmTokens: Array.from(fcmTokensByTarget.entries()).map(([k, map]) => [
        k,
        Array.from(map.entries()),
      ]),
      zkVaults: firestoreStatus === 'ok' ? [] : Array.from(zkVaults.entries()),
    };
    return JSON.stringify(payload);
  }

  function writeRelayStateSync() {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    const json = buildRelayStateJson();
    for (const candidate of [activeStateFile, STATE_FILE_FALLBACK]) {
      try {
        const tmpFile = `${candidate}.tmp`;
        fs.writeFileSync(tmpFile, json, { encoding: 'utf8', mode: 0o600 });
        fs.renameSync(tmpFile, candidate);
        activeStateFile = candidate;
        return;
      } catch {
        // Try fallback path
      }
    }
  }

  async function writeRelayStateToFirestore(json: string): Promise<boolean> {
    if (!fcmConfig || !stateEncryptionKey) return false;
    // Avoid hammering Firestore if the database hasn't been created yet.
    const now = Date.now();
    if (firestoreStatus === 'pending_setup' && now - lastFirestoreRetryAt < 60_000) {
      return false;
    }
    lastFirestoreRetryAt = now;

    const accessToken = await getFirestoreAccessToken();
    if (!accessToken) {
      if (firestoreStatus !== 'pending_setup') firestoreStatus = 'permission_denied';
      return false;
    }

    const encryptedState = encryptStateForFirestore(json);
    if (!encryptedState) return false;

    const chunks: string[] = [];
    for (let i = 0; i < encryptedState.length; i += FIRESTORE_CHUNK_CHARS) {
      chunks.push(encryptedState.slice(i, i + FIRESTORE_CHUNK_CHARS));
    }
    if (chunks.length === 0) chunks.push('');
    // Safety cap: keep under ~10MB encrypted snapshot.
    if (chunks.length > 16) return false;

    try {
      for (let i = 0; i < chunks.length; i++) {
        const res = await fetch(getFirestoreDocUrl(`state_${i}`), {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              v: { integerValue: '1' },
              updatedAt: { integerValue: String(now) },
              enc: { stringValue: chunks[i] },
            },
          }),
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          firestoreStatus = classifyFirestoreError(res.status, errText);
          return false;
        }
      }

      // Delete any stale trailing chunks when state shrinks.
      for (let i = chunks.length; i < lastWrittenFirestoreChunkCount; i++) {
        await fetch(getFirestoreDocUrl(`state_${i}`), {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(5_000),
        }).catch(() => {});
      }

      if (!firestoreMetaWritten || chunks.length !== lastWrittenFirestoreChunkCount) {
        const metaPayload = JSON.stringify({
          v: 1,
          chunkCount: chunks.length,
          vapidPublicKey: vapidConfig.publicKey,
          vapidPrivateKey: vapidConfig.privateKey,
          pollTokenSecretHex: pollTokenSecret.toString('hex'),
        });
        const encMeta = encryptStateForFirestore(metaPayload);
        if (!encMeta) return false;
        const metaRes = await fetch(getFirestoreDocUrl('meta'), {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              v: { integerValue: '1' },
              updatedAt: { integerValue: String(now) },
              enc: { stringValue: encMeta },
            },
          }),
          signal: AbortSignal.timeout(8_000),
        });
        if (!metaRes.ok) {
          const errText = await metaRes.text().catch(() => '');
          firestoreStatus = classifyFirestoreError(metaRes.status, errText);
          return false;
        }
        firestoreMetaWritten = true;
      }

      lastWrittenFirestoreChunkCount = chunks.length;
      firestoreStatus = 'ok';
      return true;
    } catch {
      if (firestoreStatus !== 'pending_setup') firestoreStatus = 'error';
      return false;
    }
  }

  async function writeRelayStateAsync(): Promise<void> {
    if (isAsyncPersistRunning) {
      pendingAsyncPersist = true;
      if (firestoreWritePromise) await firestoreWritePromise.catch(() => {});
      return;
    }
    isAsyncPersistRunning = true;
    try {
      const json = buildRelayStateJson();
      let wroteLocal = false;
      for (const candidate of [activeStateFile, STATE_FILE_FALLBACK]) {
        try {
          const tmpFile = `${candidate}.tmp`;
          await fs.promises.writeFile(tmpFile, json, { encoding: 'utf8', mode: 0o600 });
          await fs.promises.rename(tmpFile, candidate);
          activeStateFile = candidate;
          wroteLocal = true;
          break;
        } catch {
          // Try fallback path
        }
      }
      if (fcmConfig && stateEncryptionKey) {
        const p = writeRelayStateToFirestore(json).then((ok) => ok);
        firestoreWritePromise = p;
        await p;
        firestoreWritePromise = null;
      }
      void wroteLocal;
    } finally {
      isAsyncPersistRunning = false;
      if (pendingAsyncPersist) {
        pendingAsyncPersist = false;
        schedulePersistState();
      }
    }
  }

  async function persistStateNow(): Promise<void> {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    await writeRelayStateAsync();
    // If a write happened while the previous flush was finishing, flush the latest snapshot once more.
    if (isAsyncPersistRunning || pendingAsyncPersist) {
      await new Promise((r) => setTimeout(r, 25));
      await writeRelayStateAsync();
    }
  }

  function schedulePersistState() {
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void writeRelayStateAsync();
    }, 250);
    persistTimer.unref();
  }

  function applyParsedRelayState(parsed: Partial<PersistedRelayState>) {
    if (!parsed || (parsed.v !== 1 && parsed.v !== 2)) return;
    const now = Date.now();
    if (Array.isArray(parsed.directory)) {
      for (const [k, v] of parsed.directory) {
        if (isValidPeerId(k) && v && isValidPublicKeyJwk(v.publicKeyJwk)) {
          directory.set(k, v);
        }
      }
    }
    if (Array.isArray(parsed.registeredNames)) {
      for (const [nameKey, entry] of parsed.registeredNames) {
        if (
          typeof nameKey === 'string' &&
          nameKey.length >= 2 &&
          entry &&
          isValidPeerId(entry.peerId) &&
          isValidPublicKeyJwk(entry.publicKeyJwk)
        ) {
          registeredNames.set(nameKey, entry);
          peerIdToNameKey.set(entry.peerId, nameKey);
        }
      }
    } else {
      for (const entry of directory.values()) {
        const key = normalizeUniqueNameKey(entry.displayName);
        if (key.length >= 2 && !registeredNames.has(key) && !peerIdToNameKey.has(entry.peerId)) {
          registeredNames.set(key, {
            peerId: entry.peerId,
            displayName: sanitizeDisplayName(entry.displayName),
            publicKeyJwk: entry.publicKeyJwk,
            updatedAt: entry.lastSeenAt || now,
          });
          peerIdToNameKey.set(entry.peerId, key);
        }
      }
    }
    if (Array.isArray(parsed.pendingMessages)) {
      for (const [k, list] of parsed.pendingMessages) {
        if (isValidPeerId(k) && Array.isArray(list)) {
          const valid = list.filter((m) => m && m.expiresAt > now);
          if (valid.length > 0) {
            pendingMessages.set(k, valid);
            for (const m of valid) totalPendingBytes += m.byteSize || 0;
          }
        }
      }
    }
    if (Array.isArray(parsed.pendingSealedMessages)) {
      for (const [k, list] of parsed.pendingSealedMessages) {
        if (isValidPeerId(k) && Array.isArray(list)) {
          const valid = list.filter((m) => m && m.expiresAt > now);
          if (valid.length > 0) {
            pendingSealedMessages.set(k, valid);
            for (const m of valid) totalPendingBytes += m.byteSize || 0;
          }
        }
      }
    }
    if (Array.isArray(parsed.pendingHandshakes)) {
      for (const [k, list] of parsed.pendingHandshakes) {
        if (isValidPeerId(k) && Array.isArray(list)) {
          const valid = list.filter((h) => h && h.expiresAt > now);
          if (valid.length > 0) pendingHandshakes.set(k, valid);
        }
      }
    }
    if (Array.isArray(parsed.pendingAcks)) {
      for (const [k, list] of parsed.pendingAcks) {
        if (isValidPeerId(k) && Array.isArray(list)) {
          const valid = list.filter((a) => a && a.expiresAt > now);
          if (valid.length > 0) pendingAcks.set(k, valid);
        }
      }
    }
    if (Array.isArray(parsed.pushSubscriptions)) {
      for (const [targetId, entries] of parsed.pushSubscriptions) {
        if (!isValidPeerId(targetId) || !Array.isArray(entries)) continue;
        const subMap = new Map<string, StoredPushSubscription>();
        for (const [ep, stored] of entries) {
          if (
            typeof ep === 'string' &&
            stored &&
            stored.updatedAt + PUSH_SUB_TTL_MS > now &&
            parseValidPushSubscription(stored.subscription)
          ) {
            subMap.set(ep, stored);
          }
        }
        if (subMap.size > 0) pushSubscriptionsByTarget.set(targetId, subMap);
      }
    }
    if (Array.isArray(parsed.fcmTokens)) {
      for (const [targetId, entries] of parsed.fcmTokens) {
        if (!isValidPeerId(targetId) || !Array.isArray(entries)) continue;
        const tokMap = new Map<string, StoredFcmToken>();
        for (const [tok, stored] of entries) {
          if (
            isValidFcmToken(tok) &&
            stored &&
            typeof stored.updatedAt === 'number' &&
            stored.updatedAt + PUSH_SUB_TTL_MS > now
          ) {
            tokMap.set(tok, { token: tok, updatedAt: stored.updatedAt });
          }
        }
        if (tokMap.size > 0) fcmTokensByTarget.set(targetId, tokMap);
      }
    }
    if (Array.isArray(parsed.zkVaults)) {
      for (const [k, v] of parsed.zkVaults) {
        if (
          ZK_VAULT_ID_RE.test(k) &&
          v &&
          typeof v.authHash === 'string' &&
          ZK_AUTH_TOKEN_RE.test(v.authHash) &&
          typeof v.blob === 'string' &&
          v.blob.length >= 40 &&
          v.blob.length <= MAX_ZK_VAULT_BLOB_CHARS
        ) {
          zkVaults.set(k, {
            authHash: v.authHash,
            blob: v.blob,
            size: v.blob.length,
            updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : now,
          });
        }
      }
    }
  }

  function clearRelayStateMapsForReload() {
    directory.clear();
    registeredNames.clear();
    peerIdToNameKey.clear();
    pendingMessages.clear();
    pendingSealedMessages.clear();
    pendingHandshakes.clear();
    pendingAcks.clear();
    pushSubscriptionsByTarget.clear();
    fcmTokensByTarget.clear();
    zkVaults.clear();
    totalPendingBytes = 0;
  }

  function loadRelayStateSync() {
    const candidates = [STATE_FILE_PRIMARY, STATE_FILE_FALLBACK];
    for (const candidate of candidates) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const raw = fs.readFileSync(candidate, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedRelayState>;
        if (!parsed || (parsed.v !== 1 && parsed.v !== 2)) continue;
        activeStateFile = candidate;
        applyParsedRelayState(parsed);
        break;
      } catch {
        // Ignore corrupt/unreadable state file
      }
    }
  }

  async function loadRelayStateFromFirestore(): Promise<void> {
    if (!fcmConfig || !stateEncryptionKey) {
      firestoreStatus = 'disabled';
      return;
    }
    const accessToken = await getFirestoreAccessToken();
    if (!accessToken) {
      firestoreStatus = 'permission_denied';
      return;
    }

    try {
      const metaRes = await fetch(getFirestoreDocUrl('meta'), {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(6_000),
      });

      if (!metaRes.ok) {
        const errText = await metaRes.text().catch(() => '');
        if (metaRes.status === 404 && !(errText.toLowerCase().includes('database') && errText.toLowerCase().includes('does not exist'))) {
          // Database exists, first boot — seed encrypted state + meta immediately!
          firestoreStatus = 'ok';
          await writeRelayStateToFirestore(buildRelayStateJson());
          return;
        }
        firestoreStatus = classifyFirestoreError(metaRes.status, errText);
        return;
      }

      firestoreStatus = 'ok';
      const metaJson = (await metaRes.json().catch(() => null)) as {
        fields?: { enc?: { stringValue?: string } };
      } | null;
      const encMeta = metaJson?.fields?.enc?.stringValue || '';
      const decMeta = encMeta ? decryptStateFromFirestore(encMeta) : null;
      if (!decMeta) {
        await writeRelayStateToFirestore(buildRelayStateJson());
        return;
      }

      const meta = JSON.parse(decMeta) as {
        chunkCount?: number;
        vapidPublicKey?: string;
        vapidPrivateKey?: string;
        pollTokenSecretHex?: string;
      };
      if (
        !hasExplicitVapidKeys &&
        typeof meta.vapidPublicKey === 'string' &&
        meta.vapidPublicKey.length > 30 &&
        typeof meta.vapidPrivateKey === 'string' &&
        meta.vapidPrivateKey.length > 20
      ) {
        vapidConfig = {
          publicKey: meta.vapidPublicKey,
          privateKey: meta.vapidPrivateKey,
          subject: vapidConfig.subject,
        };
        webpush.setVapidDetails(vapidConfig.subject, vapidConfig.publicKey, vapidConfig.privateKey);
      }
      if (
        !hasExplicitPollSecret &&
        typeof meta.pollTokenSecretHex === 'string' &&
        /^[0-9a-f]{64}$/i.test(meta.pollTokenSecretHex)
      ) {
        pollTokenSecret = Buffer.from(meta.pollTokenSecretHex, 'hex');
      }
      firestoreMetaWritten = true;

      const chunkCount = typeof meta.chunkCount === 'number' && meta.chunkCount > 0 && meta.chunkCount <= 16 ? meta.chunkCount : 0;
      lastWrittenFirestoreChunkCount = chunkCount;
      if (chunkCount === 0) return;

      const parts: string[] = [];
      for (let i = 0; i < chunkCount; i++) {
        const chunkRes = await fetch(getFirestoreDocUrl(`state_${i}`), {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(6_000),
        });
        if (!chunkRes.ok) return;
        const chunkJson = (await chunkRes.json().catch(() => null)) as {
          fields?: { enc?: { stringValue?: string } };
        } | null;
        const encPart = chunkJson?.fields?.enc?.stringValue || '';
        if (!encPart) return;
        parts.push(encPart);
      }

      const decrypted = decryptStateFromFirestore(parts.join(''));
      if (!decrypted) return;
      const parsed = JSON.parse(decrypted) as Partial<PersistedRelayState>;
      if (!parsed || (parsed.v !== 1 && parsed.v !== 2)) return;
      clearRelayStateMapsForReload();
      applyParsedRelayState(parsed);
      // Migrate any legacy vaults from shared state snapshot into dedicated individual Firestore vault docs
      if (Array.isArray(parsed.zkVaults) && parsed.zkVaults.length > 0) {
        let migratedAny = false;
        for (const [k, v] of parsed.zkVaults) {
          if (
            ZK_VAULT_ID_RE.test(k) &&
            v &&
            typeof v.authHash === 'string' &&
            ZK_AUTH_TOKEN_RE.test(v.authHash) &&
            typeof v.blob === 'string'
          ) {
            const res = await saveZkVaultToFirestore(k, {
              authHash: v.authHash,
              blob: v.blob,
              size: v.blob.length,
              updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : Date.now(),
            });
            if (res === 'ok') migratedAny = true;
          }
        }
        if (migratedAny) {
          schedulePersistState();
        }
      }
    } catch {
      if (firestoreStatus !== 'pending_setup') firestoreStatus = 'error';
    }
  }

  loadRelayStateSync();
  await loadRelayStateFromFirestore();

  function removePushEndpointEverywhere(endpoint: string): boolean {
    let changed = false;
    for (const [targetId, subs] of pushSubscriptionsByTarget.entries()) {
      if (subs.delete(endpoint)) {
        changed = true;
        if (subs.size === 0) {
          pushSubscriptionsByTarget.delete(targetId);
        }
      }
    }
    pushLastSentByEndpoint.delete(endpoint);
    if (changed) schedulePersistState();
    return changed;
  }

  function removeFcmTokenEverywhere(token: string): boolean {
    let changed = false;
    for (const [targetId, tokens] of fcmTokensByTarget.entries()) {
      if (tokens.delete(token)) {
        changed = true;
        if (tokens.size === 0) {
          fcmTokensByTarget.delete(targetId);
        }
      }
    }
    fcmLastSentByToken.delete(token);
    if (changed) schedulePersistState();
    return changed;
  }

  app.post('/api/push/subscribe', rateLimitPush, async (req, res) => {
    const body = req.body as {
      subscription?: unknown;
      targets?: unknown;
      nonce?: unknown;
      targetProofs?: unknown;
    } | undefined;
    const validSub = parseValidPushSubscription(body?.subscription);
    if (!validSub) {
      res.status(400).json({ error: 'Assinatura Push inválida.' });
      return;
    }

    const rawTargets = Array.isArray(body?.targets) ? body.targets : [];
    const targetSet = new Set<string>();
    const seloTargets: string[] = [];
    for (const item of rawTargets) {
      if (isValidPeerId(item)) {
        targetSet.add(item);
        if (isSeloPeerId(item)) seloTargets.push(item);
        if (targetSet.size >= MAX_PUSH_TARGETS_PER_REQ) break;
      }
    }
    if (targetSet.size === 0) {
      res.status(400).json({ error: 'Nenhum identificador de entrega válido.' });
      return;
    }

    if (seloTargets.length > 0) {
      if (!consumeHttpChallenge(body?.nonce)) {
        recordServerSecurityEvent(
          {
            type: 'CRYPTO_HANDSHAKE_ATTEMPT',
            severity: 'high',
            source: maskIpTag(getClientIp(req)),
            description: 'Registro Push rejeitado por desafio criptográfico inválido ou expirado.',
            mitigationAction: 'Requisição bloqueada com HTTP 403.',
          },
          `auth-push:${getClientIp(req)}`
        );
        res.status(403).json({ error: 'Desafio criptográfico expirado ou ausente para registro Push.' });
        return;
      }
      const proofs =
        body?.targetProofs && typeof body.targetProofs === 'object'
          ? (body.targetProofs as Record<string, { publicKeyJwk?: unknown; proof?: unknown }>)
          : {};
      for (const seloId of seloTargets) {
        const entry = proofs[seloId];
        if (
          !entry ||
          !isValidPublicKeyJwk(entry.publicKeyJwk) ||
          derivePeerIdFromPublicKeyJwk(entry.publicKeyJwk) !== seloId ||
          !verifyRelayAuthProof(entry.publicKeyJwk, body?.nonce, seloId, entry.proof)
        ) {
          recordServerSecurityEvent(
            {
              type: 'CRYPTO_HANDSHAKE_ATTEMPT',
              severity: 'high',
              source: maskIpTag(getClientIp(req)),
              description: 'Assinatura ECDSA inválida detectada no registro Push.',
              mitigationAction: 'Tentativa não autenticada bloqueada com HTTP 403.',
            },
            `auth-push-sig:${getClientIp(req)}`
          );
          res.status(403).json({ error: 'Assinatura criptográfica inválida para identificador Push.' });
          return;
        }
      }
    }

    const now = Date.now();
    // Replace previous target bindings for this exact endpoint
    for (const [targetId, subs] of pushSubscriptionsByTarget.entries()) {
      if (!targetSet.has(targetId) && subs.delete(validSub.endpoint) && subs.size === 0) {
        pushSubscriptionsByTarget.delete(targetId);
      }
    }

    for (const targetId of targetSet) {
      let subs = pushSubscriptionsByTarget.get(targetId);
      if (!subs) {
        subs = new Map();
        pushSubscriptionsByTarget.set(targetId, subs);
      }
      if (!subs.has(validSub.endpoint) && subs.size >= MAX_PUSH_SUBS_PER_TARGET) {
        const oldestEndpoint = subs.keys().next().value;
        if (oldestEndpoint) subs.delete(oldestEndpoint);
      }
      subs.set(validSub.endpoint, { subscription: validSub, updatedAt: now });
    }

    await persistStateNow();
    res.json({ ok: true, count: targetSet.size, persisted: firestoreStatus === 'ok' });
  });

  app.post('/api/push/unsubscribe', rateLimitPush, async (req, res) => {
    const body = req.body as { endpoint?: unknown } | undefined;
    if (
      typeof body?.endpoint !== 'string' ||
      body.endpoint.length > 2048 ||
      !body.endpoint.startsWith('https://')
    ) {
      res.status(400).json({ error: 'Endpoint inválido.' });
      return;
    }
    if (removePushEndpointEverywhere(body.endpoint)) {
      await persistStateNow();
    }
    res.json({ ok: true });
  });

  app.post('/api/push/fcm/register', rateLimitPush, async (req, res) => {
    const body = req.body as {
      token?: unknown;
      targets?: unknown;
      nonce?: unknown;
      targetProofs?: unknown;
    } | undefined;
    if (!isValidFcmToken(body?.token)) {
      res.status(400).json({ error: 'Token FCM inválido.' });
      return;
    }
    const token = body.token;
    const rawTargets = Array.isArray(body?.targets) ? body.targets : [];
    const targetSet = new Set<string>();
    const seloTargets: string[] = [];
    for (const item of rawTargets) {
      if (isValidPeerId(item)) {
        targetSet.add(item);
        if (isSeloPeerId(item)) seloTargets.push(item);
        if (targetSet.size >= MAX_PUSH_TARGETS_PER_REQ) break;
      }
    }
    if (targetSet.size === 0) {
      res.status(400).json({ error: 'Nenhum identificador de entrega válido.' });
      return;
    }
    if (seloTargets.length > 0) {
      if (!consumeHttpChallenge(body?.nonce)) {
        res.status(403).json({ error: 'Desafio criptográfico expirado ou ausente para registro FCM.' });
        return;
      }
      const proofs =
        body?.targetProofs && typeof body.targetProofs === 'object'
          ? (body.targetProofs as Record<string, { publicKeyJwk?: unknown; proof?: unknown }>)
          : {};
      for (const seloId of seloTargets) {
        const entry = proofs[seloId];
        if (
          !entry ||
          !isValidPublicKeyJwk(entry.publicKeyJwk) ||
          derivePeerIdFromPublicKeyJwk(entry.publicKeyJwk) !== seloId ||
          !verifyRelayAuthProof(entry.publicKeyJwk, body?.nonce, seloId, entry.proof)
        ) {
          res.status(403).json({ error: 'Assinatura criptográfica inválida para identificador FCM.' });
          return;
        }
      }
    }

    const now = Date.now();
    for (const [targetId, tokens] of fcmTokensByTarget.entries()) {
      if (!targetSet.has(targetId) && tokens.delete(token) && tokens.size === 0) {
        fcmTokensByTarget.delete(targetId);
      }
    }
    for (const targetId of targetSet) {
      let tokens = fcmTokensByTarget.get(targetId);
      if (!tokens) {
        tokens = new Map();
        fcmTokensByTarget.set(targetId, tokens);
      }
      if (!tokens.has(token) && tokens.size >= MAX_PUSH_SUBS_PER_TARGET) {
        const oldest = tokens.keys().next().value;
        if (oldest) tokens.delete(oldest);
      }
      tokens.set(token, { token, updatedAt: now });
    }
    await persistStateNow();
    res.json({
      ok: true,
      count: targetSet.size,
      fcmConfigured: Boolean(fcmConfig),
      persisted: firestoreStatus === 'ok',
    });
  });

  app.post('/api/push/fcm/unregister', rateLimitPush, async (req, res) => {
    const body = req.body as { token?: unknown } | undefined;
    if (!isValidFcmToken(body?.token)) {
      res.status(400).json({ error: 'Token FCM inválido.' });
      return;
    }
    if (removeFcmTokenEverywhere(body.token)) {
      await persistStateNow();
    }
    res.json({ ok: true });
  });

  app.get('/api/names/check', rateLimitNamesCheck, (req, res) => {
    const rawName = typeof req.query.name === 'string' ? req.query.name : '';
    const peerId = typeof req.query.peerId === 'string' ? req.query.peerId : '';
    const clean = sanitizeDisplayName(rawName);
    const key = normalizeUniqueNameKey(clean);
    if (key.length < 2) {
      res.json({
        ok: true,
        available: false,
        displayName: clean,
        suggestion: suggestAvailableUniqueName(clean || 'Selo'),
        reason: 'Digite pelo menos 2 caracteres.',
      });
      return;
    }

    const existing = registeredNames.get(key);
    if (existing && existing.peerId !== peerId) {
      const suggestion = suggestAvailableUniqueName(clean);
      res.json({
        ok: true,
        available: false,
        displayName: clean,
        suggestion,
        reason: `O nome "${clean}" já está em uso no servidor. Experimente "${suggestion}".`,
      });
      return;
    }

    res.json({ ok: true, available: true, displayName: clean });
  });

  app.post('/api/names/register', rateLimitNamesWrite, (req, res) => {
    const body = req.body as {
      peerId?: unknown;
      displayName?: unknown;
      publicKeyJwk?: unknown;
      nonce?: unknown;
      authProof?: unknown;
    } | undefined;
    if (!isSeloPeerId(body?.peerId) || !isValidPublicKeyJwk(body?.publicKeyJwk)) {
      res.status(400).json({ ok: false, error: 'Identidade inválida para registro de nome.' });
      return;
    }
    if (derivePeerIdFromPublicKeyJwk(body.publicKeyJwk) !== body.peerId) {
      recordServerSecurityEvent(
        {
          type: 'CRYPTO_HANDSHAKE_ATTEMPT',
          severity: 'high',
          source: maskIpTag(getClientIp(req)),
          description: 'Tentativa de registro de nome com ID incompatível com a chave pública.',
          mitigationAction: 'Registro falsificado bloqueado com HTTP 403.',
        },
        `auth-name-id:${getClientIp(req)}`
      );
      res.status(403).json({ ok: false, error: 'Identificador não corresponde à chave pública informada.' });
      return;
    }
    if (
      !consumeHttpChallenge(body.nonce) ||
      !verifyRelayAuthProof(body.publicKeyJwk, body.nonce, body.peerId, body.authProof)
    ) {
      recordServerSecurityEvent(
        {
          type: 'CRYPTO_HANDSHAKE_ATTEMPT',
          severity: 'high',
          source: maskIpTag(getClientIp(req)),
          description: 'Prova criptográfica inválida ou expirada ao registrar nome.',
          mitigationAction: 'Autenticação rejeitada com HTTP 403.',
        },
        `auth-name-proof:${getClientIp(req)}`
      );
      res.status(403).json({ ok: false, error: 'Prova criptográfica de identidade inválida ou expirada.' });
      return;
    }

    const existingDir = directory.get(body.peerId);
    if (existingDir && !samePublicKeyJwk(existingDir.publicKeyJwk, body.publicKeyJwk)) {
      res.status(403).json({ ok: false, error: 'Chave pública não corresponde ao identificador.' });
      return;
    }
    const existingNameKey = peerIdToNameKey.get(body.peerId);
    if (existingNameKey) {
      const owned = registeredNames.get(existingNameKey);
      if (owned && !samePublicKeyJwk(owned.publicKeyJwk, body.publicKeyJwk)) {
        res.status(403).json({ ok: false, error: 'Chave pública não corresponde ao dono deste nome.' });
        return;
      }
    }

    const result = reserveUniqueName(body.peerId, body.displayName, {
      kty: 'EC',
      crv: 'P-256',
      x: body.publicKeyJwk.x,
      y: body.publicKeyJwk.y,
      ext: true,
    });
    if (!result.ok) {
      res.status(409).json({
        ok: false,
        error: result.error,
        suggestion: result.suggestion,
      });
      return;
    }

    // Keep directory synced when peer already exists there
    if (existingDir) {
      existingDir.displayName = result.displayName;
      existingDir.lastSeenAt = Date.now();
    }
    res.json({ ok: true, displayName: result.displayName });
  });

  app.post('/api/relay/poll-token', rateLimitAuth, (req, res) => {
    const body = req.body as {
      targets?: unknown;
      nonce?: unknown;
      targetProofs?: unknown;
    } | undefined;
    if (!consumeHttpChallenge(body?.nonce)) {
      res.status(403).json({ ok: false, error: 'Desafio criptográfico inválido ou expirado.' });
      return;
    }
    const rawTargets = Array.isArray(body?.targets) ? body.targets : [];
    const seloTargets: string[] = [];
    for (const item of rawTargets) {
      if (isSeloPeerId(item)) {
        seloTargets.push(item);
        if (seloTargets.length >= MAX_PUSH_TARGETS_PER_REQ) break;
      }
    }
    const proofs =
      body?.targetProofs && typeof body.targetProofs === 'object'
        ? (body.targetProofs as Record<string, { publicKeyJwk?: unknown; proof?: unknown }>)
        : {};
    const verifiedTargets: string[] = [];
    for (const seloId of seloTargets) {
      const entry = proofs[seloId];
      if (
        entry &&
        isValidPublicKeyJwk(entry.publicKeyJwk) &&
        derivePeerIdFromPublicKeyJwk(entry.publicKeyJwk) === seloId &&
        verifyRelayAuthProof(entry.publicKeyJwk, body?.nonce, seloId, entry.proof)
      ) {
        verifiedTargets.push(seloId);
      }
    }
    if (seloTargets.length > 0 && verifiedTargets.length !== seloTargets.length) {
      res.status(403).json({ ok: false, error: 'Falha ao autenticar identificadores de escuta.' });
      return;
    }
    res.json({ ok: true, pollToken: issueSignedPollToken(verifiedTargets) });
  });

  app.post('/api/relay/pending-check', rateLimitPendingCheck, (req, res) => {
    const { targets, pollToken } = (req.body || {}) as { targets?: unknown; pollToken?: unknown };
    if (!Array.isArray(targets) || targets.length === 0) {
      res.json({ ok: true, count: 0, hasPending: false, incomingCall: null, livePulses: [], pendingInspect: [] });
      return;
    }
    const now = Date.now();
    let totalPending = 0;
    let latestPendingTs = 0;
    let incomingCall: { callId: string; toTargetId: string; sealedPayload: string; timestamp: number } | null = null;
    const cleanTargets: string[] = [];
    const cleanSet = new Set<string>();
    for (const t of targets) {
      if (isValidPeerId(t) && !cleanSet.has(t)) {
        cleanSet.add(t);
        cleanTargets.push(t);
        if (cleanTargets.length >= MAX_PUSH_TARGETS_PER_REQ) break;
      }
    }
    if (cleanTargets.length === 0) {
      res.json({ ok: true, count: 0, latestPendingTs: 0, hasPending: false, incomingCall: null, livePulses: [], pendingInspect: [] });
      return;
    }

    const authorizedSeloSet = verifySignedPollToken(pollToken);
    const hasSeloTargets = cleanTargets.some((t) => isSeloPeerId(t));
    const tokenInvalid =
      hasSeloTargets &&
      cleanTargets.some((t) => isSeloPeerId(t) && !(authorizedSeloSet && authorizedSeloSet.has(t)));
    const isTargetAuthorized = (targetId: string) =>
      isDisposableMailboxId(targetId) || Boolean(authorizedSeloSet && authorizedSeloSet.has(targetId));

    const livePulses: Array<{ id: string; toTargetId: string; envelope: string; timestamp: number }> = [];
    const MAX_INSPECT_ITEMS = 30;
    const MAX_INSPECT_ENVELOPE_CHARS = 32_768;
    const MAX_INSPECT_TOTAL_CHARS = 262_144;
    let inspectCharsUsed = 0;
    let inspectTruncated = false;
    const pendingInspect: Array<
      | { kind: 'handshake'; id: string; ts: number; fromPeerId: string }
      | { kind: 'direct'; id: string; ts: number; fromPeerId: string }
      | { kind: 'sealed'; id: string; ts: number; toTargetId: string; sealedEnvelope: string }
      | { kind: 'unknown'; id: string; ts: number }
    > = [];

    for (const targetId of cleanTargets) {
      const authorized = isTargetAuthorized(targetId);
      if (!authorized) continue;
      recentBackgroundPollTargets.set(targetId, now);
      const sealed = pendingSealedMessages.get(targetId);
      const direct = pendingMessages.get(targetId);
      const handshakes = pendingHandshakes.get(targetId);
      if (sealed && sealed.length > 0) {
        for (const item of sealed) {
          if (item.silent === true) continue;
          totalPending += 1;
          if (item.timestamp > latestPendingTs) latestPendingTs = item.timestamp;
          if (pendingInspect.length >= MAX_INSPECT_ITEMS) {
            inspectTruncated = true;
            continue;
          }
          const env = typeof item.sealedEnvelope === 'string' ? item.sealedEnvelope : '';
          if (
            env.length > 0 &&
            env.length <= MAX_INSPECT_ENVELOPE_CHARS &&
            inspectCharsUsed + env.length <= MAX_INSPECT_TOTAL_CHARS
          ) {
            inspectCharsUsed += env.length;
            pendingInspect.push({
              kind: 'sealed',
              id: item.id,
              ts: item.timestamp,
              toTargetId: item.toTargetId,
              sealedEnvelope: env,
            });
          } else {
            pendingInspect.push({ kind: 'unknown', id: item.id, ts: item.timestamp });
          }
        }
      }
      if (direct && direct.length > 0) {
        for (const item of direct) {
          if (item.silent === true) continue;
          totalPending += 1;
          if (item.timestamp > latestPendingTs) latestPendingTs = item.timestamp;
          if (pendingInspect.length >= MAX_INSPECT_ITEMS) {
            inspectTruncated = true;
            continue;
          }
          pendingInspect.push({
            kind: 'direct',
            id: item.id,
            ts: item.timestamp,
            fromPeerId: item.fromPeerId,
          });
        }
      }
      if (handshakes && handshakes.length > 0) {
        for (const item of handshakes) {
          // Never notify for silent reconnect handshakes or relay:accept responses (no message!)
          if (item.silent === true || item.type === 'relay:accept') continue;
          totalPending += 1;
          if (item.timestamp > latestPendingTs) latestPendingTs = item.timestamp;
          if (pendingInspect.length >= MAX_INSPECT_ITEMS) {
            inspectTruncated = true;
            continue;
          }
          pendingInspect.push({
            kind: 'handshake',
            id: `${item.fromPeerId}:${item.timestamp}`,
            ts: item.timestamp,
            fromPeerId: item.fromPeerId,
          });
        }
      }

      const queuedPulses = pendingLivePulses.get(targetId);
      if (queuedPulses && queuedPulses.length > 0) {
        pendingLivePulses.delete(targetId);
        for (const pulse of queuedPulses) {
          if (pulse.expiresAt > now) {
            livePulses.push({
              id: pulse.id,
              toTargetId: pulse.toTargetId,
              envelope: pulse.envelope,
              timestamp: pulse.timestamp,
            });
          }
        }
      }
    }

    for (const [callId, call] of activeRingingCalls.entries()) {
      if (call.expiresAt <= now) {
        activeRingingCalls.delete(callId);
        continue;
      }
      const matchedTarget = call.targets.find((t) => cleanSet.has(t) && isTargetAuthorized(t));
      if (matchedTarget) {
        incomingCall = {
          callId: call.callId,
          toTargetId: call.toTargetId,
          sealedPayload: call.sealedPayload,
          timestamp: call.timestamp,
        };
        break;
      }
    }

    res.json({
      ok: true,
      count: totalPending,
      latestPendingTs,
      hasPending: totalPending > 0 || incomingCall !== null || livePulses.length > 0,
      incomingCall,
      livePulses,
      pendingInspect: inspectTruncated ? [] : pendingInspect,
      tokenInvalid,
    });
  });


  function foldSearchText(text: string): string {
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function upsertDirectoryEntry(peer: ConnectedPeer) {
    if (!directory.has(peer.peerId) && directory.size >= MAX_DIRECTORY_ENTRIES) {
      const oldestKey = directory.keys().next().value;
      if (oldestKey) directory.delete(oldestKey);
    }
    directory.delete(peer.peerId);
    directory.set(peer.peerId, {
      peerId: peer.peerId,
      displayName: peer.displayName,
      publicKeyJwk: peer.publicKeyJwk,
      lastSeenAt: Date.now(),
    });
    schedulePersistState();
  }

  function pruneExpiredQueues(now = Date.now()) {
    let dirty = false;
    for (const [peerId, entry] of directory.entries()) {
      const isOnline = Boolean(peers.get(peerId)?.ws.readyState === WebSocket.OPEN);
      if (!isOnline && entry.lastSeenAt + DIRECTORY_TTL_MS <= now) {
        directory.delete(peerId);
        dirty = true;
      }
    }
    for (const [peerId, list] of pendingMessages.entries()) {
      const kept: QueuedRelayMessage[] = [];
      for (const item of list) {
        if (item.expiresAt > now) {
          kept.push(item);
        } else {
          totalPendingBytes = Math.max(0, totalPendingBytes - item.byteSize);
          dirty = true;
        }
      }
      if (kept.length > 0) {
        pendingMessages.set(peerId, kept);
      } else {
        pendingMessages.delete(peerId);
      }
    }

    for (const [targetId, list] of pendingSealedMessages.entries()) {
      const kept: QueuedSealedMessage[] = [];
      for (const item of list) {
        if (item.expiresAt > now) {
          kept.push(item);
        } else {
          totalPendingBytes = Math.max(0, totalPendingBytes - item.byteSize);
          dirty = true;
        }
      }
      if (kept.length > 0) {
        pendingSealedMessages.set(targetId, kept);
      } else {
        pendingSealedMessages.delete(targetId);
      }
    }

    for (const [peerId, list] of pendingHandshakes.entries()) {
      const kept = list.filter((item) => item.expiresAt > now);
      if (kept.length !== list.length) dirty = true;
      if (kept.length > 0) {
        pendingHandshakes.set(peerId, kept);
      } else {
        pendingHandshakes.delete(peerId);
      }
    }

    for (const [peerId, list] of pendingAcks.entries()) {
      const kept = list.filter((item) => item.expiresAt > now);
      if (kept.length !== list.length) dirty = true;
      if (kept.length > 0) {
        pendingAcks.set(peerId, kept);
      } else {
        pendingAcks.delete(peerId);
      }
    }

    for (const [targetId, subs] of pushSubscriptionsByTarget.entries()) {
      for (const [endpoint, stored] of subs.entries()) {
        if (stored.updatedAt + PUSH_SUB_TTL_MS <= now) {
          subs.delete(endpoint);
          dirty = true;
        }
      }
      if (subs.size === 0) {
        pushSubscriptionsByTarget.delete(targetId);
      }
    }
    for (const [endpoint, lastSent] of pushLastSentByEndpoint.entries()) {
      if (lastSent + 60_000 <= now) {
        pushLastSentByEndpoint.delete(endpoint);
      }
    }
    for (const [targetId, tokens] of fcmTokensByTarget.entries()) {
      for (const [tok, stored] of tokens.entries()) {
        if (stored.updatedAt + PUSH_SUB_TTL_MS <= now) {
          tokens.delete(tok);
          dirty = true;
        }
      }
      if (tokens.size === 0) {
        fcmTokensByTarget.delete(targetId);
      }
    }
    for (const [tok, lastSent] of fcmLastSentByToken.entries()) {
      if (lastSent + 60_000 <= now) {
        fcmLastSentByToken.delete(tok);
      }
    }
    for (const [callId, call] of activeRingingCalls.entries()) {
      if (call.expiresAt <= now) {
        activeRingingCalls.delete(callId);
      }
    }
    for (const [targetId, lastPoll] of recentBackgroundPollTargets.entries()) {
      if (lastPoll + 5 * 60_000 <= now) {
        recentBackgroundPollTargets.delete(targetId);
      }
    }
    for (const [targetId, list] of pendingLivePulses.entries()) {
      const kept = list.filter((p) => p.expiresAt > now);
      if (kept.length > 0) {
        pendingLivePulses.set(targetId, kept);
      } else {
        pendingLivePulses.delete(targetId);
      }
    }
    if (dirty) schedulePersistState();
  }

  setInterval(() => pruneExpiredQueues(), 10 * 60 * 1000).unref();

  function sendJson(ws: WebSocket, payload: unknown) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload), (err) => {
          if (err) {
            try {
              ws.terminate();
            } catch {
              // Ignore
            }
          }
        });
      } catch {
        try {
          ws.terminate();
        } catch {
          // Ignore
        }
      }
    }
  }

  const unackedDeliveries = new Map<
    string,
    {
      ws: WebSocket;
      sentAt: number;
      probeTimer: NodeJS.Timeout;
      fallbackTimer: NodeJS.Timeout;
      onTimeout: () => void;
      onSuccess?: () => void;
    }
  >();

  function clearUnackedDelivery(msgId: string, isAck = false) {
    const entry = unackedDeliveries.get(msgId);
    if (!entry) return;
    clearTimeout(entry.probeTimer);
    clearTimeout(entry.fallbackTimer);
    unackedDeliveries.delete(msgId);
    if (isAck && entry.onSuccess) {
      try {
        entry.onSuccess();
      } catch {
        // Ignore callback error
      }
    }
  }

  function trackPendingDeliveryAck(
    ws: WebSocket,
    msgId: string,
    onTimeout: () => void,
    onSuccess?: () => void
  ) {
    clearUnackedDelivery(msgId);
    const sentAt = Date.now();
    const probeTimer = setTimeout(() => {
      const entry = unackedDeliveries.get(msgId);
      if (!entry) return;
      const lastAlive = socketLastAlive.get(ws) ?? 0;
      if (lastAlive > sentAt) {
        // Peer already sent pong or app frame after delivery
        return;
      }
      if (ws.readyState !== WebSocket.OPEN) {
        clearUnackedDelivery(msgId);
        onTimeout();
        return;
      }
      try {
        ws.ping();
      } catch {
        clearUnackedDelivery(msgId);
        onTimeout();
      }
    }, 1_100);
    probeTimer.unref();

    const fallbackTimer = setTimeout(() => {
      const entry = unackedDeliveries.get(msgId);
      if (!entry) return;
      unackedDeliveries.delete(msgId);
      clearTimeout(entry.probeTimer);
      const lastAlive = socketLastAlive.get(ws) ?? 0;
      if (lastAlive > sentAt && ws.readyState === WebSocket.OPEN) {
        // Socket proved alive via pong/frame after send
        return;
      }
      try {
        ws.terminate();
      } catch {
        // Ignore
      }
      onTimeout();
    }, 3_000);
    fallbackTimer.unref();

    unackedDeliveries.set(msgId, { ws, sentAt, probeTimer, fallbackTimer, onTimeout, onSuccess });
  }

  function sendJsonWithFallback(
    ws: WebSocket,
    payload: unknown,
    onDelivered: () => void,
    onBroken: () => void
  ) {
    if (ws.readyState !== WebSocket.OPEN) {
      onBroken();
      return;
    }
    try {
      ws.send(JSON.stringify(payload), (err) => {
        if (err) {
          try {
            ws.terminate();
          } catch {
            // Ignore
          }
          onBroken();
        } else {
          onDelivered();
        }
      });
    } catch {
      try {
        ws.terminate();
      } catch {
        // Ignore
      }
      onBroken();
    }
  }

  function isSocketFreshAndOpen(s: WebSocket): boolean {
    if (s.readyState !== WebSocket.OPEN) return false;
    const lastAlive = socketLastAlive.get(s);
    if (lastAlive !== undefined && Date.now() - lastAlive > WS_STALE_TIMEOUT_MS) {
      try {
        s.terminate();
      } catch {
        // Ignore
      }
      return false;
    }
    return true;
  }

  function getTargetSocket(targetId: string): WebSocket | null {
    const direct = peers.get(targetId);
    if (direct && isSocketFreshAndOpen(direct.ws)) {
      return direct.ws;
    }
    const sockets = mailboxToSockets.get(targetId);
    if (sockets) {
      for (const s of sockets) {
        if (isSocketFreshAndOpen(s)) {
          return s;
        }
      }
    }
    return null;
  }

  function isSocketStealthOffline(ws: WebSocket): boolean {
    const pid = socketToPeerId.get(ws);
    if (!pid) return false;
    return Boolean(peers.get(pid)?.presenceHidden);
  }

  function isTargetOnline(targetId: string): boolean {
    const direct = peers.get(targetId);
    if (direct && isSocketFreshAndOpen(direct.ws)) {
      return !direct.presenceHidden;
    }
    const sockets = mailboxToSockets.get(targetId);
    if (sockets) {
      for (const s of sockets) {
        if (isSocketFreshAndOpen(s) && !isSocketStealthOffline(s)) {
          return true;
        }
      }
    }
    return false;
  }

  function sendBlindFcmWakeUp(token: string) {
    if (!fcmConfig) return;
    void (async () => {
      const accessToken = await getFcmAccessToken();
      if (!accessToken) return;
      const endpoint = `https://fcm.googleapis.com/v1/projects/${fcmConfig.projectId}/messages:send`;
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          // Strictly empty zero-knowledge wake-up ping: zero sender, contact, text, or media metadata.
          body: JSON.stringify({
            message: {
              token,
              android: {
                priority: 'HIGH',
                ttl: `${PUSH_TTL_SECONDS}s`,
              },
              data: {
                v: '1',
                kind: 'selo-blind-activity',
              },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status === 404 || res.status === 410) {
          removeFcmTokenEverywhere(token);
        } else if (res.status === 400) {
          const errText = await res.text().catch(() => '');
          if (errText.includes('UNREGISTERED') || errText.includes('INVALID_ARGUMENT')) {
            removeFcmTokenEverywhere(token);
          }
        }
      } catch {
        // Silent retry on next activity event
      }
    })();
  }

  function triggerBlindPush(targetId: string) {
    if (getTargetSocket(targetId) !== null) return;
    const now = Date.now();

    const subs = pushSubscriptionsByTarget.get(targetId);
    if (subs && subs.size > 0) {
      for (const [endpoint, stored] of subs.entries()) {
        const lastSent = pushLastSentByEndpoint.get(endpoint) ?? 0;
        if (now - lastSent < PUSH_COOLDOWN_MS) continue;
        pushLastSentByEndpoint.set(endpoint, now);

        void webpush
          .sendNotification(stored.subscription, BLIND_PUSH_PAYLOAD, {
            TTL: PUSH_TTL_SECONDS,
            urgency: 'high',
          })
          .catch((err: { statusCode?: number }) => {
            if (err && (err.statusCode === 404 || err.statusCode === 410)) {
              removePushEndpointEverywhere(endpoint);
            }
          });
      }
    }

    if (fcmConfig) {
      const fcmTokens = fcmTokensByTarget.get(targetId);
      if (fcmTokens && fcmTokens.size > 0) {
        for (const token of fcmTokens.keys()) {
          const lastSent = fcmLastSentByToken.get(token) ?? 0;
          if (now - lastSent < PUSH_COOLDOWN_MS) continue;
          fcmLastSentByToken.set(token, now);
          sendBlindFcmWakeUp(token);
        }
      }
    }
  }

  function flushSealedForTarget(ws: WebSocket, targetId: string) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const queued = pendingSealedMessages.get(targetId);
    if (!queued || queued.length === 0) return;
    pendingSealedMessages.delete(targetId);
    for (const item of queued) {
      totalPendingBytes = Math.max(0, totalPendingBytes - item.byteSize);
      sendJson(ws, {
        type: 'relay:sealed',
        id: item.id,
        toTargetId: item.toTargetId,
        sealedEnvelope: item.sealedEnvelope,
        timestamp: item.timestamp,
      });
    }
    schedulePersistState();
  }

  function notifyPresence(peerId: string, online: boolean) {
    for (const [ws, watched] of socketWatchList.entries()) {
      if (ws.readyState === WebSocket.OPEN && watched.has(peerId)) {
        sendJson(ws, { type: 'peer:presence', peerId, online });
      }
    }
  }

  function enqueueDeliveryAck(senderPeerId: string, messageId: string) {
    const sender = peers.get(senderPeerId);
    if (sender && sender.ws.readyState === WebSocket.OPEN) {
      sendJson(sender.ws, {
        type: 'relay:ack',
        messageId,
        status: 'delivered',
      });
      return;
    }
    const list = pendingAcks.get(senderPeerId) || [];
    if (list.some((a) => a.messageId === messageId)) return;
    list.push({
      messageId,
      status: 'delivered',
      expiresAt: Date.now() + QUEUE_TTL_MS,
    });
    if (list.length > MAX_PENDING_ACKS_PER_PEER) {
      list.shift();
    }
    pendingAcks.set(senderPeerId, list);
    schedulePersistState();
  }

  function flushQueuedForPeer(peer: ConnectedPeer) {
    const now = Date.now();
    pruneExpiredQueues(now);
    let dirty = false;

    const handshakes = pendingHandshakes.get(peer.peerId);
    if (handshakes && handshakes.length > 0) {
      pendingHandshakes.delete(peer.peerId);
      dirty = true;
      for (const h of handshakes) {
        sendJson(peer.ws, {
          type: h.type,
          fromPeerId: h.fromPeerId,
          fromName: h.fromName,
          fromPublicKeyJwk: h.fromPublicKeyJwk,
          timestamp: h.timestamp,
          ...(h.silent === true || h.type === 'relay:accept' ? { silent: true } : {}),
        });
      }
    }

    const queuedMsgs = pendingMessages.get(peer.peerId);
    if (queuedMsgs && queuedMsgs.length > 0) {
      pendingMessages.delete(peer.peerId);
      dirty = true;
      for (const item of queuedMsgs) {
        totalPendingBytes = Math.max(0, totalPendingBytes - item.byteSize);
        sendJson(peer.ws, {
          type: 'relay:message',
          id: item.id,
          fromPeerId: item.fromPeerId,
          fromName: item.fromName,
          fromPublicKeyJwk: item.fromPublicKeyJwk,
          ciphertext: item.ciphertext,
          iv: item.iv,
          timestamp: item.timestamp,
        });
        enqueueDeliveryAck(item.fromPeerId, item.id);
      }
    }

    const acks = pendingAcks.get(peer.peerId);
    if (acks && acks.length > 0) {
      pendingAcks.delete(peer.peerId);
      dirty = true;
      for (const ack of acks) {
        sendJson(peer.ws, {
          type: 'relay:ack',
          messageId: ack.messageId,
          status: ack.status,
        });
      }
    }

    if (dirty) schedulePersistState();
    flushSealedForTarget(peer.ws, peer.peerId);
    flushRingingCallsForTarget(peer.ws, peer.peerId);
  }

  function flushRingingCallsForTarget(ws: WebSocket, targetId: string) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    for (const [callId, call] of activeRingingCalls.entries()) {
      if (call.expiresAt <= now) {
        activeRingingCalls.delete(callId);
        continue;
      }
      if (!call.targets.includes(targetId)) continue;
      if (call.deliveredSockets.has(ws)) continue;
      call.deliveredSockets.add(ws);
      sendJson(ws, {
        type: 'relay:call',
        callId: call.callId,
        toTargetId: call.toTargetId,
        sealedPayload: call.sealedPayload,
        signalType: call.signalType || 'vcall:offer',
        timestamp: call.timestamp,
      });
    }
  }

  function hasBackgroundWakeCapableTarget(targetIds: string[]): boolean {
    const now = Date.now();
    for (const id of targetIds) {
      const subs = pushSubscriptionsByTarget.get(id);
      if (subs && subs.size > 0) return true;
      const fcm = fcmTokensByTarget.get(id);
      if (fcm && fcm.size > 0) return true;
      const lastPoll = recentBackgroundPollTargets.get(id);
      if (lastPoll && lastPoll + 180_000 > now) return true;
    }
    return false;
  }

  function broadcastDiscoverablePeers() {
    const list = Array.from(peers.values())
      .filter((p) => p.discoverable && p.ws.readyState === WebSocket.OPEN)
      .map((p) => ({
        peerId: p.peerId,
        displayName: p.displayName,
        publicKeyJwk: p.publicKeyJwk,
        connectedAt: p.connectedAt,
      }));

    for (const peer of peers.values()) {
      sendJson(peer.ws, {
        type: 'peers:list',
        peers: list.filter((item) => item.peerId !== peer.peerId),
      });
    }
  }

  const VALID_CALL_SIGNALS = new Set([
    'vcall:offer',
    'vcall:answer',
    'vcall:ice',
    'vcall:hangup',
    'vcall:reject',
    'vcall:busy',
    'vcall:relay-fallback',
    'vcall:frame',
    'vcall:cam-state',
  ]);
  const MAX_VCALL_FRAME_RELAY_BUFFERED_BYTES = 140_000;

  setInterval(() => {
    const now = Date.now();
    for (const client of wss.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const lastAlive = socketLastAlive.get(client) ?? now;
      if (socketPongAlive.get(client) === false || now - lastAlive > WS_STALE_TIMEOUT_MS) {
        try {
          client.terminate();
        } catch {
          // Ignore
        }
        continue;
      }
      socketPongAlive.set(client, false);
      try {
        client.ping();
      } catch {
        try {
          client.terminate();
        } catch {
          // Ignore
        }
      }
    }
  }, WS_HEARTBEAT_INTERVAL_MS).unref();

  wss.on('connection', (ws, req) => {
    req.socket?.setNoDelay?.(true);
    req.socket?.setKeepAlive?.(true, 15_000);
    socketPongAlive.set(ws, true);
    socketLastAlive.set(ws, Date.now());
    ws.on('pong', () => {
      socketPongAlive.set(ws, true);
      socketLastAlive.set(ws, Date.now());
    });
    const challengeNonce = crypto.randomBytes(24).toString('base64url');
    socketChallenges.set(ws, challengeNonce);
    sendJson(ws, {
      type: 'relay:challenge',
      nonce: challengeNonce,
      serverPublicKeyJwk: serverAuthPublicKeyJwk,
    });

    let wsRateCount = 0;
    let wsRateWindowStart = Date.now();
    let wsCallOfferCount = 0;
    let wsCallOfferWindowStart = Date.now();

    ws.on('error', () => {
      // Prevent unhandled socket error crashes on abrupt mobile disconnects
    });
    ws.on('message', (rawData) => {
      const rateNow = Date.now();
      socketPongAlive.set(ws, true);
      socketLastAlive.set(ws, rateNow);
      if (rateNow - wsRateWindowStart > 3000) {
        wsRateWindowStart = rateNow;
        wsRateCount = 1;
      } else {
        wsRateCount += 1;
        if (wsRateCount > 600) {
          const ip = getClientIp(req as unknown as express.Request);
          recordServerSecurityEvent(
            {
              type: 'RATE_LIMIT_TRIGGERED',
              severity: 'high',
              source: `WebSocket · ${maskIpTag(ip)}`,
              description: `Flood no WebSocket interceptado (${wsRateCount} quadros em < 3s).`,
              mitigationAction: 'Quadros excedentes descartados em tempo real pelo relé.',
            },
            `ws-rl:${ip}`
          );
          return;
        }
      }
      let msg: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        if (text.length > 8 * 1024 * 1024) return;
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'ping') {
        sendJson(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (type === 'relay:recv-ack' && typeof msg.id === 'string') {
        clearUnackedDelivery(msg.id, true);
        return;
      }

      // Sealed Sender: processed without requiring or inspecting sender identity
      if (type === 'relay:sealed') {
        if (
          !isValidPeerId(msg.toTargetId) ||
          typeof msg.id !== 'string' ||
          msg.id.length > 80 ||
          typeof msg.sealedEnvelope !== 'string' ||
          (!msg.sealedEnvelope.startsWith('SELO-SS1:') && !msg.sealedEnvelope.startsWith('SELO-SS2:')) ||
          msg.sealedEnvelope.length > 7_800_000
        ) {
          return;
        }

        const msgTs = typeof msg.timestamp === 'number' ? msg.timestamp : Date.now();
        const toTargetId = msg.toTargetId;
        const msgId = msg.id;
        const sealedEnvelope = msg.sealedEnvelope;
        const isSilent = msg.silent === true;

        const queueSealedAndNotify = () => {
          if (msg.ephemeral === true) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'peer_offline',
            });
            return;
          }

          pruneExpiredQueues();
          const list = pendingSealedMessages.get(toTargetId) || [];
          if (list.some((item) => item.id === msgId)) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'queued',
            });
            return;
          }

          const byteSize = sealedEnvelope.length + 128;
          const peerBytes = list.reduce((sum, item) => sum + item.byteSize, 0);
          if (
            list.length >= MAX_PENDING_PER_PEER ||
            peerBytes + byteSize > MAX_PENDING_BYTES_PER_PEER ||
            totalPendingBytes + byteSize > MAX_TOTAL_PENDING_BYTES
          ) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'peer_offline',
            });
            return;
          }

          list.push({
            id: msgId,
            toTargetId,
            sealedEnvelope,
            timestamp: msgTs,
            expiresAt: Date.now() + QUEUE_TTL_MS,
            byteSize,
            ...(isSilent ? { silent: true } : {}),
          });
          pendingSealedMessages.set(toTargetId, list);
          totalPendingBytes += byteSize;
          schedulePersistState();
          if (!isSilent) {
            triggerBlindPush(toTargetId);
          }

          sendJson(ws, {
            type: 'relay:ack',
            messageId: msgId,
            status: 'queued',
          });
        };

        const targetWs = getTargetSocket(toTargetId);
        if (!targetWs) {
          queueSealedAndNotify();
          return;
        }

        sendJsonWithFallback(
          targetWs,
          {
            type: 'relay:sealed',
            id: msgId,
            toTargetId,
            sealedEnvelope,
            timestamp: msgTs,
          },
          () => {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'queued',
            });
            if (msg.ephemeral !== true) {
              trackPendingDeliveryAck(
                targetWs,
                msgId,
                () => {
                  queueSealedAndNotify();
                },
                () => {
                  sendJson(ws, {
                    type: 'relay:ack',
                    messageId: msgId,
                    status: 'delivered',
                  });
                }
              );
            }
          },
          () => {
            queueSealedAndNotify();
          }
        );
        return;
      }

      if (type === 'relay:live-pulse') {
        if (
          !isValidPeerId(msg.toTargetId) ||
          typeof msg.id !== 'string' ||
          msg.id.length > 80 ||
          typeof msg.envelope !== 'string' ||
          !msg.envelope.startsWith('SELO-LP1:') ||
          msg.envelope.length > 1_400_000
        ) {
          return;
        }

        const msgTs = typeof msg.timestamp === 'number' ? msg.timestamp : Date.now();
        const fallbackTarget = isValidPeerId(msg.fallbackToTargetId) ? msg.fallbackToTargetId : undefined;
        const targetWs =
          getTargetSocket(msg.toTargetId) ||
          (fallbackTarget ? getTargetSocket(fallbackTarget) : null);

        if (targetWs) {
          sendJson(targetWs, {
            type: 'relay:live-pulse',
            id: msg.id,
            toTargetId: msg.toTargetId,
            envelope: msg.envelope,
            timestamp: msgTs,
          });
          sendJson(ws, {
            type: 'relay:ack',
            messageId: msg.id,
            status: 'delivered',
          });
          return;
        }

        if (msg.ephemeral === true) {
          sendJson(ws, {
            type: 'relay:ack',
            messageId: msg.id,
            status: 'peer_offline',
          });
          return;
        }

        const now = Date.now();
        const storeTarget = msg.toTargetId;
        const list = (pendingLivePulses.get(storeTarget) || []).filter((p) => p.expiresAt > now);
        if (!list.some((p) => p.id === msg.id)) {
          if (list.length >= 6) {
            list.shift();
          }
          list.push({
            id: msg.id,
            toTargetId: storeTarget,
            envelope: msg.envelope,
            timestamp: msgTs,
            expiresAt: now + 60_000,
          });
          pendingLivePulses.set(storeTarget, list);
        }

        const lastPollPrimary = recentBackgroundPollTargets.get(storeTarget) ?? 0;
        const lastPollFallback = fallbackTarget ? recentBackgroundPollTargets.get(fallbackTarget) ?? 0 : 0;
        const hasRecentNativePoller = Math.max(lastPollPrimary, lastPollFallback) + 20_000 > now;
        if (!hasRecentNativePoller) {
          triggerBlindPush(storeTarget);
        }

        sendJson(ws, {
          type: 'relay:ack',
          messageId: msg.id,
          status: 'queued',
        });
        return;
      }

      // Blind Call Signaling: accepts anonymous sockets; carries only opaque SELO-SS* envelopes or AES-GCM video frames (no caller identity/name)
      if (type === 'relay:call') {
        const signalType = msg.signalType;
        if (
          !isValidPeerId(msg.toPeerId) ||
          typeof msg.callId !== 'string' ||
          msg.callId.length < 4 ||
          msg.callId.length > 80 ||
          typeof signalType !== 'string' ||
          !VALID_CALL_SIGNALS.has(signalType)
        ) {
          return;
        }

        let safeSealedPayload: string | undefined;
        let safeFrameData: string | undefined;
        if (signalType === 'vcall:frame') {
          if (
            typeof msg.frameData !== 'string' ||
            msg.frameData.length < 32 ||
            msg.frameData.length > 120_000
          ) {
            return;
          }
          safeFrameData = msg.frameData;
        } else {
          if (
            typeof msg.sealedPayload !== 'string' ||
            (!msg.sealedPayload.startsWith('SELO-SS1:') &&
              !msg.sealedPayload.startsWith('SELO-SS2:')) ||
            msg.sealedPayload.length > 65_536
          ) {
            return;
          }
          safeSealedPayload = msg.sealedPayload;
        }

        const callTargets = Array.from(
          new Set(
            [msg.toPeerId, isValidPeerId(msg.fallbackToPeerId) ? msg.fallbackToPeerId : null].filter(
              (x): x is string => Boolean(x)
            )
          )
        );

        const targetWs =
          getTargetSocket(msg.toPeerId) ||
          (isValidPeerId(msg.fallbackToPeerId) ? getTargetSocket(msg.fallbackToPeerId) : null);

        const isGroupLiveSignal = msg.callId.startsWith('glive_');
        if (!isGroupLiveSignal && signalType === 'vcall:offer' && safeSealedPayload) {
          const offerNow = Date.now();
          if (offerNow - wsCallOfferWindowStart > 10_000) {
            wsCallOfferWindowStart = offerNow;
            wsCallOfferCount = 1;
          } else {
            wsCallOfferCount += 1;
            if (wsCallOfferCount > 6) {
              return;
            }
          }
          const existingOffer = activeRingingCalls.get(msg.callId);
          if (
            existingOffer &&
            existingOffer.expiresAt > offerNow &&
            !existingOffer.targets.some((t) => callTargets.includes(t))
          ) {
            return;
          }
          if (activeRingingCalls.size >= 500) {
            const oldestCall = activeRingingCalls.keys().next().value;
            if (oldestCall) activeRingingCalls.delete(oldestCall);
          }
          const deliveredSockets = new WeakSet<WebSocket>();
          if (targetWs) deliveredSockets.add(targetWs);
          activeRingingCalls.set(msg.callId, {
            callId: msg.callId,
            targets: callTargets,
            toTargetId: msg.toPeerId,
            signalType: 'vcall:offer',
            sealedPayload: safeSealedPayload,
            timestamp: offerNow,
            expiresAt: offerNow + 28_000,
            deliveredSockets,
          });
        } else if (
          !isGroupLiveSignal &&
          (signalType === 'vcall:answer' ||
            signalType === 'vcall:relay-fallback' ||
            signalType === 'vcall:reject' ||
            signalType === 'vcall:hangup' ||
            signalType === 'vcall:busy')
        ) {
          const existingCall = activeRingingCalls.get(msg.callId);
          const authedPeerId = socketToPeerId.get(ws);
          if (
            existingCall &&
            (existingCall.targets.includes(msg.toPeerId) ||
              (authedPeerId &&
                existingCall.targets.some(
                  (t) => t === authedPeerId || socketMailboxes.get(ws)?.has(t)
                )))
          ) {
            activeRingingCalls.delete(msg.callId);
          }
        }

        if (!targetWs) {
          if (!isGroupLiveSignal && signalType === 'vcall:offer') {
            triggerBlindPush(msg.toPeerId);
            if (isValidPeerId(msg.fallbackToPeerId) && msg.fallbackToPeerId !== msg.toPeerId) {
              triggerBlindPush(msg.fallbackToPeerId);
            }
            if (!hasBackgroundWakeCapableTarget(callTargets)) {
              activeRingingCalls.delete(msg.callId);
              sendJson(ws, {
                type: 'relay:call',
                callId: msg.callId,
                signalType: 'vcall:hangup',
                serverOffline: true,
                timestamp: Date.now(),
              });
            }
          }
          return;
        }

        if (signalType === 'vcall:frame' && targetWs.bufferedAmount > MAX_VCALL_FRAME_RELAY_BUFFERED_BYTES) {
          // Drop stale video frames so live video stays crisp and chat stays responsive
          return;
        }

        sendJson(targetWs, {
          type: 'relay:call',
          callId: msg.callId,
          toTargetId: msg.toPeerId,
          signalType,
          ...(safeSealedPayload ? { sealedPayload: safeSealedPayload } : {}),
          ...(safeFrameData ? { frameData: safeFrameData } : {}),
          timestamp: Date.now(),
        });
        return;
      }

      if (type === 'peer:register') {
        if (!isSeloPeerId(msg.peerId) || !isValidPublicKeyJwk(msg.publicKeyJwk)) {
          sendJson(ws, { type: 'error', message: 'Identidade inválida.' });
          return;
        }
        if (derivePeerIdFromPublicKeyJwk(msg.publicKeyJwk) !== msg.peerId) {
          sendJson(ws, { type: 'error', message: 'Chave pública incompatível com o identificador.' });
          return;
        }
        const socketNonce = socketChallenges.get(ws);
        if (
          !socketNonce ||
          !verifyRelayAuthProof(msg.publicKeyJwk, socketNonce, msg.peerId, msg.authProof)
        ) {
          sendJson(ws, { type: 'error', message: 'Falha na autenticação criptográfica da identidade.' });
          return;
        }

        const existingDir = directory.get(msg.peerId);
        if (existingDir && !samePublicKeyJwk(existingDir.publicKeyJwk, msg.publicKeyJwk)) {
          sendJson(ws, { type: 'error', message: 'Chave pública divergente da identidade registrada.' });
          return;
        }

        const existingId = socketToPeerId.get(ws);
        if (existingId && existingId !== msg.peerId) {
          peers.delete(existingId);
          notifyPresence(existingId, false);
        }

        const safeJwk: PublicKeyJwk = {
          kty: 'EC',
          crv: 'P-256',
          x: msg.publicKeyJwk.x,
          y: msg.publicKeyJwk.y,
          ext: true,
        };

        const nameCheck = reserveUniqueName(msg.peerId, msg.displayName, safeJwk);
        const resolvedName = nameCheck.ok
          ? nameCheck.displayName
          : nameCheck.suggestion;

        const peer: ConnectedPeer = {
          ws,
          peerId: msg.peerId,
          displayName: resolvedName,
          publicKeyJwk: safeJwk,
          discoverable: Boolean(msg.discoverable),
          presenceHidden: msg.presenceVisible === false,
          connectedAt: Date.now(),
        };

        peers.set(peer.peerId, peer);
        socketToPeerId.set(ws, peer.peerId);
        if (msg.searchable !== false) {
          upsertDirectoryEntry(peer);
        } else {
          directory.delete(peer.peerId);
        }
        sendJson(ws, {
          type: 'peer:registered',
          peerId: peer.peerId,
          displayName: peer.displayName,
        });
        if (!nameCheck.ok) {
          sendJson(ws, {
            type: 'peer:name_rejected',
            requestedName: nameCheck.displayName,
            suggestedName: nameCheck.suggestion,
            message: nameCheck.error,
          });
        }
        broadcastDiscoverablePeers();
        notifyPresence(peer.peerId, !peer.presenceHidden);
        flushQueuedForPeer(peer);
        return;
      }

      const senderId = socketToPeerId.get(ws);
      if (!senderId) return;
      const sender = peers.get(senderId);
      if (!sender) return;

      if (type === 'peer:mailboxes') {
        const rawBoxes = Array.isArray(msg.mailboxIds) ? msg.mailboxIds : [];
        const rawProofs =
          msg.mailboxProofs && typeof msg.mailboxProofs === 'object'
            ? (msg.mailboxProofs as Record<string, { publicKeyJwk?: unknown; proof?: unknown }>)
            : {};
        const socketNonce = socketChallenges.get(ws);
        const nextSet = new Set<string>();
        for (const item of rawBoxes) {
          if (isSeloPeerId(item)) {
            if (item === sender.peerId) {
              nextSet.add(item);
            } else if (socketNonce) {
              const proofEntry = rawProofs[item];
              if (
                proofEntry &&
                isValidPublicKeyJwk(proofEntry.publicKeyJwk) &&
                derivePeerIdFromPublicKeyJwk(proofEntry.publicKeyJwk) === item &&
                verifyRelayAuthProof(proofEntry.publicKeyJwk, socketNonce, item, proofEntry.proof)
              ) {
                nextSet.add(item);
              }
            }
          } else if (isDisposableMailboxId(item)) {
            const existingSockets = mailboxToSockets.get(item);
            let claimedByOtherPeer = false;
            if (existingSockets) {
              for (const existingWs of existingSockets) {
                const ownerPeerId = socketToPeerId.get(existingWs);
                if (existingWs !== ws && ownerPeerId && ownerPeerId !== sender.peerId && existingWs.readyState === WebSocket.OPEN) {
                  claimedByOtherPeer = true;
                  break;
                }
              }
            }
            if (!claimedByOtherPeer) {
              nextSet.add(item);
            }
          }
          if (nextSet.size >= 200) break;
        }

        const prevSet = socketMailboxes.get(ws) || new Set<string>();
        for (const oldId of prevSet) {
          if (!nextSet.has(oldId)) {
            const setForBox = mailboxToSockets.get(oldId);
            if (setForBox) {
              setForBox.delete(ws);
              if (setForBox.size === 0) {
                mailboxToSockets.delete(oldId);
                notifyPresence(oldId, isTargetOnline(oldId));
              }
            }
          }
        }

        socketMailboxes.set(ws, nextSet);
        for (const boxId of nextSet) {
          let setForBox = mailboxToSockets.get(boxId);
          const wasOffline = !setForBox || setForBox.size === 0;
          if (!setForBox) {
            setForBox = new Set();
            mailboxToSockets.set(boxId, setForBox);
          }
          setForBox.add(ws);
          if (wasOffline && !sender.presenceHidden) {
            notifyPresence(boxId, true);
          }
          flushSealedForTarget(ws, boxId);
          flushRingingCallsForTarget(ws, boxId);
        }
        return;
      }

      if (type === 'peer:presence-mode') {
        const nextHidden = msg.presenceVisible === false;
        if (sender.presenceHidden !== nextHidden) {
          sender.presenceHidden = nextHidden;
          notifyPresence(sender.peerId, !nextHidden);
          const myBoxes = socketMailboxes.get(ws);
          if (myBoxes) {
            for (const boxId of myBoxes) {
              notifyPresence(boxId, isTargetOnline(boxId));
            }
          }
        }
        return;
      }

      if (type === 'peer:discoverable') {
        sender.discoverable = Boolean(msg.discoverable);
        if (typeof msg.displayName === 'string') {
          if (normalizeUniqueNameKey(msg.displayName) !== normalizeUniqueNameKey(sender.displayName)) {
            const nameCheck = reserveUniqueName(sender.peerId, msg.displayName, sender.publicKeyJwk);
            if (nameCheck.ok) {
              sender.displayName = nameCheck.displayName;
              sendJson(ws, { type: 'peer:name_accepted', displayName: nameCheck.displayName });
            } else {
              sendJson(ws, {
                type: 'peer:name_rejected',
                requestedName: nameCheck.displayName,
                suggestedName: nameCheck.suggestion,
                message: nameCheck.error,
              });
            }
          }
        }
        if (typeof msg.searchable === 'boolean') {
          if (msg.searchable) {
            upsertDirectoryEntry(sender);
          } else {
            directory.delete(sender.peerId);
          }
        } else if (directory.has(sender.peerId)) {
          upsertDirectoryEntry(sender);
        }
        broadcastDiscoverablePeers();
        return;
      }

      if (type === 'peers:search') {
        const requestId = typeof msg.requestId === 'string' ? msg.requestId.slice(0, 64) : '';
        const rawQuery = typeof msg.query === 'string' ? msg.query : '';
        const query = foldSearchText(rawQuery).slice(0, 64);
        if (query.length < 2) {
          sendJson(ws, { type: 'peers:search_results', requestId, query, results: [] });
          return;
        }

        const now = Date.now();
        pruneExpiredQueues(now);

        const matches: Array<{
          peerId: string;
          displayName: string;
          publicKeyJwk: PublicKeyJwk;
          online: boolean;
          lastSeenAt: number;
          startsWith: boolean;
        }> = [];

        for (const entry of directory.values()) {
          if (entry.peerId === sender.peerId) continue;
          const foldedName = foldSearchText(entry.displayName);
          const idLower = entry.peerId.toLowerCase();
          if (foldedName.includes(query) || idLower.includes(query)) {
            const activeEntry = peers.get(entry.peerId);
            const isOnline = Boolean(
              activeEntry && activeEntry.ws.readyState === WebSocket.OPEN && !activeEntry.presenceHidden
            );
            matches.push({
              peerId: entry.peerId,
              displayName: entry.displayName,
              publicKeyJwk: entry.publicKeyJwk,
              online: isOnline,
              lastSeenAt: isOnline ? now : entry.lastSeenAt,
              startsWith: foldedName.startsWith(query) || idLower.startsWith(query),
            });
          }
        }

        matches.sort((a, b) => {
          if (a.online !== b.online) return a.online ? -1 : 1;
          if (a.startsWith !== b.startsWith) return a.startsWith ? -1 : 1;
          return b.lastSeenAt - a.lastSeenAt;
        });

        sendJson(ws, {
          type: 'peers:search_results',
          requestId,
          query,
          results: matches.slice(0, 20).map(({ startsWith: _sw, ...rest }) => rest),
        });
        return;
      }

      if (type === 'peers:watch') {
        const rawIds = Array.isArray(msg.peerIds) ? msg.peerIds : [];
        const validSet = new Set<string>();
        for (const item of rawIds) {
          if (isValidPeerId(item)) {
            validSet.add(item);
            if (validSet.size >= 200) break;
          }
        }
        socketWatchList.set(ws, validSet);
        const statuses: Record<string, boolean> = {};
        for (const id of validSet) {
          statuses[id] = isTargetOnline(id);
        }
        sendJson(ws, { type: 'peers:status', statuses });
        return;
      }

      if (type === 'relay:request' || type === 'relay:accept') {
        if (!isValidPeerId(msg.toPeerId)) return;
        const toPeerId = msg.toPeerId;
        const isSilent = msg.silent === true || type === 'relay:accept';
        const queueHandshake = () => {
          const list = pendingHandshakes.get(toPeerId) || [];
          const filtered = list.filter(
            (h) => !(h.fromPeerId === sender.peerId && h.type === type)
          );
          if (filtered.length < MAX_PENDING_HANDSHAKES_PER_PEER) {
            filtered.push({
              type,
              fromPeerId: sender.peerId,
              fromName: sender.displayName,
              fromPublicKeyJwk: sender.publicKeyJwk,
              timestamp: Date.now(),
              expiresAt: Date.now() + QUEUE_TTL_MS,
              ...(isSilent ? { silent: true } : {}),
            });
            pendingHandshakes.set(toPeerId, filtered);
            schedulePersistState();
          }
          if (!isSilent) {
            triggerBlindPush(toPeerId);
          }
          if (typeof msg.requestId === 'string') {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.requestId,
              status: 'queued',
            });
          }
        };

        const target = peers.get(toPeerId);
        if (!target || target.ws.readyState !== WebSocket.OPEN) {
          queueHandshake();
          return;
        }
        try {
          target.ws.send(
            JSON.stringify({
              type,
              fromPeerId: sender.peerId,
              fromName: sender.displayName,
              fromPublicKeyJwk: sender.publicKeyJwk,
              timestamp: Date.now(),
              ...(isSilent ? { silent: true } : {}),
            })
          );
          if (typeof msg.requestId === 'string') {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.requestId,
              status: 'delivered',
            });
          }
        } catch {
          queueHandshake();
        }
        return;
      }

      if (type === 'relay:message') {
        if (
          !isValidPeerId(msg.toPeerId) ||
          typeof msg.id !== 'string' ||
          msg.id.length > 80 ||
          typeof msg.ciphertext !== 'string' ||
          msg.ciphertext.length > 7_500_000 ||
          typeof msg.iv !== 'string' ||
          msg.iv.length > 128
        ) {
          return;
        }

        const msgTs = typeof msg.timestamp === 'number' ? msg.timestamp : Date.now();
        const toPeerId = msg.toPeerId;
        const msgId = msg.id;
        const ciphertext = msg.ciphertext;
        const iv = msg.iv;
        const isSilent = msg.silent === true;

        const queueDirectAndNotify = () => {
          if (msg.ephemeral === true) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'peer_offline',
            });
            return;
          }

          pruneExpiredQueues();
          const list = pendingMessages.get(toPeerId) || [];
          if (list.some((item) => item.id === msgId)) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'queued',
            });
            return;
          }

          const byteSize = ciphertext.length + iv.length + 256;
          const peerBytes = list.reduce((sum, item) => sum + item.byteSize, 0);
          if (
            list.length >= MAX_PENDING_PER_PEER ||
            peerBytes + byteSize > MAX_PENDING_BYTES_PER_PEER ||
            totalPendingBytes + byteSize > MAX_TOTAL_PENDING_BYTES
          ) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'peer_offline',
            });
            return;
          }

          list.push({
            id: msgId,
            fromPeerId: sender.peerId,
            fromName: sender.displayName,
            fromPublicKeyJwk: sender.publicKeyJwk,
            ciphertext,
            iv,
            timestamp: msgTs,
            expiresAt: Date.now() + QUEUE_TTL_MS,
            byteSize,
            ...(isSilent ? { silent: true } : {}),
          });
          pendingMessages.set(toPeerId, list);
          totalPendingBytes += byteSize;
          schedulePersistState();
          if (!isSilent) {
            triggerBlindPush(toPeerId);
          }

          sendJson(ws, {
            type: 'relay:ack',
            messageId: msgId,
            status: 'queued',
          });
        };

        const target = peers.get(toPeerId);
        if (!target || !isSocketFreshAndOpen(target.ws)) {
          queueDirectAndNotify();
          return;
        }

        sendJsonWithFallback(
          target.ws,
          {
            type: 'relay:message',
            id: msgId,
            fromPeerId: sender.peerId,
            fromName: sender.displayName,
            fromPublicKeyJwk: sender.publicKeyJwk,
            ciphertext,
            iv,
            timestamp: msgTs,
          },
          () => {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msgId,
              status: 'queued',
            });
            if (msg.ephemeral !== true) {
              trackPendingDeliveryAck(
                target.ws,
                msgId,
                () => {
                  queueDirectAndNotify();
                },
                () => {
                  sendJson(ws, {
                    type: 'relay:ack',
                    messageId: msgId,
                    status: 'delivered',
                  });
                }
              );
            }
          },
          () => {
            queueDirectAndNotify();
          }
        );
        return;
      }
    });

    ws.on('close', () => {
      for (const [msgId, entry] of unackedDeliveries.entries()) {
        if (entry.ws === ws) {
          clearUnackedDelivery(msgId);
          try {
            entry.onTimeout();
          } catch {
            // Ignore fallback errors on close
          }
        }
      }
      socketChallenges.delete(ws);
      socketWatchList.delete(ws);
      const boxes = socketMailboxes.get(ws);
      if (boxes) {
        socketMailboxes.delete(ws);
        for (const boxId of boxes) {
          const setForBox = mailboxToSockets.get(boxId);
          if (setForBox) {
            setForBox.delete(ws);
            if (setForBox.size === 0) {
              mailboxToSockets.delete(boxId);
              notifyPresence(boxId, isTargetOnline(boxId));
            }
          }
        }
      }
      const peerId = socketToPeerId.get(ws);
      if (peerId) {
        const current = peers.get(peerId);
        if (current && current.ws === ws) {
          const dirEntry = directory.get(peerId);
          if (dirEntry) {
            dirEntry.lastSeenAt = Date.now();
          }
          peers.delete(peerId);
          notifyPresence(peerId, false);
        }
        socketToPeerId.delete(ws);
        broadcastDiscoverablePeers();
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Selo local relay listening on http://0.0.0.0:${PORT}`);
  });

  let shuttingDown = false;
  const handleShutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    writeRelayStateSync();
    void Promise.race([
      persistStateNow(),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]).finally(() => {
      process.exit(0);
    });
  };
  process.once('SIGTERM', handleShutdown);
  process.once('SIGINT', handleShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
