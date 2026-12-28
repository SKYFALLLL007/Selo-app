import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  FileText,
  Film,
  Flame,
  Image as ImageIcon,
  Lock,
  Maximize2,
  Pause,
  Play,
  Volume2,
  X,
} from 'lucide-react';
import { saveBlobToDevice } from '../lib/fileDownload';
import { loadAttachmentBlob } from '../lib/fileStore';
import { formatFileSize, isPreviewableImageMime, sanitizeFileName } from '../lib/wirePayload';
import type { ChatMessage } from '../types';

interface AttachmentBubbleProps {
  message: ChatMessage;
  isOutgoing: boolean;
  onConsumeViewOnce?: (message: ChatMessage) => void;
  onMediaLoaded?: () => void;
}

export const SAFE_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
  'audio/opus',
  'audio/flac',
]);

export const SAFE_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'video/x-matroska',
  'video/3gpp',
  'video/x-m4v',
]);

const VIDEO_EXT_RE = /\.(mp4|webm|ogg|ogv|mov|m4v|3gp|mkv)$/i;

export function isSafeVideoAttachment(mimeType: string, fileName?: string): boolean {
  const baseMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (SAFE_VIDEO_MIMES.has(baseMime)) return true;
  if ((!baseMime || baseMime === 'application/octet-stream') && fileName) {
    return VIDEO_EXT_RE.test(fileName.trim());
  }
  return false;
}

const WAVEFORM_BAR_CLASSES = [
  'h-1',
  'h-2',
  'h-3.5',
  'h-2.5',
  'h-5',
  'h-3',
  'h-2',
  'h-6',
  'h-3.5',
  'h-4',
  'h-6',
  'h-3',
  'h-4',
  'h-5',
  'h-2.5',
  'h-3.5',
  'h-4.5',
  'h-2.5',
  'h-3',
  'h-2',
  'h-1',
];

function formatAudioSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const AttachmentBubble: React.FC<AttachmentBubbleProps> = ({
  message,
  isOutgoing,
  onConsumeViewOnce,
  onMediaLoaded,
}) => {
  const attachment = message.attachment;
  const isViewOnce = Boolean(attachment?.viewOnce || message.viewOnce);
  const isAlreadyViewed = Boolean(attachment?.isViewed || message.isViewed);

  const [blob, setBlob] = useState<Blob | null>(null);
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [loadingBlob, setLoadingBlob] = useState(!isAlreadyViewed);
  const [downloadSaved, setDownloadSaved] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // WhatsApp-style capsule audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);

  // View-once active viewing state
  const [viewingOnceOpen, setViewingOnceOpen] = useState(false);
  const ephemeralAudioRef = useRef<HTMLAudioElement | null>(null);
  const ephemeralVideoRef = useRef<HTMLVideoElement | null>(null);

  // Inline video player state
  const inlineVideoRef = useRef<HTMLVideoElement | null>(null);
  const [videoPlaybackError, setVideoPlaybackError] = useState(false);
  const [videoZoomOpen, setVideoZoomOpen] = useState(false);

  // Circular video-note player state
  const videoNoteRef = useRef<HTMLVideoElement | null>(null);
  const [isVideoNotePlaying, setIsVideoNotePlaying] = useState(false);
  const [videoNoteCurrentTime, setVideoNoteCurrentTime] = useState(0);
  const [videoNoteDuration, setVideoNoteDuration] = useState(0);
  const [videoFallbackMime, setVideoFallbackMime] = useState<string | null>(null);
  const videoFallbackTriedRef = useRef(false);

  // Telegram-style fullscreen photo zoom lightbox state
  const [imageZoomOpen, setImageZoomOpen] = useState(false);

  useEffect(() => {
    if (!imageZoomOpen && !videoZoomOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setImageZoomOpen(false);
        setVideoZoomOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [imageZoomOpen, videoZoomOpen]);

  const inferVideoMime = (mime?: string, fileName?: string): string => {
    const clean = (mime || '').split(';')[0].trim().toLowerCase();
    if (clean.startsWith('video/')) return clean;
    const lower = (fileName || '').toLowerCase();
    if (lower.endsWith('.mp4') || lower.endsWith('.m4v') || lower.endsWith('.mov')) {
      return 'video/mp4';
    }
    if (lower.endsWith('.ogv') || lower.endsWith('.ogg')) return 'video/ogg';
    return 'video/webm';
  };

  useEffect(() => {
    videoFallbackTriedRef.current = false;
    setVideoFallbackMime(null);
    setVideoPlaybackError(false);
    setIsVideoNotePlaying(false);
    setVideoNoteCurrentTime(0);
    setVideoNoteDuration(0);
  }, [message.id]);

  useEffect(() => {
    if (isAlreadyViewed && !isOutgoing) {
      setBlob(null);
      setObjectUrl('');
      setLoadingBlob(false);
      return;
    }

    let active = true;
    let url = '';
    setLoadingBlob(true);
    loadAttachmentBlob(message.id)
      .then((loaded) => {
        if (!active) return;
        setBlob(loaded);
        if (loaded) {
          const attMime = (attachment?.mimeType || '').split(';')[0].trim().toLowerCase();
          const attName = attachment?.name || '';
          const looksVideo = isSafeVideoAttachment(attMime, attName);
          let playBlob = loaded;
          if (looksVideo) {
            const desiredMime =
              videoFallbackMime ||
              (loaded.type && loaded.type.startsWith('video/')
                ? loaded.type.split(';')[0].trim().toLowerCase()
                : inferVideoMime(attMime, attName));
            if (loaded.type !== desiredMime) {
              playBlob = new Blob([loaded], { type: desiredMime });
            }
          }
          url = URL.createObjectURL(playBlob);
          setObjectUrl(url);
        }
      })
      .finally(() => {
        if (active) setLoadingBlob(false);
      });

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [message.id, isAlreadyViewed, isOutgoing, attachment?.mimeType, attachment?.name, videoFallbackMime]);

  useEffect(() => {
    if (objectUrl && onMediaLoaded) {
      onMediaLoaded();
    }
  }, [objectUrl, onMediaLoaded]);

  const baseMime = (attachment?.mimeType || '').split(';')[0].trim().toLowerCase();
  const safeName = attachment ? sanitizeFileName(attachment.name) : '';
  const isImage = Boolean(attachment) && isPreviewableImageMime(baseMime);
  const isAudio = Boolean(attachment) && SAFE_AUDIO_MIMES.has(baseMime);
  const isVideo = Boolean(attachment) && !isImage && !isAudio && isSafeVideoAttachment(baseMime, safeName);
  const isVideoNote =
    isVideo && (Boolean(attachment?.isVideoNote) || /^selo-videonote-/i.test(safeName));

  if (!attachment) return null;

  const handleDownload = async () => {
    if (!blob || isViewOnce || downloading) return;
    setDownloading(true);
    try {
      const res = await saveBlobToDevice(
        blob,
        safeName,
        blob.type || attachment.mimeType || 'application/octet-stream'
      );
      if (res.ok) {
        setDownloadSaved(true);
        window.setTimeout(() => setDownloadSaved(false), 2200);
      }
    } finally {
      setDownloading(false);
    }
  };

  const toggleAudioPlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const toggleVideoNotePlay = () => {
    const el = videoNoteRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.ended) {
        try {
          el.currentTime = 0;
        } catch {
          // Ignore seek reset error
        }
      }
      void el.play().catch(() => {
        if (!videoFallbackTriedRef.current) {
          videoFallbackTriedRef.current = true;
          const curMime = (videoFallbackMime || baseMime || '').toLowerCase();
          setVideoFallbackMime(curMime.includes('mp4') ? 'video/webm' : 'video/mp4');
        } else {
          setVideoPlaybackError(true);
        }
      });
    } else {
      el.pause();
    }
  };

  const handleWaveformSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(audioDuration) || audioDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * audioDuration;
    setAudioCurrentTime(el.currentTime);
  };

  const handleCloseAndDestroyViewOnce = () => {
    if (ephemeralAudioRef.current) {
      ephemeralAudioRef.current.pause();
    }
    if (ephemeralVideoRef.current) {
      ephemeralVideoRef.current.pause();
    }
    setViewingOnceOpen(false);
    if (!isOutgoing && onConsumeViewOnce) {
      onConsumeViewOnce(message);
    }
  };

  // 1. VIEW ONCE - ALREADY CONSUMED & DESTROYED
  if (isViewOnce && isAlreadyViewed) {
    return (
      <div
        className={`rounded-2xl border px-3.5 py-2.5 text-xs flex items-center gap-2.5 select-none ${
          isOutgoing
            ? 'border-white/20 bg-teal-800/50 text-teal-100'
            : 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400'
        }`}
      >
        <div
          className={`h-7 w-7 rounded-xl flex items-center justify-center shrink-0 ${
            isOutgoing ? 'bg-white/10 text-teal-200' : 'bg-slate-200 dark:bg-slate-800 text-slate-400'
          }`}
        >
          <Flame className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold truncate">
            {isImage
              ? 'Foto de visualização única'
              : isAudio
              ? 'Áudio de visualização única'
              : isVideo
              ? 'Vídeo de visualização única'
              : 'Mídia de visualização única'}
          </p>
          <p className="text-[11px] opacity-80">
            {isOutgoing ? 'Visualizada e autodestruída pelo destinatário' : 'Visualizada e autodestruída permanentemente'}
          </p>
        </div>
      </div>
    );
  }

  // 2. VIEW ONCE - INCOMING UNOPENED (SEALED 1X CARD)
  if (isViewOnce && !isOutgoing) {
    return (
      <>
        <div className="rounded-2xl border border-teal-500/30 dark:border-teal-500/40 bg-teal-50/70 dark:bg-teal-950/40 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-teal-900 dark:text-teal-200 font-semibold text-xs">
              <span className="h-5 px-1.5 rounded-full bg-teal-600 text-white font-bold text-[10px] flex items-center justify-center">
                1x
              </span>
              <span>
                {isImage
                  ? 'Foto de visualização única'
                  : isAudio
                  ? 'Áudio de visualização única'
                  : isVideo
                  ? 'Vídeo de visualização única'
                  : 'Mídia de visualização única'}
              </span>
            </div>
            <span className="text-[11px] text-teal-700 dark:text-teal-400 font-medium flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              <span>Autodestrutivo</span>
            </span>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Esta mídia se apagará permanentemente logo após você {isAudio ? 'escutar' : isVideo ? 'assistir' : 'abrir'}.
          </p>

          <button
            type="button"
            onClick={() => setViewingOnceOpen(true)}
            disabled={loadingBlob || !blob}
            className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold px-3 py-2 cursor-pointer transition-colors disabled:opacity-50"
          >
            {loadingBlob ? (
              <span>Carregando mídia...</span>
            ) : isImage ? (
              <>
                <Eye className="w-4 h-4" />
                <span>Toque para ver a foto (1x)</span>
              </>
            ) : isAudio ? (
              <>
                <Volume2 className="w-4 h-4" />
                <span>Toque para escutar o áudio (1x)</span>
              </>
            ) : isVideo ? (
              <>
                <Film className="w-4 h-4" />
                <span>Toque para assistir o vídeo (1x)</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>Abrir mídia efêmera (1x)</span>
              </>
            )}
          </button>
        </div>

        {/* EPHEMERAL FULL VIEW MODAL */}
        {viewingOnceOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-slate-950 p-5 text-white space-y-4 shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <span className="h-5 px-1.5 rounded-full bg-teal-500 text-slate-950 font-bold text-[10px] flex items-center justify-center">
                    1x
                  </span>
                  <span className="text-sm font-semibold text-teal-300">
                    Visualização Única em Andamento
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCloseAndDestroyViewOnce}
                  className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                >
                  <X className="w-4 h-4" />
                  <span>Fechar e Destruir</span>
                </button>
              </div>

              {isImage && objectUrl ? (
                <div className="flex flex-col items-center justify-center max-h-[65dvh] overflow-hidden rounded-2xl bg-black/60 p-2">
                  <img
                    src={objectUrl}
                    alt="Foto efêmera"
                    className="max-h-[60dvh] w-auto object-contain rounded-xl select-none"
                    referrerPolicy="no-referrer"
                    onContextMenu={(e) => e.preventDefault()}
                  />
                </div>
              ) : isAudio && objectUrl ? (
                <div className="p-6 rounded-2xl bg-white/5 border border-white/10 space-y-4 text-center">
                  <div className="h-16 w-16 mx-auto rounded-full bg-teal-500/20 text-teal-400 flex items-center justify-center">
                    <Volume2 className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-white">Mensagem de Áudio Única</h4>
                    <p className="text-xs text-slate-400 mt-1">
                      Será autodestruída assim que a reprodução for concluída.
                    </p>
                  </div>
                  <audio
                    ref={ephemeralAudioRef}
                    src={objectUrl}
                    controls
                    autoPlay
                    onEnded={handleCloseAndDestroyViewOnce}
                    className="w-full"
                  />
                </div>
              ) : isVideo && objectUrl ? (
                <div className="flex flex-col items-center justify-center max-h-[65dvh] overflow-hidden rounded-2xl bg-black p-1">
                  <video
                    ref={ephemeralVideoRef}
                    src={objectUrl}
                    controls
                    autoPlay
                    playsInline
                    controlsList="nodownload"
                    onEnded={handleCloseAndDestroyViewOnce}
                    onContextMenu={(e) => e.preventDefault()}
                    className="max-h-[60dvh] w-full rounded-xl bg-black object-contain"
                  />
                </div>
              ) : (
                <p className="text-center text-sm text-slate-300 py-6">Mídia carregada.</p>
              )}

              <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-white/10">
                <span className="flex items-center gap-1.5 text-amber-400">
                  <Flame className="w-4 h-4" />
                  <span>Ao fechar, o arquivo será apagado do aparelho para sempre.</span>
                </span>
                <button
                  type="button"
                  onClick={handleCloseAndDestroyViewOnce}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Destruir Agora
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  // 3. VIEW ONCE - OUTGOING PENDING
  if (isViewOnce && isOutgoing) {
    return (
      <div className="space-y-2">
        <div className="rounded-2xl border border-white/20 bg-teal-800/60 p-3 text-xs text-white space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold">
              <span className="h-4 px-1 rounded-full bg-white text-teal-900 font-bold text-[9px] flex items-center justify-center">
                1x
              </span>
              <span>
                {isImage
                  ? 'Foto de visualização única'
                  : isAudio
                  ? 'Áudio de visualização única'
                  : isVideo
                  ? 'Vídeo de visualização única'
                  : 'Mídia de visualização única'}
              </span>
            </div>
            <span className="text-[11px] text-teal-200 flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-amber-300" />
              <span>Autodestrutivo</span>
            </span>
          </div>

          <p className="text-[11px] text-teal-100/90 leading-relaxed">
            Enviada. Será destruída assim que o contato abrir pela primeira vez.
          </p>

          {isImage && objectUrl && (
            <div className="relative rounded-xl overflow-hidden border border-white/10 bg-black/20 max-h-48">
              <img
                src={objectUrl}
                alt={safeName}
                className="max-h-48 w-full object-contain filter blur-[1px] opacity-75"
              />
              <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                <span className="px-2 py-1 rounded-lg bg-black/60 text-white text-[11px] font-medium backdrop-blur-xs">
                  Cópia efêmera do remetente
                </span>
              </div>
            </div>
          )}

          {isVideo && objectUrl && (
            <div className="rounded-xl overflow-hidden border border-white/10 bg-black">
              <video
                src={objectUrl}
                controls
                playsInline
                preload="metadata"
                onContextMenu={(e) => e.preventDefault()}
                className="max-h-48 w-full object-contain bg-black"
              />
            </div>
          )}

          {isAudio && objectUrl && (
            <audio controls src={objectUrl} className="w-full max-w-[260px] h-9" />
          )}
        </div>
      </div>
    );
  }

  // 4. REGULAR ATTACHMENTS (PERSISTENT / NORMAL FILES & PHOTOS)


  return (
    <div className="space-y-2.5">
      {isImage && objectUrl ? (
        <div className="relative inline-block rounded-2xl overflow-hidden shadow-sm border border-black/10 dark:border-white/10 max-w-[260px] sm:max-w-[310px]">
          <img
            src={objectUrl}
            alt={safeName}
            onLoad={() => onMediaLoaded?.()}
            onClick={() => setImageZoomOpen(true)}
            className="block max-h-80 w-auto max-w-full object-cover cursor-pointer"
            referrerPolicy="no-referrer"
          />
          {blob && (
            <button
              type="button"
              disabled={downloading}
              onClick={(e) => {
                e.stopPropagation();
                void handleDownload();
              }}
              title="Baixar foto"
              aria-label="Baixar foto"
              className="absolute bottom-2 right-2 h-8 w-8 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-xs flex items-center justify-center shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {downloadSaved ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Download className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      ) : isVideoNote && objectUrl ? (
        <div className="relative inline-flex items-center justify-center">
          <div className="relative w-[248px] h-[248px] sm:w-[276px] sm:h-[276px] flex items-center justify-center">
            {(() => {
              const r = 114;
              const c = 2 * Math.PI * r;
              const progress =
                videoNoteDuration > 0
                  ? Math.min(1, Math.max(0, videoNoteCurrentTime / videoNoteDuration))
                  : 0;
              return (
                <svg
                  viewBox="0 0 240 240"
                  className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none z-10"
                  aria-hidden="true"
                >
                  <circle
                    cx="120"
                    cy="120"
                    r={r}
                    fill="none"
                    stroke="rgba(20,184,166,0.22)"
                    strokeWidth="3.5"
                  />
                  {(isVideoNotePlaying || videoNoteCurrentTime > 0) && (
                    <circle
                      cx="120"
                      cy="120"
                      r={r}
                      fill="none"
                      stroke="#14b8a6"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={c}
                      strokeDashoffset={c * (1 - progress)}
                    />
                  )}
                </svg>
              );
            })()}

            <div
              onClick={toggleVideoNotePlay}
              role="button"
              tabIndex={0}
              aria-label={isVideoNotePlaying ? 'Pausar vídeo circular' : 'Reproduzir vídeo circular'}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleVideoNotePlay();
                }
              }}
              className="relative w-[92%] h-[92%] rounded-full overflow-hidden bg-black shadow-md border border-black/15 dark:border-white/15 cursor-pointer select-none"
            >
              {videoPlaybackError ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-5 text-center bg-slate-900 text-slate-300 text-xs gap-2.5">
                  <span>Vídeo indisponível neste player.</span>
                  {blob && (
                    <button
                      type="button"
                      disabled={downloading}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDownload();
                      }}
                      className="min-h-[34px] inline-flex items-center gap-1.5 rounded-full bg-teal-600 hover:bg-teal-500 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar vídeo</span>
                    </button>
                  )}
                </div>
              ) : (
                <video
                  ref={videoNoteRef}
                  src={objectUrl}
                  playsInline
                  preload="auto"
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) {
                      setVideoNoteDuration(d);
                    }
                    onMediaLoaded?.();
                  }}
                  onDurationChange={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) setVideoNoteDuration(d);
                  }}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime;
                    setVideoNoteCurrentTime(t);
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) {
                      setVideoNoteDuration(d);
                    } else if (t > videoNoteDuration) {
                      setVideoNoteDuration(t);
                    }
                  }}
                  onPlay={() => setIsVideoNotePlaying(true)}
                  onPause={() => setIsVideoNotePlaying(false)}
                  onEnded={() => {
                    setIsVideoNotePlaying(false);
                    setVideoNoteCurrentTime(0);
                  }}
                  onError={() => {
                    if (!videoFallbackTriedRef.current && blob) {
                      videoFallbackTriedRef.current = true;
                      const curMime = (videoFallbackMime || baseMime || '').toLowerCase();
                      setVideoFallbackMime(curMime.includes('mp4') ? 'video/webm' : 'video/mp4');
                      return;
                    }
                    setVideoPlaybackError(true);
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  className="w-full h-full object-cover"
                />
              )}

              {!isVideoNotePlaying && !videoPlaybackError && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors">
                  <span className="h-12 w-12 rounded-full bg-black/60 backdrop-blur-xs text-white flex items-center justify-center shadow-md">
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  </span>
                </div>
              )}

              {!videoPlaybackError && (
                <span className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-black/65 text-white text-[11px] font-medium tabular-nums backdrop-blur-xs pointer-events-none">
                  {formatAudioSeconds(
                    isVideoNotePlaying || videoNoteCurrentTime > 0
                      ? videoNoteCurrentTime
                      : videoNoteDuration
                  )}
                </span>
              )}
            </div>
          </div>

          {blob && (
            <button
              type="button"
              disabled={downloading}
              onClick={(e) => {
                e.stopPropagation();
                void handleDownload();
              }}
              title="Baixar vídeo"
              aria-label="Baixar vídeo"
              className="absolute bottom-1 right-1 z-20 h-8 w-8 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {downloadSaved ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Download className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      ) : isVideo && objectUrl ? (
        <div className="relative inline-block w-[250px] sm:w-[290px] max-w-full rounded-2xl overflow-hidden bg-black shadow-sm border border-black/10 dark:border-white/10">
          {!videoPlaybackError && (
            <div className="absolute top-2 right-2 z-10 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (inlineVideoRef.current) {
                    inlineVideoRef.current.pause();
                  }
                  setVideoZoomOpen(true);
                }}
                title="Ampliar vídeo"
                aria-label="Ampliar vídeo"
                className="h-8 w-8 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-xs flex items-center justify-center shadow-sm transition-colors cursor-pointer"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
              {blob && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  title="Baixar vídeo"
                  aria-label="Baixar vídeo"
                  className="h-8 w-8 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-xs flex items-center justify-center shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  {downloadSaved ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>
          )}

          {videoPlaybackError ? (
            <div className="p-4 bg-slate-900 text-center space-y-2">
              <p className="text-xs text-slate-300 leading-relaxed">
                Não foi possível reproduzir este formato direto no chat. Use o botão baixar para abrir no celular.
              </p>
              {blob && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar vídeo ({formatFileSize(attachment.size)})</span>
                </button>
              )}
            </div>
          ) : (
            <video
              ref={inlineVideoRef}
              src={objectUrl}
              controls
              playsInline
              preload="metadata"
              controlsList="nodownload"
              onLoadedMetadata={() => onMediaLoaded?.()}
              onError={() => setVideoPlaybackError(true)}
              onContextMenu={(e) => e.preventDefault()}
              className="block w-full max-h-[380px] bg-black object-contain"
            />
          )}
        </div>
      ) : isAudio && objectUrl ? (
        <div className="flex items-center gap-2">
          <audio
            ref={audioRef}
            src={objectUrl}
            preload="metadata"
            className="hidden"
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              if (el.duration === Infinity) {
                el.currentTime = 1e101;
                el.ontimeupdate = () => {
                  el.ontimeupdate = null;
                  if (Number.isFinite(el.duration)) {
                    setAudioDuration(el.duration);
                  }
                  el.currentTime = 0;
                };
              } else if (Number.isFinite(el.duration)) {
                setAudioDuration(el.duration);
              }
            }}
            onDurationChange={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setAudioDuration(d);
            }}
            onTimeUpdate={(e) => {
              setAudioCurrentTime(e.currentTarget.currentTime);
            }}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => {
              setIsPlaying(false);
              setAudioCurrentTime(0);
            }}
          />

          <div className="flex items-center gap-2.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-2 shadow-sm min-w-[244px] sm:min-w-[270px] max-w-[300px]">
            <button
              type="button"
              onClick={toggleAudioPlay}
              aria-label={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
              className="h-9 w-9 rounded-full bg-slate-800 hover:bg-slate-900 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <div
              role="slider"
              aria-label="Progresso do áudio"
              aria-valuemin={0}
              aria-valuemax={Math.round(audioDuration)}
              aria-valuenow={Math.round(audioCurrentTime)}
              tabIndex={0}
              onClick={handleWaveformSeek}
              className="flex-1 h-7 flex items-center justify-between gap-[2.5px] cursor-pointer select-none px-1"
            >
              {WAVEFORM_BAR_CLASSES.map((heightCls, idx) => {
                const progress =
                  audioDuration > 0 ? Math.min(1, Math.max(0, audioCurrentTime / audioDuration)) : 0;
                const activeBars = Math.round(progress * WAVEFORM_BAR_CLASSES.length);
                const filled = idx < activeBars;
                return (
                  <span
                    key={idx}
                    className={`w-[2.5px] rounded-full transition-colors duration-100 ${heightCls} ${
                      filled ? 'bg-slate-800 dark:bg-white' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  />
                );
              })}
            </div>

            <span className="text-xs font-medium tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
              {formatAudioSeconds(isPlaying || audioCurrentTime > 0 ? audioCurrentTime : audioDuration)}
            </span>

            <Volume2 className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0 mr-1" />
          </div>

          {blob && (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              title="Baixar áudio"
              aria-label="Baixar áudio"
              className="h-9 w-9 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-xs transition-colors cursor-pointer shrink-0 disabled:opacity-60"
            >
              {downloadSaved ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Download className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2.5">
          <div
            className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
              isOutgoing ? 'bg-white/15 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {isImage ? <ImageIcon className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{safeName}</p>
            <p className={`text-xs tabular-nums ${isOutgoing ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'}`}>
              {formatFileSize(attachment.size)}
            </p>
          </div>
        </div>
      )}

      {!isAudio && !(isImage && objectUrl) && !(isVideo && objectUrl) && (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className={`truncate tabular-nums ${isOutgoing ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'}`}>
            {safeName} · {formatFileSize(attachment.size)}
            {attachment.metadataStripped ? ' · Metadados limpos' : ''}
          </span>
          {blob ? (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium cursor-pointer shrink-0 transition-colors disabled:opacity-60 ${
                isOutgoing
                  ? 'bg-white/15 hover:bg-white/25 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100'
              }`}
            >
              {downloadSaved ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Salvo</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar</span>
                </>
              )}
            </button>
          ) : (
            !loadingBlob && (
              <span className={isOutgoing ? 'text-teal-100/80' : 'text-slate-400 dark:text-slate-500'}>
                Arquivo indisponível
              </span>
            )
          )}
        </div>
      )}

      {imageZoomOpen && isImage && objectUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualizar foto"
          onClick={() => setImageZoomOpen(false)}
          className="fixed inset-0 z-50 bg-black/95 flex flex-col animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-end gap-2 p-3 sm:p-4"
          >
            {blob && (
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownload()}
                title="Baixar foto"
                aria-label="Baixar foto"
                className="min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
              >
                {downloadSaved ? (
                  <Check className="w-5 h-5 text-emerald-400" />
                ) : (
                  <Download className="w-5 h-5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setImageZoomOpen(false)}
              title="Fechar"
              aria-label="Fechar visualização"
              className="min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center p-3 sm:p-6">
            <img
              src={objectUrl}
              alt={safeName}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[85dvh] max-w-[94vw] object-contain rounded-lg select-none"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      )}

      {videoZoomOpen && isVideo && objectUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Assistir vídeo em tela cheia"
          className="fixed inset-0 z-50 bg-black flex flex-col animate-in fade-in duration-150"
        >
          <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-end gap-2 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-6 bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none">
            <div className="flex items-center gap-2 pointer-events-auto">
              {blob && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  title="Baixar vídeo"
                  aria-label="Baixar vídeo"
                  className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                >
                  {downloadSaved ? (
                    <Check className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <Download className="w-5 h-5" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setVideoZoomOpen(false)}
                title="Fechar"
                aria-label="Fechar vídeo"
                className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 w-full h-full flex items-center justify-center bg-black pb-[env(safe-area-inset-bottom)]">
            <video
              src={objectUrl}
              controls
              autoPlay
              playsInline
              controlsList="nodownload"
              onError={() => {
                setVideoPlaybackError(true);
                setVideoZoomOpen(false);
              }}
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full bg-black object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
