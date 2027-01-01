import {
  MAX_GROUP_MEMBERS,
  type ControlSyncEvent,
  type GameSyncAction,
  type GameSyncEvent,
  type GroupFilePointer,
  type GroupMember,
  type GroupSyncAction,
  type GroupSyncEvent,
  type MessageAttachmentMeta,
  type PublicKeyJwk,
  type ReplyReference,
  type YouTubeSyncAction,
  type YouTubeSyncEvent,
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
const KIND_GROUP = 0x07;
const KIND_REPLY = 0x08;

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

const FLASH_HEX_64_RE = /^[a-f0-9]{64}$/;
const FLASH_BASE64_RE = /^[A-Za-z0-9+/=]{12,128}$/;
const FLASH_ALLOWED_MEDIA_MIME_RE = /^(image\/(jpeg|jpg|png|webp|gif)|video\/(mp4|webm|quicktime|ogg|3gpp))$/i;

function sanitizeFlashPointer(raw: unknown): GroupFilePointer | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (
    typeof p.id !== 'string' ||
    !FLASH_HEX_64_RE.test(p.id) ||
    typeof p.sha256 !== 'string' ||
    !FLASH_HEX_64_RE.test(p.sha256) ||
    typeof p.deleteToken !== 'string' ||
    !FLASH_HEX_64_RE.test(p.deleteToken) ||
    typeof p.keyB64 !== 'string' ||
    !FLASH_BASE64_RE.test(p.keyB64) ||
    typeof p.ivB64 !== 'string' ||
    !FLASH_BASE64_RE.test(p.ivB64) ||
    typeof p.cipherSize !== 'number' ||
    !Number.isFinite(p.cipherSize) ||
    p.cipherSize <= 0 ||
    p.cipherSize > 25 * 1024 * 1024
  ) {
    return null;
  }
  return {
    id: p.id,
    keyB64: p.keyB64,
    ivB64: p.ivB64,
    sha256: p.sha256,
    deleteToken: p.deleteToken,
    cipherSize: Math.floor(p.cipherSize),
  };
}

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
  } else if (event.action === 'flash-post') {
    const pointer = sanitizeFlashPointer(event.filePointer);
    if (!pointer) {
      throw new Error('Referência de Flash cifrado inválida.');
    }
    const cleanFlashId = String(event.flashId || '').trim().slice(0, 64);
    const cleanMime = String(event.mimeType || '').trim().slice(0, 48);
    if (
      !cleanFlashId ||
      (event.mediaType !== 'image' && event.mediaType !== 'video') ||
      !FLASH_ALLOWED_MEDIA_MIME_RE.test(cleanMime)
    ) {
      throw new Error('Dados de Flash inválidos.');
    }
    const now = Date.now();
    const createdAt = Number.isFinite(event.createdAt) ? event.createdAt : now;
    const expiresAt = Number.isFinite(event.expiresAt)
      ? Math.min(event.expiresAt, createdAt + 25 * 60 * 60 * 1000)
      : createdAt + 24 * 60 * 60 * 1000;
    clean = {
      action: 'flash-post',
      flashId: cleanFlashId,
      mediaType: event.mediaType,
      mimeType: cleanMime,
      filePointer: pointer,
      createdAt,
      expiresAt,
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : now,
    };
  } else if (event.action === 'flash-delete') {
    const cleanFlashId = String(event.flashId || '').trim().slice(0, 64);
    if (!cleanFlashId) {
      throw new Error('ID de Flash inválido.');
    }
    clean = {
      action: 'flash-delete',
      flashId: cleanFlashId,
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'flash-viewed') {
    const cleanFlashId = String(event.flashId || '').trim().slice(0, 64);
    if (!cleanFlashId) {
      throw new Error('ID de Flash inválido.');
    }
    clean = {
      action: 'flash-viewed',
      flashId: cleanFlashId,
      sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
    };
  } else if (event.action === 'delete-message') {
    const cleanMsgId = String(event.messageId || '').trim().slice(0, 80);
    if (!cleanMsgId) {
      throw new Error('ID de mensagem inválido.');
    }
    clean = {
      action: 'delete-message',
      messageId: cleanMsgId,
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
  | { kind: 'game'; event: GameSyncEvent }
  | { kind: 'group'; event: GroupSyncEvent }
  | { kind: 'reply'; text: string; replyTo: ReplyReference };

function sanitizeReplyReference(raw: unknown): ReplyReference | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 80) : '';
  const senderName = typeof r.senderName === 'string' ? r.senderName.trim().slice(0, 48) : '';
  const text = typeof r.text === 'string' ? r.text.trim().slice(0, 240) : '';
  if (!id || !text) return undefined;
  return {
    id,
    senderName: senderName || 'Contato',
    text,
    ...(typeof r.isOutgoing === 'boolean' ? { isOutgoing: r.isOutgoing } : {}),
  };
}

export function encodeReplyWirePayload(text: string, replyTo: ReplyReference): Uint8Array {
  const cleanReply = sanitizeReplyReference(replyTo);
  if (!cleanReply) {
    return encodeTextWireBytes(text);
  }
  const cleanText = String(text || '').trim().slice(0, 4000);
  const jsonBytes = encoder.encode(JSON.stringify({ text: cleanText, replyTo: cleanReply }));
  const out = new Uint8Array(6 + jsonBytes.length);
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_REPLY;
  out.set(jsonBytes, 6);
  return out;
}

const VALID_GROUP_ACTIONS = new Set<GroupSyncAction>([
  'invite',
  'invite-accept',
  'invite-decline',
  'message',
  'file',
  'messages-read',
  'delete-message',
  'add-member',
  'remove-member',
  'leave',
  'rename',
  'avatar',
  'clear-history',
  'dissolve',
  'live-start',
  'live-join',
  'live-leave',
  'live-end',
  'live-cam-state',
]);

const GROUP_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const GROUP_LIVE_CALL_ID_RE = /^glive_[a-zA-Z0-9_-]{8,48}$/;

function sanitizeGroupMember(raw: unknown): GroupMember | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const peerId = typeof r.peerId === 'string' ? r.peerId.trim().slice(0, 80) : '';
  const displayName = typeof r.displayName === 'string' ? r.displayName.trim().slice(0, 48) : '';
  if (!peerId || !displayName) return null;
  const joinedAt =
    typeof r.joinedAt === 'number' && Number.isFinite(r.joinedAt) && r.joinedAt > 0
      ? Math.floor(r.joinedAt)
      : Date.now();
  let publicKeyJwk: PublicKeyJwk | undefined;
  if (r.publicKeyJwk && typeof r.publicKeyJwk === 'object') {
    const jwk = r.publicKeyJwk as Record<string, unknown>;
    if (
      jwk.kty === 'EC' &&
      jwk.crv === 'P-256' &&
      typeof jwk.x === 'string' &&
      typeof jwk.y === 'string' &&
      jwk.x.length <= 128 &&
      jwk.y.length <= 128
    ) {
      publicKeyJwk = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
    }
  }
  const pqPublicKeyB64 =
    typeof r.pqPublicKeyB64 === 'string' && r.pqPublicKeyB64.length > 0 && r.pqPublicKeyB64.length <= 4096
      ? r.pqPublicKeyB64
      : undefined;
  return {
    peerId,
    displayName,
    joinedAt,
    ...(publicKeyJwk ? { publicKeyJwk } : {}),
    ...(pqPublicKeyB64 ? { pqPublicKeyB64 } : {}),
  };
}

function sanitizeGroupMembers(raw: unknown): GroupMember[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: GroupMember[] = [];
  for (const item of raw) {
    if (out.length >= MAX_GROUP_MEMBERS) break;
    const member = sanitizeGroupMember(item);
    if (!member || seen.has(member.peerId)) continue;
    seen.add(member.peerId);
    out.push(member);
  }
  return out;
}

export function encodeGroupWirePayload(event: GroupSyncEvent): Uint8Array {
  const cleanGroupId = String(event.groupId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!GROUP_ID_RE.test(cleanGroupId)) {
    throw new Error('ID do grupo inválido.');
  }
  if (!VALID_GROUP_ACTIONS.has(event.action)) {
    throw new Error('Ação de grupo inválida.');
  }
  const cleanAttachment =
    event.attachment && typeof event.attachment === 'object'
      ? {
          name: sanitizeFileName(String(event.attachment.name || 'arquivo-selo')),
          mimeType: String(event.attachment.mimeType || 'application/octet-stream').slice(0, 120),
          size: Math.min(Math.max(0, Math.floor(event.attachment.size || 0)), MAX_ATTACHMENT_BYTES),
          viewOnce: Boolean(event.attachment.viewOnce),
          ...(event.attachment.metadataStripped ? { metadataStripped: true } : {}),
          ...(event.attachment.isVideoNote ? { isVideoNote: true } : {}),
        }
      : undefined;
  const cleanFilePointer =
    event.filePointer &&
    HEX_64_RE.test(event.filePointer.id) &&
    HEX_64_RE.test(event.filePointer.sha256) &&
    HEX_64_RE.test(event.filePointer.deleteToken)
      ? event.filePointer
      : undefined;
  const cleanInlineFileB64 =
    typeof event.inlineFileB64 === 'string' &&
    event.inlineFileB64.length > 0 &&
    event.inlineFileB64.length <= 2_800_000
      ? event.inlineFileB64
      : undefined;
  const clean: GroupSyncEvent = {
    action: event.action,
    groupId: cleanGroupId,
    sentAt: Number.isFinite(event.sentAt) ? Math.floor(event.sentAt) : Date.now(),
    ...(typeof event.groupName === 'string' && event.groupName.trim()
      ? { groupName: event.groupName.trim().slice(0, 48) }
      : {}),
    ...(typeof event.creatorPeerId === 'string' && event.creatorPeerId.trim()
      ? { creatorPeerId: event.creatorPeerId.trim().slice(0, 80) }
      : {}),
    ...(typeof event.newCreatorPeerId === 'string' && event.newCreatorPeerId.trim()
      ? { newCreatorPeerId: event.newCreatorPeerId.trim().slice(0, 80) }
      : {}),
    ...(Array.isArray(event.members) && event.members.length > 0
      ? { members: sanitizeGroupMembers(event.members) }
      : {}),
    ...(typeof event.memberCount === 'number' && Number.isFinite(event.memberCount) && event.memberCount >= 1
      ? { memberCount: Math.min(Math.floor(event.memberCount), MAX_GROUP_MEMBERS) }
      : {}),
    ...(typeof event.targetPeerId === 'string' && event.targetPeerId.trim()
      ? { targetPeerId: event.targetPeerId.trim().slice(0, 80) }
      : {}),
    ...(typeof event.targetName === 'string' && event.targetName.trim()
      ? { targetName: event.targetName.trim().slice(0, 48) }
      : {}),
    ...(typeof event.callId === 'string' && GROUP_LIVE_CALL_ID_RE.test(event.callId.trim())
      ? { callId: event.callId.trim() }
      : {}),
    ...(typeof event.msgId === 'string' && event.msgId.trim()
      ? { msgId: event.msgId.trim().slice(0, 64) }
      : {}),
    ...(Array.isArray(event.messageIds) && event.messageIds.length > 0
      ? {
          messageIds: event.messageIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim().slice(0, 64))
            .slice(0, 50),
        }
      : {}),
    ...(typeof event.text === 'string'
      ? { text: event.text.trim().slice(0, 4000) }
      : {}),
    ...(typeof event.senderName === 'string' && event.senderName.trim()
      ? { senderName: event.senderName.trim().slice(0, 48) }
      : {}),
    ...(typeof event.avatarDataUrl === 'string' &&
    (event.avatarDataUrl === '' || isValidSafeAvatarDataUrl(event.avatarDataUrl))
      ? { avatarDataUrl: event.avatarDataUrl }
      : {}),
    ...(cleanAttachment ? { attachment: cleanAttachment } : {}),
    ...(cleanFilePointer ? { filePointer: cleanFilePointer } : {}),
    ...(cleanInlineFileB64 ? { inlineFileB64: cleanInlineFileB64 } : {}),
    ...(event.replyTo ? { replyTo: sanitizeReplyReference(event.replyTo) } : {}),
  };
  const jsonBytes = encoder.encode(JSON.stringify(clean));
  const out = new Uint8Array(6 + jsonBytes.length);
  out.set(WIRE_MAGIC, 0);
  out[5] = KIND_GROUP;
  out.set(jsonBytes, 6);
  return out;
}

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

    if (action === 'flash-post') {
      const flashId = typeof rawJson.flashId === 'string' ? rawJson.flashId.trim().slice(0, 64) : '';
      const mediaType = rawJson.mediaType;
      const mimeType = typeof rawJson.mimeType === 'string' ? rawJson.mimeType.trim().slice(0, 48) : '';
      const filePointer = sanitizeFlashPointer(rawJson.filePointer);
      if (
        !flashId ||
        (mediaType !== 'image' && mediaType !== 'video') ||
        !FLASH_ALLOWED_MEDIA_MIME_RE.test(mimeType) ||
        !filePointer
      ) {
        throw new Error('Flash recebido inválido.');
      }
      const createdAt =
        typeof rawJson.createdAt === 'number' && Number.isFinite(rawJson.createdAt)
          ? rawJson.createdAt
          : sentAt;
      const rawExpires =
        typeof rawJson.expiresAt === 'number' && Number.isFinite(rawJson.expiresAt)
          ? rawJson.expiresAt
          : createdAt + 24 * 60 * 60 * 1000;
      const expiresAt = Math.min(rawExpires, createdAt + 25 * 60 * 60 * 1000);
      return {
        kind: 'control',
        event: {
          action: 'flash-post',
          flashId,
          mediaType,
          mimeType,
          filePointer,
          createdAt,
          expiresAt,
          sentAt,
        },
      };
    }

    if (action === 'flash-delete') {
      const flashId = typeof rawJson.flashId === 'string' ? rawJson.flashId.trim().slice(0, 64) : '';
      if (!flashId) throw new Error('Evento de remoção de Flash inválido.');
      return {
        kind: 'control',
        event: { action: 'flash-delete', flashId, sentAt },
      };
    }

    if (action === 'flash-viewed') {
      const flashId = typeof rawJson.flashId === 'string' ? rawJson.flashId.trim().slice(0, 64) : '';
      if (!flashId) throw new Error('Evento de visualização de Flash inválido.');
      return {
        kind: 'control',
        event: { action: 'flash-viewed', flashId, sentAt },
      };
    }

    if (action === 'delete-message') {
      const messageId =
        typeof rawJson.messageId === 'string' ? rawJson.messageId.trim().slice(0, 80) : '';
      if (!messageId) throw new Error('Evento de exclusão de mensagem inválido.');
      return {
        kind: 'control',
        event: { action: 'delete-message', messageId, sentAt },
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

  if (kind === KIND_GROUP) {
    const rawJson = JSON.parse(decoder.decode(bytes.subarray(6))) as Record<string, unknown>;
    const action = rawJson.action as GroupSyncAction;
    const groupId = typeof rawJson.groupId === 'string' ? rawJson.groupId.trim() : '';
    if (!VALID_GROUP_ACTIONS.has(action) || !GROUP_ID_RE.test(groupId)) {
      throw new Error('Evento de grupo inválido.');
    }
    const sentAt =
      typeof rawJson.sentAt === 'number' && Number.isFinite(rawJson.sentAt)
        ? Math.floor(rawJson.sentAt)
        : Date.now();
    const members = sanitizeGroupMembers(rawJson.members);
    const rawAtt = rawJson.attachment && typeof rawJson.attachment === 'object'
      ? (rawJson.attachment as Record<string, unknown>)
      : null;
    const attachment: MessageAttachmentMeta | undefined = rawAtt
      ? {
          name: sanitizeFileName(typeof rawAtt.name === 'string' ? rawAtt.name : 'arquivo-selo'),
          mimeType:
            typeof rawAtt.mimeType === 'string' && rawAtt.mimeType.trim()
              ? rawAtt.mimeType.trim().slice(0, 120)
              : 'application/octet-stream',
          size:
            typeof rawAtt.size === 'number' && Number.isFinite(rawAtt.size)
              ? Math.min(Math.max(0, Math.floor(rawAtt.size)), MAX_ATTACHMENT_BYTES)
              : 0,
          viewOnce: Boolean(rawAtt.viewOnce),
          ...(rawAtt.metadataStripped ? { metadataStripped: true } : {}),
          ...(rawAtt.isVideoNote ? { isVideoNote: true } : {}),
        }
      : undefined;
    const rawPtr = rawJson.filePointer && typeof rawJson.filePointer === 'object'
      ? (rawJson.filePointer as Record<string, unknown>)
      : null;
    const ptrId = rawPtr && typeof rawPtr.id === 'string' ? rawPtr.id : '';
    const ptrSha = rawPtr && typeof rawPtr.sha256 === 'string' ? rawPtr.sha256 : '';
    const ptrDel = rawPtr && typeof rawPtr.deleteToken === 'string' ? rawPtr.deleteToken : '';
    const ptrKey = rawPtr && typeof rawPtr.keyB64 === 'string' ? rawPtr.keyB64 : '';
    const ptrIv = rawPtr && typeof rawPtr.ivB64 === 'string' ? rawPtr.ivB64 : '';
    const ptrCipherSize =
      rawPtr && typeof rawPtr.cipherSize === 'number' && Number.isFinite(rawPtr.cipherSize)
        ? Math.floor(rawPtr.cipherSize)
        : 0;
    const filePointer =
      rawPtr &&
      HEX_64_RE.test(ptrId) &&
      HEX_64_RE.test(ptrSha) &&
      HEX_64_RE.test(ptrDel) &&
      ptrKey.length >= 40 &&
      ptrKey.length <= 64 &&
      ptrIv.length >= 14 &&
      ptrIv.length <= 32 &&
      ptrCipherSize > 0 &&
      ptrCipherSize <= MAX_ATTACHMENT_BYTES + 4096
        ? { id: ptrId, keyB64: ptrKey, ivB64: ptrIv, sha256: ptrSha, deleteToken: ptrDel, cipherSize: ptrCipherSize }
        : undefined;
    const inlineFileB64 =
      typeof rawJson.inlineFileB64 === 'string' &&
      rawJson.inlineFileB64.length > 0 &&
      rawJson.inlineFileB64.length <= 2_800_000
        ? rawJson.inlineFileB64
        : undefined;
    const cleanReplyRef = sanitizeReplyReference(rawJson.replyTo);
    const event: GroupSyncEvent = {
      action,
      groupId,
      sentAt,
      ...(typeof rawJson.groupName === 'string' && rawJson.groupName.trim()
        ? { groupName: rawJson.groupName.trim().slice(0, 48) }
        : {}),
      ...(typeof rawJson.creatorPeerId === 'string' && rawJson.creatorPeerId.trim()
        ? { creatorPeerId: rawJson.creatorPeerId.trim().slice(0, 80) }
        : {}),
      ...(typeof rawJson.newCreatorPeerId === 'string' && rawJson.newCreatorPeerId.trim()
        ? { newCreatorPeerId: rawJson.newCreatorPeerId.trim().slice(0, 80) }
        : {}),
      ...(members.length > 0 ? { members } : {}),
      ...(typeof rawJson.memberCount === 'number' && Number.isFinite(rawJson.memberCount) && rawJson.memberCount >= 1
        ? { memberCount: Math.min(Math.floor(rawJson.memberCount), MAX_GROUP_MEMBERS) }
        : {}),
      ...(typeof rawJson.targetPeerId === 'string' && rawJson.targetPeerId.trim()
        ? { targetPeerId: rawJson.targetPeerId.trim().slice(0, 80) }
        : {}),
      ...(typeof rawJson.targetName === 'string' && rawJson.targetName.trim()
        ? { targetName: rawJson.targetName.trim().slice(0, 48) }
        : {}),
      ...(typeof rawJson.callId === 'string' && GROUP_LIVE_CALL_ID_RE.test(rawJson.callId.trim())
        ? { callId: rawJson.callId.trim() }
        : {}),
      ...(typeof rawJson.msgId === 'string' && rawJson.msgId.trim()
        ? { msgId: rawJson.msgId.trim().slice(0, 64) }
        : {}),
      ...(Array.isArray(rawJson.messageIds) && rawJson.messageIds.length > 0
        ? {
            messageIds: rawJson.messageIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim().slice(0, 64))
              .slice(0, 50),
          }
        : {}),
      ...(typeof rawJson.text === 'string'
        ? { text: rawJson.text.trim().slice(0, 4000) }
        : {}),
      ...(typeof rawJson.senderName === 'string' && rawJson.senderName.trim()
        ? { senderName: rawJson.senderName.trim().slice(0, 48) }
        : {}),
      ...(typeof rawJson.avatarDataUrl === 'string' &&
      (rawJson.avatarDataUrl === '' || isValidSafeAvatarDataUrl(rawJson.avatarDataUrl))
        ? { avatarDataUrl: rawJson.avatarDataUrl }
        : {}),
      ...(attachment ? { attachment } : {}),
      ...(filePointer ? { filePointer } : {}),
      ...(inlineFileB64 ? { inlineFileB64 } : {}),
      ...(cleanReplyRef ? { replyTo: cleanReplyRef } : {}),
    };
    return { kind: 'group', event };
  }

  if (kind === KIND_REPLY) {
    const rawJson = JSON.parse(decoder.decode(bytes.subarray(6))) as Record<string, unknown>;
    const text = typeof rawJson.text === 'string' ? rawJson.text.trim().slice(0, 4000) : '';
    const replyTo = sanitizeReplyReference(rawJson.replyTo);
    if (!replyTo) {
      return { kind: 'text', text };
    }
    return { kind: 'reply', text, replyTo };
  }

  throw new Error('Tipo de pacote desconhecido.');
}
