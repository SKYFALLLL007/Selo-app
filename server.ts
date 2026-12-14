import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import { createRequire } from 'module';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import type webpushTypes from 'web-push';
import { WebSocketServer, WebSocket } from 'ws';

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
  connectedAt: number;
}

function isValidPublicKeyJwk(value: unknown): value is PublicKeyJwk {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.kty === 'EC' &&
    obj.crv === 'P-256' &&
    typeof obj.x === 'string' &&
    obj.x.length > 10 &&
    obj.x.length < 200 &&
    typeof obj.y === 'string' &&
    obj.y.length > 10 &&
    obj.y.length < 200
  );
}

interface StoredPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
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
  const server = http.createServer(app);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  const PORT = Number(process.env.PORT) || 3000;

  const vapidConfig = loadOrCreateVapidKeys();
  webpush.setVapidDetails(vapidConfig.subject, vapidConfig.publicKey, vapidConfig.privateKey);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: 'local-relay' });
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({ publicKey: vapidConfig.publicKey });
  });

  const GITHUB_REPO = process.env.SELO_GITHUB_REPO?.trim() || 'SKYFALLLL007/Selo-app';
  const GITHUB_RELEASES_FALLBACK_URL = `https://github.com/${GITHUB_REPO}/releases/tag/latest-apk`;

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

  app.get('/api/ota/manifest', (_req, res) => {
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

    res.json({
      ok: true,
      available: true,
      versionCode: localVer.versionCode,
      versionName: localVer.versionName,
      indexSha256: snapshot.indexSha256,
      bundleHash: snapshot.bundleHash,
      totalBytes: snapshot.totalBytes,
      files: snapshot.files,
    });
  });

  app.get('/api/ota/file', (req, res) => {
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

  async function fetchAssetWithSafeRedirect(
    url: string,
    authToken: string | undefined,
    timeoutMs: number
  ): Promise<globalThis.Response> {
    let currentUrl = url;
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
        const resolved = new URL(nextLocation, currentUrl);
        // Do not send GitHub auth headers to AWS S3 / Azure object storage CDNs on final redirect asset download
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
    if (customUrl && /^https?:\/\//i.test(customUrl)) {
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
          const result: ResolvedApkRelease = {
            versionCode: remoteCode,
            versionName: remoteName,
            sizeBytes: typeof apkAsset.size === 'number' ? apkAsset.size : null,
            sha256: remoteSha256,
            builtAt: remoteBuiltAt,
            directDownloadReady: true,
            downloadUrl: '/api/apk/download',
            fallbackUrl: apkAsset.browser_download_url || GITHUB_RELEASES_FALLBACK_URL,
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
      downloadUrl: '',
      fallbackUrl: GITHUB_RELEASES_FALLBACK_URL,
      needsRepoPublicOrToken,
      sourceType: 'none',
    };
    cachedApkInfo = { fetchedAt: now, data: fallback };
    return fallback;
  }

  app.get('/api/apk/latest', async (_req, res) => {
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

  app.get('/api/apk/download', async (_req, res) => {
    const info = await resolveLatestApkRelease();
    if (!info.directDownloadReady) {
      res.status(404).json({
        error: 'Arquivo Selo.apk ainda não disponível diretamente no servidor.',
        fallbackUrl: info.fallbackUrl,
      });
      return;
    }

    if (info.sourceType === 'local' && info.localFilePath && fs.existsSync(info.localFilePath)) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.download(info.localFilePath, 'Selo.apk');
      return;
    }

    if (!info.upstreamUrl) {
      res.status(404).json({ error: 'Origem do APK não configurada.' });
      return;
    }

    try {
      const upstream = await fetchAssetWithSafeRedirect(
        info.upstreamUrl,
        info.upstreamAuthToken,
        60_000
      );
      if (!upstream.ok || !upstream.body) {
        res.status(502).json({ error: 'Falha ao obter o arquivo Selo.apk no momento.' });
        return;
      }

      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', 'attachment; filename="Selo.apk"');
      res.setHeader('Cache-Control', 'no-store');
      const contentLen = upstream.headers.get('content-length');
      if (contentLen) {
        res.setHeader('Content-Length', contentLen);
      }

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('stream/web').ReadableStream<Uint8Array>
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Tempo esgotado ao baixar Selo.apk.' });
      }
    }
  });

  // WebSocket local-network relay: ephemeral zero-knowledge delivery queue (auto-deleted upon delivery or TTL).
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 8 * 1024 * 1024,
  });

  const QUEUE_TTL_MS = 48 * 60 * 60 * 1000;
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
  }

  interface QueuedHandshake {
    type: 'relay:request' | 'relay:accept';
    fromPeerId: string;
    fromName: string;
    fromPublicKeyJwk: PublicKeyJwk;
    timestamp: number;
    expiresAt: number;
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
  }

  const postsByPeer = new Map<string, DirectoryEntry>();
  const peers = new Map<string, ConnectedPeer>();
  const socketToPeerId = new Map<WebSocket, string>();
  const socketWatchList = new Map<WebSocket, Set<string>>();
  const socketMailboxes = new Map<WebSocket, Set<string>>();
  const mailboxToSockets = new Map<string, Set<WebSocket>>();
  const directory = new Map<string, DirectoryEntry>();
  const pendingMessages = new Map<string, QueuedRelayMessage[]>();
  const pendingSealedMessages = new Map<string, QueuedSealedMessage[]>();
  const pendingHandshakes = new Map<string, QueuedHandshake[]>();
  const pendingAcks = new Map<string, QueuedAck[]>();
  let totalPendingBytes = 0;

  function cleanupExpiredQueues() {
    const now = Date.now();
    for (const [peerId, list] of pendingMessages.entries()) {
      const kept = list.filter((item) => item.expiresAt > now);
      if (kept.length !== list.length) {
        for (const removed of list) {
          if (itemExpired(removed, now)) {
            totalPendingBytes = Math.max(0, totalPendingBytes - removed.byteSize);
          }
        }
      }
      if (kept.length > 0) {
        pendingMessages.set(peerId, kept);
      } else {
        pendingMessages.delete(peerId);
      }
    }
    for (const [targetId, list] of pendingSealedMessages.entries()) {
      const kept = list.filter((item) => item.expiresAt > now);
      if (kept.length > 0) {
        pendingSealedMessages.set(targetId, kept);
      } else {
        pendingSealedMessages.delete(targetId);
      }
    }
    for (const [peerId, list] of pendingHandshakes.entries()) {
      const kept = list.filter((item) => item.expiresAt > now);
      if (kept.length > 0) {
        pendingHandshakes.set(peerId, kept);
      } else {
        pendingHandshakes.delete(peerId);
      }
    }
    for (const [peerId, list] of pendingAcks.entries()) {
      const kept = list.filter((item) => item.expiresAt > now);
      if (kept.length > 0) {
        pendingAcks.set(peerId, kept);
      } else {
        pendingAcks.delete(peerId);
      }
    }
    for (const [endpoint, lastSent] of pushLastSentByEndpoint.entries()) {
      if (now - lastSent > 60 * 60 * 1000) {
        pushLastSentByEndpoint.delete(endpoint);
      }
    }
  }

  function itemExpired(item: QueuedRelayMessage, now: number): boolean {
    return item.expiresAt <= now;
  }

  setInterval(cleanupExpiredQueues, 60_000);

  interface StoredPushSubscription {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  }

  const pushSubscriptionsByTarget = new Map<string, Map<string, StoredPushSubscription>>();
  const pushLastSentByEndpoint = new Map<string, number>();

  function removePushSubscriptionByEndpoint(endpoint: string) {
    for (const [targetId, subs] of pushSubscriptionsByTarget.entries()) {
      if (subs.has(endpoint)) {
        subs.delete(endpoint);
        if (subs.size === 0) {
          pushSubscriptionsByTarget.delete(targetId);
        }
      }
    }
    pushLastSentByEndpoint.delete(endpoint);
  }

  app.post('/api/push/subscribe', (req, res) => {
    const { subscription, targets } = req.body as {
      subscription?: {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
      targets?: string[];
    };
    if (
      !subscription ||
      typeof subscription.endpoint !== 'string' ||
      !subscription.keys ||
      typeof subscription.keys.p256dh !== 'string' ||
      typeof subscription.keys.auth !== 'string' ||
      !Array.isArray(targets) ||
      targets.length === 0
    ) {
      res.status(400).json({ error: 'Assinatura Push ou alvos inválidos.' });
      return;
    }

    const endpoint = subscription.endpoint;
    const p256dh = subscription.keys.p256dh;
    const auth = subscription.keys.auth;

    removePushSubscriptionByEndpoint(endpoint);

    const cleanTargets = targets.filter((t) => typeof t === 'string' && t.length > 0).slice(0, 200);
    for (const targetId of cleanTargets) {
      let subs = pushSubscriptionsByTarget.get(targetId);
      if (!subs) {
        subs = new Map();
        pushSubscriptionsByTarget.set(targetId, subs);
      }
      subs.set(endpoint, {
        endpoint,
        keys: { p256dh, auth },
      });
    }

    res.json({ ok: true, registeredTargets: cleanTargets.length });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const { endpoint } = req.body as { endpoint?: string };
    if (typeof endpoint === 'string' && endpoint) {
      removePushSubscriptionByEndpoint(endpoint);
    }
    res.json({ ok: true });
  });

  app.post('/api/relay/pending-check', (req, res) => {
    const { targets } = req.body as { targets?: string[] };
    if (!Array.isArray(targets) || targets.length === 0) {
      res.json({ ok: true, count: 0, hasPending: false });
      return;
    }

    let totalPending = 0;
    const cleanTargets = targets.filter((t) => typeof t === 'string' && t.length > 0).slice(0, 200);
    for (const targetId of cleanTargets) {
      const sealed = pendingSealedMessages.get(targetId);
      const direct = pendingMessages.get(targetId);
      const handshakes = pendingHandshakes.get(targetId);
      if (sealed && sealed.length > 0) totalPending += sealed.length;
      if (direct && direct.length > 0) totalPending += direct.length;
      if (handshakes && handshakes.length > 0) totalPending += handshakes.length;
    }

    res.json({
      ok: true,
      count: totalPending,
      hasPending: totalPending > 0,
    });
  });

  function triggerBlindPush(targetId: string) {
    const subs = pushSubscriptionsByTarget.get(targetId);
    if (!subs || subs.size === 0) return;
    const now = Date.now();
    for (const [endpoint, sub] of subs.entries()) {
      const lastSent = pushLastSentByEndpoint.get(endpoint) ?? 0;
      if (now - lastSent < 12_000) continue;
      pushLastSentByEndpoint.set(endpoint, now);
      void webpush
        .sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          JSON.stringify({ title: 'Selo', body: 'Nova atividade criptografada aguardando.' }),
          { TTL: 60 }
        )
        .catch((err: unknown) => {
          const statusCode = typeof err === 'object' && err !== null && 'statusCode' in err ? Number((err as { statusCode?: unknown }).statusCode) : 0;
          if (statusCode === 410 || statusCode === 404) {
            removePushSubscriptionByEndpoint(endpoint);
          }
        });
    }
  }

  // Rest of the WS and relay methods...
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

