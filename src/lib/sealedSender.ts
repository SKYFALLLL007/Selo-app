import type { PublicKeyJwk, UserIdentity } from '../types';
import { derivePeerIdAndFingerprint, isValidPublicKeyJwk } from './crypto';
import {
  deriveHybridAesKey,
  isValidPqPublicKeyB64,
  isValidPqSecretKeyB64,
  pqDecapsulate,
  pqEncapsulate,
} from './postQuantum';
import { seloMotorTelemetry } from './seloMotorTelemetry';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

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

function quantizeSealedSize(innerLength: number): number {
  const minNeeded = 4 + innerLength;
  if (minNeeded <= 512) return 512;
  if (minNeeded <= 1024) return 1024;
  if (minNeeded <= 2048) return 2048;
  return Math.ceil(minNeeded / 4096) * 4096;
}

async function deriveSealedKey(
  ecdhPrivateKey: CryptoKey,
  ecdhPublicKey: CryptoKey,
  routingId: string
): Promise<CryptoKey> {
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: ecdhPublicKey },
    ecdhPrivateKey,
    256
  );
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode('selo-ss-salt-v1'),
      info: encoder.encode(`selo-ss-v1|${routingId}`),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export const OFFLINE_SEALED_ROUTING_ID = 'selo-offline-packet';

const GROUP_TAG_HEX_RE = /^[0-9a-f]{32}$/;

/**
 * Computes a recipient- and sender-bound opaque tag for a group message.
 * Embedded strictly inside the AES-256-GCM sealed envelope (SELO-SS1/SS2) so
 * the relay server never learns whether a packet belongs to a group.
 */
export async function computeGroupMuteTag(params: {
  routingId: string;
  groupId: string;
  senderPeerId: string;
}): Promise<string> {
  const canonical = `selo-grp-tag-v1|${params.routingId.trim()}|${params.groupId.trim()}|${params.senderPeerId.trim()}`;
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(canonical));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export interface UnsealedRelayMessage {
  id: string;
  fromPeerId: string;
  fromName: string;
  fromPublicKeyJwk: PublicKeyJwk;
  fromPqPublicKeyB64?: string;
  ciphertext: string;
  iv: string;
  timestamp: number;
  groupTag?: string;
}

export async function sealMessageForRecipient(params: {
  recipientPublicKeyJwk: PublicKeyJwk;
  recipientPqPublicKeyB64?: string;
  recipientRoutingId: string;
  senderPeerId: string;
  senderPublicKeyJwk: PublicKeyJwk;
  senderPqPublicKeyB64?: string;
  senderName: string;
  innerId: string;
  iv: string;
  ciphertext: string;
  timestamp: number;
  groupTag?: string;
}): Promise<string> {
  const ephPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const ephPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', ephPair.publicKey));
  const epkB64 = bytesToB64Url(ephPubRaw);

  const recipientPub = await crypto.subtle.importKey(
    'jwk',
    params.recipientPublicKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const usePqHybrid = isValidPqPublicKeyB64(params.recipientPqPublicKeyB64);

  const innerPayload: Record<string, unknown> = {
    v: 1,
    fp: params.senderPeerId,
    fk: {
      kty: params.senderPublicKeyJwk.kty,
      crv: params.senderPublicKeyJwk.crv,
      x: params.senderPublicKeyJwk.x,
      y: params.senderPublicKeyJwk.y,
      ext: true,
    },
    fn: params.senderName.slice(0, 40),
    id: params.innerId,
    iv: params.iv,
    ct: params.ciphertext,
    ts: params.timestamp,
  };
  if (isValidPqPublicKeyB64(params.senderPqPublicKeyB64)) {
    innerPayload.fpk = params.senderPqPublicKeyB64;
  }
  if (typeof params.groupTag === 'string' && GROUP_TAG_HEX_RE.test(params.groupTag)) {
    innerPayload.gt = params.groupTag;
  }

  const jsonBytes = encoder.encode(JSON.stringify(innerPayload));
  const paddedLen = quantizeSealedSize(jsonBytes.length);
  const plainBuf = new Uint8Array(paddedLen);
  if (paddedLen > 4 + jsonBytes.length) {
    // Fill random tail padding in chunks <= 65536 bytes
    for (let off = 4 + jsonBytes.length; off < paddedLen; off += 65536) {
      const end = Math.min(paddedLen, off + 65536);
      crypto.getRandomValues(plainBuf.subarray(off, end));
    }
  }
  new DataView(plainBuf.buffer).setUint32(0, jsonBytes.length, false);
  plainBuf.set(jsonBytes, 4);

  const iv = crypto.getRandomValues(new Uint8Array(12));

  if (usePqHybrid) {
    const pqEnc = pqEncapsulate(params.recipientPqPublicKeyB64!);
    const sharedBits = await crypto.subtle.deriveBits(
      { name: 'ECDH', public: recipientPub },
      ephPair.privateKey,
      256
    );
    const hybridKey = await deriveHybridAesKey({
      ecdhSharedBits: sharedBits,
      pqSharedSecret: pqEnc.sharedSecret,
      saltLabel: 'selo-ss-salt-v2',
      infoLabel: `selo-ss-v2|${params.recipientRoutingId}`,
    });
    const aad = encoder.encode(`selo-ss2|${params.recipientRoutingId}|${epkB64}|${pqEnc.cipherTextB64}`);
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      hybridKey,
      plainBuf
    );
    const sealed = `SELO-SS2:${epkB64}.${pqEnc.cipherTextB64}.${bytesToB64Url(iv)}.${bytesToB64Url(new Uint8Array(encrypted))}`;
    seloMotorTelemetry.emit({
      module: 'sealed',
      trace: 'sealed-relay',
      traceDirection: 'forward',
      direction: 'out',
      label: `Envelope PQ híbrido SELO-SS2 selado (${paddedLen} B)`,
      bytes: sealed.length,
      status: 'active',
    });
    return sealed;
  }

  const aesKey = await deriveSealedKey(
    ephPair.privateKey,
    recipientPub,
    params.recipientRoutingId
  );
  const aad = encoder.encode(`selo-ss1|${params.recipientRoutingId}|${epkB64}`);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    aesKey,
    plainBuf
  );

  const sealed = `SELO-SS1:${epkB64}.${bytesToB64Url(iv)}.${bytesToB64Url(new Uint8Array(encrypted))}`;
  seloMotorTelemetry.emit({
    module: 'sealed',
    trace: 'sealed-relay',
    traceDirection: 'forward',
    direction: 'out',
    label: `Envelope SELO-SS1 selado (${paddedLen} B)`,
    bytes: sealed.length,
    status: 'active',
  });
  return sealed;
}

export async function unsealMessageEnvelope(params: {
  myIdentity: UserIdentity;
  routingId: string;
  sealedEnvelope: string;
}): Promise<UnsealedRelayMessage> {
  const isV2 = params.sealedEnvelope.startsWith('SELO-SS2:');
  const isV1 = params.sealedEnvelope.startsWith('SELO-SS1:');
  if (!isV2 && !isV1) {
    throw new Error('Envelope selado inválido.');
  }

  let decrypted: ArrayBuffer;
  if (isV2) {
    const parts = params.sealedEnvelope.slice('SELO-SS2:'.length).split('.');
    if (parts.length !== 4) {
      throw new Error('Formato de envelope pós-quântico inválido.');
    }
    if (!isValidPqSecretKeyB64(params.myIdentity.pqSecretKeyB64)) {
      throw new Error('Chave privada pós-quântica ausente neste aparelho.');
    }
    const [epkB64, pqCtB64, ivB64, ctB64] = parts;
    const ephPubRaw = b64UrlToBytes(epkB64);
    const iv = b64UrlToBytes(ivB64);
    const ct = b64UrlToBytes(ctB64);

    const ephPubKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(ephPubRaw),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const myPrivKey = await crypto.subtle.importKey(
      'jwk',
      params.myIdentity.privateKeyJwk as JsonWebKey,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    );
    const sharedBits = await crypto.subtle.deriveBits(
      { name: 'ECDH', public: ephPubKey },
      myPrivKey,
      256
    );
    const pqSharedSecret = pqDecapsulate(pqCtB64, params.myIdentity.pqSecretKeyB64);
    const hybridKey = await deriveHybridAesKey({
      ecdhSharedBits: sharedBits,
      pqSharedSecret,
      saltLabel: 'selo-ss-salt-v2',
      infoLabel: `selo-ss-v2|${params.routingId}`,
    });
    const aad = encoder.encode(`selo-ss2|${params.routingId}|${epkB64}|${pqCtB64}`);
    decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: aad },
      hybridKey,
      new Uint8Array(ct)
    );
  } else {
    const parts = params.sealedEnvelope.slice('SELO-SS1:'.length).split('.');
    if (parts.length !== 3) {
      throw new Error('Formato de envelope selado inválido.');
    }
    const [epkB64, ivB64, ctB64] = parts;
    const ephPubRaw = b64UrlToBytes(epkB64);
    const iv = b64UrlToBytes(ivB64);
    const ct = b64UrlToBytes(ctB64);

    const ephPubKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(ephPubRaw),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const myPrivKey = await crypto.subtle.importKey(
      'jwk',
      params.myIdentity.privateKeyJwk as JsonWebKey,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    );

    const aesKey = await deriveSealedKey(myPrivKey, ephPubKey, params.routingId);
    const aad = encoder.encode(`selo-ss1|${params.routingId}|${epkB64}`);
    decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: aad },
      aesKey,
      new Uint8Array(ct)
    );
  }

  const plainBuf = new Uint8Array(decrypted);
  if (plainBuf.length < 4) {
    throw new Error('Envelope selado corrompido.');
  }
  const jsonLen = new DataView(plainBuf.buffer, plainBuf.byteOffset, plainBuf.byteLength).getUint32(0, false);
  if (jsonLen <= 0 || 4 + jsonLen > plainBuf.length) {
    throw new Error('Tamanho interno do envelope selado inválido.');
  }

  const parsed = JSON.parse(decoder.decode(plainBuf.subarray(4, 4 + jsonLen))) as Record<
    string,
    unknown
  >;

  if (
    parsed.v !== 1 ||
    typeof parsed.fp !== 'string' ||
    !isValidPublicKeyJwk(parsed.fk) ||
    typeof parsed.id !== 'string' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.ct !== 'string'
  ) {
    throw new Error('Certificado interno do remetente selado inválido.');
  }

  const derivedSender = await derivePeerIdAndFingerprint(parsed.fk);
  if (derivedSender.peerId !== parsed.fp) {
    throw new Error('Identidade do remetente selado incompatível com a chave pública.');
  }

  seloMotorTelemetry.emit({
    module: 'sealed',
    trace: 'ratchet-sealed',
    traceDirection: 'reverse',
    direction: 'in',
    label: isV2 ? 'Envelope PQ híbrido SELO-SS2 aberto' : 'Envelope SELO-SS1 aberto',
    bytes: plainBuf.byteLength,
    status: 'active',
  });

  return {
    id: parsed.id,
    fromPeerId: parsed.fp,
    fromName: typeof parsed.fn === 'string' && parsed.fn.trim() ? parsed.fn.trim().slice(0, 40) : 'Contato',
    fromPublicKeyJwk: parsed.fk,
    fromPqPublicKeyB64: isValidPqPublicKeyB64(parsed.fpk) ? parsed.fpk : undefined,
    ciphertext: parsed.ct,
    iv: parsed.iv,
    timestamp: typeof parsed.ts === 'number' && Number.isFinite(parsed.ts) ? parsed.ts : Date.now(),
    ...(typeof parsed.gt === 'string' && GROUP_TAG_HEX_RE.test(parsed.gt) ? { groupTag: parsed.gt } : {}),
  };
}
