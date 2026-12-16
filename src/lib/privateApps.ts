export interface PrivateSandboxApp {
  id: string;
  name: string;
  url: string;
  shortLabel: string;
  accentClass: string;
  isCustom?: boolean;
}

export const PRIVATE_SANDBOX_APPS_KEY = 'selo_private_sandbox_apps_v1';
export const PRIVATE_SANDBOX_EPHEMERAL_KEY = 'selo_private_sandbox_ephemeral_v1';

export const PRIVATE_APP_PRESETS: readonly PrivateSandboxApp[] = [
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    url: 'https://duckduckgo.com/',
    shortLabel: 'DD',
    accentClass: 'bg-orange-600 text-white',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    url: 'https://www.instagram.com/',
    shortLabel: 'IG',
    accentClass: 'bg-rose-600 text-white',
  },
  {
    id: 'facebook',
    name: 'Facebook',
    url: 'https://m.facebook.com/',
    shortLabel: 'FB',
    accentClass: 'bg-blue-600 text-white',
  },
  {
    id: 'telegram',
    name: 'Telegram',
    url: 'https://web.telegram.org/k/',
    shortLabel: 'TG',
    accentClass: 'bg-sky-600 text-white',
  },
  {
    id: 'x',
    name: 'X',
    url: 'https://x.com/',
    shortLabel: 'X',
    accentClass: 'bg-slate-900 text-white dark:bg-slate-700',
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    url: 'https://www.tiktok.com/',
    shortLabel: 'TT',
    accentClass: 'bg-zinc-900 text-white dark:bg-zinc-700',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    url: 'https://m.youtube.com/',
    shortLabel: 'YT',
    accentClass: 'bg-red-600 text-white',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    url: 'https://www.reddit.com/',
    shortLabel: 'RD',
    accentClass: 'bg-orange-600 text-white',
  },
  {
    id: 'wikipedia',
    name: 'Wikipédia',
    url: 'https://pt.m.wikipedia.org/',
    shortLabel: 'WK',
    accentClass: 'bg-slate-700 text-white',
  },
];

interface SeloAndroidSandboxBridge {
  isAvailable?: () => boolean;
  openPrivateSandbox?: (url: string, title: string, ephemeral: boolean) => boolean;
  clearPrivateSandboxData?: () => void;
}

function getSandboxBridge(): SeloAndroidSandboxBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { SeloAndroid?: SeloAndroidSandboxBridge }).SeloAndroid;
  if (!candidate) return null;
  try {
    return typeof candidate.isAvailable === 'function' && candidate.isAvailable() ? candidate : null;
  } catch {
    return null;
  }
}

function isPrivateOrLocalHostname(host: string): boolean {
  const lower = host.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower === '0.0.0.0' ||
    lower === '[::1]' ||
    lower === '::1'
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4) return false;
  const a = Number(ipv4[1]);
  const b = Number(ipv4[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export function validateSandboxUrl(raw: string): { ok: true; url: string; hostname: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Digite o endereço do site.' };
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Use apenas links HTTP ou HTTPS válidos.' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.') || isPrivateOrLocalHostname(parsed.hostname)) {
      return { ok: false, error: 'Informe um endereço público válido (ex.: instagram.com).' };
    }
    return { ok: true, url: parsed.toString(), hostname: parsed.hostname };
  } catch {
    return { ok: false, error: 'Endereço inválido. Exemplo: https://instagram.com' };
  }
}

export function loadPrivateSandboxApps(): PrivateSandboxApp[] {
  try {
    const raw = localStorage.getItem(PRIVATE_SANDBOX_APPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PrivateSandboxApp =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.url === 'string' &&
        validateSandboxUrl(item.url).ok
    );
  } catch {
    return [];
  }
}

export function savePrivateSandboxApps(apps: PrivateSandboxApp[]): void {
  try {
    localStorage.setItem(PRIVATE_SANDBOX_APPS_KEY, JSON.stringify(apps.slice(0, 16)));
  } catch {
    // Ignore storage error
  }
}

export function loadPrivateSandboxEphemeral(): boolean {
  try {
    const raw = localStorage.getItem(PRIVATE_SANDBOX_EPHEMERAL_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function savePrivateSandboxEphemeral(ephemeral: boolean): void {
  try {
    localStorage.setItem(PRIVATE_SANDBOX_EPHEMERAL_KEY, ephemeral ? '1' : '0');
  } catch {
    // Ignore
  }
}

export function hasNativePrivateSandbox(): boolean {
  const bridge = getSandboxBridge();
  return Boolean(bridge && typeof bridge.openPrivateSandbox === 'function');
}

export function openInPrivateSandbox(app: PrivateSandboxApp, ephemeral: boolean): boolean {
  const checked = validateSandboxUrl(app.url);
  if (!checked.ok) return false;
  const bridge = getSandboxBridge();
  if (!bridge || typeof bridge.openPrivateSandbox !== 'function') {
    return false;
  }
  try {
    return Boolean(bridge.openPrivateSandbox(checked.url, app.name, ephemeral));
  } catch {
    return false;
  }
}

export function clearNativeSandboxData(): boolean {
  const bridge = getSandboxBridge();
  if (!bridge || typeof bridge.clearPrivateSandboxData !== 'function') return false;
  try {
    bridge.clearPrivateSandboxData();
    return true;
  } catch {
    return false;
  }
}
