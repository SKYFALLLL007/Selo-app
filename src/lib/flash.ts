import { deleteAttachmentBlob } from './fileStore';
import { getSecureItem, setSecureItem } from './secureLocalStore';
import type { FlashItem } from '../types';

export const FLASH_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const FLASH_VIEW_DURATION_MS = 5000; // 5 seconds display for photo Flashes
export const FLASH_MAX_VIDEO_VIEW_MS = 20_000; // Up to 20 seconds playback for video Flashes
export const FLASH_MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB short video cap
export const FLASH_MAX_VIDEO_DURATION_SEC = 20.5; // Allow small encoder rounding over 20s

const FLASH_STORAGE_KEY = 'selo_flashes_v1';
const FLASH_LOG_STORAGE_KEY = 'selo_flash_log_v1';
const FLASH_SYNC_STORAGE_KEY = 'selo_flash_sync_v1';

export function getFlashBlobKey(flashId: string): string {
  return `flash_${flashId}`;
}

export async function computeFlashViewerHash(flashId: string, viewerPeerId: string): Promise<string> {
  const input = new TextEncoder().encode(`selo-flash-view:${flashId}:${viewerPeerId}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 12; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function pruneExpiredFlashes(items: FlashItem[], now = Date.now()): {
  active: FlashItem[];
  expired: FlashItem[];
} {
  const active: FlashItem[] = [];
  const expired: FlashItem[] = [];
  for (const item of items) {
    if (item && typeof item.expiresAt === 'number' && item.expiresAt > now) {
      active.push(item);
    } else if (item) {
      expired.push(item);
    }
  }
  return { active, expired };
}

export function pruneFlashLog(timestamps: number[], now = Date.now()): number[] {
  const cutoff = now - FLASH_TTL_MS;
  return timestamps.filter((ts) => typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff);
}

export function loadFlashes(): FlashItem[] {
  try {
    const raw = getSecureItem(FLASH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const { active, expired } = pruneExpiredFlashes(parsed as FlashItem[]);
    if (expired.length > 0) {
      for (const item of expired) {
        if (item?.id) void deleteAttachmentBlob(getFlashBlobKey(item.id));
      }
      saveFlashes(active);
    }
    return active;
  } catch {
    return [];
  }
}

export function saveFlashes(items: FlashItem[]): void {
  try {
    setSecureItem(FLASH_STORAGE_KEY, JSON.stringify(items.slice(-200)));
  } catch {
    // Ignore storage errors
  }
}

export function loadFlashPublishLog(): number[] {
  try {
    const raw = getSecureItem(FLASH_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const clean = pruneFlashLog(parsed as number[]);
    if (clean.length !== parsed.length) {
      saveFlashPublishLog(clean);
    }
    return clean;
  } catch {
    return [];
  }
}

export function saveFlashPublishLog(timestamps: number[]): void {
  try {
    setSecureItem(FLASH_LOG_STORAGE_KEY, JSON.stringify(pruneFlashLog(timestamps)));
  } catch {
    // Ignore storage errors
  }
}

export function loadFlashSyncMap(): Record<string, string[]> {
  try {
    const raw = getSecureItem(FLASH_SYNC_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

export function saveFlashSyncMap(map: Record<string, string[]>): void {
  try {
    setSecureItem(FLASH_SYNC_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function formatFlashAge(createdAt: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
  if (diffSec < 60) return 'agora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  return `há ${diffHours} h`;
}

function probeVideoDurationSec(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const cleanup = () => {
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Não foi possível ler a duração do vídeo.'));
    }, 6000);
    video.onloadedmetadata = () => {
      const duration = video.duration;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error('Vídeo inválido ou corrompido.'));
        return;
      }
      resolve(duration);
    };
    video.onerror = () => {
      cleanup();
      reject(new Error('Formato de vídeo não suportado neste aparelho.'));
    };
    video.src = url;
  });
}

async function compressFlashImage(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
      el.src = objectUrl;
    });
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW <= 0 || natH <= 0) {
      throw new Error('Dimensões de imagem inválidas.');
    }
    const maxEdge = 1080;
    const scale = Math.min(1, maxEdge / Math.max(natW, natH));
    const dstW = Math.max(1, Math.round(natW * scale));
    const dstH = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível processar a imagem neste aparelho.');
    }
    ctx.drawImage(img, 0, 0, dstW, dstH);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82)
    );
    if (!blob) {
      throw new Error('Não foi possível comprimir a imagem do Flash.');
    }
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareFlashMedia(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  mediaType: 'image' | 'video';
}> {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) {
    const compressed = await compressFlashImage(file);
    return { blob: compressed, mimeType: 'image/jpeg', mediaType: 'image' };
  }

  if (mime.startsWith('video/')) {
    if (file.size > FLASH_MAX_VIDEO_BYTES) {
      throw new Error('Vídeo muito grande. Escolha um vídeo curto de até 20 MB.');
    }
    const isInAppCapture = /^selo-flash-\d+\.(mp4|webm)$/i.test(file.name);
    if (!isInAppCapture) {
      const durationSec = await probeVideoDurationSec(file);
      if (durationSec > FLASH_MAX_VIDEO_DURATION_SEC) {
        throw new Error('O Flash aceita vídeos curtos de até 20 segundos.');
      }
    }
    const safeMime =
      /^video\/(mp4|webm|quicktime|ogg|3gpp)$/i.test(mime) ? mime : 'video/mp4';
    return { blob: file, mimeType: safeMime, mediaType: 'video' };
  }

  throw new Error('Escolha uma foto (JPG, PNG, WebP) ou um vídeo curto (até 20s).');
}
