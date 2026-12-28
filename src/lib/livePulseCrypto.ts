import type { PrivateKeyJwk, PublicKeyJwk } from '../types';
import { seloMotorTelemetry } from './seloMotorTelemetry';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface LivePulsePayload {
  v: 1;
  kind?: 'pulse' | 'typing' | 'recording-audio';
  isTyping?: boolean;
  isRecordingAudio?: boolean;
  senderName: string;
  patternMs: number[];
  audioB64?: string;
  audioMime?: string;
  photoB64?: string;
  photoMime?: string;
  useRecipientPhoto?: boolean;
  sentAt: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function deriveLivePulseKeyBase64(
  myPrivateKeyJwk: PrivateKeyJwk,
  theirPublicKeyJwk: PublicKeyJwk
): Promise<string> {
  const privKey = await crypto.subtle.importKey(
    'jwk',
    myPrivateKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const pubKey = await crypto.subtle.importKey(
    'jwk',
    theirPublicKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: pubKey },
    privKey,
    256
  );

  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveBits']);
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode('selo-live-pulse-salt-v1'),
      info: encoder.encode('selo-live-pulse-v1'),
    },
    hkdfKey,
    256
  );

  return bytesToBase64(new Uint8Array(derivedBits));
}

export async function encryptLivePulseEnvelope(
  keyBase64: string,
  payload: LivePulsePayload
): Promise<string> {
  const rawKey = base64ToBytes(keyBase64);
  const aesKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(rawKey),
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const jsonBytes = encoder.encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    aesKey,
    jsonBytes
  );

  const out = `SELO-LP1:${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(encrypted))}`;
  if (payload.kind !== 'typing' && payload.kind !== 'recording-audio') {
    seloMotorTelemetry.emit({
      module: 'stealth',
      trace: 'core-stealth',
      traceDirection: 'forward',
      direction: 'out',
      label: 'Pulso Tátil SELO-LP1 cifrado',
      bytes: encrypted.byteLength,
      status: 'active',
    });
  }
  return out;
}

export async function decryptLivePulseEnvelope(
  keyBase64: string,
  envelope: string
): Promise<LivePulsePayload> {
  if (!envelope.startsWith('SELO-LP1:')) {
    throw new Error('Envelope de pulso ao vivo inválido.');
  }
  const parts = envelope.slice('SELO-LP1:'.length).split('.');
  if (parts.length !== 2) {
    throw new Error('Formato de pulso ao vivo inválido.');
  }
  const iv = base64ToBytes(parts[0]);
  const ct = base64ToBytes(parts[1]);
  const rawKey = base64ToBytes(keyBase64);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(rawKey),
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    aesKey,
    new Uint8Array(ct)
  );

  const parsed = JSON.parse(decoder.decode(new Uint8Array(decrypted))) as Partial<LivePulsePayload>;
  if (parsed.v !== 1 || !Array.isArray(parsed.patternMs)) {
    throw new Error('Conteúdo do pulso ao vivo inválido.');
  }

  if (parsed.kind !== 'typing' && parsed.kind !== 'recording-audio') {
    seloMotorTelemetry.emit({
      module: 'stealth',
      trace: 'core-stealth',
      traceDirection: 'reverse',
      direction: 'in',
      label: 'Pulso Tátil SELO-LP1 decifrado',
      bytes: ct.byteLength,
      status: 'active',
    });
  }

  return {
    v: 1,
    ...(parsed.kind === 'typing' || parsed.kind === 'recording-audio'
      ? { kind: parsed.kind }
      : {}),
    ...(typeof parsed.isTyping === 'boolean' ? { isTyping: parsed.isTyping } : {}),
    ...(typeof parsed.isRecordingAudio === 'boolean'
      ? { isRecordingAudio: parsed.isRecordingAudio }
      : {}),
    senderName:
      typeof parsed.senderName === 'string' && parsed.senderName.trim()
        ? parsed.senderName.trim().slice(0, 32)
        : 'Contato',
    patternMs: parsed.patternMs
      .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
      .slice(0, 32),
    ...(typeof parsed.audioB64 === 'string' && parsed.audioB64.length > 0
      ? { audioB64: parsed.audioB64 }
      : {}),
    ...(typeof parsed.audioMime === 'string' && parsed.audioMime.length > 0
      ? { audioMime: parsed.audioMime }
      : {}),
    ...(typeof parsed.photoB64 === 'string' && parsed.photoB64.length > 0
      ? { photoB64: parsed.photoB64 }
      : {}),
    ...(typeof parsed.photoMime === 'string' && parsed.photoMime.length > 0
      ? { photoMime: parsed.photoMime }
      : {}),
    ...(parsed.useRecipientPhoto ? { useRecipientPhoto: true } : {}),
    sentAt: typeof parsed.sentAt === 'number' && Number.isFinite(parsed.sentAt) ? parsed.sentAt : Date.now(),
  };
}
