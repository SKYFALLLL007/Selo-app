const encoder = new TextEncoder();

const MAX_RELAY_WS_BUFFERED_BYTES = 130_000;
const SOFT_RELAY_WS_BUFFERED_BYTES = 52_000;
const MAX_PENDING_ENCODE = 2;
const MAX_PENDING_RECV = 3;

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

let cachedWebpSupport: boolean | null = null;
function supportsWebpCanvasEncoding(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 4;
    const url = c.toDataURL('image/webp', 0.7);
    cachedWebpSupport = url.startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

export interface GroupLiveViewerTarget {
  peerId: string;
  aesKey: CryptoKey;
}

export interface GroupLiveBroadcasterOptions {
  callId: string;
  stream: MediaStream;
  isCameraOn: () => boolean;
  isMirrored: () => boolean;
  getViewers: () => GroupLiveViewerTarget[];
  getBufferedAmount?: () => number;
  onSendEncryptedFrame: (viewerPeerId: string, frameDataB64: string) => void;
}

/**
 * Single-encode, multi-viewer E2EE live video broadcaster for SeloChat groups.
 * Only the broadcaster captures their camera; each active viewer receives frames
 * encrypted with their own ephemeral AES-256-GCM session key.
 */
export class GroupLiveBroadcaster {
  private readonly aadBytes: Uint8Array;
  private readonly isCameraOn: () => boolean;
  private readonly isMirrored: () => boolean;
  private readonly getViewers: () => GroupLiveViewerTarget[];
  private readonly getBufferedAmount?: () => number;
  private readonly onSendEncryptedFrame: (viewerPeerId: string, frameDataB64: string) => void;

  private captureVideo: HTMLVideoElement;
  private captureCanvas: HTMLCanvasElement;
  private captureCtx: CanvasRenderingContext2D | null;
  private stopped = false;
  private timerId: number | null = null;
  private encodingCount = 0;
  private mimeType: string;

  constructor(options: GroupLiveBroadcasterOptions) {
    this.aadBytes = encoder.encode(`selo-vcall-frame|${options.callId}`);
    this.isCameraOn = options.isCameraOn;
    this.isMirrored = options.isMirrored;
    this.getViewers = options.getViewers;
    this.getBufferedAmount = options.getBufferedAmount;
    this.onSendEncryptedFrame = options.onSendEncryptedFrame;
    this.mimeType = supportsWebpCanvasEncoding() ? 'image/webp' : 'image/jpeg';

    this.captureVideo = document.createElement('video');
    this.captureVideo.muted = true;
    this.captureVideo.playsInline = true;
    this.captureVideo.autoplay = true;
    this.captureVideo.srcObject = options.stream;
    this.captureVideo.onloadeddata = () => {
      if (!this.stopped && !this.encodingCount) {
        this.scheduleNextCapture(0);
      }
    };
    void this.captureVideo.play().catch(() => {});

    this.captureCanvas = document.createElement('canvas');
    this.captureCtx = this.captureCanvas.getContext('2d', { alpha: false });
    this.scheduleNextCapture(0);
  }

  replaceStream(nextStream: MediaStream): void {
    if (this.stopped) return;
    this.captureVideo.srcObject = nextStream;
    void this.captureVideo.play().catch(() => {});
  }

  private scheduleNextCapture(delayMs: number): void {
    if (this.stopped) return;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
    }
    this.timerId = window.setTimeout(() => {
      this.timerId = null;
      this.captureAndBroadcastFrame();
    }, delayMs);
  }

  private computeIntervalMs(viewerCount: number, isCongested: boolean): number {
    if (isCongested) return viewerCount >= 4 ? 220 : 145;
    if (viewerCount <= 2) return 72; // ~14 fps
    if (viewerCount <= 5) return 105; // ~9.5 fps
    return 150; // ~6.5 fps for larger audiences
  }

  private captureAndBroadcastFrame(): void {
    if (this.stopped) return;
    const viewers = this.getViewers();
    const buffered = this.getBufferedAmount ? this.getBufferedAmount() : 0;
    const isCongested = buffered > SOFT_RELAY_WS_BUFFERED_BYTES;
    const nextDelay = this.computeIntervalMs(viewers.length, isCongested);

    if (
      viewers.length === 0 ||
      !this.isCameraOn() ||
      this.encodingCount >= MAX_PENDING_ENCODE ||
      buffered > MAX_RELAY_WS_BUFFERED_BYTES ||
      !this.captureCtx ||
      this.captureVideo.readyState < 2
    ) {
      this.scheduleNextCapture(viewers.length === 0 ? 180 : this.captureVideo.readyState < 2 ? 30 : nextDelay);
      return;
    }

    const srcW = this.captureVideo.videoWidth;
    const srcH = this.captureVideo.videoHeight;
    if (!srcW || !srcH) {
      this.scheduleNextCapture(30);
      return;
    }

    const maxEdge = isCongested ? 320 : viewers.length >= 5 ? 360 : 440;
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const dstW = Math.max(2, Math.round((srcW * scale) / 2) * 2);
    const dstH = Math.max(2, Math.round((srcH * scale) / 2) * 2);

    if (this.captureCanvas.width !== dstW || this.captureCanvas.height !== dstH) {
      this.captureCanvas.width = dstW;
      this.captureCanvas.height = dstH;
    }

    this.captureCtx.save();
    if (this.isMirrored()) {
      this.captureCtx.translate(dstW, 0);
      this.captureCtx.scale(-1, 1);
    }
    this.captureCtx.drawImage(this.captureVideo, 0, 0, dstW, dstH);
    this.captureCtx.restore();

    const quality = isCongested ? 0.5 : viewers.length >= 5 ? 0.58 : 0.68;
    this.encodingCount++;
    this.captureCanvas.toBlob(
      (blob) => {
        if (!blob || this.stopped) {
          this.encodingCount = Math.max(0, this.encodingCount - 1);
          this.scheduleNextCapture(nextDelay);
          return;
        }
        void this.fanOutEncrypted(blob).finally(() => {
          this.encodingCount = Math.max(0, this.encodingCount - 1);
          this.scheduleNextCapture(nextDelay);
        });
      },
      this.mimeType,
      quality
    );
  }

  private async fanOutEncrypted(blob: Blob): Promise<void> {
    try {
      if (this.stopped) return;
      const plainBuf = await blob.arrayBuffer();
      if (this.stopped || plainBuf.byteLength === 0 || plainBuf.byteLength > 84_000) return;

      const viewers = this.getViewers();
      if (viewers.length === 0) return;
      const formatFlag = this.mimeType === 'image/webp' ? 1 : 2;

      await Promise.all(
        viewers.map(async (viewer) => {
          try {
            if (this.stopped) return;
            const buffered = this.getBufferedAmount ? this.getBufferedAmount() : 0;
            if (buffered > MAX_RELAY_WS_BUFFERED_BYTES) return;
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const cipherBuf = await crypto.subtle.encrypt(
              {
                name: 'AES-GCM',
                iv: iv as unknown as BufferSource,
                additionalData: this.aadBytes as unknown as BufferSource,
              },
              viewer.aesKey,
              plainBuf
            );
            if (this.stopped) return;
            const cipherBytes = new Uint8Array(cipherBuf);
            const packed = new Uint8Array(1 + 12 + cipherBytes.length);
            packed[0] = formatFlag;
            packed.set(iv, 1);
            packed.set(cipherBytes, 13);
            this.onSendEncryptedFrame(viewer.peerId, bytesToBase64(packed));
          } catch {
            // Skip transient frame failure for this viewer
          }
        })
      );
    } catch {
      // Ignore transient capture failure
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    try {
      this.captureVideo.pause();
      this.captureVideo.srcObject = null;
    } catch {
      // Ignore cleanup errors
    }
  }
}

export interface GroupLiveViewerOptions {
  callId: string;
  aesKey: CryptoKey;
  onFirstRemoteFrame?: () => void;
}

/**
 * Strictly receive-only E2EE live video viewer for SeloChat groups.
 * Never opens a camera or microphone on the viewer's device.
 */
export class GroupLiveViewer {
  private readonly aadBytes: Uint8Array;
  private readonly aesKey: CryptoKey;
  private readonly onFirstRemoteFrame?: () => void;

  private remoteCanvas: HTMLCanvasElement | null = null;
  private stopped = false;
  private recvCount = 0;
  private receivedAnyFrame = false;
  private recvChain: Promise<void> = Promise.resolve();

  constructor(options: GroupLiveViewerOptions) {
    this.aadBytes = encoder.encode(`selo-vcall-frame|${options.callId}`);
    this.aesKey = options.aesKey;
    this.onFirstRemoteFrame = options.onFirstRemoteFrame;
  }

  setRemoteCanvas(canvas: HTMLCanvasElement | null): void {
    this.remoteCanvas = canvas;
  }

  pushEncryptedFrame(frameDataB64: string): void {
    if (this.stopped) return;
    if (this.recvCount >= MAX_PENDING_RECV) return;
    this.recvCount++;
    this.recvChain = this.recvChain
      .then(async () => {
        if (this.stopped) return;
        const packed = base64ToBytes(frameDataB64);
        if (packed.length <= 29) return;
        const mime = packed[0] === 1 ? 'image/webp' : 'image/jpeg';
        const iv = packed.subarray(1, 13);
        const cipherBytes = packed.subarray(13);

        const plainBuf = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: iv as unknown as BufferSource,
            additionalData: this.aadBytes as unknown as BufferSource,
          },
          this.aesKey,
          cipherBytes as unknown as BufferSource
        );
        if (this.stopped) return;
        const canvas = this.remoteCanvas;
        if (!canvas) return;
        const blob = new Blob([plainBuf], { type: mime });

        if (typeof createImageBitmap === 'function') {
          const bitmap = await createImageBitmap(blob);
          try {
            if (!this.stopped && this.remoteCanvas === canvas) {
              if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
              }
              const ctx = canvas.getContext('2d', { alpha: false });
              if (ctx) {
                ctx.drawImage(bitmap, 0, 0);
                if (!this.receivedAnyFrame) {
                  this.receivedAnyFrame = true;
                  this.onFirstRemoteFrame?.();
                }
              }
            }
          } finally {
            bitmap.close();
          }
          return;
        }

        const url = URL.createObjectURL(blob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Falha ao decodificar quadro.'));
            el.src = url;
          });
          if (!this.stopped && this.remoteCanvas === canvas) {
            if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
              canvas.width = img.naturalWidth;
              canvas.height = img.naturalHeight;
            }
            const ctx = canvas.getContext('2d', { alpha: false });
            if (ctx) {
              ctx.drawImage(img, 0, 0);
              if (!this.receivedAnyFrame) {
                this.receivedAnyFrame = true;
                this.onFirstRemoteFrame?.();
              }
            }
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      })
      .catch(() => {
        // Ignore malformed/out-of-key frames
      })
      .finally(() => {
        this.recvCount = Math.max(0, this.recvCount - 1);
      });
  }

  stop(): void {
    this.stopped = true;
    this.remoteCanvas = null;
  }
}
