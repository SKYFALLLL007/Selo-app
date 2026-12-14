import express from 'express';
import fs from 'fs';
import http from 'http';
import { createRequire } from 'module';
import path from 'path';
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

function sanitizeDisplayName(name: unknown): string {
  if (typeof name !== 'string') return 'Anônimo';
  const cleaned = name.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 40);
  return cleaned || 'Anônimo';
}

function isValidPeerId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id);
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

  app.get('/api/youtube/search', async (req, res) => {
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
      const match = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
      if (!match) {
        res.json({ results: [] });
        return;
      }

      const data = JSON.parse(match[1]) as {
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

  interface StoredPushSubscription {
    subscription: ValidPushSubscription;
    updatedAt: number;
  }

  const PUSH_SUB_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const PUSH_COOLDOWN_MS = 3000;
  const MAX_PUSH_SUBS_PER_TARGET = 5;
  const MAX_PUSH_TARGETS_PER_REQ = 200;
  const BLIND_PUSH_PAYLOAD = JSON.stringify({ v: 1, kind: 'blind-activity' });

  const pushSubscriptionsByTarget = new Map<string, Map<string, StoredPushSubscription>>();
  const pushLastSentByEndpoint = new Map<string, number>();

  function removePushEndpointEverywhere(endpoint: string) {
    for (const [targetId, subs] of pushSubscriptionsByTarget.entries()) {
      if (subs.delete(endpoint) && subs.size === 0) {
        pushSubscriptionsByTarget.delete(targetId);
      }
    }
    pushLastSentByEndpoint.delete(endpoint);
  }

  app.post('/api/push/subscribe', (req, res) => {
    const body = req.body as { subscription?: unknown; targets?: unknown } | undefined;
    const validSub = parseValidPushSubscription(body?.subscription);
    if (!validSub) {
      res.status(400).json({ error: 'Assinatura Push inválida.' });
      return;
    }

    const rawTargets = Array.isArray(body?.targets) ? body.targets : [];
    const targetSet = new Set<string>();
    for (const item of rawTargets) {
      if (isValidPeerId(item)) {
        targetSet.add(item);
        if (targetSet.size >= MAX_PUSH_TARGETS_PER_REQ) break;
      }
    }
    if (targetSet.size === 0) {
      res.status(400).json({ error: 'Nenhum identificador de entrega válido.' });
      return;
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

    res.json({ ok: true, count: targetSet.size });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const body = req.body as { endpoint?: unknown } | undefined;
    if (typeof body?.endpoint !== 'string' || body.endpoint.length > 2048) {
      res.status(400).json({ error: 'Endpoint inválido.' });
      return;
    }
    removePushEndpointEverywhere(body.endpoint);
    res.json({ ok: true });
  });

  app.post('/api/relay/pending-check', (req, res) => {
    const body = req.body as { targets?: unknown } | undefined;
    const rawTargets = Array.isArray(body?.targets) ? body.targets : [];
    const targetSet = new Set<string>();
    for (const item of rawTargets) {
      if (isValidPeerId(item)) {
        targetSet.add(item);
        if (targetSet.size >= 200) break;
      }
    }
    if (targetSet.size === 0) {
      res.json({ ok: true, hasPending: false, count: 0 });
      return;
    }

    pruneExpiredQueues();
    let count = 0;
    for (const targetId of targetSet) {
      const sealed = pendingSealedMessages.get(targetId);
      if (sealed && sealed.length > 0) count += sealed.length;
      const direct = pendingMessages.get(targetId);
      if (direct && direct.length > 0) count += direct.length;
      const handshakes = pendingHandshakes.get(targetId);
      if (handshakes && handshakes.length > 0) count += handshakes.length;
    }

    res.json({ ok: true, hasPending: count > 0, count });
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
  }

  function pruneExpiredQueues(now = Date.now()) {
    for (const [peerId, entry] of directory.entries()) {
      const isOnline = Boolean(peers.get(peerId)?.ws.readyState === WebSocket.OPEN);
      if (!isOnline && entry.lastSeenAt + DIRECTORY_TTL_MS <= now) {
        directory.delete(peerId);
      }
    }
    for (const [peerId, list] of pendingMessages.entries()) {
      const kept: QueuedRelayMessage[] = [];
      for (const item of list) {
        if (item.expiresAt > now) {
          kept.push(item);
        } else {
          totalPendingBytes = Math.max(0, totalPendingBytes - item.byteSize);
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

    for (const [targetId, subs] of pushSubscriptionsByTarget.entries()) {
      for (const [endpoint, stored] of subs.entries()) {
        if (stored.updatedAt + PUSH_SUB_TTL_MS <= now) {
          subs.delete(endpoint);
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
  }

  setInterval(() => pruneExpiredQueues(), 10 * 60 * 1000).unref();

  function sendJson(ws: WebSocket, payload: unknown) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function getTargetSocket(targetId: string): WebSocket | null {
    const direct = peers.get(targetId);
    if (direct && direct.ws.readyState === WebSocket.OPEN) {
      return direct.ws;
    }
    const sockets = mailboxToSockets.get(targetId);
    if (sockets) {
      for (const s of sockets) {
        if (s.readyState === WebSocket.OPEN) {
          return s;
        }
      }
    }
    return null;
  }

  function isTargetOnline(targetId: string): boolean {
    return getTargetSocket(targetId) !== null;
  }

  function triggerBlindPush(targetId: string) {
    if (getTargetSocket(targetId) !== null) return;
    const subs = pushSubscriptionsByTarget.get(targetId);
    if (!subs || subs.size === 0) return;

    const now = Date.now();
    for (const [endpoint, stored] of subs.entries()) {
      const lastSent = pushLastSentByEndpoint.get(endpoint) ?? 0;
      if (now - lastSent < PUSH_COOLDOWN_MS) continue;
      pushLastSentByEndpoint.set(endpoint, now);

      void webpush
        .sendNotification(stored.subscription, BLIND_PUSH_PAYLOAD, {
          TTL: 86400,
          urgency: 'high',
        })
        .catch((err: { statusCode?: number }) => {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) {
            removePushEndpointEverywhere(endpoint);
          }
        });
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
  }

  function flushQueuedForPeer(peer: ConnectedPeer) {
    const now = Date.now();
    pruneExpiredQueues(now);

    const handshakes = pendingHandshakes.get(peer.peerId);
    if (handshakes && handshakes.length > 0) {
      pendingHandshakes.delete(peer.peerId);
      for (const h of handshakes) {
        sendJson(peer.ws, {
          type: h.type,
          fromPeerId: h.fromPeerId,
          fromName: h.fromName,
          fromPublicKeyJwk: h.fromPublicKeyJwk,
          timestamp: h.timestamp,
        });
      }
    }

    const queuedMsgs = pendingMessages.get(peer.peerId);
    if (queuedMsgs && queuedMsgs.length > 0) {
      pendingMessages.delete(peer.peerId);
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
      for (const ack of acks) {
        sendJson(peer.ws, {
          type: 'relay:ack',
          messageId: ack.messageId,
          status: ack.status,
        });
      }
    }

    flushSealedForTarget(peer.ws, peer.peerId);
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

  const aliveSockets = new WeakSet<WebSocket>();

  const wsHeartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (!aliveSockets.has(client)) {
        client.terminate();
        continue;
      }
      aliveSockets.delete(client);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 25_000);
  wsHeartbeatInterval.unref?.();

  wss.on('connection', (ws, req) => {
    req.socket?.setNoDelay?.(true);
    aliveSockets.add(ws);
    ws.on('pong', () => {
      aliveSockets.add(ws);
    });
    ws.on('message', (rawData) => {
      aliveSockets.add(ws);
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

      // Sealed Sender: processed without requiring or inspecting sender identity
      if (type === 'relay:sealed') {
        if (
          !isValidPeerId(msg.toTargetId) ||
          typeof msg.id !== 'string' ||
          msg.id.length > 80 ||
          typeof msg.sealedEnvelope !== 'string' ||
          !msg.sealedEnvelope.startsWith('SELO-SS1:') ||
          msg.sealedEnvelope.length > 7_800_000
        ) {
          return;
        }

        const msgTs = typeof msg.timestamp === 'number' ? msg.timestamp : Date.now();
        const targetWs = getTargetSocket(msg.toTargetId);
        if (!targetWs) {
          if (msg.ephemeral === true) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.id,
              status: 'peer_offline',
            });
            return;
          }

          pruneExpiredQueues();
          const list = pendingSealedMessages.get(msg.toTargetId) || [];
          if (list.some((item) => item.id === msg.id)) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.id,
              status: 'queued',
            });
            return;
          }

          const byteSize = msg.sealedEnvelope.length + 128;
          const peerBytes = list.reduce((sum, item) => sum + item.byteSize, 0);
          if (
            list.length >= MAX_PENDING_PER_PEER ||
            peerBytes + byteSize > MAX_PENDING_BYTES_PER_PEER ||
            totalPendingBytes + byteSize > MAX_TOTAL_PENDING_BYTES
          ) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.id,
              status: 'peer_offline',
            });
            return;
          }

          list.push({
            id: msg.id,
            toTargetId: msg.toTargetId,
            sealedEnvelope: msg.sealedEnvelope,
            timestamp: msgTs,
            expiresAt: Date.now() + QUEUE_TTL_MS,
            byteSize,
          });
          pendingSealedMessages.set(msg.toTargetId, list);
          totalPendingBytes += byteSize;
          triggerBlindPush(msg.toTargetId);

          sendJson(ws, {
            type: 'relay:ack',
            messageId: msg.id,
            status: 'queued',
          });
          return;
        }

        sendJson(targetWs, {
          type: 'relay:sealed',
          id: msg.id,
          toTargetId: msg.toTargetId,
          sealedEnvelope: msg.sealedEnvelope,
          timestamp: msgTs,
        });

        sendJson(ws, {
          type: 'relay:ack',
          messageId: msg.id,
          status: 'delivered',
        });
        return;
      }

      if (type === 'peer:register') {
        if (!isValidPeerId(msg.peerId) || !isValidPublicKeyJwk(msg.publicKeyJwk)) {
          sendJson(ws, { type: 'error', message: 'Identidade inválida.' });
          return;
        }
        const existingId = socketToPeerId.get(ws);
        if (existingId && existingId !== msg.peerId) {
          peers.delete(existingId);
          notifyPresence(existingId, false);
        }

        const peer: ConnectedPeer = {
          ws,
          peerId: msg.peerId,
          displayName: sanitizeDisplayName(msg.displayName),
          publicKeyJwk: {
            kty: 'EC',
            crv: 'P-256',
            x: msg.publicKeyJwk.x,
            y: msg.publicKeyJwk.y,
            ext: true,
          },
          discoverable: Boolean(msg.discoverable),
          connectedAt: Date.now(),
        };

        peers.set(peer.peerId, peer);
        socketToPeerId.set(ws, peer.peerId);
        if (msg.searchable !== false) {
          upsertDirectoryEntry(peer);
        } else {
          directory.delete(peer.peerId);
        }
        sendJson(ws, { type: 'peer:registered', peerId: peer.peerId });
        broadcastDiscoverablePeers();
        notifyPresence(peer.peerId, true);
        flushQueuedForPeer(peer);
        return;
      }

      const senderId = socketToPeerId.get(ws);
      if (!senderId) return;
      const sender = peers.get(senderId);
      if (!sender) return;

      if (type === 'peer:mailboxes') {
        const rawBoxes = Array.isArray(msg.mailboxIds) ? msg.mailboxIds : [];
        const nextSet = new Set<string>();
        for (const item of rawBoxes) {
          if (isValidPeerId(item)) {
            nextSet.add(item);
            if (nextSet.size >= 200) break;
          }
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
          if (wasOffline) {
            notifyPresence(boxId, true);
          }
          flushSealedForTarget(ws, boxId);
        }
        return;
      }

      if (type === 'peer:discoverable') {
        sender.discoverable = Boolean(msg.discoverable);
        if (typeof msg.displayName === 'string') {
          sender.displayName = sanitizeDisplayName(msg.displayName);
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
            const isOnline = Boolean(peers.get(entry.peerId)?.ws.readyState === WebSocket.OPEN);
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
        const target = peers.get(msg.toPeerId);
        if (!target || target.ws.readyState !== WebSocket.OPEN) {
          const list = pendingHandshakes.get(msg.toPeerId) || [];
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
            });
            pendingHandshakes.set(msg.toPeerId, filtered);
          }
          triggerBlindPush(msg.toPeerId);
          if (typeof msg.requestId === 'string') {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.requestId,
              status: 'queued',
            });
          }
          return;
        }
        sendJson(target.ws, {
          type,
          fromPeerId: sender.peerId,
          fromName: sender.displayName,
          fromPublicKeyJwk: sender.publicKeyJwk,
          timestamp: Date.now(),
        });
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
        const target = peers.get(msg.toPeerId);
        if (!target || target.ws.readyState !== WebSocket.OPEN) {
          if (msg.ephemeral === true) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.id,
              status: 'peer_offline',
            });
            return;
          }

          pruneExpiredQueues();
          const list = pendingMessages.get(msg.toPeerId) || [];
          if (list.some((item) => item.id === msg.id)) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.id,
              status: 'queued',
            });
            return;
          }

          const byteSize = msg.ciphertext.length + msg.iv.length + 256;
          const peerBytes = list.reduce((sum, item) => sum + item.byteSize, 0);
          if (
            list.length >= MAX_PENDING_PER_PEER ||
            peerBytes + byteSize > MAX_PENDING_BYTES_PER_PEER ||
            totalPendingBytes + byteSize > MAX_TOTAL_PENDING_BYTES
          ) {
            sendJson(ws, {
              type: 'relay:ack',
              messageId: msg.id,
              status: 'peer_offline',
            });
            return;
          }

          list.push({
            id: msg.id,
            fromPeerId: sender.peerId,
            fromName: sender.displayName,
            fromPublicKeyJwk: sender.publicKeyJwk,
            ciphertext: msg.ciphertext,
            iv: msg.iv,
            timestamp: msgTs,
            expiresAt: Date.now() + QUEUE_TTL_MS,
            byteSize,
          });
          pendingMessages.set(msg.toPeerId, list);
          totalPendingBytes += byteSize;
          triggerBlindPush(msg.toPeerId);

          sendJson(ws, {
            type: 'relay:ack',
            messageId: msg.id,
            status: 'queued',
          });
          return;
        }

        sendJson(target.ws, {
          type: 'relay:message',
          id: msg.id,
          fromPeerId: sender.peerId,
          fromName: sender.displayName,
          fromPublicKeyJwk: sender.publicKeyJwk,
          ciphertext: msg.ciphertext,
          iv: msg.iv,
          timestamp: msgTs,
        });

        sendJson(ws, {
          type: 'relay:ack',
          messageId: msg.id,
          status: 'delivered',
        });
        return;
      }

      if (type === 'relay:call') {
        const VALID_CALL_SIGNALS = new Set([
          'call:offer',
          'call:answer',
          'call:ice',
          'call:hangup',
          'call:reject',
          'call:busy',
          'call:relay-fallback',
          'call:audio',
        ]);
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

        let safeSdp: string | undefined;
        if (signalType === 'call:offer' || signalType === 'call:answer') {
          if (typeof msg.sdp !== 'string' || msg.sdp.length === 0 || msg.sdp.length > 32768) {
            return;
          }
          safeSdp = msg.sdp;
        }

        let safeCandidate:
          | { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null }
          | undefined;
        if (signalType === 'call:ice') {
          if (!msg.candidate || typeof msg.candidate !== 'object') return;
          const candObj = msg.candidate as Record<string, unknown>;
          if (typeof candObj.candidate !== 'string' || candObj.candidate.length > 2048) return;
          safeCandidate = {
            candidate: candObj.candidate,
            sdpMid: typeof candObj.sdpMid === 'string' ? candObj.sdpMid.slice(0, 64) : null,
            sdpMLineIndex:
              typeof candObj.sdpMLineIndex === 'number' && Number.isInteger(candObj.sdpMLineIndex)
                ? candObj.sdpMLineIndex
                : null,
          };
        }

        let safeAudioData: string | undefined;
        if (signalType === 'call:audio') {
          if (
            typeof msg.audioData !== 'string' ||
            msg.audioData.length < 16 ||
            msg.audioData.length > 16384
          ) {
            return;
          }
          safeAudioData = msg.audioData;
        }

        const targetWs = getTargetSocket(msg.toPeerId);
        if (!targetWs) {
          if (signalType === 'call:offer') {
            triggerBlindPush(msg.toPeerId);
            sendJson(ws, {
              type: 'relay:call',
              callId: msg.callId,
              fromPeerId: msg.toPeerId,
              fromName: '',
              signalType: 'call:hangup',
              timestamp: Date.now(),
            });
          }
          return;
        }

        const effectiveFromPeerId =
          typeof msg.fromAliasId === 'string' && socketMailboxes.get(ws)?.has(msg.fromAliasId)
            ? msg.fromAliasId
            : sender.peerId;

        sendJson(targetWs, {
          type: 'relay:call',
          callId: msg.callId,
          fromPeerId: effectiveFromPeerId,
          fromName: sender.displayName,
          signalType,
          ...(safeSdp ? { sdp: safeSdp } : {}),
          ...(safeCandidate ? { candidate: safeCandidate } : {}),
          ...(safeAudioData ? { audioData: safeAudioData } : {}),
          timestamp: Date.now(),
        });
      }
    });

    ws.on('close', () => {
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

  app.get('/selo-codigo-fonte.zip', (_req, res) => {
    const zipFile = path.resolve(__dirname, 'public/selo-codigo-fonte.zip');
    if (fs.existsSync(zipFile)) {
      res.setHeader('Content-Type', 'application/zip');
      res.download(zipFile, 'selo-codigo-fonte.zip');
    } else {
      res.status(404).send('Arquivo zip não encontrado.');
    }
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
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
