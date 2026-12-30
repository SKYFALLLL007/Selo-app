const encoder = new TextEncoder();

const MAX_RELAY_WS_BUFFERED_BYTES = 130_000;
const SOFT_RELAY_WS_BUFFERED_BYTES = 52_000;
const TARGET_GROUP_FRAME_BYTES = 22_000;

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
 * Single-encode, multi-viewer E2EE live video relay fallback for SeloChat groups.
 * Only encodes when at least one viewer is in relay fallback mode (WebRTC viewers
 * receive direct hardware-accelerated video without duplicating relay frames).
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
  private isEncoding = false;
  private inFlightSends = 0;
  private adaptiveQuality = 0.68;
  private adaptiveMaxEdge = 440;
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
      if (!this.stopped && !this.isEncoding) {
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
    if (isCongested) return viewerCount >= 4 ? 190 : 120;
    if (viewerCount <= 2) return 55; // ~18 fps adaptive fallback
    if (viewerCount <= 5) return 85; // ~12 fps
    return 125; // ~8 fps for larger relay audiences
  }

  private adaptQualityForFrameBytes(byteLength: number, viewerCount: number, isCongested: boolean): void {
    const budget = isCongested ? 14_000 : viewerCount >= 5 ? 17_000 : TARGET_GROUP_FRAME_BYTES;
    if (byteLength > budget * 1.25) {
      this.adaptiveQuality = Math.max(0.42, this.adaptiveQuality - 0.08);
      this.adaptiveMaxEdge = Math.max(300, this.adaptiveMaxEdge - 40);
    } else if (byteLength > budget) {
      this.adaptiveQuality = Math.max(0.46, this.adaptiveQuality - 0.04);
      this.adaptiveMaxEdge = Math.max(320, this.adaptiveMaxEdge - 20);
    } else if (!isCongested && byteLength < budget * 0.72) {
      const maxEdge = viewerCount >= 5 ? 380 : 460;
      this.adaptiveQuality = Math.min(0.72, this.adaptiveQuality + 0.03);
      this.adaptiveMaxEdge = Math.min(maxEdge, this.adaptiveMaxEdge + 20);
    }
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
      this.isEncoding ||
      this.inFlightSends >= 2 ||
      buffered > MAX_RELAY_WS_BUFFERED_BYTES ||
      !this.captureCtx ||
      this.captureVideo.readyState < 2
    ) {
      this.scheduleNextCapture(
        viewers.length === 0 ? 180 : this.captureVideo.readyState < 2 ? 25 : nextDelay
      );
      return;
    }

    const srcW = this.captureVideo.videoWidth;
    const srcH = this.captureVideo.videoHeight;
    if (!srcW || !srcH) {
      this.scheduleNextCapture(25);
      return;
    }

    const maxEdge = isCongested ? Math.min(320, this.adaptiveMaxEdge) : this.adaptiveMaxEdge;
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

    const quality = isCongested ? Math.min(0.5, this.adaptiveQuality) : this.adaptiveQuality;
    const captureStartedAt = performance.now();
    this.isEncoding = true;
    this.captureCanvas.toBlob(
      (blob) => {
        this.isEncoding = false;
        if (this.stopped) return;
        const elapsed = performance.now() - captureStartedAt;
        // Schedule next frame independently of network encryption/upload roundtrip
        this.scheduleNextCapture(Math.max(12, nextDelay - elapsed));
        if (!blob) return;
        this.adaptQualityForFrameBytes(blob.size, viewers.length, isCongested);
        this.inFlightSends += 1;
        void this.fanOutEncrypted(blob).finally(() => {
          this.inFlightSends = Math.max(0, this.inFlightSends - 1);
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
 * Strictly receive-only E2EE live video viewer (relay fallback).
 * Uses latest-frame-wins decoding so stale frames never pile up during fast motion.
 * Never opens a camera or microphone on the viewer's device.
 */
export class GroupLiveViewer {
  private readonly aadBytes: Uint8Array;
  private readonly aesKey: CryptoKey;
  private readonly onFirstRemoteFrame?: () => void;

  private remoteCanvas: HTMLCanvasElement | null = null;
  private stopped = false;
  private receivedAnyFrame = false;
  private isDecoding = false;
  private pendingLatestFrame: string | null = null;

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
    // Always keep only the newest arriving frame — zero lag queue
    this.pendingLatestFrame = frameDataB64;
    if (!this.isDecoding) {
      void this.drainLatestFrame();
    }
  }

  private async drainLatestFrame(): Promise<void> {
    this.isDecoding = true;
    try {
      while (!this.stopped && this.pendingLatestFrame !== null) {
        const frameDataB64 = this.pendingLatestFrame;
        this.pendingLatestFrame = null;
        try {
          await this.renderFrame(frameDataB64);
        } catch {
          // Ignore malformed/out-of-key frames
        }
      }
    } finally {
      this.isDecoding = false;
    }
  }

  private async renderFrame(frameDataB64: string): Promise<void> {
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
  }

  stop(): void {
    this.stopped = true;
    this.pendingLatestFrame = null;
    this.remoteCanvas = null;
  }
}
