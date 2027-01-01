import type { PrivateKeyJwk, PublicKeyJwk } from '../types';

const encoder = new TextEncoder();

const MAX_RELAY_WS_BUFFERED_BYTES = 110_000;
const SOFT_RELAY_WS_BUFFERED_BYTES = 48_000;
const BASE_FRAME_INTERVAL_MS = 50; // ~20 fps adaptive relay fallback
const THROTTLED_FRAME_INTERVAL_MS = 105; // ~9.5 fps when mobile link gets busy
const TARGET_RELAY_FRAME_BYTES = 24_000;

export const DEFAULT_VIDEO_RTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.nextcloud.com:443' },
];

export function tuneVideoSenderParams(
  sender: RTCRtpSender,
  maxBitrate = 1_100_000,
  maxFramerate = 30
): void {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = maxBitrate;
    params.encodings[0].maxFramerate = maxFramerate;
    (params as { degradationPreference?: string }).degradationPreference = 'maintain-framerate';
    void sender.setParameters(params).catch(() => {});
  } catch {
    // Ignore sender tuning errors on older WebViews
  }
}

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

/**
 * Derives an ephemeral 256-bit AES-GCM session key specifically for silent video calls.
 */
export async function deriveSilentVideoCallKey(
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
      salt: encoder.encode('selo-silent-video-salt-v1'),
      info: encoder.encode(`selo-silent-video-call-v1|${callId}`),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function applyWidestCameraFraming(stream: MediaStream): Promise<MediaStream> {
  const track = stream.getVideoTracks()[0];
  if (!track) return stream;

  const caps = (
    typeof track.getCapabilities === 'function' ? track.getCapabilities() : null
  ) as (MediaTrackCapabilities & {
    zoom?: { min?: number; max?: number };
    resizeMode?: string[];
  }) | null;

  const advanced: Array<Record<string, unknown>> = [];
  if (caps?.zoom && typeof caps.zoom.min === 'number' && Number.isFinite(caps.zoom.min)) {
    advanced.push({ zoom: caps.zoom.min });
  }
  if (Array.isArray(caps?.resizeMode) && caps.resizeMode.includes('none')) {
    advanced.push({ resizeMode: 'none' });
  }

  if (advanced.length > 0 && typeof track.applyConstraints === 'function') {
    try {
      await track.applyConstraints({
        advanced: advanced as MediaTrackConstraintSet[],
      });
    } catch {
      if (caps?.zoom && typeof caps.zoom.min === 'number' && Number.isFinite(caps.zoom.min)) {
        try {
          await track.applyConstraints({
            advanced: [{ zoom: caps.zoom.min } as unknown as MediaTrackConstraintSet],
          });
        } catch {
          // Camera driver does not support programmatic zoom adjustment
        }
      }
    }
  }

  return stream;
}

/**
 * Acquires a strictly VIDEO-ONLY MediaStream (audio: false — zero microphone opened,
 * eliminating all acoustic feedback, howling, and echo conflicts).
 * Defaults to wide landscape framing and minimum hardware zoom when supported.
 */
export async function acquireSilentVideoStream(
  targetFacing: 'user' | 'environment' = 'user',
  avoidDeviceId?: string
): Promise<MediaStream> {
  // 1. Try wide landscape 16:9 / open framing @ 24-30fps (use ideal facingMode on initial open for instant startup)
  const facingConstraint: ConstrainDOMString = avoidDeviceId
    ? { exact: targetFacing }
    : { ideal: targetFacing };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: facingConstraint,
        width: { ideal: 960, max: 1280 },
        height: { ideal: 540, max: 720 },
        frameRate: { ideal: 24, max: 30 },
      },
    });
    return applyWidestCameraFraming(stream);
  } catch {
    // Fallback to 4:3 open sensor framing
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: facingConstraint,
        width: { ideal: 640, max: 1280 },
        height: { ideal: 480, max: 720 },
        frameRate: { ideal: 24, max: 30 },
      },
    });
    return applyWidestCameraFraming(stream);
  } catch {
    // Fallback without strict dimensions
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { exact: targetFacing },
      },
    });
    return applyWidestCameraFraming(stream);
  } catch {
    // Continue to deviceId matching (useful on Android WebView when switching cameras)
  }

  // 2. Match explicit camera deviceId when flipping
  if (avoidDeviceId && navigator.mediaDevices.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
      if (cameras.length > 1) {
        const wantedRegex =
          targetFacing === 'environment'
            ? /back|rear|traseir|environment|extern/i
            : /front|selfie|frontal|user|facetime/i;
        const picked =
          cameras.find((c) => wantedRegex.test(c.label) && c.deviceId !== avoidDeviceId) ||
          cameras.find((c) => c.deviceId !== avoidDeviceId);
        if (picked) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              deviceId: { exact: picked.deviceId },
              width: { ideal: 960, max: 1280 },
              height: { ideal: 540, max: 720 },
              aspectRatio: { ideal: 16 / 9 },
              frameRate: { ideal: 24, max: 30 },
            },
          });
          return applyWidestCameraFraming(stream);
        }
      }
    } catch {
      // Continue to soft constraints
    }
  }

  // 3. Soft facingMode fallback
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: targetFacing },
        width: { ideal: 960, max: 1280 },
        height: { ideal: 540, max: 720 },
        aspectRatio: { ideal: 4 / 3 },
        frameRate: { ideal: 24, max: 30 },
      },
    });
    return applyWidestCameraFraming(stream);
  } catch {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: true,
    });
    return applyWidestCameraFraming(stream);
  }
}

export interface EncryptedSilentVideoRelayOptions {
  callId: string;
  stream: MediaStream;
  aesKey: CryptoKey;
  isCameraOn: () => boolean;
  isMirrored: () => boolean;
  getBufferedAmount?: () => number;
  onSendEncryptedFrame: (frameDataB64: string) => void;
  onFirstRemoteFrame?: () => void;
}

/**
 * Real-time E2EE silent video frame relay over WebSocket.
 * Automatically activates when direct WebRTC P2P is blocked by NAT/CGNAT (no TURN server needed).
 * Every video frame is encrypted end-to-end with AES-256-GCM before leaving the device.
 */
export class EncryptedSilentVideoRelay {
  private readonly aadBytes: Uint8Array;
  private readonly aesKey: CryptoKey;
  private readonly isCameraOn: () => boolean;
  private readonly isMirrored: () => boolean;
  private readonly getBufferedAmount?: () => number;
  private readonly onSendEncryptedFrame: (frameDataB64: string) => void;
  private readonly onFirstRemoteFrame?: () => void;

  private captureVideo: HTMLVideoElement;
  private captureCanvas: HTMLCanvasElement;
  private captureCtx: CanvasRenderingContext2D | null;
  private remoteCanvas: HTMLCanvasElement | null = null;
  private stopped = false;
  private timerId: number | null = null;
  private isEncoding = false;
  private inFlightSends = 0;
  private adaptiveQuality = 0.72;
  private adaptiveMaxEdge = 480;
  private receivedAnyFrame = false;
  private isDecoding = false;
  private pendingLatestFrame: string | null = null;
  private mimeType: string;

  constructor(options: EncryptedSilentVideoRelayOptions) {
    this.aadBytes = encoder.encode(`selo-vcall-frame|${options.callId}`);
    this.aesKey = options.aesKey;
    this.isCameraOn = options.isCameraOn;
    this.isMirrored = options.isMirrored;
    this.getBufferedAmount = options.getBufferedAmount;
    this.onSendEncryptedFrame = options.onSendEncryptedFrame;
    this.onFirstRemoteFrame = options.onFirstRemoteFrame;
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

  setRemoteCanvas(canvas: HTMLCanvasElement | null): void {
    this.remoteCanvas = canvas;
  }

  private scheduleNextCapture(delayMs: number): void {
    if (this.stopped) return;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
    }
    this.timerId = window.setTimeout(() => {
      this.timerId = null;
      this.captureAndSendFrame();
    }, delayMs);
  }

  private adaptQualityForFrameBytes(byteLength: number, isCongested: boolean): void {
    const budget = isCongested ? 15_000 : TARGET_RELAY_FRAME_BYTES;
    if (byteLength > budget * 1.25) {
      this.adaptiveQuality = Math.max(0.44, this.adaptiveQuality - 0.08);
      this.adaptiveMaxEdge = Math.max(300, this.adaptiveMaxEdge - 40);
    } else if (byteLength > budget) {
      this.adaptiveQuality = Math.max(0.48, this.adaptiveQuality - 0.04);
      this.adaptiveMaxEdge = Math.max(340, this.adaptiveMaxEdge - 20);
    } else if (!isCongested && byteLength < budget * 0.72) {
      this.adaptiveQuality = Math.min(0.74, this.adaptiveQuality + 0.03);
      this.adaptiveMaxEdge = Math.min(480, this.adaptiveMaxEdge + 20);
    }
  }

  private captureAndSendFrame(): void {
    if (this.stopped) return;

    const buffered = this.getBufferedAmount ? this.getBufferedAmount() : 0;
    const isCongested = buffered > SOFT_RELAY_WS_BUFFERED_BYTES;
    const nextDelay = isCongested ? THROTTLED_FRAME_INTERVAL_MS : BASE_FRAME_INTERVAL_MS;

    if (
      !this.isCameraOn() ||
      this.isEncoding ||
      this.inFlightSends >= 2 ||
      buffered > MAX_RELAY_WS_BUFFERED_BYTES ||
      !this.captureCtx ||
      this.captureVideo.readyState < 2
    ) {
      this.scheduleNextCapture(this.captureVideo.readyState < 2 ? 25 : nextDelay);
      return;
    }

    const srcW = this.captureVideo.videoWidth;
    const srcH = this.captureVideo.videoHeight;
    if (!srcW || !srcH) {
      this.scheduleNextCapture(25);
      return;
    }

    const maxEdge = isCongested ? Math.min(340, this.adaptiveMaxEdge) : this.adaptiveMaxEdge;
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

    const quality = isCongested ? Math.min(0.54, this.adaptiveQuality) : this.adaptiveQuality;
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
        this.adaptQualityForFrameBytes(blob.size, isCongested);
        this.inFlightSends += 1;
        void this.encryptAndTransmit(blob).finally(() => {
          this.inFlightSends = Math.max(0, this.inFlightSends - 1);
        });
      },
      this.mimeType,
      quality
    );
  }

  private async encryptAndTransmit(blob: Blob): Promise<void> {
    try {
      if (this.stopped) return;
      const plainBuf = await blob.arrayBuffer();
      if (this.stopped || plainBuf.byteLength === 0 || plainBuf.byteLength > 84_000) return;

      const buffered = this.getBufferedAmount ? this.getBufferedAmount() : 0;
      if (buffered > MAX_RELAY_WS_BUFFERED_BYTES) return;

      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipherBuf = await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: iv as unknown as BufferSource,
          additionalData: this.aadBytes as unknown as BufferSource,
        },
        this.aesKey,
        plainBuf
      );
      if (this.stopped) return;

      const cipherBytes = new Uint8Array(cipherBuf);
      // 1-byte format flag (1 = webp, 2 = jpeg) + 12-byte IV + ciphertext
      const packed = new Uint8Array(1 + 12 + cipherBytes.length);
      packed[0] = this.mimeType === 'image/webp' ? 1 : 2;
      packed.set(iv, 1);
      packed.set(cipherBytes, 13);

      this.onSendEncryptedFrame(bytesToBase64(packed));
    } catch {
      // Ignore transient frame failure
    }
  }

  pushRemoteEncryptedFrame(frameDataB64: string): void {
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
          await this.renderRemoteFrame(frameDataB64);
        } catch {
          // Ignore malformed/out-of-key frames
        }
      }
    } finally {
      this.isDecoding = false;
    }
  }

  private async renderRemoteFrame(frameDataB64: string): Promise<void> {
    const packed = base64ToBytes(frameDataB64);
    if (packed.length <= 29) return;
    const formatFlag = packed[0];
    const mime = formatFlag === 1 ? 'image/webp' : 'image/jpeg';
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

    // Legacy WebView fallback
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
    if (this.stopped) return;
    this.stopped = true;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    this.pendingLatestFrame = null;
    try {
      this.captureVideo.pause();
      this.captureVideo.srcObject = null;
    } catch {
      // Ignore cleanup errors
    }
    this.remoteCanvas = null;
  }
}
