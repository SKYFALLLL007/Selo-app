import type { Contact, ChatMessage, UserIdentity } from '../types';
import type { PinLockConfig } from './pinLock';
import type { AppearancePreferences } from './preferences';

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

    return parsed as SeloVaultPayload;
  } catch (err) {
    if (err instanceof Error && err.message.includes('estrutura válida')) {
      throw err;
    }
    throw new Error('Erro ao interpretar os dados do cofre decifrado.');
  }
}

export function downloadVaultFile(blob: Blob, alias: string): void {
  const cleanName = alias.replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '_').trim() || 'meu-selo';
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `selo-cofre-${cleanName}-${dateStr}.selo`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
