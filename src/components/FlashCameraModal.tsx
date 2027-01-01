import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Film,
  Loader2,
  RotateCcw,
  Square,
  SwitchCamera,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ensureNativeCameraAndAudioPermission } from '../lib/notifications';
import { isNativeCapacitorRuntime, setRelayKeepAlive } from '../lib/serverEndpoint';

const MAX_FLASH_VIDEO_MS = 20_000;
const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface FlashCameraModalProps {
  initialMode?: 'photo' | 'video';
  onCapture: (file: File) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

function formatSec(ms: number): string {
  const s = Math.min(20, Math.max(0, Math.floor(ms / 1000)));
  return `00:${String(s).padStart(2, '0')}`;
}

function pickBestFlashVideoMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const probeVideo = document.createElement('video');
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
  return supported || candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

export const FlashCameraModal: React.FC<FlashCameraModalProps> = ({
  initialMode = 'photo',
  onCapture,
  onClose,
}) => {
  const [mode, setMode] = useState<'photo' | 'video'>(initialMode);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [phase, setPhase] = useState<'starting' | 'ready' | 'recording' | 'preview' | 'error'>('starting');
  const [previewKind, setPreviewKind] = useState<'image' | 'video'>('image');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewMuted, setPreviewMuted] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [switching, setSwitching] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const activeMimeRef = useRef<string>('video/mp4');
  const capturedFileRef = useRef<File | null>(null);
  const currentDeviceIdRef = useRef<string | undefined>(undefined);
  const mountedRef = useRef<boolean>(true);
  const discardOnStopRef = useRef<boolean>(false);

  useEffect(() => {
    setRelayKeepAlive('flash-camera-modal', true);
    return () => {
      setRelayKeepAlive('flash-camera-modal', false);
    };
  }, []);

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
          // Ignore stop errors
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

  const clearPreview = useCallback(() => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    capturedFileRef.current = null;
  }, []);

  const acquireStream = useCallback(
    async (
      targetFacing: 'user' | 'environment',
      withAudio: boolean,
      avoidDeviceId?: string
    ): Promise<MediaStream> => {
      const audio: boolean | MediaTrackConstraints = withAudio
        ? {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: false,
            channelCount: 1,
          }
        : false;

      const tryGet = async (videoConstraint: MediaTrackConstraints, includeAudio: boolean) => {
        return navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: includeAudio ? audio : false,
        });
      };

      const videoCandidates: MediaTrackConstraints[] = [
        {
          facingMode: { exact: targetFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
        {
          facingMode: { exact: targetFacing },
        },
      ];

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
              videoCandidates.push({
                deviceId: { exact: picked.deviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              });
            }
          }
        } catch {
          // Ignore enumerate errors
        }
      }

      videoCandidates.push({
        facingMode: { ideal: targetFacing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      });
      videoCandidates.push({});

      for (const vc of videoCandidates) {
        try {
          return await tryGet(vc, withAudio);
        } catch {
          // Continue fallback
        }
      }
      if (withAudio) {
        // Fallback without microphone if audio permission was denied
        for (const vc of videoCandidates) {
          try {
            return await tryGet(vc, false);
          } catch {
            // Continue fallback
          }
        }
      }
      throw new Error('Não foi possível acessar a câmera neste aparelho.');
    },
    []
  );

  const openCamera = useCallback(
    async (targetFacing: 'user' | 'environment', targetMode: 'photo' | 'video', avoidId?: string) => {
      stopTracks();
      clearPreview();
      setErrorMsg('');
      setElapsedMs(0);
      setPhase('starting');

      try {
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
          throw new Error('Câmera indisponível neste navegador.');
        }
        if (isNativeCapacitorRuntime()) {
          await ensureNativeCameraAndAudioPermission();
        }
        const stream = await acquireStream(targetFacing, targetMode === 'video', avoidId);
        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const vTrack = stream.getVideoTracks()[0];
        const settings = vTrack?.getSettings?.();
        currentDeviceIdRef.current = settings?.deviceId;
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          await liveVideoRef.current.play().catch(() => undefined);
        }
        setPhase('ready');
      } catch (err) {
        if (!mountedRef.current) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Permita o acesso à câmera para gravar o Flash.'
        );
        setPhase('error');
      }
    },
    [acquireStream, clearPreview, stopTracks]
  );

  useEffect(() => {
    mountedRef.current = true;
    void openCamera(facingMode, mode);
    return () => {
      mountedRef.current = false;
      discardOnStopRef.current = true;
      stopTracks();
      clearPreview();
    };
    // Intentionally run once on mount; mode/camera switches call openCamera explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-attach live stream when returning to video element
  useEffect(() => {
    if ((phase === 'ready' || phase === 'recording') && liveVideoRef.current && streamRef.current) {
      if (liveVideoRef.current.srcObject !== streamRef.current) {
        liveVideoRef.current.srcObject = streamRef.current;
      }
      void liveVideoRef.current.play().catch(() => undefined);
    }
  }, [phase]);

  const handleSwitchMode = (nextMode: 'photo' | 'video') => {
    if (nextMode === mode || phase === 'recording' || publishing) return;
    setMode(nextMode);
    if (phase === 'ready' || phase === 'error') {
      void openCamera(facingMode, nextMode);
    }
  };

  const handleSwitchCamera = async () => {
    if (switching || phase !== 'ready') return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setSwitching(true);
    setFacingMode(nextFacing);
    await openCamera(nextFacing, mode, currentDeviceIdRef.current);
    if (mountedRef.current) setSwitching(false);
  };

  const handleTakePhoto = async () => {
    const videoEl = liveVideoRef.current;
    if (!videoEl || phase !== 'ready') return;
    const w = videoEl.videoWidth || 1280;
    const h = videoEl.videoHeight || 720;
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    const dstW = Math.max(1, Math.round(w * scale));
    const dstH = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setErrorMsg('Não foi possível capturar a foto.');
      return;
    }
    ctx.drawImage(videoEl, 0, 0, dstW, dstH);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.86)
    );
    if (!blob) {
      setErrorMsg('Falha ao salvar a foto capturada.');
      return;
    }
    const file = new File([blob], `selo-flash-${Date.now()}.jpg`, { type: 'image/jpeg' });
    capturedFileRef.current = file;
    const url = URL.createObjectURL(blob);
    stopTracks();
    setPreviewKind('image');
    setPreviewUrl(url);
    setPhase('preview');
  };

  const stopRecording = useCallback(() => {
    clearTimer();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore
      }
    }
  }, [clearTimer]);

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (!stream || phase !== 'ready') return;
    if (typeof MediaRecorder === 'undefined') {
      setErrorMsg('Gravação de vídeo não suportada neste aparelho.');
      return;
    }

    chunksRef.current = [];
    discardOnStopRef.current = false;
    setErrorMsg('');

    const preferredMime = pickBestFlashVideoMime();
    let recorder: MediaRecorder;
    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, videoBitsPerSecond: 1_500_000 })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        setErrorMsg('Não foi possível iniciar a gravação de vídeo.');
        return;
      }
    }

    activeMimeRef.current = recorder.mimeType || preferredMime || 'video/webm';
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };
    recorder.onstop = () => {
      clearTimer();
      recorderRef.current = null;
      if (!mountedRef.current || discardOnStopRef.current) return;
      const chunks = chunksRef.current;
      chunksRef.current = [];
      if (chunks.length === 0) {
        setErrorMsg('O vídeo ficou vazio. Tente gravar novamente.');
        setPhase('ready');
        return;
      }
      const rawMime = (activeMimeRef.current || 'video/webm').split(';')[0].trim().toLowerCase();
      const baseMime =
        rawMime === 'video/mp4' || rawMime === 'video/quicktime' ? 'video/mp4' : 'video/webm';
      const ext = baseMime === 'video/mp4' ? '.mp4' : '.webm';
      const blob = new Blob(chunks, { type: baseMime });
      const file = new File([blob], `selo-flash-${Date.now()}${ext}`, { type: baseMime });
      capturedFileRef.current = file;
      const url = URL.createObjectURL(blob);
      stopTracks();
      setPreviewKind('video');
      setPreviewUrl(url);
      setPreviewMuted(false);
      setPhase('preview');
    };
    recorder.onerror = () => {
      clearTimer();
      setErrorMsg('Erro durante a gravação do vídeo.');
      setPhase('ready');
    };

    recorderRef.current = recorder;
    startedAtRef.current = performance.now();
    setElapsedMs(0);
    setPhase('recording');
    recorder.start(250);

    timerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - startedAtRef.current;
      setElapsedMs(Math.min(MAX_FLASH_VIDEO_MS, elapsed));
      if (elapsed >= MAX_FLASH_VIDEO_MS) {
        stopRecording();
      }
    }, 100);
  };

  const handlePublish = async () => {
    const file = capturedFileRef.current;
    if (!file || publishing) return;
    setPublishing(true);
    setErrorMsg('');
    try {
      const res = await onCapture(file);
      if (res.ok) {
        onClose();
      } else {
        setErrorMsg(res.error || 'Não foi possível publicar o Flash.');
        setPublishing(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível publicar o Flash.');
      setPublishing(false);
    }
  };

  const handleRetake = () => {
    if (publishing) return;
    void openCamera(facingMode, mode);
  };

  const handleClose = () => {
    discardOnStopRef.current = true;
    stopTracks();
    clearPreview();
    onClose();
  };

  const recProgressPct = Math.min(100, Math.round((elapsedMs / MAX_FLASH_VIDEO_MS) * 1000) / 10);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Câmera do Flash"
      className="fixed inset-0 z-[95] bg-black flex flex-col select-none"
    >
      {/* Top bar */}
      <div className="absolute top-0 inset-x-0 z-20 p-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 via-black/30 to-transparent">
        <button
          type="button"
          onClick={handleClose}
          disabled={publishing}
          aria-label="Fechar câmera"
          className="h-10 w-10 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>

        {phase === 'recording' ? (
          <div className="inline-flex items-center gap-2 rounded-full bg-red-600/90 px-3.5 py-1.5 text-xs font-semibold text-white tabular-nums">
            <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
            <span>{formatSec(elapsedMs)} / 00:20</span>
          </div>
        ) : phase === 'preview' ? (
          <span className="text-sm font-semibold text-white">Pré-visualização do Flash</span>
        ) : (
          <span className="text-sm font-semibold text-white">Novo Flash</span>
        )}

        {phase === 'preview' && previewKind === 'video' ? (
          <button
            type="button"
            onClick={() => setPreviewMuted((v) => !v)}
            aria-label={previewMuted ? 'Ativar som' : 'Silenciar vídeo'}
            className="h-10 w-10 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
          >
            {previewMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        ) : phase === 'ready' ? (
          <button
            type="button"
            onClick={() => void handleSwitchCamera()}
            disabled={switching}
            aria-label="Trocar câmera"
            title="Trocar câmera"
            className="h-10 w-10 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <SwitchCamera className="w-5 h-5" />
          </button>
        ) : (
          <div className="h-10 w-10" />
        )}
      </div>

      {/* Recording progress bar */}
      {phase === 'recording' && (
        <div className="absolute top-0 inset-x-0 z-30 h-1 bg-white/25">
          <div className="h-full bg-red-500 transition-none" style={{ width: `${recProgressPct}%` }} />
        </div>
      )}

      {/* Main viewfinder / preview */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
        {phase === 'starting' && (
          <div className="flex flex-col items-center gap-2 text-white/80 z-10">
            <Loader2 className="w-8 h-8 animate-spin text-teal-400" />
            <span className="text-xs">Abrindo câmera...</span>
          </div>
        )}

        {phase === 'error' && (
          <div className="px-6 text-center text-white space-y-3 z-10 max-w-sm">
            <p className="text-sm text-red-300">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void openCamera(facingMode, mode)}
              className="rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {(phase === 'ready' || phase === 'recording') && (
          <video
            ref={liveVideoRef}
            autoPlay
            playsInline
            muted
            controls={false}
            disablePictureInPicture
            disableRemotePlayback
            poster={TRANSPARENT_POSTER}
            className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />
        )}

        {phase === 'preview' && previewUrl && previewKind === 'image' && (
          <img
            src={previewUrl}
            alt="Pré-visualização da foto do Flash"
            className="w-full h-full object-contain"
          />
        )}

        {phase === 'preview' && previewUrl && previewKind === 'video' && (
          <video
            src={previewUrl}
            autoPlay
            loop
            playsInline
            muted={previewMuted}
            controls={false}
            disablePictureInPicture
            disableRemotePlayback
            poster={TRANSPARENT_POSTER}
            className="w-full h-full object-contain"
          />
        )}

        {errorMsg && phase !== 'error' && (
          <div className="absolute bottom-28 inset-x-4 z-20 flex justify-center">
            <div className="rounded-xl bg-red-600/90 px-3.5 py-2 text-xs font-medium text-white shadow-lg text-center">
              {errorMsg}
            </div>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="absolute bottom-0 inset-x-0 z-20 pb-7 pt-5 px-5 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
        {phase === 'preview' ? (
          <div className="flex items-center justify-center gap-3 max-w-sm mx-auto">
            <button
              type="button"
              onClick={handleRetake}
              disabled={publishing}
              className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Refazer</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePublish()}
              disabled={publishing}
              className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {publishing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Publicando...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Publicar Flash</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            {/* Mode toggle */}
            {phase !== 'recording' && (
              <div className="inline-flex items-center gap-1 rounded-full bg-black/55 border border-white/15 p-1">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('photo')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'photo' ? 'bg-white text-slate-900' : 'text-white/80 hover:text-white'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Foto</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('video')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'video' ? 'bg-white text-slate-900' : 'text-white/80 hover:text-white'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Vídeo (20s)</span>
                </button>
              </div>
            )}

            {/* Shutter button */}
            {phase === 'recording' ? (
              <button
                type="button"
                onClick={stopRecording}
                aria-label="Parar gravação"
                className="h-20 w-20 rounded-full border-4 border-white flex items-center justify-center bg-black/30 cursor-pointer active:scale-95 transition-transform"
              >
                <Square className="w-8 h-8 fill-red-500 text-red-500 rounded-sm" />
              </button>
            ) : mode === 'photo' ? (
              <button
                type="button"
                onClick={() => void handleTakePhoto()}
                disabled={phase !== 'ready'}
                aria-label="Tirar foto"
                className="h-20 w-20 rounded-full border-4 border-white flex items-center justify-center bg-white/15 cursor-pointer disabled:opacity-40 active:scale-95 transition-transform"
              >
                <span className="h-14 w-14 rounded-full bg-white" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartRecording}
                disabled={phase !== 'ready'}
                aria-label="Gravar vídeo"
                className="h-20 w-20 rounded-full border-4 border-white flex items-center justify-center bg-white/15 cursor-pointer disabled:opacity-40 active:scale-95 transition-transform"
              >
                <span className="h-14 w-14 rounded-full bg-red-500" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
