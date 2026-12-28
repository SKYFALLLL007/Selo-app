import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Play,
  RotateCcw,
  Send,
  Square,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react';
import { ensureNativeCameraAndAudioPermission } from '../lib/notifications';
import { isNativeCapacitorRuntime } from '../lib/serverEndpoint';

const MAX_VIDEO_DURATION_MS = 60_000;

interface FullscreenVideoRecorderProps {
  peerName: string;
  viewOnce?: boolean;
  onCancel: () => void;
  onSend: (videoFile: File) => Promise<boolean>;
}

function formatTimerMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function pickBestVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const probeVideo = document.createElement('video');
  // Prioritize formats that BOTH MediaRecorder can encode AND <video> can decode on Android WebView & desktop.
  // Intentionally avoid 'video/webm;codecs=h264,opus' because Android WebView often records it
  // even though its <video> player rejects H.264 inside a WebM container.
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const supported = candidates.find((mime) => {
    if (!MediaRecorder.isTypeSupported(mime)) return false;
    const canPlay = probeVideo.canPlayType(mime);
    return canPlay === 'probably' || canPlay === 'maybe';
  });
  if (supported) return supported;
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

export const FullscreenVideoRecorder: React.FC<FullscreenVideoRecorderProps> = ({
  peerName,
  viewOnce = false,
  onCancel,
  onSend,
}) => {
  const [phase, setPhase] = useState<'starting' | 'recording' | 'preview' | 'error'>('starting');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(true);
  const [isBusySwitching, setIsBusySwitching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Keep latest callbacks in refs so parent re-renders NEVER tear down the active camera/recorder
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const activeMimeRef = useRef<string>('video/webm');
  const recordedBlobRef = useRef<Blob | null>(null);
  const currentDeviceIdRef = useRef<string | undefined>(undefined);
  const mountedRef = useRef<boolean>(true);
  const stopActionRef = useRef<'preview' | 'send' | 'discard'>('preview');
  const submittingRef = useRef<boolean>(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopTracks = useCallback(() => {
    clearTimer();
    const rec = recorderRef.current;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      if (rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore stop error
        }
      }
      recorderRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  }, [clearTimer]);

  const revokePreview = useCallback(() => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    recordedBlobRef.current = null;
  }, []);

  const acquireStream = useCallback(
    async (targetFacing: 'user' | 'environment', avoidDeviceId?: string): Promise<MediaStream> => {
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 48_000,
      };

      // 1. Strict facingMode in HD square (1080x1080 -> 720x720 -> native) for crisp Telegram-style circular video
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: {
            facingMode: { exact: targetFacing },
            width: { ideal: 1080 },
            height: { ideal: 1080 },
            aspectRatio: { ideal: 1 },
            frameRate: { ideal: 30, max: 30 },
          },
        });
      } catch {
        // Fallback to 720x720 HD
      }

      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: {
            facingMode: { exact: targetFacing },
            width: { ideal: 720 },
            height: { ideal: 720 },
            aspectRatio: { ideal: 1 },
            frameRate: { ideal: 30, max: 30 },
          },
        });
      } catch {
        // Fallback without dimensions
      }

      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: {
            facingMode: { exact: targetFacing },
          },
        });
      } catch {
        // Continue to deviceId matching
      }

      // 2. Match explicit deviceId when switching cameras on Android WebView
      if (avoidDeviceId && navigator.mediaDevices.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const cameras = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
          if (cameras.length > 1) {
            const wantedRegex =
              targetFacing === 'environment'
                ? /back|rear|traseir|environment|extern/i
                : /front|selfie|frontal|user|facetime/i;
            const picked =
              cameras.find((c) => wantedRegex.test(c.label) && c.deviceId !== avoidDeviceId) ||
              cameras.find((c) => c.deviceId !== avoidDeviceId);
            if (picked) {
              return await navigator.mediaDevices.getUserMedia({
                audio: audioConstraints,
                video: {
                  deviceId: { exact: picked.deviceId },
                  width: { ideal: 1080 },
                  height: { ideal: 1080 },
                  aspectRatio: { ideal: 1 },
                  frameRate: { ideal: 30, max: 30 },
                },
              });
            }
          }
        } catch {
          // Continue to soft constraints
        }
      }

      // 3. Soft facingMode fallback
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1080 },
            height: { ideal: 1080 },
            aspectRatio: { ideal: 1 },
            frameRate: { ideal: 30, max: 30 },
          },
        });
      } catch {
        return await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: true,
        });
      }
    },
    []
  );

  const buildVideoFileFromBlob = useCallback((blob: Blob, mimeType: string): File => {
    const rawMime = mimeType || blob.type || 'video/webm';
    const cleanRaw = rawMime.split(';')[0].trim().toLowerCase();
    const baseMime =
      cleanRaw === 'video/mp4' || cleanRaw === 'video/quicktime' ? 'video/mp4' : 'video/webm';
    const ext = baseMime === 'video/mp4' ? '.mp4' : '.webm';
    return new File([blob], `selo-videonote-${Date.now()}${ext}`, {
      type: baseMime,
    });
  }, []);

  const submitRecordedBlob = useCallback(
    async (blob: Blob, mimeType: string) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setIsSubmitting(true);
      setErrorMsg('');

      try {
        const videoFile = buildVideoFileFromBlob(blob, mimeType);
        const ok = await onSendRef.current(videoFile);
        if (!mountedRef.current) return;
        if (!ok) {
          // Preserve recorded blob so user can see error or retry immediately without losing video
          recordedBlobRef.current = blob;
          setPreviewUrl((prev) => prev || URL.createObjectURL(blob));
          setPhase('preview');
          setErrorMsg('Não foi possível enviar o vídeo. Toque em Enviar para tentar novamente.');
        }
      } catch {
        if (mountedRef.current) {
          recordedBlobRef.current = blob;
          setPreviewUrl((prev) => prev || URL.createObjectURL(blob));
          setPhase('preview');
          setErrorMsg('Falha ao preparar o vídeo para envio. Tente novamente.');
        }
      } finally {
        submittingRef.current = false;
        if (mountedRef.current) {
          setIsSubmitting(false);
        }
      }
    },
    [buildVideoFileFromBlob]
  );

  const beginRecordingSession = useCallback(
    async (targetFacing: 'user' | 'environment', avoidDeviceId?: string) => {
      stopTracks();
      revokePreview();
      if (!mountedRef.current) return;

      setPhase('starting');
      setErrorMsg('');
      setElapsedMs(0);
      chunksRef.current = [];
      stopActionRef.current = 'preview';

      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setPhase('error');
        setErrorMsg('Este aparelho não suporta gravação de vídeo no chat.');
        return;
      }

      try {
        const granted = await ensureNativeCameraAndAudioPermission();
        if (!mountedRef.current) return;
        if (!granted && isNativeCapacitorRuntime()) {
          setPhase('error');
          setErrorMsg('Permita o acesso à câmera e ao microfone nas permissões do aplicativo.');
          return;
        }

        const stream = await acquireStream(targetFacing, avoidDeviceId);
        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0];
        const settings = videoTrack?.getSettings?.();
        currentDeviceIdRef.current = settings?.deviceId;
        const resolvedFacing =
          settings?.facingMode === 'environment' || settings?.facingMode === 'user'
            ? settings.facingMode
            : targetFacing;
        setFacingMode(resolvedFacing);

        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          void liveVideoRef.current.play().catch(() => {});
        }

        const chosenMime = pickBestVideoMimeType();
        let recorder: MediaRecorder;
        try {
          recorder = chosenMime
            ? new MediaRecorder(stream, {
                mimeType: chosenMime,
                videoBitsPerSecond: 2_500_000,
                audioBitsPerSecond: 96_000,
              })
            : new MediaRecorder(stream, {
                videoBitsPerSecond: 2_500_000,
                audioBitsPerSecond: 96_000,
              });
        } catch {
          try {
            recorder = chosenMime
              ? new MediaRecorder(stream, { mimeType: chosenMime })
              : new MediaRecorder(stream);
          } catch {
            recorder = new MediaRecorder(stream);
          }
        }

        activeMimeRef.current = recorder.mimeType || chosenMime || 'video/webm';
        recorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onerror = () => {
          clearTimer();
          if (mountedRef.current && stopActionRef.current !== 'discard') {
            setPhase('error');
            setErrorMsg('Erro durante a gravação de vídeo.');
          }
        };

        recorder.onstop = () => {
          clearTimer();
          const finalChunks = [...chunksRef.current];
          chunksRef.current = [];
          const finalMime = recorder.mimeType || activeMimeRef.current || 'video/webm';
          activeMimeRef.current = finalMime;
          const blob = new Blob(finalChunks, { type: finalMime.split(';')[0].trim() || 'video/webm' });

          if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => {
              try {
                t.stop();
              } catch {
                // Ignore
              }
            });
            streamRef.current = null;
          }
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = null;
          }
          recorderRef.current = null;

          if (!mountedRef.current || stopActionRef.current === 'discard') {
            return;
          }

          if (blob.size < 256) {
            setPhase('error');
            setErrorMsg('Vídeo vazio ou curto demais. Grave por pelo menos 1 segundo.');
            return;
          }

          if (stopActionRef.current === 'send') {
            void submitRecordedBlob(blob, finalMime);
            return;
          }

          recordedBlobRef.current = blob;
          const url = URL.createObjectURL(blob);
          setPreviewUrl(url);
          setIsPreviewPlaying(true);
          setPhase('preview');
        };

        try {
          recorder.start(250);
        } catch {
          recorder.start();
        }

        startedAtRef.current = Date.now();
        setPhase('recording');
        timerRef.current = window.setInterval(() => {
          const nextElapsed = Date.now() - startedAtRef.current;
          if (nextElapsed >= MAX_VIDEO_DURATION_MS) {
            setElapsedMs(MAX_VIDEO_DURATION_MS);
            if (recorderRef.current && recorderRef.current.state === 'recording') {
              stopActionRef.current = 'preview';
              try {
                recorderRef.current.requestData();
              } catch {
                // Ignore
              }
              recorderRef.current.stop();
            }
            return;
          }
          setElapsedMs(nextElapsed);
        }, 80);
      } catch {
        stopTracks();
        if (mountedRef.current) {
          setPhase('error');
          setErrorMsg('Não foi possível abrir a câmera e o microfone.');
        }
      }
    },
    [acquireStream, clearTimer, revokePreview, stopTracks, submitRecordedBlob]
  );

  useEffect(() => {
    mountedRef.current = true;
    void beginRecordingSession('user');
    return () => {
      mountedRef.current = false;
      stopActionRef.current = 'discard';
      stopTracks();
      revokePreview();
    };
  }, [beginRecordingSession, revokePreview, stopTracks]);

  // Attach live stream whenever the video element updates
  useEffect(() => {
    const el = liveVideoRef.current;
    if (!el || !streamRef.current || phase === 'preview') return;
    if (el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      void el.play().catch(() => {});
    }
  }, [phase]);

  const handleCloseCancel = () => {
    if (submittingRef.current) return;
    stopActionRef.current = 'discard';
    stopTracks();
    revokePreview();
    onCancelRef.current();
  };

  const handleStopToPreview = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    stopActionRef.current = 'preview';
    try {
      rec.requestData();
    } catch {
      // Ignore
    }
    rec.stop();
  };

  const handleStopAndSendNow = () => {
    if (submittingRef.current) return;
    if (phase === 'preview') {
      const blob = recordedBlobRef.current;
      if (blob) {
        void submitRecordedBlob(blob, activeMimeRef.current);
      }
      return;
    }
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    stopActionRef.current = 'send';
    setIsSubmitting(true);
    try {
      rec.requestData();
    } catch {
      // Ignore
    }
    rec.stop();
  };

  const handleSwitchCamera = async () => {
    if (isBusySwitching || phase === 'starting' || submittingRef.current) return;
    setIsBusySwitching(true);
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    const avoidId = currentDeviceIdRef.current;
    stopActionRef.current = 'discard';
    stopTracks();
    await new Promise((resolve) => window.setTimeout(resolve, 90));
    if (!mountedRef.current) return;
    await beginRecordingSession(nextFacing, avoidId);
    if (mountedRef.current) {
      setIsBusySwitching(false);
    }
  };

  const handleRetake = () => {
    if (submittingRef.current) return;
    void beginRecordingSession(facingMode);
  };

  const togglePreviewPlayback = () => {
    const el = previewVideoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const progressRatio = Math.min(1, Math.max(0, elapsedMs / MAX_VIDEO_DURATION_MS));
  const ringRadius = 186;
  const ringCircumference = 2 * Math.PI * ringRadius;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gravar vídeo circular em alta qualidade"
      className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-md text-white flex flex-col justify-between overflow-hidden select-none"
    >
      {/* Cabeçalho limpo */}
      <div className="shrink-0 pt-[calc(0.75rem+env(safe-area-inset-top))] px-4 pb-2 flex items-center justify-between gap-3 max-w-2xl mx-auto w-full z-20">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {phase === 'recording' && (
              <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse shrink-0" aria-hidden="true" />
            )}
            <p className="text-sm sm:text-base font-semibold text-white truncate">
              {viewOnce ? `Vídeo 1x para ${peerName}` : `Vídeo para ${peerName}`}
            </p>
          </div>
          <p className="text-xs text-slate-300 tabular-nums mt-0.5">
            {phase === 'starting'
              ? 'Iniciando câmera em alta qualidade...'
              : phase === 'recording'
              ? `${formatTimerMs(elapsedMs)} · máx. 01:00`
              : phase === 'preview'
              ? errorMsg || `Gravado (${formatTimerMs(elapsedMs)}) · toque para pausar`
              : 'Câmera indisponível'}
          </p>
        </div>

        <button
          type="button"
          disabled={isSubmitting}
          onClick={handleCloseCancel}
          aria-label="Fechar câmera"
          className="min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-45"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Área central: círculo estilo Telegram, maior e nítido em HD */}
      <div className="flex-1 min-h-0 flex items-center justify-center px-4 py-2">
        <div className="relative w-[min(86vw,380px,58dvh)] aspect-square flex items-center justify-center">
          {/* Anel circular de progresso */}
          <svg
            viewBox="0 0 384 384"
            className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none z-20"
            aria-hidden="true"
          >
            <circle
              cx="192"
              cy="192"
              r={ringRadius}
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="6"
            />
            <circle
              cx="192"
              cy="192"
              r={ringRadius}
              fill="none"
              stroke="#14b8a6"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringCircumference * (1 - progressRatio)}
              className="transition-[stroke-dashoffset] duration-100 ease-linear"
            />
          </svg>

          {/* Recorte circular da câmera/prévia */}
          <div className="relative w-[94%] h-[94%] rounded-full overflow-hidden bg-black shadow-2xl border border-white/15">
            {phase === 'preview' && previewUrl ? (
              <video
                ref={previewVideoRef}
                src={previewUrl}
                autoPlay
                loop
                playsInline
                onClick={togglePreviewPlayback}
                onPlay={() => setIsPreviewPlaying(true)}
                onPause={() => setIsPreviewPlaying(false)}
                onError={() => {
                  setIsPreviewPlaying(false);
                  setErrorMsg('Falha na prévia deste formato. Toque em Refazer.');
                }}
                className="w-full h-full object-cover cursor-pointer"
              />
            ) : (
              <video
                ref={liveVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${
                  facingMode === 'user' ? '-scale-x-100' : ''
                }`}
              />
            )}

            {phase === 'starting' && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/85 text-slate-200 gap-3 px-6 text-center">
                <Camera className="w-10 h-10 text-teal-400 animate-pulse" />
                <p className="text-sm font-medium">Abrindo câmera HD...</p>
              </div>
            )}

            {phase === 'error' && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/92 px-6 text-center gap-3">
                <div className="h-12 w-12 rounded-full bg-red-500/15 border border-red-400/30 flex items-center justify-center text-red-400">
                  <Camera className="w-6 h-6" />
                </div>
                <p className="text-xs sm:text-sm text-slate-100 max-w-[220px] leading-snug">{errorMsg}</p>
                <button
                  type="button"
                  onClick={handleRetake}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                >
                  Tentar novamente
                </button>
              </div>
            )}

            {phase === 'preview' && !isPreviewPlaying && !isSubmitting && (
              <button
                type="button"
                onClick={togglePreviewPlayback}
                aria-label="Reproduzir prévia"
                className="absolute inset-0 z-10 flex items-center justify-center bg-black/25 cursor-pointer"
              >
                <span className="h-16 w-16 rounded-full bg-black/65 backdrop-blur-xs text-white flex items-center justify-center shadow-xl">
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                </span>
              </button>
            )}

            {isSubmitting && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/70 backdrop-blur-xs px-6 text-center gap-3">
                <div className="h-10 w-10 rounded-full border-3 border-teal-400 border-t-transparent animate-spin" />
                <p className="text-xs sm:text-sm font-semibold text-white">Cifrando e enviando...</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Controles inferiores na zona do polegar */}
      <div className="shrink-0 px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))] z-20">
        <div className="w-full max-w-md mx-auto pointer-events-auto">
          {phase === 'preview' ? (
            <div className="flex items-center justify-center gap-6">
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleCloseCancel}
                  aria-label="Descartar vídeo"
                  className="h-[52px] w-[52px] rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation disabled:opacity-45"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
                <span className="text-[11px] text-white/90 drop-shadow">Apagar</span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleStopAndSendNow}
                  aria-label="Enviar vídeo"
                  className="h-[66px] w-[66px] rounded-full bg-teal-600 hover:bg-teal-500 active:scale-95 text-white flex items-center justify-center shadow-xl transition-colors cursor-pointer touch-manipulation disabled:opacity-50"
                >
                  <Send className="w-7 h-7" />
                </button>
                <span className="text-[11px] font-semibold text-teal-300 drop-shadow">Enviar</span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleRetake}
                  aria-label="Gravar novamente"
                  className="h-[52px] w-[52px] rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation disabled:opacity-45"
                >
                  <RotateCcw className="w-5 h-5" />
                </button>
                <span className="text-[11px] text-white/90 drop-shadow">Refazer</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-4 sm:gap-5">
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleCloseCancel}
                  aria-label="Cancelar gravação"
                  className="h-[52px] w-[52px] rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation disabled:opacity-45"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
                <span className="text-[11px] text-white/90 drop-shadow">Cancelar</span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  disabled={phase !== 'recording' || isSubmitting}
                  onClick={handleStopToPreview}
                  aria-label="Parar para revisar"
                  className="h-[52px] w-[52px] rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-xs disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
                <span className="text-[11px] text-white/90 drop-shadow">Revisar</span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  disabled={phase !== 'recording' || isSubmitting}
                  onClick={handleStopAndSendNow}
                  aria-label="Parar e enviar vídeo"
                  className="h-[66px] w-[66px] rounded-full bg-teal-600 hover:bg-teal-500 disabled:opacity-45 active:scale-95 text-white flex items-center justify-center shadow-xl transition-colors cursor-pointer touch-manipulation"
                >
                  <Send className="w-7 h-7" />
                </button>
                <span className="text-[11px] font-semibold text-teal-300 drop-shadow">Enviar</span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  disabled={isBusySwitching || phase === 'starting' || isSubmitting}
                  onClick={() => void handleSwitchCamera()}
                  aria-label="Trocar câmera"
                  className="h-[52px] w-[52px] rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-xs disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
                >
                  <SwitchCamera className="w-5 h-5" />
                </button>
                <span className="text-[11px] text-white/90 drop-shadow">Câmera</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
