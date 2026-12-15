import type { VoiceMaskPreset } from '../types';

export const VOICE_MASK_OPTIONS: ReadonlyArray<{
  id: VoiceMaskPreset;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'off',
    label: 'Voz Original',
    shortLabel: 'Voz Normal',
    description: 'Sem alteração acústica no microfone',
  },
  {
    id: 'neutro',
    label: 'Anti-Biometria (Sutil)',
    shortLabel: 'Anti-Biometria',
    description: 'Descaracteriza a assinatura vocal mantendo clareza natural',
  },
  {
    id: 'grave',
    label: 'Tom Grave',
    shortLabel: 'Voz Grave',
    description: 'Engrossa e aprofunda o timbre localmente',
  },
  {
    id: 'agudo',
    label: 'Tom Agudo',
    shortLabel: 'Voz Aguda',
    description: 'Eleva o timbre e altera formantes localmente',
  },
];

function presetParams(preset: VoiceMaskPreset): {
  semitones: number;
  lowGainDb: number;
  midGainDb: number;
  highGainDb: number;
} {
  switch (preset) {
    case 'neutro':
      return { semitones: -2.4, lowGainDb: 1.5, midGainDb: 2.5, highGainDb: -2.0 };
    case 'grave':
      return { semitones: -4.5, lowGainDb: 4.5, midGainDb: -1.5, highGainDb: -4.0 };
    case 'agudo':
      return { semitones: 4.2, lowGainDb: -4.5, midGainDb: 1.5, highGainDb: 3.5 };
    default:
      return { semitones: 0, lowGainDb: 0, midGainDb: 0, highGainDb: 0 };
  }
}

export interface VoiceMaskPipeline {
  maskedStream: MediaStream;
  setPreset: (nextPreset: VoiceMaskPreset) => void;
  getPreset: () => VoiceMaskPreset;
  cleanup: () => void;
}

export function createVoiceMaskPipeline(
  rawStream: MediaStream,
  initialPreset: VoiceMaskPreset,
  externalAudioCtx?: AudioContext
): VoiceMaskPipeline {
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  const ownsCtx = !externalAudioCtx;
  const ctx = externalAudioCtx || new AudioCtxCtor();
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const source = ctx.createMediaStreamSource(rawStream);
  const destination = ctx.createMediaStreamDestination();

  // Dual-delay-line granular OLA pitch shifter (constant latency ~21ms, zero cloud calls)
  const BUFFER_SIZE = 4096;
  const WINDOW_SIZE = 1024;
  const ring = new Float32Array(BUFFER_SIZE);
  let writeIdx = 0;
  let phase = 0;
  let currentPreset: VoiceMaskPreset = initialPreset;
  let pitchRatio = Math.pow(2, presetParams(initialPreset).semitones / 12);

  const processor = ctx.createScriptProcessor(2048, 1, 1);
  processor.onaudioprocess = (ev) => {
    const input = ev.inputBuffer.getChannelData(0);
    const output = ev.outputBuffer.getChannelData(0);
    if (currentPreset === 'off') {
      output.set(input);
      return;
    }

    const phaseStep = (1 - pitchRatio) / WINDOW_SIZE;

    for (let i = 0; i < input.length; i++) {
      ring[writeIdx] = input[i];

      const delay1 = phase * WINDOW_SIZE;
      const phase2 = (phase + 0.5) % 1;
      const delay2 = phase2 * WINDOW_SIZE;

      const idx1Float = (writeIdx - delay1 + BUFFER_SIZE) % BUFFER_SIZE;
      const idx1A = Math.floor(idx1Float);
      const idx1B = (idx1A + 1) % BUFFER_SIZE;
      const frac1 = idx1Float - idx1A;
      const s1 = ring[idx1A] * (1 - frac1) + ring[idx1B] * frac1;

      const idx2Float = (writeIdx - delay2 + BUFFER_SIZE) % BUFFER_SIZE;
      const idx2A = Math.floor(idx2Float);
      const idx2B = (idx2A + 1) % BUFFER_SIZE;
      const frac2 = idx2Float - idx2A;
      const s2 = ring[idx2A] * (1 - frac2) + ring[idx2B] * frac2;

      const w1 = 1 - Math.abs(2 * phase - 1);
      const w2 = 1 - w1;
      output[i] = s1 * w1 + s2 * w2;

      writeIdx = (writeIdx + 1) % BUFFER_SIZE;
      phase = (((phase + phaseStep) % 1) + 1) % 1;
    }
  };

  const preHighPass = ctx.createBiquadFilter();
  preHighPass.type = 'highpass';
  preHighPass.frequency.value = 95;
  preHighPass.Q.value = 0.7;

  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.value = 240;

  const midPeak = ctx.createBiquadFilter();
  midPeak.type = 'peaking';
  midPeak.frequency.value = 1350;
  midPeak.Q.value = 1.1;

  const highShelf = ctx.createBiquadFilter();
  highShelf.type = 'highshelf';
  highShelf.frequency.value = 2600;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 18;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.12;

  let graphMode: 'bypass' | 'dsp' | null = null;

  const applyPreset = (preset: VoiceMaskPreset) => {
    currentPreset = preset;
    const p = presetParams(preset);
    pitchRatio = Math.pow(2, p.semitones / 12);
    lowShelf.gain.value = p.lowGainDb;
    midPeak.gain.value = p.midGainDb;
    highShelf.gain.value = p.highGainDb;

    const targetMode = preset === 'off' ? 'bypass' : 'dsp';
    if (graphMode === targetMode) return;

    try {
      source.disconnect();
      preHighPass.disconnect();
      processor.disconnect();
      lowShelf.disconnect();
      midPeak.disconnect();
      highShelf.disconnect();
      compressor.disconnect();
    } catch {
      // Ignore initial disconnect
    }

    if (targetMode === 'bypass') {
      source.connect(destination);
    } else {
      ring.fill(0);
      phase = 0;
      source.connect(preHighPass);
      preHighPass.connect(processor);
      processor.connect(lowShelf);
      lowShelf.connect(midPeak);
      midPeak.connect(highShelf);
      highShelf.connect(compressor);
      compressor.connect(destination);
    }
    graphMode = targetMode;
  };

  applyPreset(initialPreset);

  return {
    maskedStream: destination.stream,
    setPreset: (nextPreset: VoiceMaskPreset) => {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      applyPreset(nextPreset);
    },
    getPreset: () => currentPreset,
    cleanup: () => {
      try {
        processor.onaudioprocess = null;
        source.disconnect();
        preHighPass.disconnect();
        processor.disconnect();
        lowShelf.disconnect();
        midPeak.disconnect();
        highShelf.disconnect();
        compressor.disconnect();
        destination.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      if (ownsCtx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    },
  };
}
