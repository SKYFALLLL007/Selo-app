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
import type { GroupLiveVideoState } from '../types';

interface GroupLiveVideoPanelProps {
  liveVideo: GroupLiveVideoState;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  onRemoteCanvasRef: (canvas: HTMLCanvasElement | null) => void;
  onAccept: () => void;
  onDismissOrEnd: () => void;
  onToggleCamera: () => void;
  onSwitchCamera: () => void;
}

const TRANSPARENT_VIDEO_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const GroupLiveVideoPanel: React.FC<GroupLiveVideoPanelProps> = ({
  liveVideo,
  localStream,
  remoteStream,
  onRemoteCanvasRef,
  onAccept,
  onDismissOrEnd,
  onToggleCamera,
  onSwitchCamera,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const bgLocalVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const bgRemoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteCanvasNodeRef = useRef<HTMLCanvasElement | null>(null);
  const bgRemoteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fitContain, setFitContain] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [remoteVideoReady, setRemoteVideoReady] = useState(false);

  const isHost = liveVideo.role === 'host';
  const transportMode = liveVideo.transportMode ?? 'p2p';
  const showingP2pVideo = !isHost && transportMode === 'p2p' && Boolean(remoteStream);
  const showingRelayVideo = !isHost && transportMode === 'relay';
  const hasRemoteVisual =
    liveVideo.isCameraOn &&
    ((showingP2pVideo && remoteVideoReady) || (showingRelayVideo && liveVideo.hasRemoteFrame));

  const setRemoteCanvasRefs = (node: HTMLCanvasElement | null) => {
    remoteCanvasNodeRef.current = node;
    onRemoteCanvasRef(node);
  };

  useEffect(() => {
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - liveVideo.startedAt) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [liveVideo.startedAt]);

  useEffect(() => {
    if (!isHost) return;
    const el = localVideoRef.current;
    if (el) {
      if (el.srcObject !== localStream) {
        el.srcObject = localStream;
      }
      if (localStream) {
        void el.play().catch(() => {});
      }
    }
    const bgEl = bgLocalVideoRef.current;
    if (bgEl) {
      if (fitContain && liveVideo.isCameraOn && localStream) {
        if (bgEl.srcObject !== localStream) {
          bgEl.srcObject = localStream;
        }
        void bgEl.play().catch(() => {});
      } else if (bgEl.srcObject) {
        bgEl.srcObject = null;
      }
    }
  }, [isHost, localStream, liveVideo.isCameraOn, fitContain]);

  useEffect(() => {
    setRemoteVideoReady(false);
  }, [remoteStream]);

  useEffect(() => {
    if (isHost) return;
    const el = remoteVideoRef.current;
    if (el) {
      if (showingP2pVideo && remoteStream) {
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
      if (fitContain && showingP2pVideo && liveVideo.isCameraOn && remoteStream) {
        if (bgEl.srcObject !== remoteStream) {
          bgEl.srcObject = remoteStream;
        }
        void bgEl.play().catch(() => {});
      } else if (bgEl.srcObject) {
        bgEl.srcObject = null;
      }
    }
  }, [isHost, showingP2pVideo, remoteStream, liveVideo.isCameraOn, liveVideo.status, fitContain]);

  // Mirror live relay frames into a tiny blurred ambient backdrop when zoomed out
  useEffect(() => {
    if (isHost || !fitContain || !showingRelayVideo || !liveVideo.isCameraOn || !liveVideo.hasRemoteFrame) return;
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
  }, [isHost, fitContain, showingRelayVideo, liveVideo.isCameraOn, liveVideo.hasRemoteFrame]);

  // Incoming compact banner for group members before accepting to watch
  if (!isHost && liveVideo.status === 'incoming') {
    return (
      <div
        role="region"
        aria-label="Transmissão ao vivo no grupo"
        className="shrink-0 border-b border-teal-500/30 bg-slate-950 text-slate-50 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 max-w-full overflow-hidden"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="relative h-10 w-10 rounded-2xl bg-teal-500/20 border border-teal-400/40 text-teal-300 flex items-center justify-center shrink-0 animate-pulse">
            <Video className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] leading-tight font-semibold text-white truncate">
              {liveVideo.hostName} está ao vivo
            </p>
            <p className="text-[12px] leading-tight text-teal-300 truncate mt-0.5">
              Vídeo sem áudio · você só assiste (sua câmera não liga)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onAccept}
            aria-label="Assistir transmissão ao vivo"
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-[13px] font-semibold text-white transition-colors cursor-pointer"
          >
            <Video className="w-4 h-4 shrink-0" />
            <span>Assistir</span>
          </button>
          <button
            type="button"
            onClick={onDismissOrEnd}
            aria-label="Fechar aviso de transmissão"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-2xl border border-red-500/45 bg-red-500/15 hover:bg-red-500/25 px-2.5 py-2 text-red-200 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      role="region"
      aria-label={isHost ? 'Sua transmissão ao vivo no grupo' : 'Assistindo transmissão ao vivo no grupo'}
      className="relative shrink-0 w-full h-[38dvh] min-h-[168px] max-h-[360px] sm:h-[44dvh] sm:max-h-[430px] bg-slate-950 border-b-2 border-teal-500/40 overflow-hidden select-none"
    >
      {isHost ? (
        <>
          {fitContain && liveVideo.isCameraOn && localStream && (
            <video
              ref={bgLocalVideoRef}
              autoPlay
              muted
              playsInline
              controls={false}
              disablePictureInPicture
              disableRemotePlayback
              poster={TRANSPARENT_VIDEO_POSTER}
              aria-hidden="true"
              className={`absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-75 pointer-events-none ${
                liveVideo.facingMode === 'user' ? '-scale-x-100' : ''
              }`}
            />
          )}
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            controls={false}
            disablePictureInPicture
            disableRemotePlayback
            poster={TRANSPARENT_VIDEO_POSTER}
            className={`relative z-[1] w-full h-full ${fitContain ? 'object-contain bg-transparent' : 'object-cover bg-black'} ${
              liveVideo.facingMode === 'user' ? '-scale-x-100' : ''
            } ${liveVideo.isCameraOn && localStream ? 'block' : 'hidden'}`}
          />
          {(!liveVideo.isCameraOn || !localStream) && (
            <div className="w-full h-full flex flex-col items-center justify-center bg-slate-950 text-slate-300 gap-2">
              <VideoOff className="w-8 h-8 text-amber-400" />
              <p className="text-sm font-medium">Sua câmera está pausada</p>
            </div>
          )}
        </>
      ) : (
        <>
          {fitContain && showingP2pVideo && remoteVideoReady && liveVideo.isCameraOn && (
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
          {fitContain && showingRelayVideo && liveVideo.isCameraOn && liveVideo.hasRemoteFrame && (
            <canvas
              ref={bgRemoteCanvasRef}
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-75 pointer-events-none"
            />
          )}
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
              showingP2pVideo && remoteVideoReady && liveVideo.isCameraOn
                ? 'opacity-100'
                : 'opacity-0 pointer-events-none'
            }`}
          />
          <canvas
            ref={setRemoteCanvasRefs}
            className={`relative z-[1] w-full h-full ${fitContain ? 'object-contain bg-transparent' : 'object-cover bg-black'} ${
              showingRelayVideo && liveVideo.isCameraOn && liveVideo.hasRemoteFrame ? 'block' : 'hidden'
            }`}
          />
          {!hasRemoteVisual && (
            <div className="absolute inset-0 z-[2] flex flex-col items-center justify-center bg-slate-950 text-slate-300 gap-2 px-4 text-center">
              {!liveVideo.isCameraOn ? (
                <>
                  <VideoOff className="w-8 h-8 text-amber-400" />
                  <p className="text-sm font-medium">{liveVideo.hostName} pausou a câmera</p>
                </>
              ) : (
                <>
                  <Video className="w-8 h-8 text-teal-400 animate-pulse" />
                  <p className="text-sm font-medium">Conectando ao vídeo de {liveVideo.hostName}...</p>
                  <p className="text-xs text-slate-400">Sua câmera permanece desligada</p>
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* Top overlay: live pill, E2EE icon, fit toggle */}
      <div className="absolute top-0 inset-x-0 p-2 flex items-center justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent z-10 pointer-events-none">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-xs px-2.5 py-1 text-[11px] font-semibold text-white max-w-[78%] truncate pointer-events-auto">
          <span className="h-2 w-2 rounded-full bg-red-500 shrink-0 animate-pulse" />
          <span className="uppercase tracking-wide">Ao vivo</span>
          <span aria-hidden="true" className="text-white/50">·</span>
          <span className="truncate">
            {isHost
              ? `${liveVideo.viewerCount} assistindo`
              : liveVideo.hostName}
          </span>
          <span aria-hidden="true" className="text-white/50">·</span>
          <span className="tabular-nums text-white/85">{formatDuration(elapsedSec)}</span>
          <ShieldCheck className="w-3.5 h-3.5 text-teal-300 shrink-0 ml-0.5" />
        </div>

        <button
          type="button"
          onClick={() => setFitContain((v) => !v)}
          title={fitContain ? 'Preencher quadro' : 'Afastar vídeo (ver inteiro)'}
          aria-label={fitContain ? 'Preencher quadro' : 'Afastar vídeo (ver inteiro)'}
          className="h-8 w-8 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer pointer-events-auto shrink-0"
        >
          {fitContain ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Bottom controls strictly for broadcaster (viewers never open a camera) */}
      {isHost && (
        <>
          <div className="absolute bottom-0 inset-x-0 h-14 bg-gradient-to-t from-black/55 to-transparent pointer-events-none z-[5]" />
          <button
            type="button"
            onClick={onSwitchCamera}
            disabled={!liveVideo.isCameraOn}
            title="Trocar câmera"
            aria-label="Trocar câmera"
            className="absolute bottom-2 left-2 z-10 h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-40 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
          >
            <SwitchCamera className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleCamera}
            title={liveVideo.isCameraOn ? 'Pausar minha câmera' : 'Ativar minha câmera'}
            aria-label={liveVideo.isCameraOn ? 'Pausar minha câmera' : 'Ativar minha câmera'}
            className={`absolute bottom-2 right-2 z-10 h-9 w-9 rounded-full backdrop-blur-xs flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${
              liveVideo.isCameraOn
                ? 'bg-black/60 hover:bg-black/80 text-white'
                : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
            }`}
          >
            {liveVideo.isCameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
          </button>
        </>
      )}
    </section>
  );
};
