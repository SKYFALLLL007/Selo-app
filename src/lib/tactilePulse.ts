interface SeloAndroidTactileBridge {
  isAvailable?: () => boolean;
  hasVibratorHardware?: () => boolean;
  triggerTactilePattern?: (patternJson: string) => boolean;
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
    patternMs: [110, 120, 110],
  },
  {
    id: 'long-hold',
    label: '1 longo',
    patternMs: [480],
  },
  {
    id: 'triple-wave',
    label: 'Chamado (3x)',
    patternMs: [90, 100, 90, 100, 320],
  },
];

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
  const safeMs = Math.min(200, Math.max(20, Math.round(durationMs)));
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
    const clamped = Math.min(1200, Math.max(20, Math.round(val)));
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
