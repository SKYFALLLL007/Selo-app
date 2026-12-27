import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  PhoneOff,
  SwitchCamera,
  Sparkles,
  ShieldCheck,
  Maximize2,
  Minimize2,
  Layers,
} from 'lucide-react';
import type { VoiceCallStatus } from './VoiceCallBar';

interface HoloVideoCallViewProps {
  peerName: string;
  status: VoiceCallStatus;
  durationSec: number;
  isMuted: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  cameraFacingMode: 'user' | 'environment';
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: () => void;
  onToggleCameraFacing: () => void;
  onToggleLocalVideo?: () => void;
  isLocalVideoPaused?: boolean;
}

function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const HoloVideoCallView: React.FC<HoloVideoCallViewProps> = ({
  peerName,
  status,
  durationSec,
  isMuted,
  localStream,
  remoteStream,
  cameraFacingMode,
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onToggleCameraFacing,
  onToggleLocalVideo,
  isLocalVideoPaused = false,
}) => {
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameIdRef = useRef<number | null>(null);
  const videoConnectedRef = useRef<boolean>(false);

  const [isHoloCutoutActive, setIsHoloCutoutActive] = useState(true);
  const [isMinimized, setIsMinimized] = useState(false);
  const [videoConnected, setVideoConnected] = useState(false);

  const markVideoLive = useCallback(() => {
    if (!videoConnectedRef.current) {
      videoConnectedRef.current = true;
      setVideoConnected(true);
    }
  }, []);

  // Bind remote stream whenever either remoteStream OR status changes (critical: <video> mounts only in connected view)
  useEffect(() => {
    const video = remoteVideoRef.current;
    if (!video) return;
    if (remoteStream && remoteStream.getVideoTracks().length > 0) {
      if (video.srcObject !== remoteStream) {
        video.srcObject = remoteStream;
      }
      const tryPlay = () => {
        const p = video.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (video.readyState >= 2 && video.videoWidth > 0) {
              markVideoLive();
            }
          }).catch(() => {});
        }
      };
      tryPlay();

      const onFrameReady = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          markVideoLive();
        }
      };
      const track = remoteStream.getVideoTracks()[0];
      const onTrackUnmute = () => {
        tryPlay();
        onFrameReady();
      };
      video.addEventListener('loadeddata', onFrameReady);
      video.addEventListener('canplay', onFrameReady);
      video.addEventListener('playing', onFrameReady);
      video.addEventListener('resize', onFrameReady);
      track?.addEventListener('unmute', onTrackUnmute);

      if (video.readyState >= 2 && video.videoWidth > 0) {
        markVideoLive();
      }

      return () => {
        video.removeEventListener('loadeddata', onFrameReady);
        video.removeEventListener('canplay', onFrameReady);
        video.removeEventListener('playing', onFrameReady);
        video.removeEventListener('resize', onFrameReady);
        track?.removeEventListener('unmute', onTrackUnmute);
      };
    } else {
      video.srcObject = null;
      videoConnectedRef.current = false;
      setVideoConnected(false);
    }
  }, [remoteStream, status, markVideoLive]);

  // Bind local stream to self-preview video element whenever localStream OR status changes
  useEffect(() => {
    const video = localVideoRef.current;
    if (!video) return;
    if (localStream && localStream.getVideoTracks().length > 0) {
      if (video.srcObject !== localStream) {
        video.srcObject = localStream;
      }
      video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [localStream, status]);

  // Real-time Holographic Background-Free Cutout Processing on Canvas (Modelo 3)
  const processHoloFrame = useCallback(() => {
    const video = remoteVideoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      animFrameIdRef.current = requestAnimationFrame(processHoloFrame);
      return;
    }

    if (!videoConnectedRef.current) {
      markVideoLive();
    }

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      animFrameIdRef.current = requestAnimationFrame(processHoloFrame);
      return;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;

    // Lightweight resolution keeps frame cutout silky smooth on Android WebView
    const targetW = isHoloCutoutActive ? 320 : Math.min(480, vw);
    const targetH = Math.max(1, Math.round((vh / vw) * targetW));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    // Draw raw frame
    ctx.drawImage(video, 0, 0, targetW, targetH);

    if (isHoloCutoutActive) {
      try {
        const imgData = ctx.getImageData(0, 0, targetW, targetH);
        const data = imgData.data;

        // Sample background environment from outer corners (top-left, top-right, bottom-left, bottom-right)
        const samplePoints = [
          [8, 8],
          [targetW - 8, 8],
          [8, targetH - 8],
          [targetW - 8, targetH - 8],
          [Math.floor(targetW / 2), 8],
        ];

        let bgR = 0;
        let bgG = 0;
        let bgB = 0;
        for (const [sx, sy] of samplePoints) {
          const idx = (sy * targetW + sx) * 4;
          bgR += data[idx];
          bgG += data[idx + 1];
          bgB += data[idx + 2];
        }
        bgR /= samplePoints.length;
        bgG /= samplePoints.length;
        bgB /= samplePoints.length;

        const cx = targetW / 2;
        const cy = targetH * 0.48;
        const rx = targetW * 0.46;
        const ry = targetH * 0.52;

        for (let y = 0; y < targetH; y++) {
          const dy = (y - cy) / ry;
          const dySq = dy * dy;

          for (let x = 0; x < targetW; x++) {
            const idx = (y * targetW + x) * 4;
            const dx = (x - cx) / rx;
            const distSq = dx * dx + dySq;

            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];

            // Squared color distance avoids costly sqrt per pixel
            const diffR = r - bgR;
            const diffG = g - bgG;
            const diffB = b - bgB;
            const colorDistSq = diffR * diffR + diffG * diffG + diffB * diffB;

            // Feathered elliptical body silhouette
            if (distSq > 1.0) {
              const falloff = Math.max(0, 1 - (distSq - 1.0) * 4.5);
              data[idx + 3] = (data[idx + 3] * falloff) | 0;
            } else if (colorDistSq < 1444) {
              // 38^2 = 1444, 18^2 = 324
              const bgFade = colorDistSq <= 324 ? 0 : Math.min(1, (Math.sqrt(colorDistSq) - 18) / 20);
              data[idx + 3] = (data[idx + 3] * bgFade) | 0;
            }

            // Subtle futuristic holographic cyber-glow tint along luminance highlights
            if (data[idx + 3] > 30) {
              if ((y & 3) === 0) {
                data[idx + 3] = (data[idx + 3] * 0.88) | 0;
              }
              if (r > 160 && g > 160) {
                data[idx + 1] = Math.min(255, g + 12);
                data[idx + 2] = Math.min(255, b + 14);
              }
            }
          }
        }
        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Fallback to raw canvas render if pixel read is unavailable
      }
    }

    animFrameIdRef.current = requestAnimationFrame(processHoloFrame);
  }, [isHoloCutoutActive, markVideoLive]);

  useEffect(() => {
    if (status === 'connected') {
      animFrameIdRef.current = requestAnimationFrame(processHoloFrame);
    }
    return () => {
      if (animFrameIdRef.current !== null) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
    };
  }, [status, processHoloFrame]);

  // 1. TELA DE CHAMADA RECEBIDA (NO MEIO DA TELA COM OS 2 SÍMBOLOS DE VÍDEO CONFORME PEDIDO)
  if (status === 'incoming') {
    return (
      <div
        role="dialog"
        aria-label="Chamada de vídeo recebida"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in"
      >
        <div className="relative w-full max-w-sm rounded-3xl border border-teal-500/30 bg-slate-900/95 p-6 sm:p-8 text-center shadow-2xl shadow-teal-950/60 flex flex-col items-center">
          {/* Holographic Glowing Pulse Aura */}
          <div className="relative mb-5 flex items-center justify-center">
            <div className="absolute h-28 w-28 rounded-full bg-teal-500/20 blur-xl animate-ping opacity-60" />
            <div className="absolute h-24 w-24 rounded-full border border-teal-400/50 animate-pulse" />
            <div className="relative h-20 w-20 rounded-2xl bg-gradient-to-br from-teal-500/30 to-emerald-500/20 border border-teal-400/60 flex items-center justify-center text-teal-300 shadow-lg shadow-teal-500/20">
              <Video className="w-10 h-10 animate-pulse" />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-950/80 border border-teal-500/40 px-3 py-1 text-[11px] font-semibold text-teal-300 uppercase tracking-wider mb-2">
            <Sparkles className="w-3.5 h-3.5 text-teal-400" />
            <span>Vídeo Holográfico Sem Fundo</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight leading-snug">
            {peerName}
          </h2>
          <p className="text-xs text-slate-300 mt-1 mb-7 max-w-[260px]">
            Chamando em canal direto criptografado P2P com Recorte Flutuante.
          </p>

          {/* OS 2 SÍMBOLOS DE VÍDEO NO MEIO CONFORME SOLICITADO PELO USUÁRIO */}
          <div className="flex items-center justify-center gap-7 sm:gap-9 w-full">
            {/* 1. Vermelho com um traço no meio para recusar */}
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={onReject}
                aria-label="Recusar chamada de vídeo"
                title="Recusar"
                className="group relative h-16 w-16 sm:h-18 sm:w-18 rounded-full bg-red-600/90 hover:bg-red-500 active:scale-95 border-2 border-red-400 text-white flex items-center justify-center shadow-lg shadow-red-950/60 transition-all cursor-pointer"
              >
                <VideoOff className="w-8 h-8 text-white group-hover:scale-110 transition-transform" />
              </button>
              <span className="text-[12px] font-medium text-red-300">Recusar</span>
            </div>

            {/* 2. Verde para atender a chamada */}
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={onAccept}
                aria-label="Atender chamada de vídeo holográfica"
                title="Atender"
                className="group relative h-16 w-16 sm:h-18 sm:w-18 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 border-2 border-emerald-300 text-white flex items-center justify-center shadow-lg shadow-emerald-500/40 transition-all cursor-pointer animate-bounce"
              >
                <Video className="w-8 h-8 text-white group-hover:scale-110 transition-transform" />
              </button>
              <span className="text-[12px] font-semibold text-emerald-300">Atender</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. TELA DE CHAMADA EFETUADA (AGUARDANDO O CONTATO ATENDER)
  if (status === 'outgoing' || status === 'connecting') {
    return (
      <div
        role="dialog"
        aria-label="Chamando contato"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in"
      >
        <div className="relative w-full max-w-sm rounded-3xl border border-teal-500/30 bg-slate-900/95 p-6 sm:p-8 text-center shadow-2xl flex flex-col items-center">
          <div className="relative mb-5 flex items-center justify-center">
            <div className="absolute h-28 w-28 rounded-full bg-teal-500/20 blur-xl animate-pulse" />
            <div className="h-20 w-20 rounded-2xl bg-teal-500/15 border border-teal-400/50 flex items-center justify-center text-teal-300 animate-pulse">
              <Video className="w-10 h-10" />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/5 border border-white/10 px-3 py-1 text-[11px] font-mono text-teal-300 uppercase tracking-wider mb-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Selo Holo P2P</span>
          </div>

          <h2 className="text-xl font-bold text-white tracking-tight">{peerName}</h2>
          <p className="text-xs text-slate-300 mt-1 mb-8">
            {status === 'outgoing'
              ? 'Chamando em modo Holográfico...'
              : 'Estabelecendo canal P2P sem fundo...'}
          </p>

          <button
            type="button"
            onClick={onHangup}
            aria-label="Cancelar chamada"
            className="h-14 w-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
          >
            <PhoneOff className="w-6 h-6" />
          </button>
        </div>
      </div>
    );
  }

  // 3. TELA CONECTADA: MODELO 3 - O "RECORTE FLUTUANTE SEM FUNDO" (ESTILO HOLOGRÁFICO)
  return (
    <div
      role="region"
      aria-label="Chamada de Vídeo Holográfica em Andamento"
      className={`fixed z-40 transition-all duration-300 select-none ${
        isMinimized
          ? 'bottom-20 right-4 w-44 sm:w-52'
          : 'inset-x-2 sm:inset-x-auto sm:right-6 top-16 sm:top-20 bottom-24 sm:bottom-28 sm:w-[380px] md:w-[440px] pointer-events-none'
      }`}
    >
      {/* Off-screen active video element (never display:none, so Android WebView always decodes frames) */}
      <video
        ref={remoteVideoRef}
        playsInline
        autoPlay
        muted
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-[16px] h-[16px] opacity-0 pointer-events-none"
      />

      <div className="relative w-full h-full flex flex-col items-center justify-center pointer-events-auto">
        {/* Holographic Floating Canvas: Zero hard square borders, cutout floating directly over the chat */}
        <div className="relative w-full flex-1 flex items-center justify-center overflow-visible">
          {/* Subtle Cybernetic Aura / Halo behind the floating figure */}
          {isHoloCutoutActive && (
            <div className="absolute inset-4 rounded-full bg-teal-500/15 blur-2xl pointer-events-none animate-pulse" />
          )}

          <canvas
            ref={canvasRef}
            className={`w-auto max-w-full max-h-[65vh] object-contain transition-all ${
              isHoloCutoutActive
                ? 'drop-shadow-[0_0_24px_rgba(20,184,166,0.45)]'
                : 'rounded-2xl border border-teal-500/40 bg-slate-900'
            }`}
          />

          {!videoConnected && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 bg-slate-950/60 rounded-3xl backdrop-blur-sm border border-teal-500/20">
              <Sparkles className="w-8 h-8 text-teal-400 animate-spin mb-2" />
              <p className="text-sm font-semibold text-white">Sincronizando silhueta holográfica...</p>
              <p className="text-xs text-slate-300 mt-0.5">Aguardando feed de vídeo do contato</p>
            </div>
          )}

          {/* Local Self-Preview Float (Compact hologram preview of your own face) */}
          <div className="absolute bottom-2 right-2 h-24 w-20 sm:h-28 sm:w-24 rounded-2xl overflow-hidden border border-teal-400/40 bg-slate-950/90 shadow-xl backdrop-blur-md">
            <video
              ref={localVideoRef}
              playsInline
              autoPlay
              muted
              className={`w-full h-full object-cover ${
                cameraFacingMode === 'user' ? '-scale-x-100' : ''
              } ${isLocalVideoPaused ? 'hidden' : ''}`}
            />
            {isLocalVideoPaused && (
              <div className="w-full h-full flex items-center justify-center text-slate-400">
                <VideoOff className="w-5 h-5" />
              </div>
            )}
            <div className="absolute top-1 left-1.5 px-1 rounded bg-black/60 text-[9px] font-mono text-teal-300">
              Você
            </div>
          </div>
        </div>

        {/* Floating Glass Control Pill (Minimalist, dark-glass style) */}
        <div className="mt-2 w-full max-w-[340px] rounded-2xl border border-teal-500/30 bg-slate-950/90 px-4 py-2.5 shadow-2xl backdrop-blur-lg flex items-center justify-between gap-2 text-white">
          {/* Peer Name & Timer */}
          <div className="min-w-0 pr-1">
            <p className="text-xs font-semibold text-white truncate leading-tight flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-teal-400 shrink-0" />
              <span>{peerName}</span>
            </p>
            <p className="text-[11px] font-mono text-teal-300 leading-none mt-0.5">
              {formatCallDuration(durationSec)}
            </p>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Cutout / Full Mode Toggle */}
            <button
              type="button"
              onClick={() => setIsHoloCutoutActive((prev) => !prev)}
              aria-label={isHoloCutoutActive ? 'Desativar recorte sem fundo' : 'Ativar recorte sem fundo'}
              title={isHoloCutoutActive ? 'Holograma sem fundo (ativo)' : 'Modo retangular normal'}
              className={`h-9 w-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                isHoloCutoutActive
                  ? 'bg-teal-600 text-white shadow-sm shadow-teal-500/30'
                  : 'bg-white/10 text-slate-300 hover:bg-white/20'
              }`}
            >
              <Layers className="w-4 h-4" />
            </button>

            {/* Flip Camera */}
            <button
              type="button"
              onClick={onToggleCameraFacing}
              aria-label="Inverter câmera (frontal/traseira)"
              title="Trocar câmera"
              className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
            >
              <SwitchCamera className="w-4 h-4" />
            </button>

            {/* Mute Mic */}
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Ativar microfone' : 'Silenciar microfone'}
              title={isMuted ? 'Microfone mudo' : 'Microfone ativo'}
              className={`h-9 w-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                isMuted
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            {/* Minimize */}
            <button
              type="button"
              onClick={() => setIsMinimized((prev) => !prev)}
              aria-label={isMinimized ? 'Expandir' : 'Minimizar'}
              title={isMinimized ? 'Expandir chamada' : 'Minimizar na tela'}
              className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center transition-colors cursor-pointer hidden sm:flex"
            >
              {isMinimized ? <Maximize2 className="w-4 h-4" /> : <Minimize2 className="w-4 h-4" />}
            </button>

            {/* Hangup button */}
            <button
              type="button"
              onClick={onHangup}
              aria-label="Encerrar chamada de vídeo"
              title="Desligar"
              className="h-9 w-9 rounded-xl bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-md transition-transform active:scale-95 cursor-pointer ml-1"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
