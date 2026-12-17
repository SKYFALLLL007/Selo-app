const TARGET_SAMPLE_RATE = 16000;
const CAPTURE_BUFFER_SIZE = 4096; // ~85ms @ 48kHz -> low packet rate, resilient against JS jitter
const PLAYBACK_BUFFER_SIZE = 2048; // ~42ms @ 48kHz -> prevents underrun clicks/buzzes on mobile WebView
const RING_CAPACITY_SAMPLES = TARGET_SAMPLE_RATE * 3; // 3.0s FIFO for international jitter bursts
const BASE_MIN_START_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.085); // 85ms baseline
const MAX_ADAPTIVE_TARGET_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.34); // up to 340ms on intercontinental links
const HARD_OVERFLOW_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.95);
const FADE_IN_OUTPUT_SAMPLES = 192;
const NOISE_GATE_THRESHOLD = 0.0052;
const DTX_KEEPALIVE_MS = 450;
const MAX_WS_BUFFERED_BYTES = 20_000;

const FRAME_MAGIC_0 = 0x53; // 'S'
const FRAME_MAGIC_1 = 0x41; // 'A' (Selo ADPCM v1)
const FLAG_DTX_SILENCE = 0x01;

const encoder = new TextEncoder();

// Standard IMA-ADPCM step size & index tables (4:1 speech compression)
const IMA_INDEX_TABLE = new Int8Array([
  -1, -1, -1, -1, 2, 4, 6, 8,
  -1, -1, -1, -1, 2, 4, 6, 8,
]);

const IMA_STEP_TABLE = new Int16Array([
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17,
  19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
  50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
  130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
  337, 371, 408, 449, 494, 544, 598, 658, 724, 796,
  876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
  2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358,
  5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
  15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
]);

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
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

function softLimit(sample: number): number {
  if (sample > 0.86 || sample < -0.86) {
    return Math.tanh(sample);
  }
  return sample;
}

function computeRms(samples: Float32Array): number {
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / Math.max(1, samples.length));
}

function downsampleToInt16(
  input: Float32Array,
  inputSampleRate: number,
  gainMultiplier: number
): Int16Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = softLimit(input[i] * gainMultiplier);
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outputLength);
  const len = input.length;

  for (let i = 0; i < outputLength; i++) {
    const startIdx = Math.min(len - 1, Math.floor(i * ratio));
    const endIdx = Math.min(len, Math.max(startIdx + 1, Math.floor((i + 1) * ratio)));
    let acc = 0;
    for (let j = startIdx; j < endIdx; j++) {
      acc += input[j];
    }
    const avg = (acc / (endIdx - startIdx)) * gainMultiplier;
    const s = softLimit(avg);
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

interface AdpcmEncoderState {
  predictor: number;
  stepIndex: number;
}

function encodeImaAdpcmFrame(
  pcm16: Int16Array,
  state: AdpcmEncoderState,
  isSilence: boolean
): Uint8Array {
  const sampleCount = pcm16.length;
  if (isSilence) {
    const out = new Uint8Array(8);
    out[0] = FRAME_MAGIC_0;
    out[1] = FRAME_MAGIC_1;
    out[2] = sampleCount & 0xff;
    out[3] = (sampleCount >> 8) & 0xff;
    out[4] = 0;
    out[5] = 0;
    out[6] = 0;
    out[7] = FLAG_DTX_SILENCE;
    state.predictor = 0;
    state.stepIndex = 0;
    return out;
  }

  const nibbleBytes = Math.ceil(sampleCount / 2);
  const out = new Uint8Array(8 + nibbleBytes);
  out[0] = FRAME_MAGIC_0;
  out[1] = FRAME_MAGIC_1;
  out[2] = sampleCount & 0xff;
  out[3] = (sampleCount >> 8) & 0xff;

  let predictor = state.predictor;
  let stepIndex = clamp(state.stepIndex, 0, 88);
  out[4] = predictor & 0xff;
  out[5] = (predictor >> 8) & 0xff;
  out[6] = stepIndex;
  out[7] = 0;

  let outByteIdx = 8;
  let packedByte = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = pcm16[i];
    let step = IMA_STEP_TABLE[stepIndex];
    let diff = sample - predictor;
    let code = 0;
    if (diff < 0) {
      code = 8;
      diff = -diff;
    }

    let vpdiff = step >> 3;
    if (diff >= step) {
      code |= 4;
      diff -= step;
      vpdiff += step;
    }
    step >>= 1;
    if (diff >= step) {
      code |= 2;
      diff -= step;
      vpdiff += step;
    }
    step >>= 1;
    if (diff >= step) {
      code |= 1;
      vpdiff += step;
    }

    if ((code & 8) !== 0) {
      predictor = clamp(predictor - vpdiff, -32768, 32767);
    } else {
      predictor = clamp(predictor + vpdiff, -32768, 32767);
    }

    stepIndex = clamp(stepIndex + IMA_INDEX_TABLE[code], 0, 88);

    if ((i & 1) === 0) {
      packedByte = code & 0x0f;
    } else {
      out[outByteIdx++] = packedByte | ((code & 0x0f) << 4);
    }
  }
  if ((sampleCount & 1) === 1) {
    out[outByteIdx] = packedByte;
  }

  state.predictor = predictor;
  state.stepIndex = stepIndex;
  return out;
}

function decodeVoiceFrameToPcm16(bytes: Uint8Array): { pcm16: Int16Array; isSilence: boolean } | null {
  if (bytes.length >= 8 && bytes[0] === FRAME_MAGIC_0 && bytes[1] === FRAME_MAGIC_1) {
    const sampleCount = bytes[2] | (bytes[3] << 8);
    if (sampleCount <= 0 || sampleCount > 8192) return null;
    const flags = bytes[7];
    if ((flags & FLAG_DTX_SILENCE) !== 0) {
      return { pcm16: new Int16Array(Math.min(sampleCount, 512)), isSilence: true };
    }

    const rawPred = bytes[4] | (bytes[5] << 8);
    let predictor = rawPred >= 0x8000 ? rawPred - 0x10000 : rawPred;
    let stepIndex = clamp(bytes[6], 0, 88);
    const out = new Int16Array(sampleCount);
    const maxDataNibbles = (bytes.length - 8) * 2;
    const count = Math.min(sampleCount, maxDataNibbles);

    for (let i = 0; i < count; i++) {
      const byteVal = bytes[8 + (i >> 1)];
      const code = (i & 1) === 0 ? byteVal & 0x0f : (byteVal >> 4) & 0x0f;
      const step = IMA_STEP_TABLE[stepIndex];
      let vpdiff = step >> 3;
      if ((code & 4) !== 0) vpdiff += step;
      if ((code & 2) !== 0) vpdiff += step >> 1;
      if ((code & 1) !== 0) vpdiff += step >> 2;

      if ((code & 8) !== 0) {
        predictor = clamp(predictor - vpdiff, -32768, 32767);
      } else {
        predictor = clamp(predictor + vpdiff, -32768, 32767);
      }
      stepIndex = clamp(stepIndex + IMA_INDEX_TABLE[code], 0, 88);
      out[i] = predictor;
    }

    return { pcm16: out, isSilence: false };
  }

  // Legacy raw PCM16 fallback for backward compatibility
  const usableBytes = bytes.byteLength - (bytes.byteLength % 2);
  if (usableBytes <= 0) return null;
  const copy = new Uint8Array(usableBytes);
  copy.set(bytes.subarray(0, usableBytes));
  return {
    pcm16: new Int16Array(copy.buffer),
    isSilence: false,
  };
}

export interface EncryptedVoiceRelayOptions {
  callId: string;
  stream: MediaStream;
  aesKey: CryptoKey;
  audioCtx: AudioContext;
  isMuted: () => boolean;
  getBufferedAmount?: () => number;
  onSendEncryptedFrame: (audioDataB64: string) => void;
}

export class EncryptedVoiceRelay {
  private readonly callIdBytes: Uint8Array;
  private readonly aesKey: CryptoKey;
  private readonly audioCtx: AudioContext;
  private readonly isMuted: () => boolean;
  private readonly getBufferedAmount?: () => number;
  private readonly onSendEncryptedFrame: (audioDataB64: string) => void;

  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private captureHpNode: BiquadFilterNode | null = null;
  private captureLp1Node: BiquadFilterNode | null = null;
  private captureLp2Node: BiquadFilterNode | null = null;
  private captureProcessorNode: ScriptProcessorNode | null = null;
  private muteGainNode: GainNode | null = null;

  private playbackSilenceGain: GainNode | null = null;
  private playbackProcessorNode: ScriptProcessorNode | null = null;
  private playbackHpNode: BiquadFilterNode | null = null;
  private playbackLpNode: BiquadFilterNode | null = null;
  private playbackLimiterNode: DynamicsCompressorNode | null = null;
  private readonly ringBuffer = new Float32Array(RING_CAPACITY_SAMPLES);
  private writeIndex = 0;
  private readPos = 0;
  private bufferedSamples = 0;
  private primed = false;
  private fadeSamplesRemaining = 0;
  private lastOutSample = 0;

  // Adaptive jitter tracking for intercontinental / weak-link stability
  private lastPacketArrivalMs = 0;
  private jitterMsEwma = 18;
  private dynamicStartSamples = BASE_MIN_START_SAMPLES;

  // Capture noise gate, DTX & anti-howling echo suppressor state
  private remotePlaybackRms = 0;
  private remotePlaybackActiveUntil = 0;
  private captureGateGain = 1;
  private gateHoldUntil = 0;
  private lastDtxKeepaliveMs = 0;
  private adpcmState: AdpcmEncoderState = { predictor: 0, stepIndex: 0 };

  private stopped = false;
  private sendChain: Promise<void> = Promise.resolve();
  private recvChain: Promise<void> = Promise.resolve();

  constructor(options: EncryptedVoiceRelayOptions) {
    this.callIdBytes = encoder.encode(`selo-voice-frame|${options.callId}`);
    this.aesKey = options.aesKey;
    this.audioCtx = options.audioCtx;
    this.isMuted = options.isMuted;
    this.getBufferedAmount = options.getBufferedAmount;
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

    const postHp = this.audioCtx.createBiquadFilter();
    postHp.type = 'highpass';
    postHp.frequency.value = 115;
    postHp.Q.value = 0.707;

    const postLp = this.audioCtx.createBiquadFilter();
    postLp.type = 'lowpass';
    postLp.frequency.value = 4300;
    postLp.Q.value = 0.707;

    const limiter = this.audioCtx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;

    processor.onaudioprocess = (ev) => {
      const output = ev.outputBuffer.getChannelData(0);
      if (this.stopped) {
        output.fill(0);
        this.remotePlaybackRms = 0;
        return;
      }

      const baseStep = TARGET_SAMPLE_RATE / Math.max(8000, this.audioCtx.sampleRate);

      if (!this.primed) {
        if (this.bufferedSamples >= this.dynamicStartSamples) {
          this.primed = true;
          this.fadeSamplesRemaining = FADE_IN_OUTPUT_SAMPLES;
        } else {
          for (let i = 0; i < output.length; i++) {
            this.lastOutSample *= 0.88;
            output[i] = this.lastOutSample;
          }
          this.remotePlaybackRms *= 0.7;
          return;
        }
      }

      // Smooth drift compensation when buffer grows beyond jitter target (imperceptible 1.6% catch-up)
      const highWatermark = this.dynamicStartSamples + Math.round(TARGET_SAMPLE_RATE * 0.14);
      const lowWatermark = Math.max(256, Math.round(this.dynamicStartSamples * 0.45));
      let step = baseStep;
      if (this.bufferedSamples > highWatermark) {
        step = baseStep * 1.018;
      } else if (this.bufferedSamples < lowWatermark) {
        step = baseStep * 0.988;
      }

      let sumSq = 0;
      for (let i = 0; i < output.length; i++) {
        if (this.bufferedSamples < 2) {
          this.primed = false;
          for (let j = i; j < output.length; j++) {
            this.lastOutSample *= 0.88;
            output[j] = this.lastOutSample;
          }
          break;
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
        sumSq += sample * sample;

        const prevFloor = Math.floor(this.readPos);
        this.readPos = (this.readPos + step) % RING_CAPACITY_SAMPLES;
        const nextFloor = Math.floor(this.readPos);
        let consumed = nextFloor - prevFloor;
        if (consumed < 0) {
          consumed += RING_CAPACITY_SAMPLES;
        }
        this.bufferedSamples = Math.max(0, this.bufferedSamples - consumed);
      }

      const rms = Math.sqrt(sumSq / Math.max(1, output.length));
      this.remotePlaybackRms = rms > this.remotePlaybackRms ? rms : this.remotePlaybackRms * 0.65 + rms * 0.35;
      if (rms > 0.01) {
        this.remotePlaybackActiveUntil = performance.now() + 280;
      }
    };

    this.playbackSilenceGain = silence;
    this.playbackProcessorNode = processor;
    this.playbackHpNode = postHp;
    this.playbackLpNode = postLp;
    this.playbackLimiterNode = limiter;

    silence.connect(processor);
    processor.connect(postHp);
    postHp.connect(postLp);
    postLp.connect(limiter);
    limiter.connect(this.audioCtx.destination);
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

    // 145Hz highpass cuts handling rumble, wind, and electrical hum
    const hp = this.audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 145;
    hp.Q.value = 0.707;

    // 24dB/oct Butterworth lowpass at 4.1kHz stops high-pitched feedback whistles before decimation
    const lp1 = this.audioCtx.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = 4100;
    lp1.Q.value = 0.5412;

    const lp2 = this.audioCtx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 4100;
    lp2.Q.value = 1.3065;

    this.captureHpNode = hp;
    this.captureLp1Node = lp1;
    this.captureLp2Node = lp2;

    this.captureProcessorNode = this.audioCtx.createScriptProcessor(CAPTURE_BUFFER_SIZE, 1, 1);
    this.muteGainNode = this.audioCtx.createGain();
    this.muteGainNode.gain.value = 0;

    this.captureProcessorNode.onaudioprocess = (ev) => {
      if (this.stopped || this.isMuted()) return;
      if (this.getBufferedAmount && this.getBufferedAmount() > MAX_WS_BUFFERED_BYTES) {
        // Drop frame cleanly during transient mobile/long-distance TCP congestion
        return;
      }

      const inputChannel = ev.inputBuffer.getChannelData(0);
      const micRms = computeRms(inputChannel);
      const now = performance.now();

      if (micRms >= NOISE_GATE_THRESHOLD) {
        this.gateHoldUntil = now + 220;
      }

      let targetGain = now <= this.gateHoldUntil ? 1.0 : 0.0;
      if (targetGain > 0 && now <= this.remotePlaybackActiveUntil) {
        // Double-talk detector: aggressively duck speaker echo while letting local voice through
        if (micRms < this.remotePlaybackRms * 1.6) {
          targetGain = 0.06;
        } else {
          targetGain = 0.75;
        }
      }

      this.captureGateGain =
        targetGain > this.captureGateGain
          ? this.captureGateGain * 0.2 + targetGain * 0.8
          : this.captureGateGain * 0.6 + targetGain * 0.4;

      const isSilence = this.captureGateGain < 0.015 && now > this.gateHoldUntil;
      if (isSilence) {
        if (now - this.lastDtxKeepaliveMs < DTX_KEEPALIVE_MS) {
          return;
        }
        this.lastDtxKeepaliveMs = now;
      }

      const pcm16 = downsampleToInt16(
        inputChannel,
        this.audioCtx.sampleRate,
        this.captureGateGain
      );
      const encodedFrame = encodeImaAdpcmFrame(pcm16, this.adpcmState, isSilence);
      const frameCopy = new Uint8Array(encodedFrame);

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
    this.adpcmState = { predictor: 0, stepIndex: 0 };
    this.setupCaptureGraph(nextStream);
  }

  pushRemoteEncryptedFrame(audioDataB64: string): Promise<void> {
    if (this.stopped) return Promise.resolve();

    // Update adaptive jitter estimate from packet inter-arrival variance
    const now = performance.now();
    if (this.lastPacketArrivalMs > 0) {
      const delta = now - this.lastPacketArrivalMs;
      if (delta < 380) {
        const deviation = Math.abs(delta - 85);
        this.jitterMsEwma = this.jitterMsEwma * 0.85 + deviation * 0.15;
        const targetMs = clamp(85 + this.jitterMsEwma * 2.2, 85, 340);
        this.dynamicStartSamples = clamp(
          Math.round((TARGET_SAMPLE_RATE * targetMs) / 1000),
          BASE_MIN_START_SAMPLES,
          MAX_ADAPTIVE_TARGET_SAMPLES
        );
      }
    }
    this.lastPacketArrivalMs = now;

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

        const decoded = decodeVoiceFrameToPcm16(new Uint8Array(decryptedBuf));
        if (!decoded) return;
        if (decoded.isSilence) {
          // Only pad silence if ring buffer is almost empty so we don't add latency
          if (this.bufferedSamples > this.dynamicStartSamples) {
            return;
          }
        }

        const pcm16 = decoded.pcm16;
        if (this.bufferedSamples > HARD_OVERFLOW_SAMPLES) {
          const targetAfterReset = Math.min(
            this.dynamicStartSamples + Math.round(TARGET_SAMPLE_RATE * 0.08),
            HARD_OVERFLOW_SAMPLES - 1024
          );
          const skipSamples = this.bufferedSamples - targetAfterReset;
          this.readPos = (this.readPos + skipSamples) % RING_CAPACITY_SAMPLES;
          this.bufferedSamples = targetAfterReset;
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
      this.playbackHpNode?.disconnect();
      this.playbackLpNode?.disconnect();
      this.playbackLimiterNode?.disconnect();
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
    this.playbackHpNode = null;
    this.playbackLpNode = null;
    this.playbackLimiterNode = null;
    this.ringBuffer.fill(0);
    this.bufferedSamples = 0;
    this.remotePlaybackRms = 0;
  }
}
