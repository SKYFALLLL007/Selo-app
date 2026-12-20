// Post-Quantum Hybrid Key Exchange Layer (FIPS 203 ML-KEM-768 + ECDH P-256)
// Combines classical ECDH P-256 shared secrets with ML-KEM-768 post-quantum KEM
// via HKDF-SHA256 so messages stay protected even against future quantum computers.

import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { seloMotorTelemetry } from './seloMotorTelemetry';

export const PQ_PUBLIC_KEY_BYTES = 1184;
export const PQ_SECRET_KEY_BYTES = 2400;
export const PQ_CIPHERTEXT_BYTES = 1088;

const encoder = new TextEncoder();

function bytesToB64Url(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface PqKeyPair {
  pqPublicKeyB64: string;
  pqSecretKeyB64: string;
}

export function generatePqKeyPair(): PqKeyPair {
  const kp = ml_kem768.keygen();
  seloMotorTelemetry.emit({
    module: 'core',
    trace: 'core-ratchet',
    traceDirection: 'forward',
    direction: 'internal',
    label: 'Par pós-quântico ML-KEM-768 gerado',
    bytes: kp.publicKey.length,
    status: 'active',
  });
  return {
    pqPublicKeyB64: bytesToB64Url(kp.publicKey),
    pqSecretKeyB64: bytesToB64Url(kp.secretKey),
  };
}

export function isValidPqPublicKeyB64(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1500 || value.length > 1700) return false;
  try {
    return b64UrlToBytes(value).length === PQ_PUBLIC_KEY_BYTES;
  } catch {
    return false;
  }
}

export function isValidPqSecretKeyB64(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 3100 || value.length > 3400) return false;
  try {
    return b64UrlToBytes(value).length === PQ_SECRET_KEY_BYTES;
  } catch {
    return false;
  }
}

export function pqEncapsulate(recipientPqPublicKeyB64: string): {
  cipherTextB64: string;
  sharedSecret: Uint8Array;
} {
  const pubBytes = b64UrlToBytes(recipientPqPublicKeyB64);
  if (pubBytes.length !== PQ_PUBLIC_KEY_BYTES) {
    throw new Error('Chave pública pós-quântica inválida.');
  }
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(pubBytes);
  return {
    cipherTextB64: bytesToB64Url(cipherText),
    sharedSecret,
  };
}

export function pqDecapsulate(cipherTextB64: string, myPqSecretKeyB64: string): Uint8Array {
  const ctBytes = b64UrlToBytes(cipherTextB64);
  const skBytes = b64UrlToBytes(myPqSecretKeyB64);
  if (ctBytes.length !== PQ_CIPHERTEXT_BYTES || skBytes.length !== PQ_SECRET_KEY_BYTES) {
    throw new Error('Envelope ou chave privada pós-quântica inválidos.');
  }
  return ml_kem768.decapsulate(ctBytes, skBytes);
}

export async function deriveHybridAesKey(params: {
  ecdhSharedBits: ArrayBuffer;
  pqSharedSecret: Uint8Array;
  saltLabel: string;
  infoLabel: string;
}): Promise<CryptoKey> {
  const ecBytes = new Uint8Array(params.ecdhSharedBits);
  const combined = new Uint8Array(ecBytes.length + params.pqSharedSecret.length);
  combined.set(ecBytes, 0);
  combined.set(params.pqSharedSecret, ecBytes.length);

  const hkdfKey = await crypto.subtle.importKey('raw', combined, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(params.saltLabel),
      info: encoder.encode(params.infoLabel),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
