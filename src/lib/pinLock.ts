import { getSecureItem, removeSecureItem, setSecureItem } from './secureLocalStore';

export type PinAutoLockMinutes = 0 | 1 | 5 | -1; // 0 = immediate on background, -1 = manual only

export interface PinLockConfig {
  enabled: boolean;
  saltB64: string;
  hashB64: string;
  autoLockMinutes: PinAutoLockMinutes;
  updatedAt: number;
  duressEnabled?: boolean;
  duressSaltB64?: string;
  duressHashB64?: string;
  failedAttempts?: number;
  lockedUntil?: number;
  wipeOnMaxAttempts?: boolean;
  iterations?: number;
}

export const PIN_MAX_FAILED_BEFORE_WIPE = 10;

const PIN_LOCK_KEY = 'selo_pin_lock_v1';
export const PIN_PBKDF2_ITERATIONS_V2 = 600_000;
export const PIN_PBKDF2_ITERATIONS_LEGACY = 100_000;

export function getPinLockoutDelayMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0;
  if (failedAttempts === 5) return 30_000;      // 30s
  if (failedAttempts === 6) return 60_000;      // 1m
  if (failedAttempts === 7) return 120_000;     // 2m
  if (failedAttempts === 8) return 300_000;     // 5m
  if (failedAttempts === 9) return 900_000;     // 15m
  return 1_800_000;                             // 30m
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePinHash(
  pin: string,
  salt: Uint8Array,
  iterations = PIN_PBKDF2_ITERATIONS_V2
): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(pin);
  const baseKey = await crypto.subtle.importKey('raw', encoded, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: new Uint8Array(salt),
      iterations,
    },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

function persistPinLockConfig(cfg: PinLockConfig): void {
  const serialized = JSON.stringify(cfg);
  try {
    setSecureItem(PIN_LOCK_KEY, serialized);
  } catch {
    // Ignore
  }
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export function loadPinLockConfig(): PinLockConfig | null {
  try {
    const raw =
      getSecureItem(PIN_LOCK_KEY) ||
      (typeof window !== 'undefined' ? window.localStorage?.getItem(PIN_LOCK_KEY) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PinLockConfig>;
    if (
      !parsed.enabled ||
      typeof parsed.saltB64 !== 'string' ||
      typeof parsed.hashB64 !== 'string'
    ) {
      return null;
    }
    const auto =
      parsed.autoLockMinutes === 0 ||
      parsed.autoLockMinutes === 1 ||
      parsed.autoLockMinutes === 5 ||
      parsed.autoLockMinutes === -1
        ? parsed.autoLockMinutes
        : 1;
    const hasDuress =
      Boolean(parsed.duressEnabled) &&
      typeof parsed.duressSaltB64 === 'string' &&
      typeof parsed.duressHashB64 === 'string';
    const failedAttempts =
      typeof parsed.failedAttempts === 'number' && parsed.failedAttempts > 0
        ? Math.floor(parsed.failedAttempts)
        : 0;
    const lockedUntil =
      typeof parsed.lockedUntil === 'number' && parsed.lockedUntil > 0
        ? Math.floor(parsed.lockedUntil)
        : 0;
    return {
      enabled: true,
      saltB64: parsed.saltB64,
      hashB64: parsed.hashB64,
      autoLockMinutes: auto,
      updatedAt: Number(parsed.updatedAt) || Date.now(),
      failedAttempts,
      lockedUntil,
      wipeOnMaxAttempts: Boolean(parsed.wipeOnMaxAttempts),
      iterations: typeof parsed.iterations === 'number' ? parsed.iterations : undefined,
      ...(hasDuress
        ? {
            duressEnabled: true,
            duressSaltB64: parsed.duressSaltB64,
            duressHashB64: parsed.duressHashB64,
          }
        : {}),
    };
  } catch {
    return null;
  }
}

export function getPinSecurityStatus(): {
  failedAttempts: number;
  lockedUntil: number;
  wipeOnMaxAttempts: boolean;
  isLockedOut: boolean;
} {
  const cfg = loadPinLockConfig();
  if (!cfg) {
    return { failedAttempts: 0, lockedUntil: 0, wipeOnMaxAttempts: false, isLockedOut: false };
  }
  const lockedUntil = cfg.lockedUntil ?? 0;
  return {
    failedAttempts: cfg.failedAttempts ?? 0,
    lockedUntil,
    wipeOnMaxAttempts: Boolean(cfg.wipeOnMaxAttempts),
    isLockedOut: lockedUntil > Date.now(),
  };
}

export function recordPinFailure(): {
  failedAttempts: number;
  lockedUntil: number;
  shouldWipe: boolean;
} {
  const cfg = loadPinLockConfig();
  if (!cfg) {
    return { failedAttempts: 0, lockedUntil: 0, shouldWipe: false };
  }
  const nextFails = (cfg.failedAttempts ?? 0) + 1;
  const delayMs = getPinLockoutDelayMs(nextFails);
  const lockedUntil = delayMs > 0 ? Date.now() + delayMs : 0;
  const shouldWipe = Boolean(cfg.wipeOnMaxAttempts) && nextFails >= PIN_MAX_FAILED_BEFORE_WIPE;
  const next: PinLockConfig = {
    ...cfg,
    failedAttempts: nextFails,
    lockedUntil,
    updatedAt: Date.now(),
  };
  persistPinLockConfig(next);
  return { failedAttempts: nextFails, lockedUntil, shouldWipe };
}

export function resetPinFailures(): void {
  const cfg = loadPinLockConfig();
  if (!cfg) return;
  if ((cfg.failedAttempts ?? 0) === 0 && (cfg.lockedUntil ?? 0) === 0) return;
  const next: PinLockConfig = {
    ...cfg,
    failedAttempts: 0,
    lockedUntil: 0,
    updatedAt: Date.now(),
  };
  persistPinLockConfig(next);
}

export function updatePinWipeOnMaxAttempts(enabled: boolean): PinLockConfig | null {
  const cfg = loadPinLockConfig();
  if (!cfg) return null;
  const next: PinLockConfig = {
    ...cfg,
    wipeOnMaxAttempts: enabled,
    updatedAt: Date.now(),
  };
  persistPinLockConfig(next);
  return next;
}

export async function verifyPinOutcome(pin: string): Promise<'real' | 'duress' | 'invalid'> {
  const cfg = loadPinLockConfig();
  if (!cfg) return 'real';
  if ((cfg.lockedUntil ?? 0) > Date.now()) return 'invalid';
  if (!/^\d{4,8}$/.test(pin)) return 'invalid';
  try {
    const salt = b64ToBytes(cfg.saltB64);
    const expected = b64ToBytes(cfg.hashB64);
    const targetIterations = cfg.iterations || PIN_PBKDF2_ITERATIONS_V2;

    const candidate = await derivePinHash(pin, salt, targetIterations);
    if (constantTimeEqual(expected, candidate)) {
      return 'real';
    }

    // Se o PIN legado de 100k ciclos foi configurado sem tag explícita de iterações:
    if (!cfg.iterations) {
      const legacyCandidate = await derivePinHash(pin, salt, PIN_PBKDF2_ITERATIONS_LEGACY);
      if (constantTimeEqual(expected, legacyCandidate)) {
        // Atualiza transparentemente para o padrão de 600.000 ciclos PBKDF2
        void (async () => {
          try {
            const upgradedHash = await derivePinHash(pin, salt, PIN_PBKDF2_ITERATIONS_V2);
            persistPinLockConfig({
              ...cfg,
              hashB64: bytesToB64(upgradedHash),
              iterations: PIN_PBKDF2_ITERATIONS_V2,
              updatedAt: Date.now(),
            });
          } catch {
            // Ignora falha silenciosa de atualização em background
          }
        })();
        return 'real';
      }
    }

    if (cfg.duressEnabled && cfg.duressSaltB64 && cfg.duressHashB64) {
      const dSalt = b64ToBytes(cfg.duressSaltB64);
      const dExpected = b64ToBytes(cfg.duressHashB64);
      const dCandidate = await derivePinHash(pin, dSalt, targetIterations);
      if (constantTimeEqual(dExpected, dCandidate)) {
        return 'duress';
      }
      if (!cfg.iterations) {
        const dLegacy = await derivePinHash(pin, dSalt, PIN_PBKDF2_ITERATIONS_LEGACY);
        if (constantTimeEqual(dExpected, dLegacy)) {
          return 'duress';
        }
      }
    }
    return 'invalid';
  } catch {
    return 'invalid';
  }
}

export async function setupPinLock(
  pin: string,
  autoLockMinutes: PinAutoLockMinutes = 1
): Promise<PinLockConfig> {
  if (!isValidPinFormat(pin)) {
    throw new Error('O PIN deve conter de 4 a 8 dígitos numéricos.');
  }
  const existing = loadPinLockConfig();
  if (existing?.duressEnabled && existing.duressSaltB64 && existing.duressHashB64) {
    const dSalt = b64ToBytes(existing.duressSaltB64);
    const dExpected = b64ToBytes(existing.duressHashB64);
    const dCandidate = await derivePinHash(
      pin,
      dSalt,
      existing.iterations || PIN_PBKDF2_ITERATIONS_V2
    );
    if (constantTimeEqual(dExpected, dCandidate)) {
      throw new Error('O PIN principal não pode ser igual ao PIN de coação.');
    }
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinHash(pin, salt, PIN_PBKDF2_ITERATIONS_V2);
  const cfg: PinLockConfig = {
    enabled: true,
    saltB64: bytesToB64(salt),
    hashB64: bytesToB64(hash),
    autoLockMinutes,
    updatedAt: Date.now(),
    failedAttempts: 0,
    lockedUntil: 0,
    wipeOnMaxAttempts: Boolean(existing?.wipeOnMaxAttempts),
    iterations: PIN_PBKDF2_ITERATIONS_V2,
    ...(existing?.duressEnabled && existing.duressSaltB64 && existing.duressHashB64
      ? {
          duressEnabled: true,
          duressSaltB64: existing.duressSaltB64,
          duressHashB64: existing.duressHashB64,
        }
      : {}),
  };
  persistPinLockConfig(cfg);
  return cfg;
}

export async function verifyPinLock(pin: string): Promise<boolean> {
  return (await verifyPinOutcome(pin)) === 'real';
}

export async function setupDuressPin(duressPin: string, realPin: string): Promise<PinLockConfig> {
  const cfg = loadPinLockConfig();
  if (!cfg) {
    throw new Error('Ative o PIN principal antes de configurar o PIN de coação.');
  }
  const realOk = await verifyPinLock(realPin);
  if (!realOk) {
    throw new Error('PIN principal atual incorreto.');
  }
  if (!isValidPinFormat(duressPin)) {
    throw new Error('O PIN de coação deve ter de 4 a 8 dígitos numéricos.');
  }
  if (duressPin === realPin) {
    throw new Error('O PIN de coação deve ser diferente do PIN principal.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinHash(duressPin, salt, PIN_PBKDF2_ITERATIONS_V2);
  const next: PinLockConfig = {
    ...cfg,
    duressEnabled: true,
    duressSaltB64: bytesToB64(salt),
    duressHashB64: bytesToB64(hash),
    iterations: PIN_PBKDF2_ITERATIONS_V2,
    updatedAt: Date.now(),
  };
  persistPinLockConfig(next);
  return next;
}

export async function clearDuressPin(realPin: string): Promise<PinLockConfig | null> {
  const cfg = loadPinLockConfig();
  if (!cfg) return null;
  const realOk = await verifyPinLock(realPin);
  if (!realOk) {
    throw new Error('PIN principal atual incorreto.');
  }
  const next: PinLockConfig = {
    enabled: cfg.enabled,
    saltB64: cfg.saltB64,
    hashB64: cfg.hashB64,
    autoLockMinutes: cfg.autoLockMinutes,
    updatedAt: Date.now(),
    failedAttempts: cfg.failedAttempts ?? 0,
    lockedUntil: cfg.lockedUntil ?? 0,
    wipeOnMaxAttempts: Boolean(cfg.wipeOnMaxAttempts),
    iterations: cfg.iterations,
  };
  persistPinLockConfig(next);
  return next;
}

export function updatePinAutoLock(autoLockMinutes: PinAutoLockMinutes): PinLockConfig | null {
  const cfg = loadPinLockConfig();
  if (!cfg) return null;
  const next: PinLockConfig = { ...cfg, autoLockMinutes, updatedAt: Date.now() };
  persistPinLockConfig(next);
  return next;
}

export function clearPinLock(): void {
  removeSecureItem(PIN_LOCK_KEY);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(PIN_LOCK_KEY);
    } catch {
      // Ignore
    }
  }
}
