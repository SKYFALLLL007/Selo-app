import { MAX_AVATAR_DATA_URL_LENGTH, isValidSafeAvatarDataUrl } from './wirePayload';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

/**
 * Center-crops and compresses an image into a small JPEG data URL (max ~45 KB)
 * via HTML5 canvas, which automatically strips all EXIF/GPS metadata.
 */
export async function compressProfileAvatar(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has((file.type || '').toLowerCase()) && !file.type.startsWith('image/')) {
    throw new Error('Escolha uma imagem válida (JPG, PNG ou WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW <= 0 || natH <= 0) {
      throw new Error('Dimensões de imagem inválidas.');
    }

    const side = Math.min(natW, natH);
    const sx = Math.floor((natW - side) / 2);
    const sy = Math.floor((natH - side) / 2);

    const attempts: Array<{ size: number; quality: number }> = [
      { size: 160, quality: 0.78 },
      { size: 160, quality: 0.65 },
      { size: 144, quality: 0.62 },
      { size: 128, quality: 0.58 },
      { size: 112, quality: 0.52 },
      { size: 96, quality: 0.5 },
    ];

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível processar a imagem neste aparelho.');
    }

    for (const attempt of attempts) {
      canvas.width = attempt.size;
      canvas.height = attempt.size;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, attempt.size, attempt.size);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, attempt.size, attempt.size);
      const dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
      if (dataUrl.length <= MAX_AVATAR_DATA_URL_LENGTH && isValidSafeAvatarDataUrl(dataUrl)) {
        return dataUrl;
      }
    }

    throw new Error('Imagem grande demais mesmo após compressão. Tente outra foto.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
