import type { Contact, ChatMessage, GroupMessage, SeloGroup, UserIdentity } from '../types';
import type { PinLockConfig } from './pinLock';
import type { AppearancePreferences } from './preferences';
import { seloMotorTelemetry } from './seloMotorTelemetry';
import { buildApiUrl } from './serverEndpoint';
import { getSecureItem, removeSecureItem, setSecureItem } from './secureLocalStore';

export interface SeloVaultPayload {
  v: 1;
  app: 'selo';
  exportedAt: number;
  identity: UserIdentity;
  contacts: Contact[];
  messages: ChatMessage[];
  groups?: SeloGroup[];
  groupMessages?: GroupMessage[];
  pinConfig: PinLockConfig | null;
  appearance: AppearancePreferences;
  searchable: boolean;
  revokedPeers?: string[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// 5-byte magic header: SELOV (Selo Vault)
const VAULT_MAGIC = [0x53, 0x45, 0x4c, 0x4f, 0x56];
const VAULT_VERSION_V1 = 0x01;
const VAULT_VERSION_V2 = 0x02;
const LOCAL_PBKDF2_ITERATIONS_V1 = 150_000;
const LOCAL_PBKDF2_ITERATIONS_V2 = 600_000;

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = LOCAL_PBKDF2_ITERATIONS_V2
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase) as unknown as BufferSource,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function createEncryptedVault(
  payload: SeloVaultPayload,
  passphrase: string
): Promise<Blob> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 6) {
    throw new Error('A senha do cofre deve ter pelo menos 6 caracteres.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(cleanPass, salt, LOCAL_PBKDF2_ITERATIONS_V2);

  const jsonBytes = encoder.encode(JSON.stringify(payload));
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    jsonBytes as unknown as BufferSource
  );

  const cipherBytes = new Uint8Array(ciphertextBuffer);
  const out = new Uint8Array(6 + salt.length + iv.length + cipherBytes.length);

  out.set(VAULT_MAGIC, 0);
  out[5] = VAULT_VERSION_V2;
  out.set(salt, 6);
  out.set(iv, 6 + salt.length);
  out.set(cipherBytes, 6 + salt.length + iv.length);

  seloMotorTelemetry.emit({
    module: 'vault',
    trace: 'core-vault',
    traceDirection: 'forward',
    direction: 'internal',
    label: 'Backup .selo cifrado (PBKDF2 600k + AES-GCM)',
    bytes: out.byteLength,
    status: 'active',
  });

  return new Blob([out], { type: 'application/octet-stream' });
}

export async function decryptEncryptedVault(
  fileBytes: Uint8Array,
  passphrase: string
): Promise<SeloVaultPayload> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < 1) {
    throw new Error('Digite a senha para abrir o cofre.');
  }

  // Minimum size: 6 (header) + 16 (salt) + 12 (iv) + 16 (min tag) = 50 bytes
  if (fileBytes.length < 50) {
    throw new Error('Arquivo de cofre inválido ou corrompido.');
  }

  const isMagicPrefix = VAULT_MAGIC.every((b, idx) => fileBytes[idx] === b);
  const version = fileBytes[5];
  const isV1 = version === VAULT_VERSION_V1;
  const isV2 = version === VAULT_VERSION_V2;

  if (!isMagicPrefix || (!isV1 && !isV2)) {
    throw new Error('Este arquivo não é um cofre válido do Selo (.selo).');
  }

  const salt = fileBytes.subarray(6, 22);
  const iv = fileBytes.subarray(22, 34);
  const cipherBytes = fileBytes.subarray(34);

  const iterations = isV2 ? LOCAL_PBKDF2_ITERATIONS_V2 : LOCAL_PBKDF2_ITERATIONS_V1;
  let key: CryptoKey;
  try {
    key = await deriveAesKey(cleanPass, salt, iterations);
  } catch {
    throw new Error('Falha ao processar senha do cofre.');
  }

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      cipherBytes as unknown as BufferSource
    );
  } catch {
    throw new Error('Senha incorreta ou arquivo de cofre alterado/corrompido.');
  }

  try {
    const jsonText = decoder.decode(decryptedBuffer);
    const parsed = JSON.parse(jsonText) as Partial<SeloVaultPayload>;

    if (
      parsed.v !== 1 ||
      parsed.app !== 'selo' ||
      !parsed.identity ||
      typeof parsed.identity.peerId !== 'string' ||
      !parsed.identity.publicKeyJwk ||
      !parsed.identity.privateKeyJwk ||
      !Array.isArray(parsed.contacts)
    ) {
      throw new Error('O conteúdo decifrado do cofre não possui uma estrutura válida do Selo.');
    }

    seloMotorTelemetry.emit({
      module: 'vault',
      trace: 'core-vault',
      traceDirection: 'reverse',
      direction: 'internal',
      label: 'Cofre .selo restaurado e validado',
      bytes: fileBytes.byteLength,
      status: 'active',
    });

    return parsed as SeloVaultPayload;
  } catch (err) {
    if (err instanceof Error && err.message.includes('estrutura válida')) {
      throw err;
    }
    throw new Error('Erro ao interpretar os dados do cofre decifrado.');
  }
}

interface SeloAndroidVaultBridge {
  isAvailable: () => boolean;
  saveFileToDevice: (filename: string, mimeType: string, base64Data: string) => string;
  shareFileFromDevice: (filename: string, mimeType: string, base64Data: string) => string;
}

function getVaultNativeBridge(): SeloAndroidVaultBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { SeloAndroid?: SeloAndroidVaultBridge }).SeloAndroid;
  if (!candidate) return null;
  try {
    return typeof candidate.isAvailable === 'function' && candidate.isAvailable() ? candidate : null;
  } catch {
    return null;
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function downloadVaultFile(
  blob: Blob,
  alias: string
): Promise<{ ok: boolean; location?: string; error?: string }> {
  const cleanName = alias.replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '_').trim() || 'meu-selo';
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `selo-cofre-${cleanName}-${dateStr}.selo`;

  const native = getVaultNativeBridge();
  if (native) {
    try {
      const b64 = await blobToBase64(blob);
      const resJson = native.saveFileToDevice(filename, 'application/octet-stream', b64);
      const parsed = JSON.parse(resJson) as { status?: string; location?: string; error?: string };
      if (parsed.status === 'saved') {
        return { ok: true, location: parsed.location || 'Downloads/Selo' };
      }
      if (parsed.status === 'picker') {
        return new Promise((resolve) => {
          const handler = (ev: CustomEvent<{ status?: string; location?: string; error?: string }>) => {
            window.removeEventListener('selo:file-saved', handler as EventListener);
            if (ev.detail?.status === 'saved') {
              resolve({ ok: true, location: ev.detail.location || 'Documentos' });
            } else {
              resolve({ ok: false, error: ev.detail?.error || 'Exportação cancelada pelo usuário.' });
            }
          };
          window.addEventListener('selo:file-saved', handler as EventListener);
          window.setTimeout(() => {
            window.removeEventListener('selo:file-saved', handler as EventListener);
            resolve({ ok: true, location: 'Downloads/Selo' });
          }, 30000);
        });
      }
      if (parsed.status === 'error') {
        return { ok: false, error: parsed.error || 'Erro ao gravar arquivo no Android.' };
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Falha no armazenamento nativo.' };
    }
  }

  try {
    if (
      typeof window !== 'undefined' &&
      'showSaveFilePicker' in window &&
      window.self === window.top
    ) {
      try {
        const handle = await (
          window as unknown as { showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle> }
        ).showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'Cofre do Selo (.selo)', accept: { 'application/octet-stream': ['.selo'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return { ok: true, location: 'Pasta Downloads / Documentos' };
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return { ok: false, error: 'Exportação cancelada.' };
        }
      }
    }
  } catch {
    // Ignore File System API error
  }

  try {
    const b64 = await blobToBase64(blob);
    const serverRes = await fetch('/api/vault/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, base64: b64 }),
    }).catch(() => null);

    if (serverRes && serverRes.ok) {
      const serverBlob = await serverRes.blob();
      const url = URL.createObjectURL(serverBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      return { ok: true, location: 'Pasta Downloads do Aparelho' };
    }
  } catch {
    // Fallback to client-side blob below
  }

  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { ok: true, location: 'Pasta Downloads do Aparelho' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro ao baixar arquivo.' };
  }
}

export async function shareVaultFile(blob: Blob, alias: string): Promise<boolean> {
  const cleanName = alias.replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '_').trim() || 'meu-selo';
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `selo-cofre-${cleanName}-${dateStr}.selo`;
  const file = new File([blob], filename, { type: 'application/octet-stream' });

  const native = getVaultNativeBridge();
  if (native) {
    try {
      const b64 = await blobToBase64(blob);
      native.shareFileFromDevice(filename, 'application/octet-stream', b64);
      return true;
    } catch {
      // fallback
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: 'Cópia de Segurança Selo', files: [file] });
        return true;
      }
    } catch {
      // Ignore
    }
  }

  await downloadVaultFile(blob, alias);
  return true;
}

/* -------------------------------------------------------------------------- */
/* Zero-Knowledge Cloud Vault (Proton Drive style · 100% client-side crypto)  */
/* -------------------------------------------------------------------------- */

const ZK_VAULT_DOMAIN = 'selo-zk-vault-v1';
export const ZK_PBKDF2_ITERATIONS = 600_000;
export const ZK_PBKDF2_ITERATIONS_LEGACY = 310_000;
export const ZK_MIN_PASSWORD_LENGTH = 10;
export const AUTO_VAULT_CREDS_KEY = 'selo_auto_vault_creds_v1';
export const AUTO_VAULT_CHANGED_EVENT = 'selo:auto-vault-changed';
const CLOUD_VAULT_SAFE_JSON_BYTES = 3_400_000;

export interface AutoVaultCredentials {
  profileName: string;
  passphrase: string;
  enabled: boolean;
  updatedAt?: number;
  pendingSync?: boolean;
}

export function loadAutoVaultCredentials(): AutoVaultCredentials | null {
  try {
    const raw = getSecureItem(AUTO_VAULT_CREDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutoVaultCredentials>;
    if (
      parsed &&
      parsed.enabled === true &&
      typeof parsed.profileName === 'string' &&
      normalizeZkProfileName(parsed.profileName).length >= 2 &&
      typeof parsed.passphrase === 'string' &&
      parsed.passphrase.length >= ZK_MIN_PASSWORD_LENGTH
    ) {
      return {
        profileName: parsed.profileName.trim(),
        passphrase: parsed.passphrase,
        enabled: true,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : undefined,
        pendingSync: Boolean(parsed.pendingSync),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAutoVaultCredentials(creds: AutoVaultCredentials): void {
  try {
    setSecureItem(AUTO_VAULT_CREDS_KEY, JSON.stringify(creds));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTO_VAULT_CHANGED_EVENT));
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearAutoVaultCredentials(): void {
  try {
    removeSecureItem(AUTO_VAULT_CREDS_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTO_VAULT_CHANGED_EVENT));
    }
  } catch {
    // Ignore storage errors
  }
}

export function compactVaultPayloadForCloud(payload: SeloVaultPayload): SeloVaultPayload {
  const safeMessages = payload.messages.filter(
    (m) => m.expiresAt === undefined || m.expiresAt > Date.now()
  );
  let candidate: SeloVaultPayload = {
    ...payload,
    messages: safeMessages,
  };
  let serialized = JSON.stringify(candidate);
  if (serialized.length <= CLOUD_VAULT_SAFE_JSON_BYTES) {
    return candidate;
  }

  // Strip rawPacket blobs first while keeping identity, contacts, revokedPeers, and readable history
  candidate = {
    ...candidate,
    messages: candidate.messages.map((m) =>
      m.rawPacket ? { ...m, rawPacket: undefined } : m
    ),
  };
  serialized = JSON.stringify(candidate);
  if (serialized.length <= CLOUD_VAULT_SAFE_JSON_BYTES) {
    return candidate;
  }

  // Trim oldest messages gradually until comfortably under the 5 MB encrypted envelope ceiling
  let trimmed = candidate.messages.slice(-500);
  while (trimmed.length > 0 && JSON.stringify({ ...candidate, messages: trimmed }).length > CLOUD_VAULT_SAFE_JSON_BYTES) {
    trimmed = trimmed.slice(Math.max(1, Math.floor(trimmed.length * 0.25)));
  }
  candidate = {
    ...candidate,
    messages: trimmed,
  };
  if (JSON.stringify(candidate).length <= CLOUD_VAULT_SAFE_JSON_BYTES) {
    return candidate;
  }
  // If still over budget, trim oldest groupMessages while keeping every group & contact intact
  let trimmedGroupMsgs = Array.isArray(candidate.groupMessages) ? candidate.groupMessages.slice(-300) : [];
  while (
    trimmedGroupMsgs.length > 0 &&
    JSON.stringify({ ...candidate, groupMessages: trimmedGroupMsgs }).length > CLOUD_VAULT_SAFE_JSON_BYTES
  ) {
    trimmedGroupMsgs = trimmedGroupMsgs.slice(Math.max(1, Math.floor(trimmedGroupMsgs.length * 0.25)));
  }
  return {
    ...candidate,
    ...(candidate.groupMessages ? { groupMessages: trimmedGroupMsgs } : {}),
  };
}

export function normalizeZkProfileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

interface DerivedZkKeys {
  vaultId: string;
  authToken: string;
  encKey: CryptoKey;
}

async function deriveZkVaultKeys(
  profileName: string,
  passphrase: string,
  iterations = ZK_PBKDF2_ITERATIONS
): Promise<DerivedZkKeys> {
  const normalizedName = normalizeZkProfileName(profileName);
  if (normalizedName.length < 2) {
    throw new Error('Informe o nome do perfil (mínimo 2 caracteres).');
  }
  const cleanPass = passphrase;
  if (!cleanPass || cleanPass.length < 1) {
    throw new Error('Informe a senha do cofre.');
  }

  const salt = encoder.encode(`${ZK_VAULT_DOMAIN}:${normalizedName}`);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(cleanPass) as unknown as BufferSource,
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const masterBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    512
  );

  const hmacKey = await crypto.subtle.importKey(
    'raw',
    masterBits,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const [idBits, authBits, encBits] = await Promise.all([
    crypto.subtle.sign('HMAC', hmacKey, encoder.encode(`${ZK_VAULT_DOMAIN}:id`)),
    crypto.subtle.sign('HMAC', hmacKey, encoder.encode(`${ZK_VAULT_DOMAIN}:auth`)),
    crypto.subtle.sign('HMAC', hmacKey, encoder.encode(`${ZK_VAULT_DOMAIN}:enc`)),
  ]);

  const encKey = await crypto.subtle.importKey(
    'raw',
    encBits,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );

  return {
    vaultId: bytesToHex(new Uint8Array(idBits)),
    authToken: bytesToHex(new Uint8Array(authBits)),
    encKey,
  };
}

export async function saveZkVaultToCloud(
  payload: SeloVaultPayload,
  profileName: string,
  passphrase: string
): Promise<{ updatedAt: number; size: number }> {
  if (passphrase.length < ZK_MIN_PASSWORD_LENGTH) {
    throw new Error(
      `Use uma senha forte com pelo menos ${ZK_MIN_PASSWORD_LENGTH} caracteres para o cofre na nuvem.`
    );
  }
  const { vaultId, authToken, encKey } = await deriveZkVaultKeys(profileName, passphrase);
  const compactedPayload = compactVaultPayloadForCloud(payload);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encoder.encode(`${ZK_VAULT_DOMAIN}:${vaultId}`);
  const plaintext = encoder.encode(JSON.stringify(compactedPayload));

  const ctBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as unknown as BufferSource,
      additionalData: aad as unknown as BufferSource,
    },
    encKey,
    plaintext as unknown as BufferSource
  );

  const blob = JSON.stringify({
    v: 1,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuffer)),
  });

  if (blob.length > 5 * 1024 * 1024) {
    throw new Error('O backup ultrapassou o limite de 5 MB para o cofre na nuvem. Use o arquivo local .selo.');
  }

  const res = await fetch(buildApiUrl('/api/vault/zk'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vaultId, authToken, blob }),
    signal: AbortSignal.timeout(4000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    updatedAt?: number;
    size?: number;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Não foi possível salvar o cofre criptografado no servidor.');
  }

  seloMotorTelemetry.emit({
    module: 'vault',
    trace: 'core-vault',
    traceDirection: 'forward',
    direction: 'out',
    label: 'Cofre Zero-Knowledge salvo na nuvem',
    bytes: blob.length,
    status: 'active',
  });

  return {
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
    size: typeof data.size === 'number' ? data.size : blob.length,
  };
}

async function fetchAndDecryptWithKeys(keys: DerivedZkKeys): Promise<SeloVaultPayload> {
  const { vaultId, encKey } = keys;

  const res = await fetch(buildApiUrl('/api/vault/zk/get'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vaultId }),
    signal: AbortSignal.timeout(4500),
  });

  if (res.status === 429) {
    throw new Error('Muitas tentativas seguidas. Aguarde um minuto e tente novamente.');
  }
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    blob?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || typeof data.blob !== 'string') {
    throw new Error('Cofre não encontrado ou nome/senha incorretos.');
  }

  let parsedBlob: { v?: unknown; iv?: unknown; ct?: unknown };
  try {
    parsedBlob = JSON.parse(data.blob) as { v?: unknown; iv?: unknown; ct?: unknown };
  } catch {
    throw new Error('Dados do cofre corrompidos.');
  }

  if (parsedBlob.v !== 1 || typeof parsedBlob.iv !== 'string' || typeof parsedBlob.ct !== 'string') {
    throw new Error('Formato de cofre inválido.');
  }

  let iv: Uint8Array;
  let ct: Uint8Array;
  try {
    iv = base64ToBytes(parsedBlob.iv);
    ct = base64ToBytes(parsedBlob.ct);
  } catch {
    throw new Error('Dados do cofre corrompidos.');
  }
  if (iv.length !== 12 || ct.length < 16) {
    throw new Error('Estrutura criptográfica do cofre inválida.');
  }
  const aad = encoder.encode(`${ZK_VAULT_DOMAIN}:${vaultId}`);

  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: aad as unknown as BufferSource,
      },
      encKey,
      ct as unknown as BufferSource
    );
  } catch {
    throw new Error('Nome do perfil ou senha incorretos.');
  }

  const parsed = JSON.parse(decoder.decode(plainBuffer)) as Partial<SeloVaultPayload>;
  if (
    parsed.v !== 1 ||
    parsed.app !== 'selo' ||
    !parsed.identity ||
    typeof parsed.identity.peerId !== 'string' ||
    !parsed.identity.publicKeyJwk ||
    !parsed.identity.privateKeyJwk ||
    !Array.isArray(parsed.contacts)
  ) {
    throw new Error('O conteúdo decifrado do cofre não possui uma estrutura válida do Selo.');
  }

  seloMotorTelemetry.emit({
    module: 'vault',
    trace: 'core-vault',
    traceDirection: 'reverse',
    direction: 'in',
    label: 'Cofre Zero-Knowledge restaurado',
    bytes: data.blob.length,
    status: 'active',
  });

  return parsed as SeloVaultPayload;
}

export async function fetchAndDecryptZkVault(
  profileName: string,
  passphrase: string
): Promise<SeloVaultPayload> {
  try {
    // 1. Tenta derivação moderna com 600.000 ciclos PBKDF2
    const keys600k = await deriveZkVaultKeys(profileName, passphrase, ZK_PBKDF2_ITERATIONS);
    return await fetchAndDecryptWithKeys(keys600k);
  } catch (err600k) {
    if (err600k instanceof Error && err600k.message.includes('Muitas tentativas')) {
      throw err600k;
    }
    try {
      // 2. Fallback transparente para cofre existente com 310.000 ciclos PBKDF2
      const keys310k = await deriveZkVaultKeys(profileName, passphrase, ZK_PBKDF2_ITERATIONS_LEGACY);
      return await fetchAndDecryptWithKeys(keys310k);
    } catch {
      throw err600k;
    }
  }
}

export async function deleteZkVaultFromCloud(
  profileName: string,
  passphrase: string
): Promise<void> {
  const keys600k = await deriveZkVaultKeys(profileName, passphrase, ZK_PBKDF2_ITERATIONS);
  const keys310k = await deriveZkVaultKeys(profileName, passphrase, ZK_PBKDF2_ITERATIONS_LEGACY);

  const res600 = await fetch(buildApiUrl('/api/vault/zk'), {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vaultId: keys600k.vaultId, authToken: keys600k.authToken }),
  });

  const res310 = await fetch(buildApiUrl('/api/vault/zk'), {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vaultId: keys310k.vaultId, authToken: keys310k.authToken }),
  });

  if (res600.status === 429 || res310.status === 429) {
    throw new Error('Muitas tentativas seguidas. Aguarde um minuto e tente novamente.');
  }
  const ok = res600.ok || res310.ok;
  if (!ok) {
    throw new Error('Não foi possível localizar ou apagar o cofre com esses dados.');
  }
}
