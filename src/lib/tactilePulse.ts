import { getSecureItem, removeSecureItem, setSecureItem } from './secureLocalStore';

const RECIPIENT_PULSE_PHOTO_KEY = 'selo_recipient_pulse_photo_v1';

interface SeloAndroidTactileBridge {
  isAvailable?: () => boolean;
  hasVibratorHardware?: () => boolean;
  triggerTactilePattern?: (patternJson: string) => boolean;
  syncLiveSignalConfig?: (liveKeysJson: string, audioMode: string, secretPhotoB64: string) => void;
  syncLivePhotoPrivacy?: (photoMode: string, photoSourceMode: string) => void;
}

function getTactileNativeBridge(): SeloAndroidTactileBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { SeloAndroid?: SeloAndroidTactileBridge }).SeloAndroid;
  if (!candidate) return null;
  try {
    return typeof candidate.isAvailable === 'function' && candidate.isAvailable() ? candidate : null;
  } catch {
    return null;
  }
}

export interface TactilePreset {
  id: string;
  label: string;
  patternMs: number[];
}

export const TACTILE_PRESETS: readonly TactilePreset[] = [
  {
    id: 'double-tap',
    label: '2 toques',
    patternMs: [140, 220, 140],
  },
  {
    id: 'long-hold',
    label: '1 longo',
    patternMs: [550],
  },
  {
    id: 'triple-wave',
    label: 'Chamado (3x)',
    patternMs: [120, 190, 120, 190, 380],
  },
];

export function syncNativeLiveSignalConfig(
  liveKeys: Array<{ peerId: string; label: string; keyB64: string }>,
  audioMode: 'always' | 'headset' | 'off',
  secretPhotoB64: string,
  photoMode: 'always' | 'open-only' | 'off' = 'always',
  photoSourceMode: 'both' | 'secret-only' = 'both'
): void {
  const bridge = getTactileNativeBridge();
  if (!bridge) return;
  if (typeof bridge.syncLiveSignalConfig === 'function') {
    try {
      bridge.syncLiveSignalConfig(JSON.stringify(liveKeys.slice(0, 100)), audioMode, secretPhotoB64 || '');
    } catch {
      // Ignore native bridge sync error
    }
  }
  if (typeof bridge.syncLivePhotoPrivacy === 'function') {
    try {
      bridge.syncLivePhotoPrivacy(photoMode, photoSourceMode);
    } catch {
      // Ignore if running on older APK without photo privacy bridge
    }
  }
}

export function loadRecipientSecretPhoto(): string {
  try {
    return getSecureItem(RECIPIENT_PULSE_PHOTO_KEY) || '';
  } catch {
    return '';
  }
}

export function saveRecipientSecretPhoto(dataUrlOrB64: string): void {
  try {
    if (!dataUrlOrB64) {
      removeSecureItem(RECIPIENT_PULSE_PHOTO_KEY);
    } else {
      setSecureItem(RECIPIENT_PULSE_PHOTO_KEY, dataUrlOrB64);
    }
  } catch {
    // Ignore storage restriction
  }
}

export async function compressImageForLiveFlash(file: File): Promise<{
  base64: string;
  mimeType: string;
  dataUrl: string;
}> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível abrir a imagem selecionada.'));
      el.src = bitmapUrl;
    });

    const maxDim = 720;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Falha ao processar imagem.');
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.76;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > 240_000 && quality > 0.36) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    return {
      base64,
      mimeType: 'image/jpeg',
      dataUrl,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function hasTactileVibrationSupport(): {
  supported: boolean;
  mode: 'android-native' | 'web-vibrate' | 'visual-only';
} {
  const nativeBridge = getTactileNativeBridge();
  if (nativeBridge && typeof nativeBridge.triggerTactilePattern === 'function') {
    try {
      const hasHw =
        typeof nativeBridge.hasVibratorHardware === 'function'
          ? nativeBridge.hasVibratorHardware()
          : true;
      return hasHw
        ? { supported: true, mode: 'android-native' }
        : { supported: false, mode: 'visual-only' };
    } catch {
      return { supported: false, mode: 'visual-only' };
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const isIos =
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (!isIos) {
      return { supported: true, mode: 'web-vibrate' };
    }
  }

  return { supported: false, mode: 'visual-only' };
}

export function triggerSingleShortHaptic(durationMs = 45): void {
  const safeMs = Math.min(200, Math.max(25, Math.round(durationMs)));
  const nativeBridge = getTactileNativeBridge();
  if (nativeBridge && typeof nativeBridge.triggerTactilePattern === 'function') {
    try {
      nativeBridge.triggerTactilePattern(JSON.stringify([safeMs]));
      return;
    } catch {
      // Fallback below
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(safeMs);
    } catch {
      // Ignore unsupported environment
    }
  }
}

export function normalizeTactilePattern(raw: number[]): number[] {
  const out: number[] = [];
  let total = 0;
  for (let i = 0; i < raw.length && out.length < 32; i++) {
    const val = raw[i];
    if (!Number.isFinite(val) || val <= 0) continue;
    // Enforce >= 140ms pauses on odd indices so hardware motors clearly separate each tap
    const minVal = i % 2 === 1 ? 140 : 40;
    const clamped = Math.min(1200, Math.max(minVal, Math.round(val)));
    if (total + clamped > 10_000) break;
    out.push(clamped);
    total += clamped;
  }
  return out;
}

export function summarizeTactilePattern(patternMs: number[]): {
  tapCount: number;
  totalMs: number;
} {
  let tapCount = 0;
  let totalMs = 0;
  for (let i = 0; i < patternMs.length; i++) {
    totalMs += patternMs[i];
    if (i % 2 === 0) tapCount++;
  }
  return { tapCount, totalMs };
}

export function playBase64AudioClip(base64: string, mimeType = 'audio/webm'): HTMLAudioElement | null {
  try {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType || 'audio/webm' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = 1.0;
    const cleanup = () => {
      URL.revokeObjectURL(url);
    };
    audio.onended = cleanup;
    audio.onerror = cleanup;
    void audio.play().catch(() => {
      cleanup();
    });
    return audio;
  } catch {
    return null;
  }
}

export interface TactilePlaybackHandle {
  hardwareTriggered: boolean;
  cancel: () => void;
}

export function playTactilePulse(
  patternMs: number[],
  callbacks?: {
    onStepChange?: (vibrating: boolean, stepIndex: number) => void;
    onComplete?: () => void;
  }
): TactilePlaybackHandle {
  const clean = normalizeTactilePattern(patternMs);
  if (clean.length === 0) {
    callbacks?.onComplete?.();
    return { hardwareTriggered: false, cancel: () => {} };
  }

  let hardwareTriggered = false;
  const nativeBridge = getTactileNativeBridge();
  if (nativeBridge && typeof nativeBridge.triggerTactilePattern === 'function') {
    try {
      hardwareTriggered = Boolean(nativeBridge.triggerTactilePattern(JSON.stringify(clean)));
    } catch {
      hardwareTriggered = false;
    }
  } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      hardwareTriggered = Boolean(navigator.vibrate(clean));
    } catch {
      hardwareTriggered = false;
    }
  }

  const timers: number[] = [];
  let cancelled = false;
  let cursorMs = 0;

  for (let idx = 0; idx < clean.length; idx++) {
    const isPulse = idx % 2 === 0;
    const stepIdx = idx;
    const startDelay = cursorMs;
    const t = window.setTimeout(() => {
      if (!cancelled) {
        callbacks?.onStepChange?.(isPulse, stepIdx);
      }
    }, startDelay);
    timers.push(t);
    cursorMs += clean[idx];
  }

  const endTimer = window.setTimeout(() => {
    if (!cancelled) {
      callbacks?.onStepChange?.(false, -1);
      callbacks?.onComplete?.();
    }
  }, cursorMs);
  timers.push(endTimer);

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    for (const id of timers) {
      window.clearTimeout(id);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore
      }
    }
  };

  return { hardwareTriggered, cancel };
}
