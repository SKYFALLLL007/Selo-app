import type {
  ControlSyncEvent,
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

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB raw file max

const SAFE_PREVIEW_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export function isPreviewableImageMime(mimeType: string): boolean {
  return SAFE_PREVIEW_IMAGE_MIMES.has(mimeType.toLowerCase());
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
  if (fileBytes.length > MAX_ATTACHMENT_BYTES) {
    throw new Error('Arquivo excede o limite de 4 MB para envio direto na rede local.');
  }

  const safeMeta: MessageAttachmentMeta = {
    name: sanitizeFileName(meta.name),
    mimeType: (meta.mimeType || 'application/octet-stream').slice(0, 120),
    size: fileBytes.length,
    isStegoPng: Boolean(meta.isStegoPng),
    viewOnce: Boolean(meta.viewOnce),
    ...(meta.metadataStripped ? { metadataStripped: true } : {}),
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

export type DecodedWirePayload =
  | { kind: 'text'; text: string }
  | { kind: 'file'; meta: MessageAttachmentMeta; fileBytes: Uint8Array }
  | { kind: 'youtube'; event: YouTubeSyncEvent }
  | { kind: 'control'; event: ControlSyncEvent };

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
      isStegoPng: Boolean(rawMeta.isStegoPng),
      viewOnce: Boolean(rawMeta.viewOnce),
      ...(rawMeta.metadataStripped ? { metadataStripped: true } : {}),
    };
    return { kind: 'file', meta, fileBytes };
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

    throw new Error('Evento de controle inválido.');
  }

  throw new Error('Tipo de pacote desconhecido.');
}
