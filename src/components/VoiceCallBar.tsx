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
  isDirectVoice?: boolean;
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
  isDirectVoice = false,
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onCycleVoiceMask,
}) => {
  if (status === 'idle') return null;

  const maskOption = VOICE_MASK_OPTIONS.find((o) => o.id === voiceMask) ?? VOICE_MASK_OPTIONS[0];

  const activeColsClass = onCycleVoiceMask ? 'grid-cols-3' : 'grid-cols-2';

  return (
    <div
      role="region"
      aria-label="Ligação de voz criptografada"
      className="shrink-0 border-b border-teal-800/40 bg-teal-900 text-white px-3 sm:px-4 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 max-w-full overflow-hidden"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div className="h-9 w-9 rounded-full bg-white/15 flex items-center justify-center shrink-0">
          {status === 'incoming' ? (
            <PhoneIncoming className="w-4 h-4 text-teal-200" />
          ) : (
            <Phone className="w-4 h-4 text-teal-200" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] leading-tight font-semibold truncate">{peerName}</p>
          <p className="text-[12px] leading-tight text-teal-100 flex items-center gap-1.5 tabular-nums min-w-0 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-teal-300" />
            <span className="truncate">
              {status === 'incoming'
                ? 'Chamada de voz cifrada recebida'
                : status === 'outgoing'
                ? (isDirectVoice ? 'Conectando Voz Direta...' : 'Chamando...')
                : status === 'connecting'
                ? 'Conectando áudio...'
                : isDirectVoice
                ? `Voz Direta Ativa (Interfone) · ${formatCallDuration(durationSec)}`
                : transportMode === 'relay'
                ? `Em chamada (Relê) · ${formatCallDuration(durationSec)}`
                : `Em chamada · ${formatCallDuration(durationSec)}`}
            </span>
          </p>
        </div>
      </div>

      {status === 'incoming' ? (
        <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto min-w-0">
          <button
            type="button"
            onClick={onAccept}
            className="min-h-[42px] min-w-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-[13px] leading-none font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
          >
            <Phone className="w-4 h-4 shrink-0" />
            <span className="truncate">Atender</span>
          </button>
          <button
            type="button"
            onClick={onReject}
            className="min-h-[42px] min-w-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-[13px] leading-none font-semibold text-white hover:bg-red-500 transition-colors cursor-pointer"
          >
            <PhoneOff className="w-4 h-4 shrink-0" />
            <span className="truncate">Recusar</span>
          </button>
        </div>
      ) : (
        <div className={`grid ${activeColsClass} sm:flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0`}>
          {onCycleVoiceMask && (
            <button
              type="button"
              onClick={onCycleVoiceMask}
              title="Alternar camuflagem de voz local em tempo real"
              className={`min-h-[42px] min-w-0 inline-flex items-center justify-center gap-1 rounded-xl px-2 sm:px-3 py-2 text-[12px] sm:text-[13px] leading-none font-semibold transition-colors cursor-pointer ${
                voiceMask !== 'off'
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <AudioWaveform className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{maskOption.shortLabel}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            className={`min-h-[42px] min-w-0 inline-flex items-center justify-center gap-1 rounded-xl px-2 sm:px-3 py-2 text-[12px] sm:text-[13px] leading-none font-semibold transition-colors cursor-pointer ${
              isMuted
                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            {isMuted ? <MicOff className="w-3.5 h-3.5 shrink-0" /> : <Mic className="w-3.5 h-3.5 shrink-0" />}
            <span className="truncate">{isMuted ? 'Mudo' : 'Microfone'}</span>
          </button>
          <button
            type="button"
            onClick={onHangup}
            className="min-h-[42px] min-w-0 inline-flex items-center justify-center gap-1 rounded-xl bg-red-600 px-2 sm:px-3.5 py-2 text-[12px] sm:text-[13px] leading-none font-semibold text-white hover:bg-red-500 transition-colors cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Encerrar</span>
          </button>
        </div>
      )}
    </div>
  );
};
