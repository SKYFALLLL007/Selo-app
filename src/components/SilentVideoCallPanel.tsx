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
}

const TRANSPARENT_VIDEO_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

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
  onToggleCamera,
  onSwitchCamera,
  compactIncoming = false,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const bgRemoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteCanvasNodeRef = useRef<HTMLCanvasElement | null>(null);
  const bgRemoteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fitContain, setFitContain] = useState(false);
  const [remoteVideoReady, setRemoteVideoReady] = useState(false);

  const setRemoteCanvasRefs = (node: HTMLCanvasElement | null) => {
    remoteCanvasNodeRef.current = node;
    onRemoteCanvasRef(node);
  };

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
    setRemoteVideoReady(false);
  }, [remoteStream]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (el) {
      if (transportMode === 'p2p' && remoteStream) {
        if (el.srcObject !== remoteStream) {
          el.srcObject = remoteStream;
        }
        if (el.readyState >= 2 && el.videoWidth > 0) {
          setRemoteVideoReady(true);
        }
        void el.play().catch(() => {});
      } else if (el.srcObject) {
        el.srcObject = null;
      }
    }
    const bgEl = bgRemoteVideoRef.current;
    if (bgEl) {
      if (fitContain && transportMode === 'p2p' && isRemoteCameraOn && remoteStream) {
        if (bgEl.srcObject !== remoteStream) {
          bgEl.srcObject = remoteStream;
        }
        void bgEl.play().catch(() => {});
      } else if (bgEl.srcObject) {
        bgEl.srcObject = null;
      }
    }
  }, [remoteStream, transportMode, status, fitContain, isRemoteCameraOn]);

  // Mirror live relay frames into a tiny blurred ambient backdrop when zoomed out
  useEffect(() => {
    if (!fitContain || transportMode !== 'relay' || !isRemoteCameraOn || !hasRemoteFrame) return;
    const timer = window.setInterval(() => {
      const src = remoteCanvasNodeRef.current;
      const dst = bgRemoteCanvasRef.current;
      if (!src || !dst || !src.width || !src.height) return;
      if (dst.width !== 64 || dst.height !== 48) {
        dst.width = 64;
        dst.height = 48;
      }
      const ctx = dst.getContext('2d', { alpha: false });
      if (ctx) {
        const srcAspect = src.width / src.height;
        const dstAspect = dst.width / dst.height;
        let sx = 0;
        let sy = 0;
        let sw = src.width;
        let sh = src.height;
        if (srcAspect > dstAspect) {
          sw = src.height * dstAspect;
          sx = (src.width - sw) / 2;
        } else {
          sh = src.width / dstAspect;
          sy = (src.height - sh) / 2;
        }
        ctx.drawImage(src, sx, sy, sw, sh, 0, 0, dst.width, dst.height);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [fitContain, transportMode, isRemoteCameraOn, hasRemoteFrame]);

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
    isRemoteCameraOn && (showingRelayVideo ? isLive && hasRemoteFrame : showingP2pVideo && remoteVideoReady);

  return (
    <section
      role="region"
      aria-label="Chamada de vídeo fixa sem áudio"
      className="relative shrink-0 w-full h-[38dvh] min-h-[168px] max-h-[360px] sm:h-[44dvh] sm:max-h-[430px] bg-slate-950 border-b-2 border-teal-500/40 overflow-hidden select-none"
    >
      {/* Blurred ambient live backdrop when zoomed out so no black bars remain */}
      {fitContain && showingP2pVideo && remoteVideoReady && isRemoteCameraOn && (
        <video
          ref={bgRemoteVideoRef}
          autoPlay
          muted
          playsInline
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          poster={TRANSPARENT_VIDEO_POSTER}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-75 pointer-events-none"
        />
      )}
      {fitContain && showingRelayVideo && isRemoteCameraOn && hasRemoteFrame && (
        <canvas
          ref={bgRemoteCanvasRef}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-75 pointer-events-none"
        />
      )}

      {/* Remote video (P2P WebRTC stream) — kept mounted so hardware decoder renders first frame immediately */}
      <video
        ref={remoteVideoRef}
        autoPlay
        muted
        playsInline
        controls={false}
        disablePictureInPicture
        disableRemotePlayback
        poster={TRANSPARENT_VIDEO_POSTER}
        onLoadedData={() => {
          if ((remoteVideoRef.current?.videoWidth ?? 0) > 0) setRemoteVideoReady(true);
        }}
        onPlaying={() => setRemoteVideoReady(true)}
        onResize={() => {
          if ((remoteVideoRef.current?.videoWidth ?? 0) > 0) setRemoteVideoReady(true);
        }}
        className={`absolute inset-0 z-[1] w-full h-full ${fitContain ? 'object-contain bg-transparent' : 'object-cover bg-black'} ${
          showingP2pVideo && remoteVideoReady && isRemoteCameraOn
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Remote video (E2EE Relay canvas fallback — zero lag, zero NAT failure) */}
      <canvas
        ref={setRemoteCanvasRefs}
        className={`relative z-[1] w-full h-full ${fitContain ? 'object-contain bg-transparent' : 'object-cover bg-black'} ${
          showingRelayVideo && isRemoteCameraOn && hasRemoteFrame ? 'block' : 'hidden'
        }`}
      />

      {/* Placeholder while waiting/connecting or when peer paused camera */}
      {!hasRemoteVisual && (
        <div className="absolute inset-0 z-[2] flex flex-col items-center justify-center gap-2.5 bg-slate-950 text-center px-6">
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

      {/* Top gradient scrim: compact single-line peer info (top-left) & controls + PiP (top-right corner) */}
      <div className="absolute top-0 inset-x-0 z-10 flex items-start justify-between gap-2 pl-2 pr-1.5 pt-1.5 pb-6 bg-gradient-to-b from-black/75 via-black/30 to-transparent pointer-events-none">
        <div className="flex items-center gap-1.5 min-w-0 pt-1">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              isLive ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
            }`}
          />
          <span className="text-xs sm:text-sm font-semibold text-white truncate drop-shadow">
            {peerName}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white/90 tabular-nums whitespace-nowrap shrink-0 drop-shadow">
            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>
              {isLive
                ? `Vídeo · ${formatCallDuration(durationSec)}`
                : status === 'outgoing'
                ? 'Chamando'
                : 'Conectando'}
            </span>
          </span>
        </div>

        {/* Top-right corner: framing toggle + self-view PiP card */}
        <div className="pointer-events-auto flex items-start gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setFitContain((v) => !v)}
            title={fitContain ? 'Preencher quadro' : 'Afastar vídeo (ver inteiro)'}
            aria-label={fitContain ? 'Preencher quadro' : 'Afastar vídeo (ver inteiro)'}
            className="h-7 w-7 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation shrink-0"
          >
            {fitContain ? (
              <Maximize2 className="w-3.5 h-3.5" />
            ) : (
              <Minimize2 className="w-3.5 h-3.5" />
            )}
          </button>

          <div className="relative w-[68px] h-[88px] sm:w-[88px] sm:h-[114px] rounded-lg overflow-hidden bg-slate-900 border border-white/25 shadow-lg shrink-0">
            {isCameraOn && localStream ? (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                controls={false}
                disablePictureInPicture
                disableRemotePlayback
                poster={TRANSPARENT_VIDEO_POSTER}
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
      </div>

      {/* Subtle bottom scrim */}
      <div className="absolute bottom-0 inset-x-0 h-14 bg-gradient-to-t from-black/55 to-transparent pointer-events-none z-[5]" />

      {/* Bottom-left corner: switch front/back camera */}
      <button
        type="button"
        onClick={onSwitchCamera}
        disabled={!isCameraOn}
        title="Trocar câmera"
        aria-label="Trocar câmera"
        className="absolute bottom-2 left-2 z-10 h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-40 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
      >
        <SwitchCamera className="w-4 h-4" />
      </button>

      {/* Bottom-right corner: pause/resume camera */}
      <button
        type="button"
        onClick={onToggleCamera}
        title={isCameraOn ? 'Pausar minha câmera' : 'Ativar minha câmera'}
        aria-label={isCameraOn ? 'Pausar minha câmera' : 'Ativar minha câmera'}
        className={`absolute bottom-2 right-2 z-10 h-9 w-9 rounded-full backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${
          isCameraOn
            ? 'bg-black/60 hover:bg-black/80 text-white'
            : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
        }`}
      >
        {isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
      </button>
    </section>
  );
};
