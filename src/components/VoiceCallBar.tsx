import React from 'react';
import { AudioWaveform, Mic, MicOff, Phone, PhoneIncoming, PhoneOff, ShieldCheck } from 'lucide-react';
import type { VoiceMaskPreset } from '../types';
import { VOICE_MASK_OPTIONS } from '../lib/voiceMasking';

export type VoiceCallStatus =
  | 'idle'
  | 'outgoing'
  | 'incoming'
  | 'connecting'
  | 'connected';

interface VoiceCallBarProps {
  peerName: string;
  status: VoiceCallStatus;
  durationSec: number;
  isMuted: boolean;
  transportMode?: 'p2p' | 'relay';
  voiceMask?: VoiceMaskPreset;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: () => void;
  onCycleVoiceMask?: () => void;
}

function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const VoiceCallBar: React.FC<VoiceCallBarProps> = ({
  peerName,
  status,
  durationSec,
  isMuted,
  transportMode = 'p2p',
  voiceMask = 'off',
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onCycleVoiceMask,
}) => {
  if (status === 'idle') return null;

  const maskOption = VOICE_MASK_OPTIONS.find((o) => o.id === voiceMask) ?? VOICE_MASK_OPTIONS[0];

  return (
    <div
      role="region"
      aria-label="Ligação de voz criptografada"
      className="shrink-0 border-b border-teal-800/40 bg-teal-900 text-white px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="h-9 w-9 rounded-full bg-white/15 flex items-center justify-center shrink-0">
          {status === 'incoming' ? (
            <PhoneIncoming className="w-4 h-4 text-teal-200" />
          ) : (
            <Phone className="w-4 h-4 text-teal-200" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{peerName}</p>
          <p className="text-xs text-teal-100 flex items-center gap-1.5 tabular-nums">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-teal-300" />
            <span>
              {status === 'incoming'
                ? 'Chamada de voz cifrada recebida'
                : status === 'outgoing'
                ? 'Chamando...'
                : status === 'connecting'
                ? 'Conectando áudio ponto a ponto...'
                : transportMode === 'relay'
                ? `Em chamada (Relê Cifrado) · ${formatCallDuration(durationSec)}`
                : `Em chamada · ${formatCallDuration(durationSec)}`}
            </span>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        {status === 'incoming' ? (
          <>
            <button
              type="button"
              onClick={onAccept}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Phone className="w-4 h-4" />
              <span>Atender</span>
            </button>
            <button
              type="button"
              onClick={onReject}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-red-500 transition-colors cursor-pointer whitespace-nowrap"
            >
              <PhoneOff className="w-4 h-4" />
              <span>Recusar</span>
            </button>
          </>
        ) : (
          <>
            {onCycleVoiceMask && (
              <button
                type="button"
                onClick={onCycleVoiceMask}
                title="Alternar camuflagem de voz local em tempo real"
                className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  voiceMask !== 'off'
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <AudioWaveform className="w-4 h-4" />
                <span>{maskOption.shortLabel}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMute}
              className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isMuted
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{isMuted ? 'Mudo' : 'Microfone'}</span>
            </button>
            <button
              type="button"
              onClick={onHangup}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-red-500 transition-colors cursor-pointer whitespace-nowrap"
            >
              <PhoneOff className="w-4 h-4" />
              <span>Encerrar</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
