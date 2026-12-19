import { sanitizeFileName } from './wirePayload';
import { seloMotorTelemetry } from './seloMotorTelemetry';

const IMAGE_REENCODE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/avif',
]);

function randomShortTag(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function cleanAnonymousFileName(rawName: string, extOverride?: string): string {
  const safe = sanitizeFileName(rawName);
  const looksLikeCameraOrDate =
    /^(img|dsc|pxl|vid|aud|rec|ptt|screenshot|captura|whatsapp|photo|foto|signal)[_-]?\d/i.test(safe) ||
    /\d{8}[_-]\d{4,6}/.test(safe);

  if (!looksLikeCameraOrDate && !extOverride) {
    return safe;
  }

  const dotIdx = safe.lastIndexOf('.');
  const rawExt = dotIdx > 0 ? safe.slice(dotIdx).toLowerCase() : '';
  const ext = extOverride || rawExt || '';
  if (looksLikeCameraOrDate) {
    return `midia-selo-${randomShortTag()}${ext}`;
  }
  const base = dotIdx > 0 ? safe.slice(0, dotIdx) : safe;
  return `${base}${ext}`;
}

function stripGifMetadata(bytes: Uint8Array): Uint8Array {
  // Minimum GIF header (6) + LSD (7)
  if (bytes.length < 13) return bytes;
  const sig = String.fromCharCode(...bytes.subarray(0, 6));
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return bytes;

  const chunks: Uint8Array[] = [];
  let pos = 13;
  const packed = bytes[10];
  if ((packed & 0x80) !== 0) {
    const gctSize = 3 * (1 << ((packed & 0x07) + 1));
    pos += gctSize;
  }
  if (pos > bytes.length) return bytes;
  chunks.push(bytes.subarray(0, pos));

  const skipSubBlocks = (start: number): number => {
    let p = start;
    while (p < bytes.length) {
      const sz = bytes[p++];
      if (sz === 0) break;
      p += sz;
    }
    return Math.min(p, bytes.length);
  };

  while (pos < bytes.length) {
    const introducer = bytes[pos];
    if (introducer === 0x3b) {
      chunks.push(bytes.subarray(pos, pos + 1));
      break;
    }
    if (introducer === 0x2c) {
      // Image Descriptor
      if (pos + 10 > bytes.length) break;
      const start = pos;
      const imgPacked = bytes[pos + 9];
      pos += 10;
      if ((imgPacked & 0x80) !== 0) {
        pos += 3 * (1 << ((imgPacked & 0x07) + 1));
      }
      if (pos >= bytes.length) break;
      pos++; // LZW min code size
      pos = skipSubBlocks(pos);
      chunks.push(bytes.subarray(start, pos));
      continue;
    }
    if (introducer === 0x21) {
      if (pos + 2 >= bytes.length) break;
      const label = bytes[pos + 1];
      const start = pos;
      if (label === 0xfe) {
        // Comment Extension -> strip
        pos = skipSubBlocks(pos + 2);
        continue;
      }
      if (label === 0xff) {
        // Application Extension -> keep NETSCAPE2.0 (looping), strip XMP / metadata
        const appIdLen = bytes[pos + 2];
        const appId =
          pos + 3 + appIdLen <= bytes.length
            ? String.fromCharCode(...bytes.subarray(pos + 3, pos + 3 + appIdLen))
            : '';
        pos = skipSubBlocks(pos + 3 + appIdLen);
        if (appId.startsWith('XMP')) {
          continue;
        }
        chunks.push(bytes.subarray(start, pos));
        continue;
      }
      // Graphics Control Extension / Plain Text -> keep
      const blockSize = bytes[pos + 2];
      pos = skipSubBlocks(pos + 3 + blockSize);
      chunks.push(bytes.subarray(start, pos));
      continue;
    }
    // Unexpected byte: return original safely
    return bytes;
  }

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function reencodeImageWithoutMetadata(file: File): Promise<{ blob: Blob; mime: string; ext: string }> {
  const baseMime = file.type.split(';')[0].trim().toLowerCase();
  const outMime =
    baseMime === 'image/png'
      ? 'image/png'
      : baseMime === 'image/webp'
      ? 'image/webp'
      : 'image/jpeg';
  const ext = outMime === 'image/png' ? '.png' : outMime === 'image/webp' ? '.webp' : '.jpg';

  const canvas = document.createElement('canvas');
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    try {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponível.');
      ctx.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
  } else {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Falha ao carregar imagem.'));
        el.src = url;
      });
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponível.');
      ctx.drawImage(img, 0, 0);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (res) => (res ? resolve(res) : reject(new Error('Falha ao limpar metadados da imagem.'))),
      outMime,
      0.92
    );
  });

  return { blob, mime: outMime, ext };
}

export async function sanitizeFileMetadata(
  file: File
): Promise<{ file: File; stripped: boolean }> {
  const baseMime = (file.type || 'application/octet-stream').split(';')[0].trim().toLowerCase();

  if (IMAGE_REENCODE_MIMES.has(baseMime)) {
    try {
      const { blob, mime, ext } = await reencodeImageWithoutMetadata(file);
      const cleanName = cleanAnonymousFileName(file.name, ext);
      seloMotorTelemetry.emit({
        module: 'sandbox',
        trace: 'core-sandbox',
        direction: 'internal',
        label: `Metadados EXIF removidos (${cleanName})`,
        bytes: blob.size,
        status: 'active',
      });
      return {
        file: new File([blob], cleanName, { type: mime, lastModified: 0 }),
        stripped: true,
      };
    } catch {
      // Fallback: zero out file timestamp and sanitize name
    }
  }

  if (baseMime === 'image/gif') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const cleaned = stripGifMetadata(bytes);
    const cleanName = cleanAnonymousFileName(file.name, '.gif');
    seloMotorTelemetry.emit({
      module: 'sandbox',
      trace: 'core-sandbox',
      direction: 'internal',
      label: `Metadados GIF removidos (${cleanName})`,
      bytes: cleaned.byteLength,
      status: 'active',
    });
    return {
      file: new File([new Uint8Array(cleaned)], cleanName, { type: 'image/gif', lastModified: 0 }),
      stripped: true,
    };
  }

  const rawBuf = await file.arrayBuffer();
  const cleanName = cleanAnonymousFileName(file.name);
  seloMotorTelemetry.emit({
    module: 'sandbox',
    trace: 'core-sandbox',
    direction: 'internal',
    label: `Arquivo sanitizado (${cleanName})`,
    bytes: rawBuf.byteLength,
    status: 'active',
  });
  return {
    file: new File([rawBuf], cleanName, {
      type: file.type || 'application/octet-stream',
      lastModified: 0,
    }),
    stripped: true,
  };
}
