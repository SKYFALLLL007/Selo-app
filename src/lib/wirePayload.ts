import type {
  ControlSyncEvent,
  GameSyncAction,
  GameSyncEvent,
  MessageAttachmentMeta,
  YouTubeSyncAction,
  YouTubeSyncEvent,
} from '../types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// 5-byte magic header: \0SELO (never appears at start of valid user chat text)
const WIRE_MAGIC = [0x00, 0x53, 0x45, 0x4c, 0x4f];
const KIND_FILE = 0x01;
const KIND_YOUTUBE = 0x02;
const KIND_CONTROL = 0x03;
const KIND_PADDED = 0x04;
const KIND_GAME = 0x05;
const KIND_FILE_REF = 0x06;

export const MAX_INLINE_ATTACHMENT_BYTES = 3 * 1024 * 1024; // 3 MB inline over WS / offline
export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024; // 100 MB encrypted blob relay (Signal-style)

const SAFE_PREVIEW_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export function isPreviewableImageMime(mimeType: string): boolean {
  return SAFE_PREVIEW_IMAGE_MIMES.has(mimeType.toLowerCase());
}

const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/i;
export const MAX_AVATAR_DATA_URL_LENGTH = 45_000;

export function isValidSafeAvatarDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 32 &&
    value.length <= MAX_AVATAR_DATA_URL_LENGTH &&
    SAFE_AVATAR_DATA_URL_RE.test(value)
  );
}

export function sanitizeFileName(rawName: string): string {
  const cleaned = rawName
    .replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'arquivo-selo';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    let id = '';

    if (host === 'youtu.be') {
      id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        id = parsed.searchParams.get('v') || '';
      } else {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
          id = parts[1];
        }
      }
    }

    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function encodeFileWirePayload(
  meta: MessageAttachmentMeta,
  fileBytes: Uint8Array
): Uint8Array {
  if (fileBytes.length > MAX_INLINE_ATTACHMENT_BYTES) {
    throw new Error('Arquivo excede o limite de 3 MB para envio direto em linha.');
  }

  const safeMeta: MessageAttachmentMeta = {
    name: sanitizeFileName(meta.name),
    mimeType: (meta.mimeType || 'application/octet-stream').slice(0, 120),
    size: fileBytes.length,
    viewOnce: Boolean(meta.viewOnce),
    ...(meta.metadataStripped ? { metadataStripped: true } : {}),
    ...(meta.isVideoNote ? { isVideoNote: true } : {}),
  };

  const metaBytes = encoder.encode(JSON.stringify(safeMeta));
  const out = new Uint8Array(6 + 4 + metaBytes.length + fileBytes.length);
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_FILE;
  new DataView(out.buffer).setUint32(6, metaBytes.length, false);
  out.set(metaBytes, 10);
  out.set(fileBytes, 10 + metaBytes.length);
  return out;
}

export function encodeYouTubeWirePayload(event: YouTubeSyncEvent): Uint8Array {
  if (event.action !== 'close' && !/^[A-Za-z0-9_-]{11}$/.test(event.videoId)) {
    throw new Error('ID do vídeo do YouTube inválido.');
  }

  const cleanEvent: YouTubeSyncEvent = {
    action: event.action,
    videoId: event.action === 'close' ? '' : event.videoId,
    time: Number.isFinite(event.time) && event.time >= 0 ? event.time : 0,
    sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    ...(typeof event.title === 'string' && event.title.trim()
      ? { title: event.title.trim().slice(0, 140) }
      : {}),
  };

  const jsonBytes = encoder.encode(JSON.stringify(cleanEvent));
  const out = new Uint8Array(6 + jsonBytes.length);
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_YOUTUBE;
  out.set(jsonBytes, 6);
  return out;
}

export function padWirePayload(innerBytes: Uint8Array): Uint8Array {
  const minTotal = 10 + innerBytes.length;
  let targetSize: number;
  if (minTotal <= 512) {
    targetSize = 512;
  } else if (minTotal <= 1024) {
    targetSize = 1024;
  } else if (minTotal <= 2048) {
    targetSize = 2048;
  } else {
    targetSize = Math.ceil(minTotal / 4096) * 4096;
  }

  const out = new Uint8Array(targetSize);
  if (targetSize > minTotal) {
    for (let off = minTotal; off < targetSize; off += 65536) {
      const end = Math.min(targetSize, off + 65536);
      crypto.getRandomValues(out.subarray(off, end));
    }
  }
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_PADDED;
  new DataView(out.buffer).setUint32(6, innerBytes.length, false);
  out.set(innerBytes, 10);
  return out;
}

export function encodeTextWireBytes(text: string): Uint8Array {
  return encoder.encode(text);
}

export function encodeControlWirePayload(event: ControlSyncEvent): Uint8Array {
  let clean: ControlSyncEvent;
  if (event.action === 'disappear-timer') {
    clean = {
      action: 'disappear-timer',
      durationMs:
        Number.isFinite(event.durationMs) && event.durationMs >= 0
          ? Math.min(Math.floor(event.durationMs), 7 * 24 * 60 * 60 * 1000)
          : 0,
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'alias-sync') {
    clean = {
      action: 'alias-sync',
      mailboxId: String(event.mailboxId || '').slice(0, 64),
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'messages-read') {
    const cleanIds = Array.isArray(event.messageIds)
      ? event.messageIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim().slice(0, 80))
          .slice(0, 50)
      : [];
    clean = {
      action: 'messages-read',
      messageIds: cleanIds,
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'tactile-pulse') {
    const patternMs = sanitizeTactilePattern(event.patternMs);
    if (patternMs.length === 0) {
      throw new Error('Ritmo tátil vazio ou inválido.');
    }
    clean = {
      action: 'tactile-pulse',
      patternMs,
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'clear-history') {
    clean = {
      action: 'clear-history',
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'profile-avatar') {
    const rawAvatar = typeof event.avatarDataUrl === 'string' ? event.avatarDataUrl.trim() : '';
    if (rawAvatar && !isValidSafeAvatarDataUrl(rawAvatar)) {
      throw new Error('Foto de perfil inválida ou grande demais.');
    }
    clean = {
      action: 'profile-avatar',
      avatarDataUrl: rawAvatar,
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'ratchet-resync') {
    clean = {
      action: 'ratchet-resync',
      epochTs: Number.isFinite(event.epochTs) ? event.epochTs : Date.now(),
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'typing') {
    clean = {
      action: 'typing',
      isTyping: Boolean(event.isTyping),
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else {
    clean = {
      action: 'media-viewed',
      messageId: String(event.messageId || '').slice(0, 80),
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  }
  const jsonBytes = encoder.encode(JSON.stringify(clean));
  const out = new Uint8Array(6 + jsonBytes.length);
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_CONTROL;
  out.set(jsonBytes, 6);
  return out;
}

function sanitizeTactilePattern(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  let totalMs = 0;
  for (let i = 0; i < raw.length && out.length < 32; i++) {
    const val = raw[i];
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) continue;
    const clamped = Math.min(1200, Math.max(20, Math.round(val)));
    if (totalMs + clamped > 10_000) break;
    out.push(clamped);
    totalMs += clamped;
  }
  return out;
}

const VALID_GAME_ACTIONS = new Set<GameSyncAction>([
  'invite',
  'accept',
  'decline',
  'move',
  'chat',
  'resign',
  'rematch',
  'close',
  'sync_req',
  'sync_resp',
  'move_ack',
]);

function isBoardCoord(val: unknown): val is [number, number] {
  return (
    Array.isArray(val) &&
    val.length === 2 &&
    typeof val[0] === 'number' &&
    typeof val[1] === 'number' &&
    Number.isInteger(val[0]) &&
    Number.isInteger(val[1]) &&
    val[0] >= 0 &&
    val[0] <= 7 &&
    val[1] >= 0 &&
    val[1] <= 7
  );
}

const SAFE_GAME_AUDIO_DATA_URL_RE =
  /^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9.=-]+)*;base64,[A-Za-z0-9+/=]+$/i;

export function isValidSafeAudioDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 24 &&
    value.length <= 524288 &&
    SAFE_GAME_AUDIO_DATA_URL_RE.test(value)
  );
}

export function encodeGameWirePayload(event: GameSyncEvent): Uint8Array {
  const cleanGameId = String(event.gameId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  if (!cleanGameId) {
    throw new Error('ID da partida inválido.');
  }

  const clean: GameSyncEvent = {
    game: 'checkers',
    gameId: cleanGameId,
    action: event.action,
    sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    ...(isBoardCoord(event.from) ? { from: [event.from[0], event.from[1]] } : {}),
    ...(isBoardCoord(event.to) ? { to: [event.to[0], event.to[1]] } : {}),
    ...(typeof event.seq === 'number' && Number.isInteger(event.seq) && event.seq >= 0
      ? { seq: event.seq }
      : {}),
    ...(typeof event.text === 'string' && event.text.trim()
      ? { text: event.text.trim().slice(0, 300) }
      : {}),
    ...(typeof event.msgId === 'string' && event.msgId.trim()
      ? { msgId: event.msgId.trim().slice(0, 64) }
      : {}),
    ...(typeof event.boardCompact === 'string' && event.boardCompact.length === 32
      ? { boardCompact: event.boardCompact }
      : {}),
    ...(event.turn === 'light' || event.turn === 'dark' ? { turn: event.turn } : {}),
    ...(event.winner === 'light' || event.winner === 'dark' ? { winner: event.winner } : {}),
    ...(typeof event.winReason === 'string' ? { winReason: event.winReason as any } : {}),
    ...(typeof event.ackSeq === 'number' && Number.isInteger(event.ackSeq) && event.ackSeq >= 0
      ? { ackSeq: event.ackSeq }
      : {}),
    ...(isValidSafeAudioDataUrl(event.audioDataUrl)
      ? { audioDataUrl: event.audioDataUrl }
      : {}),
    ...(typeof event.audioDurationSec === 'number' && Number.isFinite(event.audioDurationSec) && event.audioDurationSec > 0
      ? { audioDurationSec: Math.min(300, Math.round(event.audioDurationSec * 10) / 10) }
      : {}),
  };

  const jsonBytes = encoder.encode(JSON.stringify(clean));
  const out = new Uint8Array(6 + jsonBytes.length);
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_GAME;
  out.set(jsonBytes, 6);
  return out;
}

export interface WireFileRefPointer {
  id: string;
  keyB64: string;
  ivB64: string;
  sha256: string;
  deleteToken: string;
  cipherSize: number;
}

const HEX_64_RE = /^[a-f0-9]{64}$/;

export function encodeFileRefWirePayload(
  meta: MessageAttachmentMeta,
  pointer: WireFileRefPointer
): Uint8Array {
  if (
    !HEX_64_RE.test(pointer.id) ||
    !HEX_64_RE.test(pointer.sha256) ||
    !HEX_64_RE.test(pointer.deleteToken)
  ) {
    throw new Error('Identificadores do anexo cifrado inválidos.');
  }
  const safeMeta: MessageAttachmentMeta = {
    name: sanitizeFileName(meta.name),
    mimeType: (meta.mimeType || 'application/octet-stream').slice(0, 120),
    size: Math.min(Math.max(0, Math.floor(meta.size)), MAX_ATTACHMENT_BYTES),
    viewOnce: Boolean(meta.viewOnce),
    ...(meta.metadataStripped ? { metadataStripped: true } : {}),
    ...(meta.isVideoNote ? { isVideoNote: true } : {}),
  };
  const jsonBytes = encoder.encode(JSON.stringify({ meta: safeMeta, pointer }));
  const out = new Uint8Array(6 + jsonBytes.length);
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_FILE_REF;
  out.set(jsonBytes, 6);
  return out;
}

export type DecodedWirePayload =
  | { kind: 'text'; text: string }
  | { kind: 'file'; meta: MessageAttachmentMeta; fileBytes: Uint8Array }
  | { kind: 'file-ref'; meta: MessageAttachmentMeta; pointer: WireFileRefPointer }
  | { kind: 'youtube'; event: YouTubeSyncEvent }
  | { kind: 'control'; event: ControlSyncEvent }
  | { kind: 'game'; event: GameSyncEvent };

const VALID_YT_ACTIONS = new Set<YouTubeSyncAction>(['load', 'play', 'pause', 'seek', 'close']);

export function decodeWirePayload(bytes: Uint8Array): DecodedWirePayload {
  const isMagic =
    bytes.length >= 6 &&
    WIRE_MAGIC.every((b, idx) => bytes[idx] === b);

  if (!isMagic) {
    return { kind: 'text', text: decoder.decode(bytes) };
  }

  const kind = bytes[5];

  if (kind === KIND_FILE) {
    if (bytes.length < 10) {
      throw new Error('Pacote de arquivo inválido.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const metaLen = view.getUint32(6, false);
    if (metaLen <= 0 || metaLen > 16384 || 10 + metaLen > bytes.length) {
      throw new Error('Metadados do arquivo inválidos.');
    }
    const rawMeta = JSON.parse(decoder.decode(bytes.subarray(10, 10 + metaLen))) as Record<string, unknown>;
    const fileBytes = bytes.slice(10 + metaLen);
    if (fileBytes.length > MAX_ATTACHMENT_BYTES) {
      throw new Error('Arquivo recebido excede o limite permitido.');
    }
    const meta: MessageAttachmentMeta = {
      name: sanitizeFileName(typeof rawMeta.name === 'string' ? rawMeta.name : 'arquivo-selo'),
      mimeType:
        typeof rawMeta.mimeType === 'string' && rawMeta.mimeType.trim()
          ? rawMeta.mimeType.trim().slice(0, 120)
          : 'application/octet-stream',
      size: fileBytes.length,
      viewOnce: Boolean(rawMeta.viewOnce),
      ...(rawMeta.metadataStripped ? { metadataStripped: true } : {}),
      ...(rawMeta.isVideoNote ? { isVideoNote: true } : {}),
    };
    return { kind: 'file', meta, fileBytes };
  }

  if (kind === KIND_FILE_REF) {
    const raw = JSON.parse(decoder.decode(bytes.subarray(6))) as {
      meta?: Record<string, unknown>;
      pointer?: Record<string, unknown>;
    };
    const rawMeta = raw.meta || {};
    const rawPtr = raw.pointer || {};
    const id = typeof rawPtr.id === 'string' ? rawPtr.id : '';
    const sha256 = typeof rawPtr.sha256 === 'string' ? rawPtr.sha256 : '';
    const deleteToken = typeof rawPtr.deleteToken === 'string' ? rawPtr.deleteToken : '';
    const keyB64 = typeof rawPtr.keyB64 === 'string' ? rawPtr.keyB64 : '';
    const ivB64 = typeof rawPtr.ivB64 === 'string' ? rawPtr.ivB64 : '';
    const cipherSize =
      typeof rawPtr.cipherSize === 'number' && Number.isFinite(rawPtr.cipherSize)
        ? Math.floor(rawPtr.cipherSize)
        : 0;
    const rawSize =
      typeof rawMeta.size === 'number' && Number.isFinite(rawMeta.size)
        ? Math.floor(rawMeta.size)
        : 0;
    if (
      !HEX_64_RE.test(id) ||
      !HEX_64_RE.test(sha256) ||
      !HEX_64_RE.test(deleteToken) ||
      keyB64.length < 40 ||
      keyB64.length > 64 ||
      ivB64.length < 14 ||
      ivB64.length > 32 ||
      rawSize <= 0 ||
      rawSize > MAX_ATTACHMENT_BYTES ||
      cipherSize <= 0 ||
      cipherSize > MAX_ATTACHMENT_BYTES + 4096
    ) {
      throw new Error('Referência de anexo cifrado inválida.');
    }
    const meta: MessageAttachmentMeta = {
      name: sanitizeFileName(typeof rawMeta.name === 'string' ? rawMeta.name : 'arquivo-selo'),
      mimeType:
        typeof rawMeta.mimeType === 'string' && rawMeta.mimeType.trim()
          ? rawMeta.mimeType.trim().slice(0, 120)
          : 'application/octet-stream',
      size: rawSize,
      viewOnce: Boolean(rawMeta.viewOnce),
      ...(rawMeta.metadataStripped ? { metadataStripped: true } : {}),
      ...(rawMeta.isVideoNote ? { isVideoNote: true } : {}),
    };
    return {
      kind: 'file-ref',
      meta,
      pointer: { id, keyB64, ivB64, sha256, deleteToken, cipherSize },
    };
  }

  if (kind === KIND_YOUTUBE) {
    const rawJson = JSON.parse(decoder.decode(bytes.subarray(6))) as Record<string, unknown>;
    const action = rawJson.action as YouTubeSyncAction;
    if (!VALID_YT_ACTIONS.has(action)) {
      throw new Error('Ação de sincronização YouTube inválida.');
    }
    const videoId = typeof rawJson.videoId === 'string' ? rawJson.videoId : '';
    if (action !== 'close' && !/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      throw new Error('ID de vídeo do YouTube inválido.');
    }
    const time = typeof rawJson.time === 'number' && Number.isFinite(rawJson.time) && rawJson.time >= 0
      ? rawJson.time
      : 0;
    const sentAt = typeof rawJson.sentAt === 'number' && Number.isFinite(rawJson.sentAt)
      ? rawJson.sentAt
      : Date.now();
    const title = typeof rawJson.title === 'string' && rawJson.title.trim()
      ? rawJson.title.trim().slice(0, 140)
      : undefined;
    return {
      kind: 'youtube',
      event: { action, videoId, time, sentAt, ...(title ? { title } : {}) },
    };
  }

  if (kind === KIND_PADDED) {
    if (bytes.length < 10) {
      throw new Error('Pacote padronizado inválido.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const innerLen = view.getUint32(6, false);
    if (innerLen > bytes.length - 10 || innerLen > MAX_ATTACHMENT_BYTES + 32768) {
      throw new Error('Tamanho do pacote padronizado inválido.');
    }
    const innerBytes = bytes.subarray(10, 10 + innerLen);
    // Guard against nested KIND_PADDED recursion
    const innerIsPadded =
      innerBytes.length >= 6 &&
      WIRE_MAGIC.every((b, idx) => innerBytes[idx] === b) &&
      innerBytes[5] === KIND_PADDED;
    if (innerIsPadded) {
      throw new Error('Aninhamento de preenchimento não permitido.');
    }
    return decodeWirePayload(innerBytes);
  }

  if (kind === KIND_CONTROL) {
    const rawJson = JSON.parse(decoder.decode(bytes.subarray(6))) as Record<string, unknown>;
    const action = rawJson.action;
    const sentAt =
      typeof rawJson.sentAt === 'number' && Number.isFinite(rawJson.sentAt)
        ? rawJson.sentAt
        : Date.now();

    if (action === 'disappear-timer') {
      const durationMs =
        typeof rawJson.durationMs === 'number' &&
        Number.isFinite(rawJson.durationMs) &&
        rawJson.durationMs >= 0
          ? Math.min(Math.floor(rawJson.durationMs), 7 * 24 * 60 * 60 * 1000)
          : 0;
      return {
        kind: 'control',
        event: { action: 'disappear-timer', durationMs, sentAt },
      };
    }

    if (action === 'media-viewed') {
      const messageId = typeof rawJson.messageId === 'string' ? rawJson.messageId.slice(0, 80) : '';
      return {
        kind: 'control',
        event: { action: 'media-viewed', messageId, sentAt },
      };
    }

    if (action === 'alias-sync') {
      const mailboxId =
        typeof rawJson.mailboxId === 'string' && /^mbox_[a-f0-9]{16,48}$/.test(rawJson.mailboxId)
          ? rawJson.mailboxId
          : '';
      if (!mailboxId) throw new Error('Identificador de caixa postal inválido.');
      return {
        kind: 'control',
        event: { action: 'alias-sync', mailboxId, sentAt },
      };
    }

    if (action === 'messages-read') {
      const rawIds = Array.isArray(rawJson.messageIds) ? rawJson.messageIds : [];
      const messageIds = rawIds
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim().slice(0, 80))
        .slice(0, 50);
      return {
        kind: 'control',
        event: { action: 'messages-read', messageIds, sentAt },
      };
    }

    if (action === 'tactile-pulse') {
      const patternMs = sanitizeTactilePattern(rawJson.patternMs);
      if (patternMs.length === 0) {
        throw new Error('Pulso tátil inválido.');
      }
      return {
        kind: 'control',
        event: { action: 'tactile-pulse', patternMs, sentAt },
      };
    }

    if (action === 'clear-history') {
      return {
        kind: 'control',
        event: { action: 'clear-history', sentAt },
      };
    }

    if (action === 'profile-avatar') {
      const rawAvatar = typeof rawJson.avatarDataUrl === 'string' ? rawJson.avatarDataUrl.trim() : '';
      if (rawAvatar && !isValidSafeAvatarDataUrl(rawAvatar)) {
        throw new Error('Foto de perfil recebida inválida.');
      }
      return {
        kind: 'control',
        event: { action: 'profile-avatar', avatarDataUrl: rawAvatar, sentAt },
      };
    }

    if (action === 'ratchet-resync') {
      const epochTs =
        typeof rawJson.epochTs === 'number' && Number.isFinite(rawJson.epochTs)
          ? rawJson.epochTs
          : sentAt;
      return {
        kind: 'control',
        event: { action: 'ratchet-resync', epochTs, sentAt },
      };
    }

    if (action === 'typing') {
      return {
        kind: 'control',
        event: { action: 'typing', isTyping: Boolean(rawJson.isTyping), sentAt },
      };
    }

    throw new Error('Evento de controle inválido.');
  }

  if (kind === KIND_GAME) {
    const rawJson = JSON.parse(decoder.decode(bytes.subarray(6))) as Record<string, unknown>;
    const action = rawJson.action as GameSyncAction;
    if (rawJson.game !== 'checkers' || !VALID_GAME_ACTIONS.has(action)) {
      throw new Error('Evento de jogo inválido.');
    }
    const gameId =
      typeof rawJson.gameId === 'string'
        ? rawJson.gameId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : '';
    if (!gameId) {
      throw new Error('ID de partida inválido.');
    }
    const sentAt =
      typeof rawJson.sentAt === 'number' && Number.isFinite(rawJson.sentAt)
        ? rawJson.sentAt
        : Date.now();

    const event: GameSyncEvent = {
      game: 'checkers',
      gameId,
      action,
      sentAt,
      ...(isBoardCoord(rawJson.from) ? { from: [rawJson.from[0], rawJson.from[1]] } : {}),
      ...(isBoardCoord(rawJson.to) ? { to: [rawJson.to[0], rawJson.to[1]] } : {}),
      ...(typeof rawJson.seq === 'number' && Number.isInteger(rawJson.seq) && rawJson.seq >= 0
        ? { seq: rawJson.seq }
        : {}),
      ...(typeof rawJson.text === 'string' && rawJson.text.trim()
        ? { text: rawJson.text.trim().slice(0, 300) }
        : {}),
      ...(typeof rawJson.msgId === 'string' && rawJson.msgId.trim()
        ? { msgId: rawJson.msgId.trim().slice(0, 64) }
        : {}),
      ...(typeof rawJson.boardCompact === 'string' && rawJson.boardCompact.length === 32
        ? { boardCompact: rawJson.boardCompact }
        : {}),
      ...(rawJson.turn === 'light' || rawJson.turn === 'dark' ? { turn: rawJson.turn } : {}),
      ...(rawJson.winner === 'light' || rawJson.winner === 'dark' ? { winner: rawJson.winner } : {}),
      ...(typeof rawJson.winReason === 'string' ? { winReason: rawJson.winReason as any } : {}),
      ...(typeof rawJson.ackSeq === 'number' && Number.isInteger(rawJson.ackSeq) && rawJson.ackSeq >= 0
        ? { ackSeq: rawJson.ackSeq }
        : {}),
      ...(isValidSafeAudioDataUrl(rawJson.audioDataUrl)
        ? { audioDataUrl: rawJson.audioDataUrl }
        : {}),
      ...(typeof rawJson.audioDurationSec === 'number' && Number.isFinite(rawJson.audioDurationSec) && rawJson.audioDurationSec > 0
        ? { audioDurationSec: Math.min(300, Math.round(rawJson.audioDurationSec * 10) / 10) }
        : {}),
    };
    return { kind: 'game', event };
  }

  throw new Error('Tipo de pacote desconhecido.');
}
