import type { Contact, ChatMessage, UserIdentity } from '../types';
import type { PinLockConfig } from './pinLock';
import type { AppearancePreferences } from './preferences';
import { seloMotorTelemetry } from './seloMotorTelemetry';

export interface SeloVaultPayload {
  v: 1;
  app: 'selo';
  exportedAt: number;
  identity: UserIdentity;
  contacts: Contact[];
  messages: ChatMessage[];
  pinConfig: PinLockConfig | null;
  appearance: AppearancePreferences;
  searchable: boolean;
  revokedPeers?: string[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// 5-byte magic header: SELOV (Selo Vault)
const VAULT_MAGIC = [0x53, 0x45, 0x4c, 0x4f, 0x56];
const VAULT_VERSION = 0x01;
const PBKDF2_ITERATIONS = 150_000;

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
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
      iterations: PBKDF2_ITERATIONS,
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
  const key = await deriveAesKey(cleanPass, salt);

  const jsonBytes = encoder.encode(JSON.stringify(payload));
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    jsonBytes as unknown as BufferSource
  );

  const cipherBytes = new Uint8Array(ciphertextBuffer);
  const out = new Uint8Array(6 + salt.length + iv.length + cipherBytes.length);

  out.set(VAULT_MAGIC, 0);
  out[5] = VAULT_VERSION;
  out.set(salt, 6);
  out.set(iv, 6 + salt.length);
  out.set(cipherBytes, 6 + salt.length + iv.length);

  seloMotorTelemetry.emit({
    module: 'vault',
    trace: 'core-vault',
    traceDirection: 'forward',
    direction: 'internal',
    label: 'Backup .selo cifrado (PBKDF2 + AES-GCM)',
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

  const isMagic =
    VAULT_MAGIC.every((b, idx) => fileBytes[idx] === b) && fileBytes[5] === VAULT_VERSION;

  if (!isMagic) {
    throw new Error('Este arquivo não é um cofre válido do Selo (.selo).');
  }

  const salt = fileBytes.subarray(6, 22);
  const iv = fileBytes.subarray(22, 34);
  const cipherBytes = fileBytes.subarray(34);

  let key: CryptoKey;
  try {
    key = await deriveAesKey(cleanPass, salt);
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
