const TARGET_SAMPLE_RATE = 16000;
const encoder = new TextEncoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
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

function downsampleToInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const exactIndex = i * ratio;
    const idx0 = Math.floor(exactIndex);
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = exactIndex - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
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
  private nextPlayTime = 0;
  private stopped = false;
  private sendChain: Promise<void> = Promise.resolve();

  constructor(options: EncryptedVoiceRelayOptions) {
    this.callIdBytes = encoder.encode(`selo-voice-frame|${options.callId}`);
    this.aesKey = options.aesKey;
    this.audioCtx = options.audioCtx;
    this.isMuted = options.isMuted;
    this.onSendEncryptedFrame = options.onSendEncryptedFrame;

    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(options.stream);
    this.processorNode = this.audioCtx.createScriptProcessor(2048, 1, 1);
    this.muteGainNode = this.audioCtx.createGain();
    this.muteGainNode.gain.value = 0;

    this.processorNode.onaudioprocess = (ev) => {
      if (this.stopped || this.isMuted()) return;
      const inputChannel = ev.inputBuffer.getChannelData(0);
      const pcm16 = downsampleToInt16(inputChannel, this.audioCtx.sampleRate);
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

  async pushRemoteEncryptedFrame(audioDataB64: string): Promise<void> {
    if (this.stopped) return;
    try {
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

      const pcm16 = new Int16Array(decryptedBuf);
      if (pcm16.length === 0) return;

      const audioBuf = this.audioCtx.createBuffer(1, pcm16.length, TARGET_SAMPLE_RATE);
      const channel = audioBuf.getChannelData(0);
      for (let i = 0; i < pcm16.length; i++) {
        channel[i] = pcm16[i] / 0x8000;
      }

      const now = this.audioCtx.currentTime;
      if (this.nextPlayTime < now || this.nextPlayTime > now + 0.35) {
        this.nextPlayTime = now + 0.06;
      }

      const src = this.audioCtx.createBufferSource();
      src.buffer = audioBuf;
      src.connect(this.audioCtx.destination);
      src.start(this.nextPlayTime);
      this.nextPlayTime += audioBuf.duration;
    } catch {
      // Ignore malformed or out-of-key frames
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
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
