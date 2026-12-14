// Selo Acoustic Data Modem v2
// Dual-Band Alternating 4-FSK + Closed-Loop Band-Transition Timing Tracker + CRC-32 + Soft-Decision Chase Error Correction
// Designed for real speaker-to-mic and walkie-talkie transmission with clock drift and room noise.

const SAMPLE_RATE = 44100;
const SYMBOL_MS = 50;
const START_MARKER_MS = 80;
const GUARD_MS = 25;

const PREAMBLE_FREQS = [900, 1500, 900, 1500, 900, 1500];
const START_MARKER_FREQ = 2750;
const BAND_EVEN = [900, 1100, 1300, 1500];   // Low voice band (2 bits: 00, 01, 10, 11)
const BAND_ODD = [1750, 1950, 2150, 2350];   // High voice band (2 bits: 00, 01, 10, 11)

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function appendTone(
  out: Float32Array,
  offset: number,
  freq: number,
  sampleCount: number,
  sampleRate: number,
  amplitude = 0.65
): number {
  const fadeSamples = Math.min(Math.floor(sampleCount * 0.12), Math.floor(sampleRate * 0.004));
  const omega = (2 * Math.PI * freq) / sampleRate;
  for (let i = 0; i < sampleCount; i++) {
    let env = 1;
    if (i < fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    } else if (i > sampleCount - fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * (sampleCount - i)) / fadeSamples));
    }
    out[offset + i] = Math.sin(omega * i) * amplitude * env;
  }
  return offset + sampleCount;
}

export function encodePacketToAudioPcm(payload: Uint8Array, sampleRate = SAMPLE_RATE): {
  pcm: Float32Array;
  durationSec: number;
} {
  if (payload.length > 240) {
    throw new Error('Mensagem longa demais para transmissão acústica (máximo ~180 caracteres).');
  }

  // Frame: [1B length] + [payload] + [4B CRC32]
  const frame = new Uint8Array(1 + payload.length + 4);
  frame[0] = payload.length;
  frame.set(payload, 1);
  const checksum = crc32(frame.subarray(0, 1 + payload.length));
  frame[1 + payload.length] = (checksum >>> 24) & 0xff;
  frame[2 + payload.length] = (checksum >>> 16) & 0xff;
  frame[3 + payload.length] = (checksum >>> 8) & 0xff;
  frame[4 + payload.length] = checksum & 0xff;

  const symSamples = Math.round((SYMBOL_MS / 1000) * sampleRate);
  const startSamples = Math.round((START_MARKER_MS / 1000) * sampleRate);
  const guardSamples = Math.round((GUARD_MS / 1000) * sampleRate);
  const leadSilence = Math.round(0.15 * sampleRate);
  const tailSilence = Math.round(0.18 * sampleRate);

  const totalDataSymbols = frame.length * 4;
  const totalSamples =
    leadSilence +
    PREAMBLE_FREQS.length * symSamples +
    startSamples +
    guardSamples +
    totalDataSymbols * symSamples +
    tailSilence;

  const pcm = new Float32Array(totalSamples);
  let cursor = leadSilence;

  for (const f of PREAMBLE_FREQS) {
    cursor = appendTone(pcm, cursor, f, symSamples, sampleRate);
  }
  cursor = appendTone(pcm, cursor, START_MARKER_FREQ, startSamples, sampleRate);
  cursor += guardSamples;

  let symIndex = 0;
  for (let byteIdx = 0; byteIdx < frame.length; byteIdx++) {
    const byte = frame[byteIdx];
    for (let shift = 6; shift >= 0; shift -= 2) {
      const dibit = (byte >> shift) & 0x03;
      const band = symIndex % 2 === 0 ? BAND_EVEN : BAND_ODD;
      cursor = appendTone(pcm, cursor, band[dibit], symSamples, sampleRate);
      symIndex++;
    }
  }

  return {
    pcm,
    durationSec: totalSamples / sampleRate,
  };
}

export function pcmToWavBlob(pcm: Float32Array, sampleRate = SAMPLE_RATE): Blob {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function goertzelPower(samples: Float32Array, start: number, len: number, freq: number, sampleRate: number): number {
  const omega = (2 * Math.PI * freq) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let q0 = 0;
  let q1 = 0;
  let q2 = 0;
  const end = Math.min(samples.length, start + len);
  for (let i = start; i < end; i++) {
    q0 = coeff * q1 - q2 + samples[i];
    q2 = q1;
    q1 = q0;
  }
  return q1 * q1 + q2 * q2 - q1 * q2 * coeff;
}

export function hasStartMarker(samples: Float32Array, sampleRate: number): boolean {
  const scanWin = Math.round(0.030 * sampleRate);
  const scanStep = Math.round(0.015 * sampleRate);
  for (let i = 0; i + scanWin <= samples.length; i += scanStep) {
    const pStart = goertzelPower(samples, i, scanWin, START_MARKER_FREQ, sampleRate);
    const p900 = goertzelPower(samples, i, scanWin, 900, sampleRate);
    const p1500 = goertzelPower(samples, i, scanWin, 1500, sampleRate);
    const p1950 = goertzelPower(samples, i, scanWin, 1950, sampleRate);
    const p2350 = goertzelPower(samples, i, scanWin, 2350, sampleRate);
    const noiseFloor = Math.max(p900, p1500, p1950, p2350, 1e-8);
    if (pStart > noiseFloor * 2.0 && pStart > 1e-4) {
      return true;
    }
  }
  return false;
}

interface SymbolDecision {
  best: number;
  second: number;
  confidence: number;
  bandScore: number;
}

function measureBandPower(
  samples: Float32Array,
  winStart: number,
  winLen: number,
  band: number[],
  sampleRate: number
): SymbolDecision {
  const powers = [
    goertzelPower(samples, winStart, winLen, band[0], sampleRate),
    goertzelPower(samples, winStart, winLen, band[1], sampleRate),
    goertzelPower(samples, winStart, winLen, band[2], sampleRate),
    goertzelPower(samples, winStart, winLen, band[3], sampleRate),
  ];

  let best = 0;
  let second = 1;
  if (powers[1] > powers[0]) {
    best = 1;
    second = 0;
  }
  for (let d = 2; d < 4; d++) {
    if (powers[d] > powers[best]) {
      second = best;
      best = d;
    } else if (powers[d] > powers[second]) {
      second = d;
    }
  }

  const confidence = powers[best] / Math.max(powers[second], 1e-9);
  return {
    best,
    second,
    confidence,
    bandScore: powers[best],
  };
}

function packSymbolsToFrame(dibits: number[]): Uint8Array {
  const byteCount = Math.floor(dibits.length / 4);
  const frame = new Uint8Array(byteCount);
  for (let b = 0; b < byteCount; b++) {
    frame[b] =
      (dibits[b * 4] << 6) |
      (dibits[b * 4 + 1] << 4) |
      (dibits[b * 4 + 2] << 2) |
      dibits[b * 4 + 3];
  }
  return frame;
}

function checkFrameCrc32(frame: Uint8Array, lenByte: number): Uint8Array | null {
  if (frame.length !== 1 + lenByte + 4) return null;
  const expected =
    ((frame[1 + lenByte] << 24) |
      (frame[2 + lenByte] << 16) |
      (frame[3 + lenByte] << 8) |
      frame[4 + lenByte]) >>>
    0;
  const computed = crc32(frame.subarray(0, 1 + lenByte));
  return expected === computed ? frame.subarray(1, 1 + lenByte) : null;
}

export function decodePcmToPacket(samples: Float32Array, sampleRate: number): Uint8Array | null {
  const symSamples = Math.round((SYMBOL_MS / 1000) * sampleRate);
  const scanWin = Math.round(0.030 * sampleRate);
  const scanStep = Math.round(0.005 * sampleRate);
  const guardSamples = Math.round((GUARD_MS / 1000) * sampleRate);

  if (samples.length < symSamples * 20) return null;

  // Locate start marker 2750 Hz peaks
  const markerCandidates: number[] = [];
  let inPeak = false;
  let peakStart = 0;

  for (let i = 0; i + scanWin < samples.length; i += scanStep) {
    const pStart = goertzelPower(samples, i, scanWin, START_MARKER_FREQ, sampleRate);
    const p900 = goertzelPower(samples, i, scanWin, 900, sampleRate);
    const p1500 = goertzelPower(samples, i, scanWin, 1500, sampleRate);
    const p1950 = goertzelPower(samples, i, scanWin, 1950, sampleRate);
    const p2350 = goertzelPower(samples, i, scanWin, 2350, sampleRate);
    const noiseFloor = Math.max(p900, p1500, p1950, p2350, 1e-8);

    if (pStart > noiseFloor * 1.9 && pStart > 1e-4) {
      if (!inPeak) {
        inPeak = true;
        peakStart = i;
      }
    } else if (inPeak) {
      inPeak = false;
      const endOfMarker = i;
      if (endOfMarker - peakStart >= Math.round(0.025 * sampleRate)) {
        markerCandidates.push(endOfMarker);
      }
    }
  }

  const margin = Math.round(symSamples * 0.18);
  const winLen = symSamples - margin * 2;
  const trackShift = Math.round(symSamples * 0.08);
  const fineOffsetsMs = [0, -6, 6, -12, 12, -18, 18, -24, 24, -30, 30];

  for (const edgeIdx of markerCandidates) {
    for (const offsetMs of fineOffsetsMs) {
      let cursor = edgeIdx + guardSamples + Math.round((offsetMs / 1000) * sampleRate);
      if (cursor < 0 || cursor + symSamples * 20 > samples.length) continue;

      // Read first 4 symbols (payload length byte) with closed-loop band alignment
      const firstDecisions: SymbolDecision[] = [];
      let lenCursor = cursor;
      let valid = true;

      for (let d = 0; d < 4; d++) {
        const band = d % 2 === 0 ? BAND_EVEN : BAND_ODD;
        const winStart = Math.round(lenCursor) + margin;
        if (winStart < 0 || winStart + winLen > samples.length) {
          valid = false;
          break;
        }
        const centerDec = measureBandPower(samples, winStart, winLen, band, sampleRate);
        // Check small tracking offsets to lock onto symbol center
        let chosenShift = 0;
        let bestDec = centerDec;
        for (const delta of [-trackShift, trackShift]) {
          const ws = winStart + delta;
          if (ws >= 0 && ws + winLen <= samples.length) {
            const alt = measureBandPower(samples, ws, winLen, band, sampleRate);
            if (alt.bandScore > bestDec.bandScore * 1.06) {
              bestDec = alt;
              chosenShift = delta;
            }
          }
        }
        firstDecisions.push(bestDec);
        lenCursor += symSamples + chosenShift * 0.35;
      }

      if (!valid) continue;
      const lenByte =
        (firstDecisions[0].best << 6) |
        (firstDecisions[1].best << 4) |
        (firstDecisions[2].best << 2) |
        firstDecisions[3].best;

      if (lenByte < 41 || lenByte > 240) continue;

      const totalSymbols = (1 + lenByte + 4) * 4;
      if (lenCursor + (totalSymbols - 4) * (symSamples * 0.94) > samples.length) continue;

      const decisions: SymbolDecision[] = [...firstDecisions];
      let symCursor = lenCursor;

      for (let symIdx = 4; symIdx < totalSymbols; symIdx++) {
        const band = symIdx % 2 === 0 ? BAND_EVEN : BAND_ODD;
        const winStart = Math.round(symCursor) + margin;
        if (winStart < 0 || winStart + winLen > samples.length) {
          valid = false;
          break;
        }
        let bestDec = measureBandPower(samples, winStart, winLen, band, sampleRate);
        let chosenShift = 0;
        for (const delta of [-trackShift, trackShift]) {
          const ws = winStart + delta;
          if (ws >= 0 && ws + winLen <= samples.length) {
            const alt = measureBandPower(samples, ws, winLen, band, sampleRate);
            if (alt.bandScore > bestDec.bandScore * 1.06) {
              bestDec = alt;
              chosenShift = delta;
            }
          }
        }
        decisions.push(bestDec);
        symCursor += symSamples + chosenShift * 0.35;
      }

      if (!valid || decisions.length !== totalSymbols) continue;

      const dibits = decisions.map((d) => d.best);
      const direct = checkFrameCrc32(packSymbolsToFrame(dibits), lenByte);
      if (direct) return direct;

      // Soft-decision Chase error correction: try flipping 1 or 2 weakest-confidence symbols
      const ranked = decisions
        .map((dec, idx) => ({ idx, confidence: dec.confidence, second: dec.second }))
        .filter((item) => item.idx >= 4) // Keep length byte fixed
        .sort((a, b) => a.confidence - b.confidence)
        .slice(0, 10);

      for (let i = 0; i < ranked.length; i++) {
        const candidate = [...dibits];
        candidate[ranked[i].idx] = ranked[i].second;
        const repaired1 = checkFrameCrc32(packSymbolsToFrame(candidate), lenByte);
        if (repaired1) return repaired1;
      }

      for (let i = 0; i < Math.min(8, ranked.length); i++) {
        for (let j = i + 1; j < Math.min(8, ranked.length); j++) {
          const candidate = [...dibits];
          candidate[ranked[i].idx] = ranked[i].second;
          candidate[ranked[j].idx] = ranked[j].second;
          const repaired2 = checkFrameCrc32(packSymbolsToFrame(candidate), lenByte);
          if (repaired2) return repaired2;
        }
      }
    }
  }

  return null;
}

export async function playPacketAsAudio(
  payload: Uint8Array,
  onProgress?: (progress: number) => void
): Promise<{ stop: () => void; finished: Promise<void>; durationSec: number }> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  const { pcm, durationSec } = encodePacketToAudioPcm(payload, ctx.sampleRate);
  const buffer = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
  buffer.copyToChannel(new Float32Array(pcm), 0);

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);

  let stopped = false;
  let timer = 0;
  const startTime = ctx.currentTime;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
    try {
      source.stop();
    } catch {
      // Ignore already stopped
    }
    ctx.close().catch(() => {});
  };

  const finished = new Promise<void>((resolve) => {
    timer = window.setInterval(() => {
      if (stopped) return;
      const elapsed = ctx.currentTime - startTime;
      onProgress?.(Math.min(1, elapsed / durationSec));
    }, 80);

    source.onended = () => {
      window.clearInterval(timer);
      onProgress?.(1);
      if (!stopped) {
        stopped = true;
        ctx.close().catch(() => {});
      }
      resolve();
    };
  });

  source.start();
  return { stop, finished, durationSec };
}

export async function decodeAudioFileToPacket(file: File): Promise<Uint8Array> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const packet = decodePcmToPacket(channelData, audioBuffer.sampleRate);
    if (!packet) {
      throw new Error('Não foi possível detectar um sinal válido do Selo neste áudio.');
    }
    return packet;
  } finally {
    await ctx.close().catch(() => {});
  }
}

export interface LiveMicListener {
  stop: () => void;
  tryDecodeNow: () => boolean;
}

export async function startAcousticMicListener(callbacks: {
  onLevel: (level: number) => void;
  onStatusChange?: (status: 'listening' | 'signal-detected', elapsedSec: number) => void;
  onPacketDetected: (packet: Uint8Array) => void;
  onError: (msg: string) => void;
}): Promise<LiveMicListener> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este navegador não permite acesso ao microfone.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }

  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const muteGain = ctx.createGain();
  muteGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  const maxSamples = ctx.sampleRate * 36;
  let markerDetectedAtSample: number | null = null;
  let lastDecodeAttempt = 0;
  let active = true;

  const mergeBuffer = (startSample = 0): Float32Array => {
    const sliceLen = Math.max(0, totalSamples - startSample);
    const merged = new Float32Array(sliceLen);
    let skip = startSample;
    let pos = 0;
    for (const c of chunks) {
      if (skip >= c.length) {
        skip -= c.length;
        continue;
      }
      const sub = skip > 0 ? c.subarray(skip) : c;
      skip = 0;
      merged.set(sub, pos);
      pos += sub.length;
    }
    return merged;
  };

  const cleanup = () => {
    active = false;
    try {
      processor.disconnect();
      source.disconnect();
      muteGain.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
  };

  processor.onaudioprocess = (event) => {
    if (!active) return;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input);
    chunks.push(copy);
    totalSamples += copy.length;

    while (totalSamples > maxSamples && chunks.length > 1) {
      const removed = chunks.shift()!;
      totalSamples -= removed.length;
      if (markerDetectedAtSample !== null) {
        markerDetectedAtSample = Math.max(0, markerDetectedAtSample - removed.length);
      }
    }

    let rms = 0;
    for (let i = 0; i < copy.length; i++) {
      rms += copy[i] * copy[i];
    }
    callbacks.onLevel(Math.min(1, Math.sqrt(rms / copy.length) * 6));

    if (markerDetectedAtSample === null && hasStartMarker(copy, ctx.sampleRate)) {
      markerDetectedAtSample = Math.max(0, totalSamples - copy.length - Math.round(ctx.sampleRate * 0.25));
      callbacks.onStatusChange?.('signal-detected', 0);
    }

    if (markerDetectedAtSample !== null) {
      const elapsedSec = (totalSamples - markerDetectedAtSample) / ctx.sampleRate;
      callbacks.onStatusChange?.('signal-detected', elapsedSec);

      if (elapsedSec > 30) {
        markerDetectedAtSample = null;
        callbacks.onStatusChange?.('listening', 0);
        return;
      }

      const now = Date.now();
      if (elapsedSec >= 3.0 && now - lastDecodeAttempt > 900) {
        lastDecodeAttempt = now;
        const merged = mergeBuffer(markerDetectedAtSample);
        const detected = decodePcmToPacket(merged, ctx.sampleRate);
        if (detected) {
          active = false;
          cleanup();
          callbacks.onPacketDetected(detected);
        }
      }
    }
  };

  source.connect(processor);
  processor.connect(muteGain);
  muteGain.connect(ctx.destination);

  return {
    stop: cleanup,
    tryDecodeNow: () => {
      if (!active) return false;
      const merged = mergeBuffer(0);
      const detected = decodePcmToPacket(merged, ctx.sampleRate);
      if (detected) {
        active = false;
        cleanup();
        callbacks.onPacketDetected(detected);
        return true;
      }
      return false;
    },
  };
}
