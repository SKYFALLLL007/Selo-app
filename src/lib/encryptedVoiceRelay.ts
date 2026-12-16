const TARGET_SAMPLE_RATE = 16000;
const CAPTURE_BUFFER_SIZE = 2048;
const PLAYBACK_BUFFER_SIZE = 1024;
const RING_CAPACITY_SAMPLES = TARGET_SAMPLE_RATE * 2; // 2.0s continuous FIFO
const MIN_START_BUFFER_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.08); // 80ms jitter target
const TARGET_OVERFLOW_RESET_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.14);
const MAX_BUFFER_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.45);
const FADE_IN_OUTPUT_SAMPLES = 128; // ~2.7ms smooth ramp at 48kHz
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

function softLimit(sample: number): number {
  if (sample > 0.92 || sample < -0.92) {
    return Math.tanh(sample);
  }
  return sample;
}

/**
 * Downsamples pre-filtered WebAudio float PCM (48kHz/44.1kHz -> 16kHz)
 * with continuous linear interpolation and soft limiting.
 * The WebAudio graph cascades a 24dB/oct Butterworth lowpass at 6.2kHz
 * and a 95Hz highpass prior to this step so high-frequency sibilants never alias.
 */
function downsampleToInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = softLimit(input[i]);
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outputLength);
  const lastIdx = input.length - 1;

  for (let i = 0; i < outputLength; i++) {
    const exact = i * ratio;
    const idx0 = Math.min(lastIdx, Math.floor(exact));
    const idx1 = Math.min(lastIdx, idx0 + 1);
    const frac = exact - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const s = softLimit(sample);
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
  private captureHpNode: BiquadFilterNode | null = null;
  private captureLp1Node: BiquadFilterNode | null = null;
  private captureLp2Node: BiquadFilterNode | null = null;
  private captureProcessorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;

  // Continuous jitter ring buffer playback (eliminates per-chunk resampler reset crackling)
  private playbackSilenceGain: GainNode | null = null;
  private playbackProcessorNode: ScriptProcessorNode | null = null;
  private playbackLpNode: BiquadFilterNode | null = null;
  private readonly ringBuffer = new Float32Array(RING_CAPACITY_SAMPLES);
  private writeIndex = 0;
  private readPos = 0;
  private bufferedSamples = 0;
  private primed = false;
  private fadeSamplesRemaining = 0;
  private lastOutSample = 0;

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

    this.setupPlaybackGraph();
    this.setupCaptureGraph(options.stream);
  }

  private setupPlaybackGraph(): void {
    const silence = this.audioCtx.createGain();
    silence.gain.value = 0;

    const processor = this.audioCtx.createScriptProcessor(PLAYBACK_BUFFER_SIZE, 1, 1);
    const postLp = this.audioCtx.createBiquadFilter();
    postLp.type = 'lowpass';
    postLp.frequency.value = 6800;
    postLp.Q.value = 0.707;

    processor.onaudioprocess = (ev) => {
      const output = ev.outputBuffer.getChannelData(0);
      if (this.stopped) {
        output.fill(0);
        return;
      }

      const step = TARGET_SAMPLE_RATE / Math.max(8000, this.audioCtx.sampleRate);

      if (!this.primed) {
        if (this.bufferedSamples >= MIN_START_BUFFER_SAMPLES) {
          this.primed = true;
          this.fadeSamplesRemaining = FADE_IN_OUTPUT_SAMPLES;
        } else {
          for (let i = 0; i < output.length; i++) {
            this.lastOutSample *= 0.92;
            output[i] = this.lastOutSample;
          }
          return;
        }
      }

      for (let i = 0; i < output.length; i++) {
        if (this.bufferedSamples < 2) {
          // Graceful decay to 0 on jitter underrun (zero click) and re-prime
          this.primed = false;
          for (let j = i; j < output.length; j++) {
            this.lastOutSample *= 0.92;
            output[j] = this.lastOutSample;
          }
          return;
        }

        const idx0 = Math.floor(this.readPos) % RING_CAPACITY_SAMPLES;
        const idx1 = (idx0 + 1) % RING_CAPACITY_SAMPLES;
        const frac = this.readPos - Math.floor(this.readPos);
        let sample = this.ringBuffer[idx0] * (1 - frac) + this.ringBuffer[idx1] * frac;

        if (this.fadeSamplesRemaining > 0) {
          const gain = (FADE_IN_OUTPUT_SAMPLES - this.fadeSamplesRemaining) / FADE_IN_OUTPUT_SAMPLES;
          sample *= gain;
          this.fadeSamplesRemaining--;
        }

        this.lastOutSample = sample;
        output[i] = sample;

        const prevFloor = Math.floor(this.readPos);
        this.readPos = (this.readPos + step) % RING_CAPACITY_SAMPLES;
        const nextFloor = Math.floor(this.readPos);
        let consumed = nextFloor - prevFloor;
        if (consumed < 0) {
          consumed += RING_CAPACITY_SAMPLES;
        }
        this.bufferedSamples = Math.max(0, this.bufferedSamples - consumed);
      }
    };

    // Connect a silent AudioNode to channel 0 input so WebKit/Android WebView reliably clocks onaudioprocess
    this.playbackSilenceGain = silence;
    this.playbackProcessorNode = processor;
    this.playbackLpNode = postLp;

    silence.connect(processor);
    processor.connect(postLp);
    postLp.connect(this.audioCtx.destination);
  }

  private setupCaptureGraph(stream: MediaStream): void {
    try {
      if (this.captureProcessorNode) {
        this.captureProcessorNode.onaudioprocess = null;
        this.captureProcessorNode.disconnect();
      }
      this.sourceNode?.disconnect();
      this.captureHpNode?.disconnect();
      this.captureLp1Node?.disconnect();
      this.captureLp2Node?.disconnect();
      this.muteGainNode?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(stream);

    // 95Hz highpass removes DC bias & handling rumble
    const hp = this.audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    hp.Q.value = 0.707;

    // Cascaded 24dB/oct Butterworth lowpass at 6.2kHz removes sibilant aliasing cleanly before 16kHz decimation
    const lp1 = this.audioCtx.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = 6200;
    lp1.Q.value = 0.5412;

    const lp2 = this.audioCtx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 6200;
    lp2.Q.value = 1.3065;

    this.captureHpNode = hp;
    this.captureLp1Node = lp1;
    this.captureLp2Node = lp2;

    this.captureProcessorNode = this.audioCtx.createScriptProcessor(CAPTURE_BUFFER_SIZE, 1, 1);
    this.muteGainNode = this.audioCtx.createGain();
    this.muteGainNode.gain.value = 0;

    this.captureProcessorNode.onaudioprocess = (ev) => {
      if (this.stopped || this.isMuted()) return;
      const inputChannel = ev.inputBuffer.getChannelData(0);
      const pcm16 = downsampleToInt16(inputChannel, this.audioCtx.sampleRate);
      const rawBytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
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

    this.sourceNode.connect(hp);
    hp.connect(lp1);
    lp1.connect(lp2);
    lp2.connect(this.captureProcessorNode);
    this.captureProcessorNode.connect(this.muteGainNode);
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

        // If jitter buffer drifted too far behind real-time, snap read pointer cleanly
        if (this.bufferedSamples > MAX_BUFFER_SAMPLES) {
          const skipSamples = this.bufferedSamples - TARGET_OVERFLOW_RESET_SAMPLES;
          this.readPos = (this.readPos + skipSamples) % RING_CAPACITY_SAMPLES;
          this.bufferedSamples = TARGET_OVERFLOW_RESET_SAMPLES;
          this.fadeSamplesRemaining = FADE_IN_OUTPUT_SAMPLES;
        }

        const freeSpace = RING_CAPACITY_SAMPLES - this.bufferedSamples - 1;
        const samplesToWrite = Math.min(pcm16.length, Math.max(0, freeSpace));
        for (let i = 0; i < samplesToWrite; i++) {
          this.ringBuffer[this.writeIndex] = pcm16[i] / 0x8000;
          this.writeIndex = (this.writeIndex + 1) % RING_CAPACITY_SAMPLES;
        }
        this.bufferedSamples += samplesToWrite;
      })
      .catch(() => {
        // Ignore malformed or out-of-key frames
      });
    return this.recvChain;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    try {
      if (this.captureProcessorNode) {
        this.captureProcessorNode.onaudioprocess = null;
        this.captureProcessorNode.disconnect();
      }
      this.sourceNode?.disconnect();
      this.captureHpNode?.disconnect();
      this.captureLp1Node?.disconnect();
      this.captureLp2Node?.disconnect();
      this.muteGainNode?.disconnect();

      if (this.playbackProcessorNode) {
        this.playbackProcessorNode.onaudioprocess = null;
        this.playbackProcessorNode.disconnect();
      }
      this.playbackSilenceGain?.disconnect();
      this.playbackLpNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.captureProcessorNode = null;
    this.sourceNode = null;
    this.captureHpNode = null;
    this.captureLp1Node = null;
    this.captureLp2Node = null;
    this.muteGainNode = null;
    this.playbackProcessorNode = null;
    this.playbackSilenceGain = null;
    this.playbackLpNode = null;
    this.ringBuffer.fill(0);
    this.bufferedSamples = 0;
  }
}
