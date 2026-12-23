// Selo Double Ratchet Protocol (Signal-style Forward Secrecy + Break-in Recovery)
// Combines per-turn ECDH P-256 ephemeral key rotation with per-message HMAC-SHA256 symmetric chain ratcheting.

import type {
  Contact,
  PrivateKeyJwk,
  PublicKeyJwk,
  RatchetKeyPair,
  RatchetState,
  UserIdentity,
} from '../types';
import { seloMotorTelemetry } from './seloMotorTelemetry';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAX_SKIP = 50;
const MAX_SKIPPED_CACHE = 80;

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

function peerIdTo8Bytes(peerId: string): Uint8Array {
  const hex = peerId.replace(/^selo_/, '');
  if (!/^[0-9a-fA-F]{16}$/.test(hex)) {
    throw new Error('ID de contato inválido.');
  }
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytes8ToPeerId(bytes: Uint8Array): string {
  return (
    'selo_' +
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toLowerCase()
  );
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new Uint8Array(data));
  return new Uint8Array(sig);
}

async function hkdfBytes(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: string,
  lengthBytes: number
): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey('raw', new Uint8Array(ikm), 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(salt),
      info: encoder.encode(info),
    },
    base,
    lengthBytes * 8
  );
  return new Uint8Array(bits);
}

async function kdfRootKey(
  rootKey: Uint8Array,
  dhOut: Uint8Array
): Promise<{ nextRootKey: Uint8Array; chainKey: Uint8Array }> {
  const derived = await hkdfBytes(dhOut, rootKey, 'selo-dr-root-v3', 64);
  return {
    nextRootKey: derived.subarray(0, 32),
    chainKey: derived.subarray(32, 64),
  };
}

async function kdfChainKey(
  chainKey: Uint8Array
): Promise<{ nextChainKey: Uint8Array; messageKey: Uint8Array }> {
  const messageKey = await hmacSha256(chainKey, new Uint8Array([0x01]));
  const nextChainKey = await hmacSha256(chainKey, new Uint8Array([0x02]));
  return { nextChainKey, messageKey };
}

async function generateEphemeralDhPair(): Promise<RatchetKeyPair> {
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const privateJwkRaw = (await crypto.subtle.exportKey('jwk', kp.privateKey)) as PrivateKeyJwk;
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return {
    privateKeyJwk: {
      kty: privateJwkRaw.kty,
      crv: privateJwkRaw.crv,
      x: privateJwkRaw.x,
      y: privateJwkRaw.y,
      d: privateJwkRaw.d,
      ext: true,
    },
    publicRawB64: bytesToB64Url(rawPub),
  };
}

async function ecdhWithRawOrJwk(
  myPrivateJwk: PrivateKeyJwk,
  theirPublic: Uint8Array | PublicKeyJwk
): Promise<Uint8Array> {
  const privKey = await crypto.subtle.importKey(
    'jwk',
    myPrivateJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );

  const pubKey =
    theirPublic instanceof Uint8Array
      ? await crypto.subtle.importKey(
          'raw',
          new Uint8Array(theirPublic),
          { name: 'ECDH', namedCurve: 'P-256' },
          false,
          []
        )
      : await crypto.subtle.importKey(
          'jwk',
          theirPublic as JsonWebKey,
          { name: 'ECDH', namedCurve: 'P-256' },
          false,
          []
        );

  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pubKey }, privKey, 256);
  return new Uint8Array(bits);
}

export async function createInitialRatchetState(
  identity: UserIdentity,
  contactPubKeyJwk: PublicKeyJwk,
  pqSecret?: Uint8Array
): Promise<RatchetState> {
  const staticDh = await ecdhWithRawOrJwk(identity.privateKeyJwk, contactPubKeyJwk);
  const usePq = Boolean(pqSecret && pqSecret.length >= 32);
  let ikm = staticDh;
  let saltLabel = 'selo-dr-init-v3';
  if (usePq && pqSecret) {
    const combined = new Uint8Array(staticDh.length + pqSecret.length);
    combined.set(staticDh, 0);
    combined.set(pqSecret, staticDh.length);
    ikm = combined;
    saltLabel = 'selo-dr-init-pq-v4';
  }
  const rk0 = await hkdfBytes(ikm, encoder.encode(saltLabel), 'selo-dr-rk0', 32);
  const rk0B64 = bytesToB64Url(rk0);

  if (usePq) {
    seloMotorTelemetry.emit({
      module: 'ratchet',
      trace: 'core-ratchet',
      traceDirection: 'forward',
      direction: 'internal',
      label: 'Ratchet iniciado com entropia híbrida PQ',
      status: 'active',
    });
  }

  return {
    rootKeyB64: rk0B64,
    dhPair: null,
    theirDhPubB64: null,
    sendChainKeyB64: null,
    sendN: 0,
    prevSendN: 0,
    recvChainKeyB64: null,
    recvN: 0,
    initialRootBackupB64: rk0B64,
    skippedKeys: {},
    totalRatchetSteps: 0,
    ...(usePq ? { pqHybrid: true } : {}),
  };
}

export async function mixPqSecretIntoRootKey(
  state: RatchetState,
  pqSecret: Uint8Array
): Promise<RatchetState> {
  if (!pqSecret || pqSecret.length < 32) return state;
  const currentRk = b64UrlToBytes(state.rootKeyB64);
  const nextRk = await hkdfBytes(pqSecret, currentRk, 'selo-dr-pq-rekey-v4', 32);
  seloMotorTelemetry.emit({
    module: 'ratchet',
    trace: 'ratchet-sealed',
    traceDirection: 'forward',
    direction: 'internal',
    label: 'Root key reforçada com ML-KEM-768',
    status: 'active',
  });
  return {
    ...state,
    rootKeyB64: bytesToB64Url(nextRk),
    pqHybrid: true,
  };
}

export interface RatchetEnvelope {
  v: 3;
  id: string;
  fromPeerId: string;
  toPeerId: string;
  dhPubB64: string;
  n: number;
  pn: number;
  isInit: boolean;
  ivB64: string;
  ctB64: string;
  ts: number;
}

export function exportRatchetTextPacket(env: RatchetEnvelope): string {
  const bytes = ratchetEnvelopeToCompactBytes(env);
  return `SELO-DR3:${bytesToB64Url(bytes)}`;
}

export function ratchetEnvelopeToCompactBytes(env: RatchetEnvelope): Uint8Array {
  const fromBytes = peerIdTo8Bytes(env.fromPeerId);
  const toBytes = peerIdTo8Bytes(env.toPeerId);
  const dhPub = b64UrlToBytes(env.dhPubB64); // 65 bytes uncompressed P-256
  const iv = b64UrlToBytes(env.ivB64);       // 12 bytes
  const ct = b64UrlToBytes(env.ctB64);       // ciphertext + 16B tag
  const idParts = env.id.split('_');
  const nonceHex = (idParts[1] || '00000000').padEnd(8, '0').slice(0, 8);
  const nonceBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) nonceBytes[i] = parseInt(nonceHex.slice(i * 2, i * 2 + 2), 16) || 0;

  const isLarge = ct.length > 0xffff;
  const headerLen = isLarge ? 111 : 109;
  const out = new Uint8Array(headerLen + ct.length);
  const view = new DataView(out.buffer);
  out[0] = isLarge ? 0x55 : 0x54;
  out[1] = env.isInit ? 1 : 0;
  out.set(fromBytes, 2);
  out.set(toBytes, 10);
  view.setUint32(18, Math.floor(env.ts / 1000), false);
  out.set(nonceBytes, 22);
  out.set(dhPub, 26);
  view.setUint16(91, env.n & 0xffff, false);
  view.setUint16(93, env.pn & 0xffff, false);
  out.set(iv, 95);
  if (isLarge) {
    view.setUint32(107, ct.length, false);
  } else {
    view.setUint16(107, ct.length, false);
  }
  out.set(ct, headerLen);
  return out;
}

export function compactBytesToRatchetEnvelope(bytes: Uint8Array): RatchetEnvelope {
  if (bytes.length < 111 || (bytes[0] !== 0x54 && bytes[0] !== 0x55)) {
    throw new Error('Pacote Double Ratchet inválido ou corrompido.');
  }
  const isLarge = bytes[0] === 0x55;
  const headerLen = isLarge ? 111 : 109;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const isInit = (bytes[1] & 1) === 1;
  const fromPeerId = bytes8ToPeerId(bytes.subarray(2, 10));
  const toPeerId = bytes8ToPeerId(bytes.subarray(10, 18));
  const tsSeconds = view.getUint32(18, false);
  const nonceHex = Array.from(bytes.subarray(22, 26))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const dhPubB64 = bytesToB64Url(bytes.subarray(26, 91));
  const n = view.getUint16(91, false);
  const pn = view.getUint16(93, false);
  const ivB64 = bytesToB64Url(bytes.subarray(95, 107));
  const ctLen = isLarge ? view.getUint32(107, false) : view.getUint16(107, false);
  if (bytes.length < headerLen + ctLen) {
    throw new Error('Pacote Double Ratchet incompleto.');
  }
  const ctB64 = bytesToB64Url(bytes.subarray(headerLen, headerLen + ctLen));

  return {
    v: 3,
    id: `dr3_${nonceHex}_${tsSeconds}`,
    fromPeerId,
    toPeerId,
    dhPubB64,
    n,
    pn,
    isInit,
    ivB64,
    ctB64,
    ts: tsSeconds * 1000,
  };
}

export function parseRatchetTextPacket(rawInput: string): RatchetEnvelope | null {
  const normalized = rawInput.trim().replace(/\s+/g, '');
  if (!normalized.startsWith('SELO-DR3:')) return null;
  const b64 = normalized.slice('SELO-DR3:'.length);
  const bytes = b64UrlToBytes(b64);
  return compactBytesToRatchetEnvelope(bytes);
}

function buildAad(env: {
  fromPeerId: string;
  toPeerId: string;
  dhPubB64: string;
  n: number;
  pn: number;
  isInit: boolean;
  ts: number;
}): Uint8Array {
  return encoder.encode(
    `selo-dr3|${env.fromPeerId}|${env.toPeerId}|${env.dhPubB64}|${env.n}|${env.pn}|${env.isInit ? 1 : 0}|${env.ts}`
  );
}

async function encryptBytesWithMessageKey(
  messageKey: Uint8Array,
  plainBytes: Uint8Array,
  aad: Uint8Array
): Promise<{ ivB64: string; ctB64: string }> {
  const aesKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(messageKey),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new Uint8Array(aad) },
    aesKey,
    new Uint8Array(plainBytes)
  );
  return {
    ivB64: bytesToB64Url(iv),
    ctB64: bytesToB64Url(new Uint8Array(encrypted)),
  };
}

async function decryptBytesWithMessageKey(
  messageKey: Uint8Array,
  ivB64: string,
  ctB64: string,
  aad: Uint8Array
): Promise<Uint8Array> {
  const aesKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(messageKey),
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const iv = b64UrlToBytes(ivB64);
  const ct = b64UrlToBytes(ctB64);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: new Uint8Array(aad) },
    aesKey,
    new Uint8Array(ct)
  );
  return new Uint8Array(decrypted);
}

export async function ratchetEncryptBytes(
  identity: UserIdentity,
  contact: Contact,
  plainBytes: Uint8Array
): Promise<{
  envelope: RatchetEnvelope;
  compactBytes: Uint8Array;
  rawPacket: string;
  nextRatchet: RatchetState;
  stepNumber: number;
}> {
  const state: RatchetState = contact.ratchet
    ? { ...contact.ratchet, skippedKeys: { ...contact.ratchet.skippedKeys } }
    : await createInitialRatchetState(identity, contact.publicKeyJwk);

  const isInit = state.theirDhPubB64 === null;

  // Perform a DH ratchet turn whenever sendChainKey is null
  if (!state.sendChainKeyB64 || !state.dhPair) {
    const newDhPair = await generateEphemeralDhPair();
    const targetPub: Uint8Array | PublicKeyJwk = state.theirDhPubB64
      ? b64UrlToBytes(state.theirDhPubB64)
      : contact.publicKeyJwk;

    const dhOut = await ecdhWithRawOrJwk(newDhPair.privateKeyJwk, targetPub);
    const { nextRootKey, chainKey } = await kdfRootKey(b64UrlToBytes(state.rootKeyB64), dhOut);

    state.prevSendN = state.sendN;
    state.sendN = 0;
    state.dhPair = newDhPair;
    state.rootKeyB64 = bytesToB64Url(nextRootKey);
    state.sendChainKeyB64 = bytesToB64Url(chainKey);
  }

  // Advance symmetric sending chain by 1 step and derive ephemeral single-use MK
  const { nextChainKey, messageKey } = await kdfChainKey(b64UrlToBytes(state.sendChainKeyB64));
  const msgN = state.sendN;
  state.sendN += 1;
  state.sendChainKeyB64 = bytesToB64Url(nextChainKey);
  state.totalRatchetSteps += 1;

  const tsSeconds = Math.floor(Date.now() / 1000);
  const timestamp = tsSeconds * 1000;
  const nonceBytes = crypto.getRandomValues(new Uint8Array(4));
  const nonceHex = Array.from(nonceBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const aad = buildAad({
    fromPeerId: identity.peerId,
    toPeerId: contact.peerId,
    dhPubB64: state.dhPair.publicRawB64,
    n: msgN,
    pn: state.prevSendN,
    isInit,
    ts: timestamp,
  });

  const { ivB64, ctB64 } = await encryptBytesWithMessageKey(messageKey, plainBytes, aad);

  const envelope: RatchetEnvelope = {
    v: 3,
    id: `dr3_${nonceHex}_${tsSeconds}`,
    fromPeerId: identity.peerId,
    toPeerId: contact.peerId,
    dhPubB64: state.dhPair.publicRawB64,
    n: msgN,
    pn: state.prevSendN,
    isInit,
    ivB64,
    ctB64,
    ts: timestamp,
  };

  const compactBytes = ratchetEnvelopeToCompactBytes(envelope);
  const rawPacket = `SELO-DR3:${bytesToB64Url(compactBytes)}`;

  seloMotorTelemetry.emit({
    module: 'core',
    trace: 'core-ratchet',
    traceDirection: 'forward',
    direction: 'out',
    label: `AES-256-GCM cifrado (passo #${state.totalRatchetSteps})`,
    bytes: compactBytes.byteLength,
    status: 'active',
  });
  seloMotorTelemetry.emit({
    module: 'ratchet',
    trace: 'ratchet-sealed',
    traceDirection: 'forward',
    direction: 'out',
    label: `Double Ratchet SELO-DR3 #${state.totalRatchetSteps}`,
    bytes: compactBytes.byteLength,
    status: 'active',
  });

  return {
    envelope,
    compactBytes,
    rawPacket,
    nextRatchet: state,
    stepNumber: state.totalRatchetSteps,
  };
}

export async function ratchetEncryptMessage(
  identity: UserIdentity,
  contact: Contact,
  plaintext: string
): Promise<{
  envelope: RatchetEnvelope;
  compactBytes: Uint8Array;
  rawPacket: string;
  nextRatchet: RatchetState;
  stepNumber: number;
}> {
  return ratchetEncryptBytes(identity, contact, encoder.encode(plaintext));
}

function pruneSkippedKeys(skipped: Record<string, string>): Record<string, string> {
  const keys = Object.keys(skipped);
  if (keys.length <= MAX_SKIPPED_CACHE) return skipped;
  const next: Record<string, string> = {};
  for (const k of keys.slice(keys.length - MAX_SKIPPED_CACHE)) {
    next[k] = skipped[k];
  }
  return next;
}

async function decryptWithRatchetState(
  identity: UserIdentity,
  contact: Contact,
  envelope: RatchetEnvelope,
  baseState: RatchetState
): Promise<{
  data: Uint8Array;
  nextRatchet: RatchetState;
  stepNumber: number;
}> {
  const state: RatchetState = {
    ...baseState,
    skippedKeys: { ...baseState.skippedKeys },
  };

  const aad = buildAad(envelope);

  // 1. Check skipped message keys cache first (out-of-order delivery)
  const skipId = `${envelope.dhPubB64.slice(0, 16)}:${envelope.n}`;
  if (state.skippedKeys[skipId]) {
    const mk = b64UrlToBytes(state.skippedKeys[skipId]);
    const data = await decryptBytesWithMessageKey(mk, envelope.ivB64, envelope.ctB64, aad);
    delete state.skippedKeys[skipId];
    state.totalRatchetSteps += 1;
    return { data, nextRatchet: state, stepNumber: state.totalRatchetSteps };
  }

  const incomingDhPubBytes = b64UrlToBytes(envelope.dhPubB64);

  // 2. If incoming message carries a new ephemeral DH key, advance DH ratchet
  if (state.theirDhPubB64 !== envelope.dhPubB64) {
    // Save any skipped keys from the previous receiving chain
    if (state.recvChainKeyB64 && state.theirDhPubB64) {
      let ck = b64UrlToBytes(state.recvChainKeyB64);
      let n = state.recvN;
      while (n < envelope.pn && n - state.recvN < MAX_SKIP) {
        const step = await kdfChainKey(ck);
        state.skippedKeys[`${state.theirDhPubB64.slice(0, 16)}:${n}`] = bytesToB64Url(
          step.messageKey
        );
        ck = step.nextChainKey;
        n += 1;
      }
    }

    if (envelope.isInit && state.theirDhPubB64 === null) {
      // Initial handshake from peer (handles simultaneous first messages cleanly!)
      const initRkBytes = state.initialRootBackupB64
        ? b64UrlToBytes(state.initialRootBackupB64)
        : b64UrlToBytes(state.rootKeyB64);
      const dhOut = await ecdhWithRawOrJwk(identity.privateKeyJwk, incomingDhPubBytes);
      const { nextRootKey, chainKey } = await kdfRootKey(initRkBytes, dhOut);

      state.theirDhPubB64 = envelope.dhPubB64;
      state.recvChainKeyB64 = bytesToB64Url(chainKey);
      state.recvN = 0;

      // Deterministic tie-breaker if both peers sent an initial message before receiving
      if (!state.dhPair || contact.peerId < identity.peerId) {
        state.rootKeyB64 = bytesToB64Url(nextRootKey);
        state.sendChainKeyB64 = null;
      }
      state.initialRootBackupB64 = null;
    } else {
      if (!state.dhPair) {
        throw new Error('Sessão de rotação dessincronizada. Reinicie a sessão em Verificar Código.');
      }
      const dhOut = await ecdhWithRawOrJwk(state.dhPair.privateKeyJwk, incomingDhPubBytes);
      const { nextRootKey, chainKey } = await kdfRootKey(
        b64UrlToBytes(state.rootKeyB64),
        dhOut
      );
      state.rootKeyB64 = bytesToB64Url(nextRootKey);
      state.theirDhPubB64 = envelope.dhPubB64;
      state.recvChainKeyB64 = bytesToB64Url(chainKey);
      state.recvN = 0;
      state.initialRootBackupB64 = null;
      // Trigger new ephemeral DH keypair on our next outgoing message (Break-in Recovery)
      state.sendChainKeyB64 = null;
    }
  }

  if (!state.recvChainKeyB64) {
    throw new Error('Cadeia de recebimento não inicializada.');
  }

  if (envelope.n < state.recvN || envelope.n - state.recvN > MAX_SKIP) {
    throw new Error('Chave desta mensagem já foi usada e descartada (proteção contra repetição).');
  }

  // Advance receiving chain to envelope.n, caching any skipped message keys
  let ck = b64UrlToBytes(state.recvChainKeyB64);
  let n = state.recvN;
  while (n < envelope.n) {
    const step = await kdfChainKey(ck);
    state.skippedKeys[`${envelope.dhPubB64.slice(0, 16)}:${n}`] = bytesToB64Url(step.messageKey);
    ck = step.nextChainKey;
    n += 1;
  }

  const targetStep = await kdfChainKey(ck);
  const data = await decryptBytesWithMessageKey(
    targetStep.messageKey,
    envelope.ivB64,
    envelope.ctB64,
    aad
  );

  // Commit advanced state ONLY after AES-GCM authentication tag succeeds!
  state.recvChainKeyB64 = bytesToB64Url(targetStep.nextChainKey);
  state.recvN = envelope.n + 1;
  state.skippedKeys = pruneSkippedKeys(state.skippedKeys);
  state.totalRatchetSteps += 1;

  seloMotorTelemetry.emit({
    module: 'ratchet',
    trace: 'core-ratchet',
    traceDirection: 'reverse',
    direction: 'in',
    label: `Double Ratchet verificado (#${state.totalRatchetSteps})`,
    bytes: data.byteLength,
    status: 'active',
  });
  seloMotorTelemetry.emit({
    module: 'core',
    trace: 'core-vault',
    traceDirection: 'forward',
    direction: 'in',
    label: 'AES-256-GCM autenticado',
    bytes: data.byteLength,
    status: 'active',
  });

  return {
    data,
    nextRatchet: state,
    stepNumber: state.totalRatchetSteps,
  };
}

export async function ratchetDecryptBytes(
  identity: UserIdentity,
  contact: Contact,
  envelope: RatchetEnvelope
): Promise<{
  data: Uint8Array;
  nextRatchet: RatchetState;
  stepNumber: number;
}> {
  const initialBase = contact.ratchet
    ? contact.ratchet
    : await createInitialRatchetState(identity, contact.publicKeyJwk);

  try {
    return await decryptWithRatchetState(identity, contact, envelope, initialBase);
  } catch (primaryErr) {
    // Auto-recover silently if the verified peer reinitialized a fresh Double Ratchet session
    // (e.g. after reinstalling from encrypted vault or session reset).
    if (envelope.isInit && !contact.keyChangeBlocked && contact.ratchet) {
      try {
        const freshBase = await createInitialRatchetState(identity, contact.publicKeyJwk);
        return await decryptWithRatchetState(identity, contact, envelope, freshBase);
      } catch {
        // Fall through to primary error if authentication fails under fresh state too
      }
    }
    throw primaryErr;
  }
}

export async function ratchetDecryptMessage(
  identity: UserIdentity,
  contact: Contact,
  envelope: RatchetEnvelope
): Promise<{
  plaintext: string;
  nextRatchet: RatchetState;
  stepNumber: number;
}> {
  const res = await ratchetDecryptBytes(identity, contact, envelope);
  return {
    plaintext: decoder.decode(res.data),
    nextRatchet: res.nextRatchet,
    stepNumber: res.stepNumber,
  };
}
