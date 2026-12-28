import React, { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  ShieldCheck,
  SwitchCamera,
  Video,
  VideoOff,
  X,
} from 'lucide-react';

export type SilentVideoCallStatus =
  | 'idle'
  | 'outgoing'
  | 'incoming'
  | 'connecting'
  | 'connected';

interface SilentVideoCallPanelProps {
  peerName: string;
  status: SilentVideoCallStatus;
  durationSec: number;
  transportMode?: 'p2p' | 'relay';
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isCameraOn: boolean;
  isRemoteCameraOn: boolean;
  facingMode: 'user' | 'environment';
  hasRemoteFrame: boolean;
  onRemoteCanvasRef: (canvas: HTMLCanvasElement | null) => void;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
  compactIncoming?: boolean;
  isRemoteRecordingAudio?: boolean;
}

function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SilentVideoCallPanel: React.FC<SilentVideoCallPanelProps> = ({
  peerName,
  status,
  durationSec,
  transportMode = 'p2p',
  localStream,
  remoteStream,
  isCameraOn,
  isRemoteCameraOn,
  facingMode,
  hasRemoteFrame,
  onRemoteCanvasRef,
  onAccept,
  onReject,
  onHangup,
  onToggleCamera,
  onSwitchCamera,
  compactIncoming = false,
  isRemoteRecordingAudio = false,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const [fitContain, setFitContain] = useState(false);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (el.srcObject !== localStream) {
      el.srcObject = localStream;
    }
    if (localStream) {
      void el.play().catch(() => {});
    }
  }, [localStream, status, isCameraOn]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el) return;
    if (transportMode === 'p2p' && remoteStream) {
      if (el.srcObject !== remoteStream) {
        el.srcObject = remoteStream;
      }
      void el.play().catch(() => {});
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  }, [remoteStream, transportMode, status]);

  if (status === 'idle') return null;

  // Compact incoming banner when ringing (doesn't occupy half the screen until accepted)
  if (status === 'incoming' && compactIncoming) {
    return (
      <div
        role="region"
        aria-label="Chamada de vídeo sem áudio recebida"
        className="shrink-0 border-b border-teal-500/30 bg-slate-950 text-slate-50 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 max-w-full overflow-hidden"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="relative h-10 w-10 rounded-2xl bg-teal-500/20 border border-teal-400/40 text-teal-300 flex items-center justify-center shrink-0 animate-pulse">
            <Video className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] leading-tight font-semibold text-white truncate">
              {peerName}
            </p>
            <p className="text-[12px] leading-tight text-teal-300 truncate mt-0.5">
              Vídeo ao vivo sem áudio · responda por texto ou áudio
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onAccept}
            aria-label="Atender chamada de vídeo"
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-[13px] font-semibold text-white transition-colors cursor-pointer"
          >
            <Video className="w-4 h-4 shrink-0" />
            <span>Abrir</span>
          </button>
          <button
            type="button"
            onClick={onReject}
            aria-label="Recusar chamada de vídeo"
            className="min-h-[42px] min-w-[44px] inline-flex items-center justify-center rounded-2xl border border-red-500/45 bg-red-500/15 hover:bg-red-500/25 px-3 py-2 text-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  const isLive = status === 'connected';
  const showingRelayVideo = transportMode === 'relay';
  const showingP2pVideo = transportMode === 'p2p' && Boolean(remoteStream);
  const hasRemoteVisual =
    isLive && isRemoteCameraOn && (showingRelayVideo ? hasRemoteFrame : showingP2pVideo);

  return (
    <section
      role="region"
      aria-label="Chamada de vídeo fixa sem áudio"
      className="relative shrink-0 w-full h-[38dvh] min-h-[168px] max-h-[360px] sm:h-[44dvh] sm:max-h-[430px] bg-black border-b-2 border-teal-500/40 overflow-hidden select-none"
    >
      {/* Remote video (P2P WebRTC stream) */}
      <video
        ref={remoteVideoRef}
        autoPlay
        muted
        playsInline
        className={`w-full h-full bg-black ${fitContain ? 'object-contain' : 'object-cover'} ${
          showingP2pVideo && isRemoteCameraOn ? 'block' : 'hidden'
        }`}
      />

      {/* Remote video (E2EE Relay canvas fallback — zero lag, zero NAT failure) */}
      <canvas
        ref={onRemoteCanvasRef}
        className={`w-full h-full bg-black ${fitContain ? 'object-contain' : 'object-cover'} ${
          showingRelayVideo && isRemoteCameraOn && hasRemoteFrame ? 'block' : 'hidden'
        }`}
      />

      {/* Placeholder while waiting/connecting or when peer paused camera */}
      {!hasRemoteVisual && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950 text-center px-6">
          <div
            className={`h-14 w-14 rounded-full flex items-center justify-center border ${
              isLive && !isRemoteCameraOn
                ? 'bg-slate-800 border-slate-700 text-slate-300'
                : 'bg-teal-500/15 border-teal-400/35 text-teal-300 animate-pulse'
            }`}
          >
            {isLive && !isRemoteCameraOn ? (
              <VideoOff className="w-6 h-6" />
            ) : (
              <Video className="w-6 h-6" />
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-white">{peerName}</p>
            <p className="text-xs text-slate-300 mt-0.5">
              {status === 'outgoing'
                ? 'Chamando vídeo sem áudio...'
                : status === 'connecting'
                ? 'Abrindo imagem cifrada...'
                : isLive && !isRemoteCameraOn
                ? 'Câmera do contato pausada'
                : 'Aguardando imagem do contato...'}
            </p>
          </div>
        </div>
      )}

      {/* Top gradient scrim with peer info & framing toggle */}
      <div className="absolute top-0 inset-x-0 z-10 flex items-start justify-between gap-2 px-3 pt-2.5 pb-6 bg-gradient-to-b from-black/80 via-black/40 to-transparent pointer-events-none">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                isLive ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
            />
            <span className="text-xs sm:text-sm font-semibold text-white truncate drop-shadow">
              {peerName}
            </span>
          </div>
          <p className="text-[11px] text-white/85 flex items-center gap-1 tabular-nums mt-0.5 drop-shadow">
            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>
              {isLive
                ? `Vídeo sem áudio · ${formatCallDuration(durationSec)}`
                : status === 'outgoing'
                ? 'Chamando · sem áudio'
                : 'Conectando · sem áudio'}
            </span>
          </p>
        </div>

        {/* Self-view PiP card (top-right, mirrored on front camera) + right-aligned recording audio indicator */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5 shrink-0">
          <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={() => setFitContain((v) => !v)}
              title={fitContain ? 'Preencher quadro' : 'Mostrar imagem inteira'}
              aria-label={fitContain ? 'Preencher quadro' : 'Mostrar imagem inteira'}
              className="h-8 w-8 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              {fitContain ? (
                <Maximize2 className="w-3.5 h-3.5" />
              ) : (
                <Minimize2 className="w-3.5 h-3.5" />
              )}
            </button>

            <div className="relative w-[72px] h-[94px] sm:w-[92px] sm:h-[122px] rounded-xl overflow-hidden bg-slate-900 border border-white/25 shadow-lg shrink-0">
              {isCameraOn && localStream ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  }`}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-400 gap-1">
                  <VideoOff className="w-4 h-4" />
                  <span className="text-[9px] font-medium">Pausada</span>
                </div>
              )}
            </div>
          </div>

          {isRemoteRecordingAudio && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none inline-flex items-center gap-1.5 rounded-full bg-red-950/85 border border-red-500/50 px-2.5 py-1 shadow-md backdrop-blur-xs select-none"
            >
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-semibold tracking-tight text-red-400 whitespace-nowrap">
                ...gravando áudio
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom compact translucent controls (leaves bottom chat 100% unobstructed) */}
      <div className="absolute bottom-0 inset-x-0 z-10 flex items-center justify-between gap-2 px-3 pb-2.5 pt-6 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none">
        <span className="hidden sm:inline-block text-[11px] text-white/80 drop-shadow">
          Use texto ou áudio abaixo para conversar
        </span>

        <div className="pointer-events-auto flex items-center gap-2 mx-auto sm:mx-0">
          <button
            type="button"
            onClick={onSwitchCamera}
            disabled={!isCameraOn}
            title="Trocar câmera"
            aria-label="Trocar câmera"
            className="h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-40 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
          >
            <SwitchCamera className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleCamera}
            title={isCameraOn ? 'Pausar minha câmera' : 'Ativar minha câmera'}
            aria-label={isCameraOn ? 'Pausar minha câmera' : 'Ativar minha câmera'}
            className={`h-9 w-9 rounded-full backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${
              isCameraOn
                ? 'bg-black/60 hover:bg-black/80 text-white'
                : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
            }`}
          >
            {isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onHangup}
            title="Encerrar chamada de vídeo"
            aria-label="Encerrar chamada de vídeo"
            className="h-9 px-3.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer touch-manipulation"
          >
            <X className="w-4 h-4" />
            <span>Encerrar</span>
          </button>
        </div>
      </div>
    </section>
  );
};
