const SERVER_URL_STORAGE_KEY = 'selo_server_url_v1';
export const SERVER_ENDPOINT_CHANGED_EVENT = 'selo:server-url-changed';
export const DEFAULT_PUBLIC_RELAY_URL = 'https://selo-studio-1.ai.studio';
const REMOVED_PROXY_RELAY_URL = 'https://round-flower-89fa.sync-grid-090.workers.dev';

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (typeof win.Capacitor?.isNativePlatform === 'function') {
    try {
      if (win.Capacitor.isNativePlatform()) return true;
    } catch {
      // Fallback to origin heuristic below
    }
  }
  const { protocol, hostname } = window.location;
  if (protocol === 'capacitor:') return true;
  // Capacitor Android serves local dist/ over https://localhost by default
  if (protocol === 'https:' && hostname === 'localhost') return true;
  return false;
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    const isLocalHost =
      /^localhost(?::|\/|$)/i.test(candidate) ||
      /^127\.0\.0\.1(?::|\/|$)/.test(candidate) ||
      /^192\.168\./.test(candidate) ||
      /^10\./.test(candidate) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(candidate);
    candidate = `${isLocalHost ? 'http' : 'https'}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

export function loadCustomServerUrl(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    const raw = localStorage.getItem(SERVER_URL_STORAGE_KEY) || '';
    const normalized = normalizeServerUrl(raw);
    if (normalized === REMOVED_PROXY_RELAY_URL) {
      return '';
    }
    return normalized;
  } catch {
    return '';
  }
}

export function saveCustomServerUrl(raw: string): string {
  const normalized = normalizeServerUrl(raw);
  if (typeof localStorage !== 'undefined') {
    if (normalized) {
      localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SERVER_ENDPOINT_CHANGED_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function getConfiguredServerBaseUrl(): string {
  const custom = loadCustomServerUrl();
  if (custom) return custom;

  const envUrl =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_SELO_SERVER_URL === 'string'
      ? import.meta.env.VITE_SELO_SERVER_URL
      : '';
  const normalizedEnv = normalizeServerUrl(envUrl);
  if (normalizedEnv) return normalizedEnv;

  if (isNativeCapacitorRuntime()) {
    return DEFAULT_PUBLIC_RELAY_URL;
  }
  return '';
}

export function isRelayServerAvailable(): boolean {
  if (!isNativeCapacitorRuntime()) return true;
  return Boolean(getConfiguredServerBaseUrl());
}

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getConfiguredServerBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function buildRelayWsUrl(): string {
  const base = getConfiguredServerBaseUrl();
  if (base) {
    const parsed = new URL(base);
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProtocol}//${parsed.host}/ws`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

const KEEP_ALIVE_REASONS_KEY = '__seloRelayKeepAliveReasons';

function getKeepAliveReasonsSet(): Set<string> | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, Set<string> | undefined>;
  if (!(win[KEEP_ALIVE_REASONS_KEY] instanceof Set)) {
    win[KEEP_ALIVE_REASONS_KEY] = new Set<string>();
  }
  return win[KEEP_ALIVE_REASONS_KEY]!;
}

export function setRelayKeepAlive(reason: string, active: boolean): void {
  const set = getKeepAliveReasonsSet();
  if (!set) return;
  if (active) {
    set.add(reason);
  } else {
    set.delete(reason);
  }
}

export function isRelayKeepAliveActive(): boolean {
  const set = getKeepAliveReasonsSet();
  return Boolean(set && set.size > 0);
}

let lastWarmUpAt = 0;

export function warmUpRelayServer(): void {
  if (typeof window === 'undefined' || !isRelayServerAvailable()) return;
  const now = Date.now();
  if (now - lastWarmUpAt < 5_000) return;
  lastWarmUpAt = now;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5_000);
    void fetch(buildApiUrl('/api/health'), {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .catch(() => {
        // Best-effort connection warm-up
      })
      .finally(() => {
        window.clearTimeout(timer);
      });
  } catch {
    // Ignore warm-up errors
  }
}

export async function testSeloServerHealth(
  rawUrl: string
): Promise<{ ok: true; normalizedUrl: string } | { ok: false; error: string }> {
  const normalized = normalizeServerUrl(rawUrl);
  if (!normalized) {
    return {
      ok: false,
      error: 'Endereço inválido. Digite algo como https://seu-servidor.run.app',
    };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${normalized}/api/health`, {
      cache: 'no-store',
      signal: controller.signal,
    }).finally(() => window.clearTimeout(timer));

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        error:
          'Este endereço retornou uma página HTML (pode estar privado ou exigir login) em vez do servidor Selo.',
      };
    }

    const data = (await res.json()) as { ok?: boolean; mode?: string };
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: 'O servidor respondeu, mas não confirmou estar ativo para o Selo.',
      };
    }

    return { ok: true, normalizedUrl: normalized };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('abort')) {
      return {
        ok: false,
        error: 'Tempo esgotado ao tentar conectar neste servidor.',
      };
    }
    return {
      ok: false,
      error:
        'Não foi possível conectar a este servidor. Verifique se ele está online e acessível publicamente.',
    };
  }
}
