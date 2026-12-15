const TARGET_SAMPLE_RATE = 16000;
const CAPTURE_BUFFER_SIZE = 4096;
const INITIAL_JITTER_SEC = 0.14;
const RECOVERY_JITTER_SEC = 0.11;
const MAX_JITTER_SEC = 0.55;
const FADE_SAMPLES = 48; // 3ms anti-click micro-fade at 16kHz
const encoder = new TextEncoder();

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

interface FilterState {
  hpPrevIn: number;
  hpPrevOut: number;
  lpPrevOut: number;
}

function softLimit(sample: number): number {
  if (sample > 0.92 || sample < -0.92) {
    return Math.tanh(sample);
  }
  return sample;
}

/**
 * Applies a DC-blocking ~90Hz high-pass filter and anti-aliasing low-pass decimation
 * before quantizing to 16kHz signed 16-bit PCM. Prevents aliasing static & electrical hum.
 */
function preprocessAndDownsampleToInt16(
  input: Float32Array,
  inputSampleRate: number,
  state: FilterState
): Int16Array {
  // 1st-order high-pass filter (~90Hz cutoff) to remove DC offset and mic rumble
  const hpRc = 1 / (2 * Math.PI * 90);
  const dt = 1 / Math.max(8000, inputSampleRate);
  const hpAlpha = hpRc / (hpRc + dt);

  const filtered = new Float32Array(input.length);
  let hpPrevIn = state.hpPrevIn;
  let hpPrevOut = state.hpPrevOut;
  let lpPrevOut = state.lpPrevOut;

  // Mild anti-alias pre-lowpass around ~6.8kHz when downsampling
  const needsDownsample = inputSampleRate > TARGET_SAMPLE_RATE;
  const lpRc = 1 / (2 * Math.PI * 6800);
  const lpAlpha = needsDownsample ? dt / (lpRc + dt) : 1;

  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const hp = hpAlpha * (hpPrevOut + x - hpPrevIn);
    hpPrevIn = x;
    hpPrevOut = hp;

    const lp = needsDownsample ? lpPrevOut + lpAlpha * (hp - lpPrevOut) : hp;
    lpPrevOut = lp;
    filtered[i] = lp;
  }

  state.hpPrevIn = hpPrevIn;
  state.hpPrevOut = hpPrevOut;
  state.lpPrevOut = lpPrevOut;

  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(filtered.length);
    for (let i = 0; i < filtered.length; i++) {
      const s = softLimit(filtered[i]);
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  // Anti-aliased bucket averaging across each output interval
  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(filtered.length / ratio));
  const out = new Int16Array(outputLength);

  let sumSq = 0;
  const temp = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const start = i * ratio;
    const end = Math.min(filtered.length, (i + 1) * ratio);
    const startIdx = Math.floor(start);
    const endIdx = Math.min(filtered.length - 1, Math.floor(end));

    let acc = 0;
    let count = 0;
    for (let j = startIdx; j <= endIdx; j++) {
      acc += filtered[j];
      count++;
    }
    const avg = count > 0 ? acc / count : filtered[startIdx];
    const limited = softLimit(avg);
    temp[i] = limited;
    sumSq += limited * limited;
  }

  // Gentle noise-floor attenuation for pure idle mic hiss (< -58 dBFS)
  const rms = Math.sqrt(sumSq / outputLength);
  const attenuation = rms < 0.0012 ? 0.18 : 1;

  for (let i = 0; i < outputLength; i++) {
    const s = temp[i] * attenuation;
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export interface EncryptedVoiceRelayOptions {
  callId: string;
  stream: MediaStream;
  aesKey: CryptoKey;
  audioCtx: AudioContext;
  isMuted: () => boolean;
  onSendEncryptedFrame: (audioDataB64: string) => void;
}

export class EncryptedVoiceRelay {
  private readonly callIdBytes: Uint8Array;
  private readonly aesKey: CryptoKey;
  private readonly audioCtx: AudioContext;
  private readonly isMuted: () => boolean;
  private readonly onSendEncryptedFrame: (audioDataB64: string) => void;

  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private readonly filterState: FilterState = { hpPrevIn: 0, hpPrevOut: 0, lpPrevOut: 0 };
  private nextPlayTime = 0;
  private stopped = false;
  private sendChain: Promise<void> = Promise.resolve();
  private recvChain: Promise<void> = Promise.resolve();

  constructor(options: EncryptedVoiceRelayOptions) {
    this.callIdBytes = encoder.encode(`selo-voice-frame|${options.callId}`);
    this.aesKey = options.aesKey;
    this.audioCtx = options.audioCtx;
    this.isMuted = options.isMuted;
    this.onSendEncryptedFrame = options.onSendEncryptedFrame;

    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }

    this.setupCaptureGraph(options.stream);
  }

  private setupCaptureGraph(stream: MediaStream): void {
    try {
      if (this.processorNode) {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      }
      this.sourceNode?.disconnect();
      this.muteGainNode?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(stream);
    this.processorNode = this.audioCtx.createScriptProcessor(CAPTURE_BUFFER_SIZE, 1, 1);
    this.muteGainNode = this.audioCtx.createGain();
    this.muteGainNode.gain.value = 0;

    this.processorNode.onaudioprocess = (ev) => {
      if (this.stopped || this.isMuted()) return;
      const inputChannel = ev.inputBuffer.getChannelData(0);
      const pcm16 = preprocessAndDownsampleToInt16(
        inputChannel,
        this.audioCtx.sampleRate,
        this.filterState
      );
      const rawBytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);

      // Copy bytes so buffer isn't reused before async encryption completes
      const frameCopy = new Uint8Array(rawBytes);

      this.sendChain = this.sendChain
        .then(async () => {
          if (this.stopped) return;
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const encrypted = await crypto.subtle.encrypt(
            {
              name: 'AES-GCM',
              iv: iv as unknown as BufferSource,
              additionalData: this.callIdBytes as unknown as BufferSource,
            },
            this.aesKey,
            frameCopy as unknown as BufferSource
          );
          if (this.stopped) return;
          const cipherBytes = new Uint8Array(encrypted);
          const packed = new Uint8Array(12 + cipherBytes.length);
          packed.set(iv, 0);
          packed.set(cipherBytes, 12);
          this.onSendEncryptedFrame(bytesToBase64(packed));
        })
        .catch(() => {});
    };

    this.sourceNode.connect(this.processorNode);
    this.processorNode.connect(this.muteGainNode);
    this.muteGainNode.connect(this.audioCtx.destination);
  }

  replaceInputStream(nextStream: MediaStream): void {
    if (this.stopped) return;
    this.setupCaptureGraph(nextStream);
  }

  pushRemoteEncryptedFrame(audioDataB64: string): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.recvChain = this.recvChain
      .then(async () => {
        if (this.stopped) return;
        const packed = base64ToBytes(audioDataB64);
        if (packed.length <= 28) return;
        const iv = packed.subarray(0, 12);
        const cipherBytes = packed.subarray(12);

        const decryptedBuf = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: iv as unknown as BufferSource,
            additionalData: this.callIdBytes as unknown as BufferSource,
          },
          this.aesKey,
          cipherBytes as unknown as BufferSource
        );

        if (this.stopped) return;
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume().catch(() => {});
        }

        const usableBytes = decryptedBuf.byteLength - (decryptedBuf.byteLength % 2);
        if (usableBytes <= 0) return;
        const pcm16 = new Int16Array(decryptedBuf, 0, usableBytes / 2);

        const audioBuf = this.audioCtx.createBuffer(1, pcm16.length, TARGET_SAMPLE_RATE);
        const channel = audioBuf.getChannelData(0);
        for (let i = 0; i < pcm16.length; i++) {
          channel[i] = pcm16[i] / 0x8000;
        }

        const now = this.audioCtx.currentTime;
        const hadDiscontinuity =
          this.nextPlayTime === 0 ||
          this.nextPlayTime < now + 0.008 ||
          this.nextPlayTime > now + MAX_JITTER_SEC;

        if (this.nextPlayTime === 0) {
          this.nextPlayTime = now + INITIAL_JITTER_SEC;
        } else if (this.nextPlayTime < now + 0.008) {
          this.nextPlayTime = now + RECOVERY_JITTER_SEC;
        } else if (this.nextPlayTime > now + MAX_JITTER_SEC) {
          this.nextPlayTime = now + INITIAL_JITTER_SEC;
        }

        if (hadDiscontinuity) {
          const rampLen = Math.min(FADE_SAMPLES, Math.floor(channel.length / 2));
          for (let i = 0; i < rampLen; i++) {
            channel[i] *= i / rampLen;
          }
        }

        const src = this.audioCtx.createBufferSource();
        src.buffer = audioBuf;
        src.connect(this.audioCtx.destination);
        this.activeSources.add(src);
        src.onended = () => {
          this.activeSources.delete(src);
        };
        src.start(this.nextPlayTime);
        this.nextPlayTime += audioBuf.duration;
      })
      .catch(() => {
        // Ignore malformed or out-of-key frames
      });
    return this.recvChain;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    this.activeSources.clear();
    try {
      if (this.processorNode) {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      }
      this.sourceNode?.disconnect();
      this.muteGainNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.processorNode = null;
    this.sourceNode = null;
    this.muteGainNode = null;
  }
}
