import type {
  OfflineMessageEnvelope,
  PendingAliasRecord,
  PrivateKeyJwk,
  PublicKeyJwk,
  UserIdentity,
} from '../types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const SAFETY_SYMBOLS = [
  '◆', '▲', '●', '■', '✦', '⬟', '✚', '◈',
  '▼', '⬢', '✧', '◉', '❖', '◩', '◪', '⊕',
];

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function canonicalPubKeyString(pub: PublicKeyJwk): string {
  return `${pub.kty}:${pub.crv}:${pub.x}:${pub.y}`;
}

export function isValidPublicKeyJwk(value: unknown): value is PublicKeyJwk {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.kty === 'EC' &&
    obj.crv === 'P-256' &&
    typeof obj.x === 'string' &&
    obj.x.length > 20 &&
    obj.x.length < 150 &&
    typeof obj.y === 'string' &&
    obj.y.length > 20 &&
    obj.y.length < 150
  );
}

export async function derivePeerIdAndFingerprint(pub: PublicKeyJwk): Promise<{
  peerId: string;
  fingerprint: string;
}> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(canonicalPubKeyString(pub)))
  );
  const hex = bytesToHex(digest);
  const peerId = `selo_${hex.slice(0, 16).toLowerCase()}`;
  const fingerprint = `${hex.slice(0, 4)} · ${hex.slice(4, 8)} · ${hex.slice(8, 12)} · ${hex.slice(12, 16)}`;
  return { peerId, fingerprint };
}

export async function computeRelayAuthProof(
  privateKeyJwk: PrivateKeyJwk,
  serverPublicKeyJwk: PublicKeyJwk,
  nonce: string,
  targetId: string
): Promise<string> {
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    privateKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const serverPublicKey = await crypto.subtle.importKey(
    'jwk',
    serverPublicKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverPublicKey },
    privateKey,
    256
  );
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    sharedBits,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', hmacKey, encoder.encode(`selo-auth-v1|${nonce}|${targetId}`))
  );
  return bytesToBase64Url(sig);
}

export async function generateIdentity(displayName: string): Promise<UserIdentity> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );

  const publicJwkRaw = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as PublicKeyJwk;
  const privateJwkRaw = (await crypto.subtle.exportKey('jwk', keyPair.privateKey)) as PrivateKeyJwk;

  const publicKeyJwk: PublicKeyJwk = {
    kty: publicJwkRaw.kty,
    crv: publicJwkRaw.crv,
    x: publicJwkRaw.x,
    y: publicJwkRaw.y,
    ext: true,
  };

  const privateKeyJwk: PrivateKeyJwk = {
    ...publicKeyJwk,
    d: privateJwkRaw.d,
  };

  const { peerId, fingerprint } = await derivePeerIdAndFingerprint(publicKeyJwk);
  const cleanName = displayName.trim().slice(0, 32) || 'Usuário Local';

  return {
    peerId,
    displayName: cleanName,
    publicKeyJwk,
    privateKeyJwk,
    fingerprint,
    createdAt: Date.now(),
  };
}

export async function computeSafetyVerification(
  pubA: PublicKeyJwk,
  pubB: PublicKeyJwk
): Promise<{ digits: string; symbols: string[] }> {
  const ordered = [canonicalPubKeyString(pubA), canonicalPubKeyString(pubB)].sort();
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(ordered.join('|')))
  );

  const numA = ((digest[0] << 16) | (digest[1] << 8) | digest[2]) % 1000000;
  const numB = ((digest[3] << 16) | (digest[4] << 8) | digest[5]) % 1000000;
  const digits = `${String(numA).padStart(6, '0').slice(0, 3)} ${String(numA).padStart(6, '0').slice(3, 6)} · ${String(numB).padStart(6, '0').slice(0, 3)} ${String(numB).padStart(6, '0').slice(3, 6)}`;

  const symbols = [
    SAFETY_SYMBOLS[digest[6] % SAFETY_SYMBOLS.length],
    SAFETY_SYMBOLS[digest[7] % SAFETY_SYMBOLS.length],
    SAFETY_SYMBOLS[digest[8] % SAFETY_SYMBOLS.length],
    SAFETY_SYMBOLS[digest[9] % SAFETY_SYMBOLS.length],
  ];

  return { digits, symbols };
}

async function computeKeyChecksum(peerId: string, name: string, pub: PublicKeyJwk): Promise<string> {
  const payload = `${peerId}|${name}|${canonicalPubKeyString(pub)}`;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(payload)));
  return bytesToHex(digest.slice(0, 4));
}

export async function exportContactCode(identity: UserIdentity): Promise<string> {
  const checksum = await computeKeyChecksum(
    identity.peerId,
    identity.displayName,
    identity.publicKeyJwk
  );
  const payload = {
    v: 1,
    peerId: identity.peerId,
    name: identity.displayName,
    pub: identity.publicKeyJwk,
    ts: identity.createdAt,
    chk: checksum,
  };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  return `SELO-KEY-V1:${encoded}`;
}

export async function exportKeyFileContent(identity: UserIdentity): Promise<string> {
  const code = await exportContactCode(identity);
  return JSON.stringify(
    {
      format: 'selo-key-v1',
      displayName: identity.displayName,
      peerId: identity.peerId,
      fingerprint: identity.fingerprint,
      exportedAt: new Date().toISOString(),
      code,
    },
    null,
    2
  );
}

export function generateDisposableMailboxId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toLowerCase();
  return `mbox_${hex}`;
}

export async function generateDisposableAlias(displayName: string): Promise<PendingAliasRecord> {
  const id = await generateIdentity(displayName);
  return {
    peerId: id.peerId,
    mailboxId: generateDisposableMailboxId(),
    displayName: id.displayName,
    publicKeyJwk: id.publicKeyJwk,
    privateKeyJwk: id.privateKeyJwk,
    fingerprint: id.fingerprint,
    createdAt: id.createdAt,
  };
}

export async function exportDisposableContactCode(alias: PendingAliasRecord): Promise<string> {
  const checksum = await computeKeyChecksum(
    alias.peerId,
    alias.displayName,
    alias.publicKeyJwk
  );
  const payload = {
    v: 2,
    peerId: alias.peerId,
    mailboxId: alias.mailboxId,
    name: alias.displayName,
    pub: alias.publicKeyJwk,
    ts: alias.createdAt,
    chk: checksum,
  };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  return `SELO-KEY-V2:${encoded}`;
}

export async function exportDisposableKeyFileContent(alias: PendingAliasRecord): Promise<string> {
  const code = await exportDisposableContactCode(alias);
  return JSON.stringify(
    {
      format: 'selo-key-v2',
      displayName: alias.displayName,
      peerId: alias.peerId,
      mailboxId: alias.mailboxId,
      fingerprint: alias.fingerprint,
      exportedAt: new Date().toISOString(),
      code,
    },
    null,
    2
  );
}

export interface ParsedContactImport {
  peerId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  fingerprint: string;
  mailboxId?: string;
  isDisposable?: boolean;
}

export async function parseContactImport(rawInput: string): Promise<ParsedContactImport> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Cole um código de contato ou selecione um arquivo .key.');
  }

  let codeToken = trimmed;

  if (trimmed.startsWith('{')) {
    try {
      const fileJson = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof fileJson.code === 'string') {
        codeToken = fileJson.code.trim();
      } else if (isValidPublicKeyJwk(fileJson.pub) && typeof fileJson.name === 'string') {
        const derived = await derivePeerIdAndFingerprint(fileJson.pub);
        return {
          peerId: derived.peerId,
          displayName: fileJson.name.trim().slice(0, 32) || 'Contato',
          publicKeyJwk: fileJson.pub,
          fingerprint: derived.fingerprint,
        };
      }
    } catch {
      throw new Error('O arquivo .key não está em um formato válido.');
    }
  }

  const normalized = codeToken.replace(/\s+/g, '');
  const isV2 = normalized.startsWith('SELO-KEY-V2:');
  const isV1 = normalized.startsWith('SELO-KEY-V1:');
  if (!isV1 && !isV2) {
    throw new Error('Código inválido. O código deve começar com SELO-KEY-V1: ou SELO-KEY-V2:');
  }

  const prefix = isV2 ? 'SELO-KEY-V2:' : 'SELO-KEY-V1:';
  const b64Part = normalized.slice(prefix.length);
  let parsed: Record<string, unknown>;
  try {
    const decodedStr = decoder.decode(base64UrlToBytes(b64Part));
    parsed = JSON.parse(decodedStr) as Record<string, unknown>;
  } catch {
    throw new Error('Não foi possível decodificar a chave. Verifique se o código está completo.');
  }

  if (
    (parsed.v !== 1 && parsed.v !== 2) ||
    !isValidPublicKeyJwk(parsed.pub) ||
    typeof parsed.name !== 'string'
  ) {
    throw new Error('Estrutura da chave pública inválida ou incompatível.');
  }

  const cleanName = parsed.name.trim().slice(0, 32) || 'Contato';
  const derived = await derivePeerIdAndFingerprint(parsed.pub);

  if (typeof parsed.chk === 'string' && typeof parsed.peerId === 'string') {
    const expectedChk = await computeKeyChecksum(parsed.peerId, parsed.name, parsed.pub);
    if (expectedChk !== parsed.chk || parsed.peerId !== derived.peerId) {
      throw new Error('Falha na verificação de integridade da chave. O código pode ter sido alterado.');
    }
  }

  const mailboxId =
    typeof parsed.mailboxId === 'string' && /^mbox_[a-f0-9]{16,48}$/.test(parsed.mailboxId)
      ? parsed.mailboxId
      : undefined;

  return {
    peerId: derived.peerId,
    displayName: cleanName,
    publicKeyJwk: {
      kty: 'EC',
      crv: 'P-256',
      x: parsed.pub.x,
      y: parsed.pub.y,
      ext: true,
    },
    fingerprint: derived.fingerprint,
    ...(mailboxId ? { mailboxId, isDisposable: true } : {}),
  };
}

async function deriveSharedAesKey(
  myPrivateKeyJwk: PrivateKeyJwk,
  contactPublicKeyJwk: PublicKeyJwk
): Promise<CryptoKey> {
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    myPrivateKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );

  const publicKey = await crypto.subtle.importKey(
    'jwk',
    contactPublicKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: publicKey },
    privateKey,
    256
  );

  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode('selo-e2ee-salt-v1'),
      info: encoder.encode('selo-aes-gcm-256'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function deriveVoiceCallKey(
  myPrivateKeyJwk: PrivateKeyJwk,
  contactPublicKeyJwk: PublicKeyJwk,
  callId: string
): Promise<CryptoKey> {
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    myPrivateKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );

  const publicKey = await crypto.subtle.importKey(
    'jwk',
    contactPublicKeyJwk as JsonWebKey,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: publicKey },
    privateKey,
    256
  );

  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode('selo-voice-salt-v1'),
      info: encoder.encode(`selo-voice-call-v1|${callId}`),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptMessageForContact(
  identity: UserIdentity,
  contactPublicKeyJwk: PublicKeyJwk,
  contactPeerId: string,
  plaintext: string,
  timestamp: number
): Promise<{ ciphertext: string; iv: string }> {
  const aesKey = await deriveSharedAesKey(identity.privateKeyJwk, contactPublicKeyJwk);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encoder.encode(`selo-v1|${identity.peerId}|${contactPeerId}|${timestamp}`);

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    aesKey,
    encoder.encode(plaintext)
  );

  return {
    ciphertext: bytesToBase64Url(new Uint8Array(encryptedBuffer)),
    iv: bytesToBase64Url(iv),
  };
}

export async function decryptMessageFromContact(
  identity: UserIdentity,
  contactPublicKeyJwk: PublicKeyJwk,
  senderPeerId: string,
  recipientPeerId: string,
  timestamp: number,
  ciphertextB64: string,
  ivB64: string
): Promise<string> {
  const aesKey = await deriveSharedAesKey(identity.privateKeyJwk, contactPublicKeyJwk);
  const iv = base64UrlToBytes(ivB64);
  const ciphertext = base64UrlToBytes(ciphertextB64);
  const aad = encoder.encode(`selo-v1|${senderPeerId}|${recipientPeerId}|${timestamp}`);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: aad },
    aesKey,
    new Uint8Array(ciphertext)
  );

  return decoder.decode(decryptedBuffer);
}

export function exportOfflineMessagePacket(envelope: OfflineMessageEnvelope): string {
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(envelope)));
  return `SELO-MSG-V1:${encoded}`;
}

export function parseOfflineMessagePacket(rawInput: string): OfflineMessageEnvelope {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Cole um pacote criptografado ou selecione um arquivo .msg.');
  }

  let token = trimmed;
  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof json.packet === 'string') {
        token = json.packet.trim();
      }
    } catch {
      throw new Error('Arquivo de mensagem .msg inválido.');
    }
  }

  const normalized = token.replace(/\s+/g, '');
  if (!normalized.startsWith('SELO-MSG-V1:')) {
    throw new Error('Pacote inválido. Deve começar com SELO-MSG-V1:');
  }

  const b64 = normalized.slice('SELO-MSG-V1:'.length);
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(decoder.decode(base64UrlToBytes(b64))) as Record<string, unknown>;
  } catch {
    throw new Error('Não foi possível ler o pacote criptografado.');
  }

  if (
    parsed.v !== 1 ||
    typeof parsed.id !== 'string' ||
    typeof parsed.fromPeerId !== 'string' ||
    typeof parsed.toPeerId !== 'string' ||
    typeof parsed.ciphertext !== 'string' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.ts !== 'number'
  ) {
    throw new Error('Dados do pacote de mensagem incompletos.');
  }

  return {
    v: 1,
    id: parsed.id,
    fromPeerId: parsed.fromPeerId,
    fromName: typeof parsed.fromName === 'string' ? parsed.fromName : 'Contato',
    toPeerId: parsed.toPeerId,
    ciphertext: parsed.ciphertext,
    iv: parsed.iv,
    ts: parsed.ts,
  };
}

function peerIdTo8Bytes(peerId: string): Uint8Array {
  const hex = peerId.replace(/^selo_/, '');
  if (!/^[0-9a-fA-F]{16}$/.test(hex)) {
    throw new Error('ID de contato incompatível com pacote compacto.');
  }
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytes8ToPeerId(bytes: Uint8Array): string {
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toLowerCase();
  return `selo_${hex}`;
}

export async function encryptCompactBinaryPacket(
  identity: UserIdentity,
  contactPublicKeyJwk: PublicKeyJwk,
  contactPeerId: string,
  plaintext: string
): Promise<{
  bytes: Uint8Array;
  messageId: string;
  timestamp: number;
  rawPacket: string;
}> {
  const tsSeconds = Math.floor(Date.now() / 1000);
  const timestamp = tsSeconds * 1000;
  const nonceBytes = crypto.getRandomValues(new Uint8Array(4));
  const messageId = `cmp_${Array.from(nonceBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}_${tsSeconds}`;

  const aesKey = await deriveSharedAesKey(identity.privateKeyJwk, contactPublicKeyJwk);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encoder.encode(`selo-v1|${identity.peerId}|${contactPeerId}|${timestamp}`);

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    aesKey,
    encoder.encode(plaintext)
  );
  const ciphertext = new Uint8Array(encryptedBuffer);

  const fromBytes = peerIdTo8Bytes(identity.peerId);
  const toBytes = peerIdTo8Bytes(contactPeerId);

  const out = new Uint8Array(39 + ciphertext.length);
  const view = new DataView(out.buffer);
  out[0] = 0x53; // Version/Magic byte for Selo compact binary v2
  out.set(fromBytes, 1);
  out.set(toBytes, 9);
  view.setUint32(17, tsSeconds, false);
  out.set(nonceBytes, 21);
  out.set(iv, 25);
  view.setUint16(37, ciphertext.length, false);
  out.set(ciphertext, 39);

  const rawPacket = exportOfflineMessagePacket({
    v: 1,
    id: messageId,
    fromPeerId: identity.peerId,
    fromName: identity.displayName,
    toPeerId: contactPeerId,
    ciphertext: bytesToBase64Url(ciphertext),
    iv: bytesToBase64Url(iv),
    ts: timestamp,
  });

  return { bytes: out, messageId, timestamp, rawPacket };
}

export async function decryptCompactBinaryPacket(
  identity: UserIdentity,
  contacts: Array<{ peerId: string; displayName: string; publicKeyJwk: PublicKeyJwk }>,
  bytes: Uint8Array
): Promise<{
  id: string;
  contactPeerId: string;
  senderName: string;
  plaintext: string;
  timestamp: number;
}> {
  if (bytes.length < 41 || bytes[0] !== 0x53) {
    throw new Error('Pacote binário inválido ou corrompido.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fromPeerId = bytes8ToPeerId(bytes.subarray(1, 9));
  const toPeerId = bytes8ToPeerId(bytes.subarray(9, 17));
  const tsSeconds = view.getUint32(17, false);
  const timestamp = tsSeconds * 1000;
  const nonceBytes = bytes.subarray(21, 25);
  const messageId = `cmp_${Array.from(nonceBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}_${tsSeconds}`;
  const iv = bytes.subarray(25, 37);
  const ctLen = view.getUint16(37, false);

  if (bytes.length < 39 + ctLen) {
    throw new Error('Pacote binário incompleto.');
  }
  const ciphertext = bytes.subarray(39, 39 + ctLen);

  if (fromPeerId === identity.peerId) {
    throw new Error('Este pacote foi enviado por você mesmo. Envie-o ao destinatário.');
  }

  if (toPeerId !== identity.peerId) {
    throw new Error('Este pacote foi criptografado para outro destinatário.');
  }

  const sender = contacts.find((c) => c.peerId === fromPeerId);
  if (!sender) {
    throw new Error(`Remetente desconhecido (${fromPeerId}). Adicione a chave desse contato primeiro.`);
  }

  const aesKey = await deriveSharedAesKey(identity.privateKeyJwk, sender.publicKeyJwk);
  const aad = encoder.encode(`selo-v1|${fromPeerId}|${toPeerId}|${timestamp}`);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: aad },
    aesKey,
    new Uint8Array(ciphertext)
  );

  return {
    id: messageId,
    contactPeerId: sender.peerId,
    senderName: sender.displayName,
    plaintext: decoder.decode(decryptedBuffer),
    timestamp,
  };
}

