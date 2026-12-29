// Transparent encrypted local storage layer for Selo.
// - On Android APK: encrypts values synchronously with hardware-backed AndroidKeyStore (AES-256-GCM, SELO-AKS1:).
// - On Web/PWA: encrypts values with a non-extractable AES-256-GCM CryptoKey stored in IndexedDB (SELO-LS1:).
// - Automatically migrates legacy plaintext entries on startup without data loss.

const WEB_PREFIX = 'SELO-LS1:';
const AKS_PREFIX = 'SELO-AKS1:';
const IDB_NAME = 'selo_keystore_v1';
const IDB_STORE = 'keys';
const IDB_KEY_ID = 'master_v1';

export const SECURE_STORAGE_KEYS = [
  'selo_identity_v1',
  'selo_contacts_v1',
  'selo_messages_v1',
  'selo_outbox_v1',
  'selo_outbox_handshakes_v1',
  'selo_pending_aliases_v1',
  'selo_revoked_peers_v1',
  'selo_sentinel_telemetry_v1',
  'selo_recipient_pulse_photo_v1',
  'selo_auto_vault_creds_v1',
  'selo_pin_lock_v1',
  'selo_search_history_v1',
  'selo_avatar_sync_v1',
  'selo_groups_v1',
  'selo_group_messages_v1',
  'selo_pending_group_invites_v1',
  'selo_blocked_groups_v1',
] as const;

interface AndroidSecureBridge {
  isAvailable?: () => boolean;
  secureStorageAvailable?: () => boolean;
  secureEncrypt?: (plaintext: string) => string;
  secureDecrypt?: (envelope: string) => string;
  secureWipeKey?: () => void;
}

export type SecureStorageMode = 'android-keystore' | 'web-indexeddb-aes' | 'uninitialized';

const memoryCache = new Map<string, string>();
let webMasterKey: CryptoKey | null = null;
let activeMode: SecureStorageMode = 'uninitialized';
let writeQueue: Promise<void> = Promise.resolve();

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getAndroidSecureBridge(): AndroidSecureBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { SeloAndroid?: AndroidSecureBridge }).SeloAndroid;
  if (!candidate) return null;
  try {
    if (
      typeof candidate.secureStorageAvailable === 'function' &&
      typeof candidate.secureEncrypt === 'function' &&
      typeof candidate.secureDecrypt === 'function' &&
      candidate.secureStorageAvailable()
    ) {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

function bytesToB64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
}

async function getOrCreateWebMasterKey(): Promise<CryptoKey | null> {
  if (webMasterKey) return webMasterKey;
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) return null;

  try {
    const db = await openKeyDb();
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY_ID);
      req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
      req.onerror = () => reject(req.error);
    });

    if (existing instanceof CryptoKey) {
      webMasterKey = existing;
      db.close();
      return existing;
    }

    const generated = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // non-extractable: cannot be dumped as raw bytes
      ['encrypt', 'decrypt']
    );

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(generated, IDB_KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    db.close();
    webMasterKey = generated;
    return generated;
  } catch {
    return null;
  }
}

async function webEncrypt(key: CryptoKey, storageKey: string, plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encoder.encode(`selo-ls1|${storageKey}`);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    encoder.encode(plaintext)
  );
  return `${WEB_PREFIX}${bytesToB64(iv)}:${bytesToB64(new Uint8Array(ct))}`;
}

async function webDecrypt(key: CryptoKey, storageKey: string, envelope: string): Promise<string | null> {
  if (!envelope.startsWith(WEB_PREFIX)) return null;
  const body = envelope.slice(WEB_PREFIX.length);
  const sep = body.indexOf(':');
  if (sep <= 0 || sep >= body.length - 1) return null;
  try {
    const iv = b64ToBytes(body.slice(0, sep));
    const ct = b64ToBytes(body.slice(sep + 1));
    const aad = encoder.encode(`selo-ls1|${storageKey}`);
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: aad },
      key,
      new Uint8Array(ct)
    );
    return decoder.decode(pt);
  } catch {
    return null;
  }
}

export async function hydrateSecureLocalStore(): Promise<SecureStorageMode> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return activeMode;
  }

  const android = getAndroidSecureBridge();
  if (android) {
    activeMode = 'android-keystore';
    for (const key of SECURE_STORAGE_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (raw === null) continue;
      if (raw.startsWith(AKS_PREFIX)) {
        const plain = android.secureDecrypt!(raw);
        if (plain) {
          memoryCache.set(key, plain);
        }
      } else if (!raw.startsWith(WEB_PREFIX)) {
        // Legacy plaintext entry -> migrate transparently into Android Keystore
        memoryCache.set(key, raw);
        const enc = android.secureEncrypt!(raw);
        if (enc) {
          try {
            window.localStorage.setItem(key, enc);
          } catch {
            // Ignore quota errors
          }
        }
      }
    }
    return activeMode;
  }

  const key = await getOrCreateWebMasterKey();
  if (key) {
    activeMode = 'web-indexeddb-aes';
    for (const storageKey of SECURE_STORAGE_KEYS) {
      const raw = window.localStorage.getItem(storageKey);
      if (raw === null) continue;
      if (raw.startsWith(WEB_PREFIX)) {
        const plain = await webDecrypt(key, storageKey, raw);
        if (plain !== null) {
          memoryCache.set(storageKey, plain);
        }
      } else if (!raw.startsWith(AKS_PREFIX)) {
        // Legacy plaintext entry -> migrate transparently to AES-256-GCM encrypted blob
        memoryCache.set(storageKey, raw);
        try {
          const enc = await webEncrypt(key, storageKey, raw);
          window.localStorage.setItem(storageKey, enc);
        } catch {
          // Ignore quota errors
        }
      }
    }
  }

  return activeMode;
}

export function getSecureItem(key: string): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  if (memoryCache.has(key)) {
    return memoryCache.get(key) ?? null;
  }
  const raw = window.localStorage.getItem(key);
  if (raw === null) return null;

  if (raw.startsWith(AKS_PREFIX)) {
    const android = getAndroidSecureBridge();
    if (!android) return null;
    const plain = android.secureDecrypt!(raw);
    if (plain) {
      memoryCache.set(key, plain);
      return plain;
    }
    return null;
  }
  if (raw.startsWith(WEB_PREFIX)) {
    // Wait until hydrateSecureLocalStore finishes before exposing encrypted blob
    return null;
  }
  return raw;
}

export function setSecureItem(key: string, value: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  memoryCache.set(key, value);

  const android = getAndroidSecureBridge();
  if (android) {
    activeMode = 'android-keystore';
    const enc = android.secureEncrypt!(value);
    if (enc) {
      try {
        window.localStorage.setItem(key, enc);
      } catch {
        // Ignore quota errors
      }
    }
    return;
  }

  // Never write raw plaintext to localStorage if web master key is active or initializing
  if (webMasterKey) {
    const k = webMasterKey;
    writeQueue = writeQueue
      .then(async () => {
        if (memoryCache.get(key) !== value) return;
        const enc = await webEncrypt(k, key, value);
        window.localStorage.setItem(key, enc);
      })
      .catch(() => {});
    return;
  }

  // Hydrate key asynchronously and flush encrypted
  writeQueue = writeQueue
    .then(async () => {
      const k = await getOrCreateWebMasterKey();
      if (!k) {
        window.localStorage.setItem(key, value);
        return;
      }
      activeMode = 'web-indexeddb-aes';
      if (memoryCache.get(key) !== value) return;
      const enc = await webEncrypt(k, key, value);
      window.localStorage.setItem(key, enc);
    })
    .catch(() => {});
}

export function removeSecureItem(key: string): void {
  memoryCache.delete(key);
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore errors
  }
}

export function wipeSecureStorage(): void {
  memoryCache.clear();
  webMasterKey = null;
  try {
    getAndroidSecureBridge()?.secureWipeKey?.();
  } catch {
    // Ignore native error
  }
  try {
    if (typeof indexedDB !== 'undefined') {
      indexedDB.deleteDatabase(IDB_NAME);
    }
  } catch {
    // Ignore IndexedDB errors
  }
}

export function getSecureStorageInfo(): { mode: SecureStorageMode; encryptedKeysCount: number } {
  let count = 0;
  if (typeof window !== 'undefined' && window.localStorage) {
    for (const key of SECURE_STORAGE_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (raw && (raw.startsWith(WEB_PREFIX) || raw.startsWith(AKS_PREFIX))) {
        count += 1;
      }
    }
  }
  return { mode: activeMode, encryptedKeysCount: count };
}
