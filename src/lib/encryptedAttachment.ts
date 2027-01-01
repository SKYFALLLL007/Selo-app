import { buildApiUrl } from './serverEndpoint';

const ATTACHMENT_AAD = new TextEncoder().encode('selo-att-v1');
const HEX_64_RE = /^[a-f0-9]{64}$/;

export interface EncryptedBlobPointer {
  id: string;
  keyB64: string;
  ivB64: string;
  sha256: string;
  deleteToken: string;
  cipherSize: number;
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

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return bytesToHex(new Uint8Array(digest));
}

function uploadCiphertextWithProgress(
  blob: Blob,
  onProgress?: (percent: number) => void
): Promise<{ id: string; deleteToken: string; size: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', buildApiUrl('/api/attachments/upload'), true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.timeout = 5 * 60_000;

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
        }
      };
    }

    xhr.onload = () => {
      let data: { ok?: boolean; id?: string; deleteToken?: string; size?: number; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        // Ignore parse error
      }
      if (
        xhr.status >= 200 &&
        xhr.status < 300 &&
        data.ok &&
        typeof data.id === 'string' &&
        HEX_64_RE.test(data.id) &&
        typeof data.deleteToken === 'string' &&
        HEX_64_RE.test(data.deleteToken)
      ) {
        resolve({
          id: data.id,
          deleteToken: data.deleteToken,
          size: typeof data.size === 'number' ? data.size : blob.size,
        });
      } else {
        reject(
          new Error(
            data.error ||
              (xhr.status === 413
                ? 'Arquivo excede o limite de 100 MB.'
                : xhr.status === 429
                ? 'Muitos envios seguidos. Aguarde um instante e tente novamente.'
                : 'Não foi possível enviar o arquivo cifrado ao servidor.')
          )
        );
      }
    };

    xhr.onerror = () =>
      reject(new Error('Sem conexão com o servidor do Selo para enviar arquivos grandes.'));
    xhr.ontimeout = () =>
      reject(new Error('Tempo esgotado ao enviar o arquivo. Tente novamente em uma rede mais rápida.'));

    xhr.send(blob);
  });
}

export async function encryptAndUploadAttachment(
  file: File | Blob,
  onProgress?: (percent: number) => void
): Promise<EncryptedBlobPointer> {
  const plainBuf = await file.arrayBuffer();
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const key = await crypto.subtle.importKey(
    'raw',
    rawKey as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const cipherBuf = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as unknown as BufferSource,
      additionalData: ATTACHMENT_AAD as unknown as BufferSource,
    },
    key,
    plainBuf
  );

  const cipherBytes = new Uint8Array(cipherBuf);
  const sha256 = await sha256Hex(cipherBytes);
  const cipherBlob = new Blob([cipherBytes], { type: 'application/octet-stream' });

  let uploaded: { id: string; deleteToken: string; size: number };
  try {
    uploaded = await uploadCiphertextWithProgress(cipherBlob, onProgress);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isClientLimit =
      msg.includes('100 MB') || msg.includes('Muitos envios');
    if (isClientLimit) throw err;
    await new Promise((resolve) => window.setTimeout(resolve, 700));
    uploaded = await uploadCiphertextWithProgress(cipherBlob, onProgress);
  }

  return {
    id: uploaded.id,
    keyB64: bytesToBase64(rawKey),
    ivB64: bytesToBase64(iv),
    sha256,
    deleteToken: uploaded.deleteToken,
    cipherSize: uploaded.size,
  };
}

export async function deleteRemoteEncryptedAttachment(
  id: string,
  deleteToken: string
): Promise<void> {
  if (!HEX_64_RE.test(id) || !HEX_64_RE.test(deleteToken)) return;
  try {
    await fetch(buildApiUrl(`/api/attachments/${id}`), {
      method: 'DELETE',
      headers: { 'X-Selo-Delete-Token': deleteToken },
    });
  } catch {
    // Best-effort server cleanup (TTL also auto-deletes)
  }
}

export async function downloadAndDecryptAttachment(
  pointer: EncryptedBlobPointer,
  skipDelete = false
): Promise<Uint8Array> {
  if (
    !HEX_64_RE.test(pointer.id) ||
    !HEX_64_RE.test(pointer.sha256) ||
    !HEX_64_RE.test(pointer.deleteToken)
  ) {
    throw new Error('Referência de arquivo cifrado inválida.');
  }

  let res: Response | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch(buildApiUrl(`/api/attachments/${pointer.id}`), {
        cache: 'no-store',
      });
      if (res.ok || res.status === 404) break;
    } catch (err) {
      lastErr = err;
    }
    if (attempt === 0) {
      await new Promise((r) => window.setTimeout(r, 900));
    }
  }

  if (!res) {
    throw lastErr instanceof Error
      ? lastErr
      : new Error('Sem conexão para baixar o arquivo cifrado.');
  }
  if (res.status === 404) {
    throw new Error('Arquivo expirado ou já removido do servidor.');
  }
  if (!res.ok) {
    throw new Error('Falha ao baixar o arquivo cifrado.');
  }

  const cipherBuf = await res.arrayBuffer();
  const cipherBytes = new Uint8Array(cipherBuf);
  const actualSha256 = await sha256Hex(cipherBytes);
  if (actualSha256 !== pointer.sha256) {
    throw new Error('Verificação de integridade SHA-256 falhou. Arquivo descartado.');
  }

  let rawKey: Uint8Array;
  let iv: Uint8Array;
  try {
    rawKey = base64ToBytes(pointer.keyB64);
    iv = base64ToBytes(pointer.ivB64);
  } catch {
    throw new Error('Chave de decifragem do arquivo inválida.');
  }
  if (rawKey.length !== 32 || iv.length !== 12) {
    throw new Error('Parâmetros criptográficos do arquivo inválidos.');
  }

  const key = await crypto.subtle.importKey(
    'raw',
    rawKey as unknown as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: ATTACHMENT_AAD as unknown as BufferSource,
      },
      key,
      cipherBytes as unknown as BufferSource
    );
  } catch {
    throw new Error('Não foi possível decifrar o arquivo recebido.');
  }

  // Tell server to erase the encrypted blob immediately after verified decryption (1-to-1 only; groups rely on TTL)
  if (!skipDelete) {
    void deleteRemoteEncryptedAttachment(pointer.id, pointer.deleteToken);
  }

  return new Uint8Array(plainBuf);
}
