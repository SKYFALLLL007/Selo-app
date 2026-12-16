import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Eye,
  ImagePlus,
  Mic,
  Play,
  RotateCcw,
  Send,
  Smartphone,
  Square,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import {
  compressImageForLiveFlash,
  hasTactileVibrationSupport,
  loadRecipientSecretPhoto,
  normalizeTactilePattern,
  playBase64AudioClip,
  playTactilePulse,
  saveRecipientSecretPhoto,
  summarizeTactilePattern,
  TACTILE_PRESETS,
  triggerSingleShortHaptic,
  type TactilePlaybackHandle,
} from '../lib/tactilePulse';

export interface TactilePulseSendPayload {
  patternMs: number[];
  audioB64?: string;
  audioMime?: string;
  photoB64?: string;
  photoMime?: string;
  useRecipientPhoto?: boolean;
}

interface TactilePulseModalProps {
  contactName: string;
  relayConnected: boolean;
  sending: boolean;
  onSendPulse: (payload: TactilePulseSendPayload) => Promise<boolean>;
  onRecipientPhotoChanged?: (photoB64: string) => void;
  onClose: () => void;
}

const MAX_AUDIO_CLIP_SECONDS = 6;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao ler áudio gravado.'));
    reader.readAsDataURL(blob);
  });
}

export const TactilePulseModal: React.FC<TactilePulseModalProps> = ({
  contactName,
  relayConnected,
  sending,
  onSendPulse,
  onRecipientPhotoChanged,
  onClose,
}) => {
  const [patternMs, setPatternMs] = useState<number[]>([]);
  const [isPressing, setIsPressing] = useState(false);
  const [testingIndex, setTestingIndex] = useState<number | null>(null);
  const [isTestActive, setIsTestActive] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string>('');

  // Quick audio clip (up to 6s)
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [clipSeconds, setClipSeconds] = useState(0);
  const [audioClip, setAudioClip] = useState<{ base64: string; mimeType: string; seconds: number } | null>(null);

  // Live screen photo mode
  const [photoMode, setPhotoMode] = useState<'none' | 'send-photo' | 'recipient-choice'>('none');
  const [attachedPhoto, setAttachedPhoto] = useState<{
    base64: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);
  const [recipientSecretPhoto, setRecipientSecretPhoto] = useState<string>(() =>
    loadRecipientSecretPhoto()
  );

  const pressStartAtRef = useRef<number | null>(null);
  const lastReleaseAtRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const playbackRef = useRef<TactilePlaybackHandle | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const clipTimerRef = useRef<number | null>(null);
  const sendPhotoInputRef = useRef<HTMLInputElement>(null);
  const mySecretPhotoInputRef = useRef<HTMLInputElement>(null);

  const supportInfo = useMemo(() => hasTactileVibrationSupport(), []);
  const summary = useMemo(() => summarizeTactilePattern(patternMs), [patternMs]);

  const stopClipRecorderCleanup = () => {
    if (clipTimerRef.current !== null) {
      window.clearInterval(clipTimerRef.current);
      clipTimerRef.current = null;
    }
    if (recordingStreamRef.current) {
      recordingStreamRef.current.getTracks().forEach((t) => t.stop());
      recordingStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecordingClip(false);
  };

  useEffect(() => {
    return () => {
      playbackRef.current?.cancel();
      playbackRef.current = null;
      previewAudioRef.current?.pause();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      stopClipRecorderCleanup();
    };
  }, []);

  const stopTestPlayback = () => {
    playbackRef.current?.cancel();
    playbackRef.current = null;
    previewAudioRef.current?.pause();
    previewAudioRef.current = null;
    setTestingIndex(null);
    setIsTestActive(false);
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (sending) return;
    e.preventDefault();
    stopTestPlayback();
    setStatusFeedback('');

    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture error on older WebViews
    }

    const now = performance.now();
    if (lastReleaseAtRef.current !== null && patternMs.length > 0 && patternMs.length < 30) {
      const gap = Math.round(now - lastReleaseAtRef.current);
      const clampedGap = Math.min(1200, Math.max(140, gap));
      setPatternMs((prev) => {
        if (prev.length === 0 || prev.length >= 30 || prev.length % 2 === 0) return prev;
        return normalizeTactilePattern([...prev, clampedGap]);
      });
    }

    pressStartAtRef.current = now;
    setIsPressing(true);
    triggerSingleShortHaptic(35);
  };

  const finishPress = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const startedAt = pressStartAtRef.current;
    pressStartAtRef.current = null;
    setIsPressing(false);

    if (startedAt === null) return;
    const now = performance.now();
    const holdMs = Math.min(1200, Math.max(55, Math.round(now - startedAt)));
    lastReleaseAtRef.current = now;

    setPatternMs((prev) => {
      if (prev.length >= 31) return prev;
      const next = prev.length % 2 === 1 ? [...prev, 160, holdMs] : [...prev, holdMs];
      return normalizeTactilePattern(next);
    });
  };

  const handleApplyPreset = (presetPattern: number[]) => {
    stopTestPlayback();
    setStatusFeedback('');
    lastReleaseAtRef.current = null;
    setPatternMs(normalizeTactilePattern(presetPattern));
  };

  const handleClear = () => {
    stopTestPlayback();
    setStatusFeedback('');
    pressStartAtRef.current = null;
    lastReleaseAtRef.current = null;
    setPatternMs([]);
    setAudioClip(null);
    setPhotoMode('none');
    setAttachedPhoto(null);
  };

  const handleStartClipRecording = async () => {
    if (isRecordingClip || sending) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatusFeedback('Seu aparelho não suporta gravação de áudio neste modo.');
      return;
    }

    setStatusFeedback('');
    stopTestPlayback();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      recordingStreamRef.current = stream;

      const candidateMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? candidateMimes.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime, audioBitsPerSecond: 24000 })
        : new MediaRecorder(stream);

      const chunks: BlobPart[] = [];
      const startedTs = Date.now();
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const elapsedSec = Math.max(1, Math.min(MAX_AUDIO_CLIP_SECONDS, Math.round((Date.now() - startedTs) / 1000)));
        stopClipRecorderCleanup();
        if (chunks.length === 0) return;
        const mimeType = recorder.mimeType || supportedMime || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size > 380_000) {
          setStatusFeedback('Áudio ficou muito grande; grave um toque de voz mais curto (até 6s).');
          return;
        }
        const b64 = await blobToBase64(blob);
        setAudioClip({ base64: b64, mimeType, seconds: elapsedSec });
      };

      recorder.start(200);
      setIsRecordingClip(true);
      setClipSeconds(0);
      clipTimerRef.current = window.setInterval(() => {
        setClipSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_AUDIO_CLIP_SECONDS && mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch {
      stopClipRecorderCleanup();
      setStatusFeedback('Permita o acesso ao microfone para gravar o áudio rápido.');
    }
  };

  const handleStopClipRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      stopClipRecorderCleanup();
    }
  };

  const handlePickSendPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusFeedback('');
    try {
      const compressed = await compressImageForLiveFlash(file);
      setAttachedPhoto(compressed);
      setPhotoMode('send-photo');
    } catch (err) {
      setStatusFeedback(err instanceof Error ? err.message : 'Não foi possível preparar a foto.');
    }
  };

  const handlePickMySecretPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusFeedback('');
    try {
      const compressed = await compressImageForLiveFlash(file);
      saveRecipientSecretPhoto(compressed.base64);
      setRecipientSecretPhoto(compressed.base64);
      onRecipientPhotoChanged?.(compressed.base64);
    } catch (err) {
      setStatusFeedback(err instanceof Error ? err.message : 'Não foi possível salvar a foto secreta.');
    }
  };

  const handleTestLocally = () => {
    const effectivePattern = patternMs.length > 0 ? patternMs : [160];
    stopTestPlayback();
    setStatusFeedback('');
    const handle = playTactilePulse(effectivePattern, {
      onStepChange: (vibrating, stepIndex) => {
        setIsTestActive(vibrating);
        setTestingIndex(stepIndex >= 0 ? stepIndex : null);
      },
      onComplete: () => {
        setIsTestActive(false);
        setTestingIndex(null);
      },
    });
    playbackRef.current = handle;
    if (audioClip) {
      previewAudioRef.current = playBase64AudioClip(audioClip.base64, audioClip.mimeType);
    }
    if (!handle.hardwareTriggered) {
      setStatusFeedback('Vibração indisponível neste navegador — reproduzindo pulso visual.');
    }
  };

  const hasContentToSend =
    patternMs.length > 0 ||
    audioClip !== null ||
    (photoMode === 'send-photo' && attachedPhoto !== null) ||
    photoMode === 'recipient-choice';

  const handleSubmit = async () => {
    if (!hasContentToSend || !relayConnected || sending) return;
    stopTestPlayback();
    const effectivePattern = patternMs.length > 0 ? patternMs : [160];
    const ok = await onSendPulse({
      patternMs: effectivePattern,
      ...(audioClip ? { audioB64: audioClip.base64, audioMime: audioClip.mimeType } : {}),
      ...(photoMode === 'send-photo' && attachedPhoto
        ? { photoB64: attachedPhoto.base64, photoMime: attachedPhoto.mimeType }
        : {}),
      ...(photoMode === 'recipient-choice' ? { useRecipientPhoto: true } : {}),
    });
    if (ok) {
      onClose();
    } else {
      setStatusFeedback('Não foi possível enviar agora. Verifique sua conexão.');
    }
  };

  const limitReached = patternMs.length >= 31 || summary.totalMs >= 9600;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tactile-pulse-title"
    >
      <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Waves className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              <h3
                id="tactile-pulse-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                Pulso Tátil para {contactName}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Envie ritmo de vibração, áudio rápido ou flash de foto ao vivo. Funciona até com o app fechado no Android, sem deixar histórico.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Touch Pad */}
        <div className="space-y-2">
          <button
            type="button"
            disabled={sending || limitReached}
            onPointerDown={handlePadPointerDown}
            onPointerUp={finishPress}
            onPointerCancel={finishPress}
            onContextMenu={(e) => e.preventDefault()}
            className={`relative w-full min-h-[144px] rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-2 px-4 py-4 select-none touch-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
              isPressing || isTestActive
                ? 'border-teal-600 dark:border-teal-400 bg-teal-600/15 dark:bg-teal-500/20 scale-[0.99]'
                : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 hover:border-teal-500 dark:hover:border-teal-500'
            }`}
          >
            <span
              className={`h-14 w-14 rounded-full flex items-center justify-center transition-transform ${
                isPressing || isTestActive
                  ? 'bg-teal-700 text-white scale-110 shadow-lg shadow-teal-700/30'
                  : 'bg-teal-700/10 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300'
              }`}
            >
              <Activity className="w-6 h-6" />
            </span>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {limitReached
                ? 'Limite de duração atingido'
                : isPressing
                ? 'Gravando toque...'
                : isTestActive
                ? 'Reproduzindo pulso...'
                : 'Toque ou segure aqui para pulsar'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Toque curto = pulso leve · Segurar = pulso longo
            </span>
          </button>

          {/* Rhythm Strip Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="font-medium">
                {summary.tapCount === 0
                  ? 'Nenhum toque gravado'
                  : `${summary.tapCount} ${summary.tapCount === 1 ? 'toque' : 'toques'}`}
              </span>
              <span>{(summary.totalMs / 1000).toFixed(2)} s</span>
            </div>
            <div className="min-h-[24px] flex flex-wrap items-center gap-1.5">
              {patternMs.length === 0 ? (
                <span className="text-xs text-slate-400 dark:text-slate-500">
                  Toque acima ou escolha um ritmo pronto abaixo.
                </span>
              ) : (
                patternMs.map((ms, idx) => {
                  const isPulse = idx % 2 === 0;
                  const isActiveStep = testingIndex === idx;
                  if (!isPulse) {
                    return (
                      <span
                        key={`${idx}-${ms}`}
                        className="h-1.5 rounded-full bg-slate-300 dark:bg-slate-700"
                        style={{ width: `${Math.max(8, Math.min(28, Math.round(ms / 24)))}px` }}
                        title={`Pausa de ${ms}ms`}
                      />
                    );
                  }
                  return (
                    <span
                      key={`${idx}-${ms}`}
                      className={`h-6 rounded-lg px-1.5 inline-flex items-center justify-center text-[11px] font-medium tabular-nums transition-colors ${
                        isActiveStep
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-teal-700 text-white'
                      }`}
                      style={{ minWidth: `${Math.max(26, Math.min(72, Math.round(ms / 11)))}px` }}
                    >
                      {ms}ms
                    </span>
                  );
                })
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {TACTILE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.patternMs)}
                className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Quick Audio Clip */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Áudio rápido junto ao pulso (opcional)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Até 6s · Toca direto se o contato permitir áudio ao vivo fechado.
              </p>
            </div>
            {!audioClip && !isRecordingClip && (
              <button
                type="button"
                onClick={() => void handleStartClipRecording()}
                disabled={sending}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-medium text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Gravar áudio</span>
              </button>
            )}
            {isRecordingClip && (
              <button
                type="button"
                onClick={handleStopClipRecording}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-3 py-1.5 text-xs font-medium text-white cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Parar ({clipSeconds}s/{MAX_AUDIO_CLIP_SECONDS}s)</span>
              </button>
            )}
          </div>
          {audioClip && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2">
              <span className="text-xs font-medium text-teal-700 dark:text-teal-300 tabular-nums">
                Áudio gravado ({audioClip.seconds}s)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    previewAudioRef.current?.pause();
                    previewAudioRef.current = playBase64AudioClip(audioClip.base64, audioClip.mimeType);
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Ouvir
                </button>
                <button
                  type="button"
                  onClick={() => setAudioClip(null)}
                  className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  aria-label="Remover áudio"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Optional Live Photo Flash */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3 space-y-2.5">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Foto na tela ao receber (opcional)
          </p>
          <input
            ref={sendPhotoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handlePickSendPhoto(e)}
          />
          <input
            ref={mySecretPhotoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handlePickMySecretPhoto(e)}
          />
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPhotoMode('none');
                setAttachedPhoto(null);
              }}
              className={`min-h-[38px] rounded-xl border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                photoMode === 'none'
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              Sem foto
            </button>
            <button
              type="button"
              onClick={() => sendPhotoInputRef.current?.click()}
              className={`min-h-[38px] rounded-xl border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                photoMode === 'send-photo'
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              Enviar foto
            </button>
            <button
              type="button"
              onClick={() => {
                setPhotoMode('recipient-choice');
                setAttachedPhoto(null);
              }}
              className={`min-h-[38px] rounded-xl border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                photoMode === 'recipient-choice'
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              Foto do contato
            </button>
          </div>

          {photoMode === 'send-photo' && attachedPhoto && (
            <div className="flex items-center justify-between gap-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={attachedPhoto.dataUrl}
                  alt="Prévia do flash"
                  className="h-10 w-10 rounded-lg object-cover shrink-0"
                />
                <span className="text-xs text-slate-700 dark:text-slate-200 truncate">
                  Abre na tela do contato e evapora em segundos
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAttachedPhoto(null);
                  setPhotoMode('none');
                }}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer shrink-0"
                aria-label="Remover foto"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {photoMode === 'recipient-choice' && (
            <p className="text-[11px] text-teal-700 dark:text-teal-300">
              Ao enviar, aparecerá na tela do contato a foto que ele próprio escolheu no aparelho dele.
            </p>
          )}

          {/* Local user's own secret photo preference */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {recipientSecretPhoto ? (
                <img
                  src={`data:image/jpeg;base64,${recipientSecretPhoto}`}
                  alt="Minha foto do pulso"
                  className="h-8 w-8 rounded-lg object-cover shrink-0 border border-slate-300 dark:border-slate-700"
                />
              ) : (
                <ImagePlus className="w-4 h-4 text-slate-400 shrink-0" />
              )}
              <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                {recipientSecretPhoto
                  ? 'Sua foto secreta está salva neste aparelho'
                  : 'Escolha sua foto para quando receber "Foto do contato"'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => mySecretPhotoInputRef.current?.click()}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                {recipientSecretPhoto ? 'Trocar' : 'Escolher'}
              </button>
              {recipientSecretPhoto && (
                <button
                  type="button"
                  onClick={() => {
                    saveRecipientSecretPhoto('');
                    setRecipientSecretPhoto('');
                    onRecipientPhotoChanged?.('');
                  }}
                  className="min-h-[32px] px-2 rounded-lg text-[11px] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Hardware & Fallback Note */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3 py-2 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          {supportInfo.supported ? (
            <Smartphone className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
          ) : (
            <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          <span className="text-[11px] text-slate-600 dark:text-slate-300">
            {supportInfo.supported
              ? 'Vibração ativa neste aparelho. Sem vibração, o contato vê o pulso visual discreto.'
              : 'Navegador sem vibração física (modo visual ativo para prévia).'}
          </span>
        </div>

        {statusFeedback && (
          <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
            {statusFeedback}
          </p>
        )}

        {!relayConnected && (
          <p className="text-xs font-medium text-red-700 dark:text-red-300">
            Conecte-se à Rede Local para enviar pulsos em tempo real.
          </p>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleTestLocally}
            disabled={!hasContentToSend || sending || isRecordingClip}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            <span>Testar aqui</span>
          </button>

          <button
            type="button"
            onClick={handleClear}
            disabled={!hasContentToSend || sending || isRecordingClip}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            aria-label="Limpar ritmo"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Limpar</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!hasContentToSend || !relayConnected || sending || isRecordingClip}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span>{sending ? 'Enviando...' : 'Enviar Pulso E2EE'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface TactileVisualIndicatorProps {
  peerName: string;
  vibratingNow: boolean;
  hardwareTriggered: boolean;
  hasAudio?: boolean;
  photoDataUrl?: string;
  onDismiss: () => void;
}

export const TactileVisualIndicator: React.FC<TactileVisualIndicatorProps> = ({
  peerName,
  vibratingNow,
  hardwareTriggered,
  hasAudio = false,
  photoDataUrl,
  onDismiss,
}) => {
  if (photoDataUrl) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
        onClick={onDismiss}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="relative w-full max-w-sm rounded-2xl border border-teal-500/50 bg-slate-900 p-3 shadow-2xl space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 transition-transform ${
                  vibratingNow ? 'bg-teal-500 text-white scale-110' : 'bg-teal-900 text-teal-300'
                }`}
              >
                <Waves className="w-4 h-4" />
              </span>
              <p className="text-xs font-semibold text-white truncate">
                Flash ao vivo de {peerName}
              </p>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 cursor-pointer"
              aria-label="Fechar foto ao vivo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <img
            src={photoDataUrl}
            alt={`Foto ao vivo de ${peerName}`}
            className="w-full max-h-[65dvh] rounded-xl object-contain bg-black"
          />
          <p className="text-center text-[11px] text-slate-400">
            Apaga sozinha em instantes · zero histórico salvo
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,340px)] pointer-events-auto">
      <div
        className={`rounded-2xl border px-3.5 py-2.5 shadow-xl backdrop-blur-md transition-all flex items-center justify-between gap-3 ${
          vibratingNow
            ? 'border-teal-500 bg-teal-900/95 text-white scale-[1.02]'
            : 'border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition-transform ${
              vibratingNow
                ? 'bg-white text-teal-800 scale-110'
                : 'bg-teal-700/15 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300'
            }`}
          >
            <Waves className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate">
              Pulso tátil de {peerName}
            </p>
            <p
              className={`text-[11px] truncate ${
                vibratingNow ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {hasAudio
                ? 'Reproduzindo áudio rápido · zero histórico'
                : hardwareTriggered
                ? 'Vibrando no ritmo cifrado · zero histórico'
                : 'Pulso visual discreto · zero histórico'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl transition-colors cursor-pointer shrink-0 ${
            vibratingNow
              ? 'text-white/80 hover:bg-white/15'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          aria-label="Dispensar pulso visual"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
