import React from 'react';
import { Mic, MicOff, Phone, PhoneOff, ShieldCheck, Volume2 } from 'lucide-react';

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
  isSpeakerOn?: boolean;
  transportMode?: 'p2p' | 'relay';
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: () => void;
  onToggleSpeaker?: () => void;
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
  isSpeakerOn = false,
  transportMode = 'p2p',
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onToggleSpeaker,
}) => {
  if (status === 'idle') return null;

  const isLive = status === 'connected';

  return (
    <div
      role="region"
      aria-label="Ligação de voz criptografada"
      className="shrink-0 border-b border-emerald-500/25 bg-slate-950 text-slate-50 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 max-w-full overflow-hidden"
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div
          className={`relative h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 border ${
            isLive
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
              : 'bg-teal-500/15 border-teal-400/35 text-teal-200 animate-pulse'
          }`}
        >
          <Phone className="w-5 h-5" />
          <span
            className={`absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full border-2 border-slate-950 ${
              isLive ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <p className="text-[14px] leading-tight font-semibold tracking-tight text-white truncate">
              {peerName}
            </p>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-white/8 px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-emerald-300 shrink-0">
              <ShieldCheck className="w-3 h-3" />
              Selo Voz
            </span>
          </div>
          <p className="text-[12px] leading-tight text-slate-300 flex items-center gap-1.5 tabular-nums min-w-0 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-400 sm:hidden" />
            <span className="truncate">
              {status === 'incoming'
                ? 'Voz cifrada recebida'
                : status === 'outgoing'
                ? 'Chamando em canal cifrado...'
                : status === 'connecting'
                ? 'Sincronizando áudio...'
                : transportMode === 'relay'
                ? `Canal ativo (Relê) · ${formatCallDuration(durationSec)}`
                : `Canal ativo · ${formatCallDuration(durationSec)}`}
            </span>
          </p>
        </div>
      </div>

      {status === 'incoming' ? (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onAccept}
            aria-label="Atender ligação de voz"
            title="Atender"
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 px-3.5 py-2 text-[13px] leading-none font-semibold text-white hover:bg-emerald-500 transition-colors cursor-pointer"
          >
            <Phone className="w-4 h-4 shrink-0" />
            <span>Atender</span>
          </button>
          <button
            type="button"
            onClick={onReject}
            aria-label="Recusar ligação de voz"
            title="Recusar"
            className="min-h-[42px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-2xl border border-red-500/45 bg-red-500/15 px-3 py-2 text-[13px] leading-none font-semibold text-white hover:bg-red-500/25 transition-colors cursor-pointer"
          >
            <PhoneOff className="w-4 h-4 shrink-0 text-slate-100" />
            <span className="hidden sm:inline">Recusar</span>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 shrink-0">
          {onToggleSpeaker && (
            <button
              type="button"
              onClick={onToggleSpeaker}
              aria-label={isSpeakerOn ? 'Desativar viva-voz' : 'Ativar viva-voz'}
              title={isSpeakerOn ? 'Viva-voz ativo (toque para voltar ao fone)' : 'Ativar viva-voz'}
              className={`min-h-[42px] w-[44px] inline-flex items-center justify-center rounded-2xl border transition-colors cursor-pointer ${
                isSpeakerOn
                  ? 'border-teal-400/70 bg-teal-500 text-slate-950 hover:bg-teal-400'
                  : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Volume2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Ativar microfone' : 'Silenciar microfone'}
            title={isMuted ? 'Microfone silenciado (toque para falar)' : 'Silenciar microfone'}
            className={`min-h-[42px] w-[44px] inline-flex items-center justify-center rounded-2xl border transition-colors cursor-pointer ${
              isMuted
                ? 'border-amber-400/70 bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'border-white/15 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onHangup}
            aria-label="Encerrar ligação de voz"
            title="Encerrar chamada"
            className="min-h-[42px] w-[48px] inline-flex items-center justify-center rounded-2xl border border-red-500/50 bg-red-500/15 text-slate-100 hover:bg-red-500/30 transition-colors cursor-pointer"
          >
            <PhoneOff className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
};
