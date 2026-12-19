// Lossless PNG LSB Steganography ("Foto Selada")
// Embeds encrypted Selo binary packets invisibly in RGB least-significant bits.

import { seloMotorTelemetry } from './seloMotorTelemetry';

const MAGIC = [0x53, 0x45, 0x4c, 0x4f]; // "SELO"

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function drawCoverArtwork(canvas: HTMLCanvasElement, seedInput: Uint8Array): void {
  const width = 640;
  const height = 480;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const s0 = seedInput[1] || 42;
  const s1 = seedInput[5] || 118;
  const s2 = seedInput[9] || 205;

  // Natural atmospheric gradient cover image (zero external URLs)
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, `hsl(${(s0 * 2) % 360}, 32%, 28%)`);
  sky.addColorStop(0.55, `hsl(${(s1 * 2) % 360}, 36%, 54%)`);
  sky.addColorStop(1, `hsl(${(s2 * 2) % 360}, 28%, 74%)`);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Soft horizon sun/moon disc
  ctx.fillStyle = 'rgba(255, 250, 235, 0.72)';
  ctx.beginPath();
  ctx.arc(width * (0.25 + (s0 % 50) / 100), height * 0.34, 46, 0, Math.PI * 2);
  ctx.fill();

  // Layered hills to create rich organic pixel variance
  const layers = [
    { yBase: 0.56, amp: 34, color: 'rgba(15, 23, 42, 0.32)' },
    { yBase: 0.68, amp: 28, color: 'rgba(15, 23, 42, 0.52)' },
    { yBase: 0.80, amp: 22, color: 'rgba(15, 23, 42, 0.78)' },
  ];

  layers.forEach((layer, idx) => {
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width; x += 8) {
      const y =
        height * layer.yBase +
        Math.sin((x + s1 * (idx + 1)) * 0.012) * layer.amp +
        Math.cos((x + s2 * (idx + 2)) * 0.029) * (layer.amp * 0.45);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();
  });
}

async function loadImageToCanvas(file: File, canvas: HTMLCanvasElement): Promise<void> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível abrir a imagem selecionada.'));
      el.src = url;
    });

    const maxDim = 1280;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.max(128, Math.round(w * ratio));
      h = Math.max(128, Math.round(h * ratio));
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponível neste navegador.');
    ctx.drawImage(img, 0, 0, w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function embedPacketInPng(
  payloadBytes: Uint8Array,
  coverImageFile?: File | null
): Promise<{ blob: Blob; previewUrl: string }> {
  const canvas = document.createElement('canvas');

  if (coverImageFile) {
    await loadImageToCanvas(coverImageFile, canvas);
  } else {
    drawCoverArtwork(canvas, payloadBytes);
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas indisponível.');

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  // Frame: [4B MAGIC] [4B LENGTH] [4B CRC32] [PAYLOAD]
  const frame = new Uint8Array(12 + payloadBytes.length);
  frame.set(MAGIC, 0);
  const view = new DataView(frame.buffer);
  view.setUint32(4, payloadBytes.length, false);
  view.setUint32(8, crc32(payloadBytes), false);
  frame.set(payloadBytes, 12);

  const requiredBits = frame.length * 8;
  const availableBits = (pixels.length / 4) * 3; // R, G, B channels only (Alpha untouched = 255)
  if (requiredBits > availableBits) {
    throw new Error('A imagem escolhida é pequena demais para esconder esta mensagem.');
  }

  // Ensure opaque alpha so browsers never premultiply & alter RGB values
  for (let i = 3; i < pixels.length; i += 4) {
    pixels[i] = 255;
  }

  let bitIdx = 0;
  for (let byteIdx = 0; byteIdx < frame.length; byteIdx++) {
    const byte = frame[byteIdx];
    for (let b = 7; b >= 0; b--) {
      const bit = (byte >> b) & 1;
      const pixelIndex = Math.floor(bitIdx / 3) * 4 + (bitIdx % 3);
      pixels[pixelIndex] = (pixels[pixelIndex] & 0xfe) | bit;
      bitIdx++;
    }
  }

  ctx.putImageData(imageData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('Falha ao gerar PNG.'))),
      'image/png'
    );
  });

  seloMotorTelemetry.emit({
    module: 'stealth',
    trace: 'core-stealth',
    traceDirection: 'forward',
    direction: 'out',
    label: 'Pacote ocultado em Foto Selada PNG',
    bytes: payloadBytes.byteLength,
    status: 'active',
  });

  const previewUrl = URL.createObjectURL(blob);
  return { blob, previewUrl };
}

export async function extractPacketFromPng(imageFile: File): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  await loadImageToCanvas(imageFile, canvas);

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas indisponível.');

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;
  const totalRgbChannels = (pixels.length / 4) * 3;

  const readByteAt = (byteOffset: number): number => {
    let val = 0;
    const startBit = byteOffset * 8;
    for (let b = 0; b < 8; b++) {
      const bitPos = startBit + b;
      const pixelIndex = Math.floor(bitPos / 3) * 4 + (bitPos % 3);
      val = (val << 1) | (pixels[pixelIndex] & 1);
    }
    return val;
  };

  if (totalRgbChannels < 12 * 8) {
    throw new Error('Imagem inválida ou pequena demais.');
  }

  for (let i = 0; i < 4; i++) {
    if (readByteAt(i) !== MAGIC[i]) {
      throw new Error(
        'Nenhuma mensagem Selo encontrada nesta imagem. Certifique-se de usar o arquivo PNG original sem compressão.'
      );
    }
  }

  const header = new Uint8Array(12);
  for (let i = 0; i < 12; i++) {
    header[i] = readByteAt(i);
  }
  const view = new DataView(header.buffer);
  const length = view.getUint32(4, false);
  const expectedCrc = view.getUint32(8, false);

  if (length <= 0 || length > 65536 || (12 + length) * 8 > totalRgbChannels) {
    throw new Error('Cabeçalho oculto inválido ou imagem corrompida.');
  }

  const payload = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    payload[i] = readByteAt(12 + i);
  }

  if (crc32(payload) !== expectedCrc) {
    throw new Error('A imagem foi alterada ou recomprimida (ex: enviada como foto comum em outro app). Envie como arquivo PNG original.');
  }

  seloMotorTelemetry.emit({
    module: 'stealth',
    trace: 'core-stealth',
    traceDirection: 'reverse',
    direction: 'in',
    label: 'Pacote extraído de Foto Selada PNG',
    bytes: payload.byteLength,
    status: 'active',
  });

  return payload;
}
