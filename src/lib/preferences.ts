import type { VoiceMaskPreset } from '../types';

export type ThemeMode = 'light' | 'dark';
export type FontScale = 'normal' | 'large' | 'xlarge';

export interface AppearancePreferences {
  theme: ThemeMode;
  fontScale: FontScale;
  antiScreenshot?: boolean;
  stripMetadata?: boolean;
  voiceMask?: VoiceMaskPreset;
  sealedSender?: boolean;
}

const PREFS_KEY = 'selo_appearance_prefs_v1';

const DEFAULT_PREFS: AppearancePreferences = {
  theme: 'light',
  fontScale: 'normal',
  antiScreenshot: true,
  stripMetadata: true,
  voiceMask: 'off',
  sealedSender: true,
};

export function loadAppearancePreferences(): AppearancePreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AppearancePreferences>;
    const validVoiceMask =
      parsed.voiceMask === 'neutro' ||
      parsed.voiceMask === 'grave' ||
      parsed.voiceMask === 'agudo'
        ? parsed.voiceMask
        : 'off';
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      fontScale:
        parsed.fontScale === 'large' || parsed.fontScale === 'xlarge'
          ? parsed.fontScale
          : 'normal',
      antiScreenshot: parsed.antiScreenshot !== false,
      stripMetadata: parsed.stripMetadata !== false,
      voiceMask: validVoiceMask,
      sealedSender: parsed.sealedSender !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveAppearancePreferences(prefs: AppearancePreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyAppearancePreferences(prefs: AppearancePreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (prefs.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  if (prefs.antiScreenshot !== false) {
    root.classList.add('selo-anti-screenshot');
  } else {
    root.classList.remove('selo-anti-screenshot');
  }

  const rootPx = prefs.fontScale === 'xlarge' ? '20px' : prefs.fontScale === 'large' ? '18px' : '16px';
  root.style.fontSize = rootPx;
}
