import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, Loader2, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { downloadAndDecryptAttachment } from '../lib/encryptedAttachment';
import { loadAttachmentBlob, saveAttachmentBlob } from '../lib/fileStore';
import {
  FLASH_MAX_VIDEO_VIEW_MS,
  FLASH_VIEW_DURATION_MS,
  formatFlashAge,
  getFlashBlobKey,
} from '../lib/flash';
import { isValidSafeAvatarDataUrl } from '../lib/wirePayload';
import type { FlashItem } from '../types';

const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface FlashViewerModalProps {
  ownerName: string;
  ownerAvatarDataUrl?: string;
  flashes: FlashItem[];
  isOwn: boolean;
  onMarkViewed: (flashId: string) => void;
  onDeleteFlash?: (flashId: string) => void;
  onClose: () => void;
}

export const FlashViewerModal: React.FC<FlashViewerModalProps> = ({
  ownerName,
  ownerAvatarDataUrl,
  flashes,
  isOwn,
  onMarkViewed,
  onDeleteFlash,
  onClose,
}) => {
  const [index, setIndex] = useState(0);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [progress, setProgress] = useState(0);
  const [muted, setMuted] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const mediaUrlRef = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const elapsedMsRef = useRef<number>(0);
  const durationRef = useRef<number>(FLASH_VIEW_DURATION_MS);
  const pausedRef = useRef<boolean>(false);
  const videoStartedForIdRef = useRef<string | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onMarkViewedRef = useRef(onMarkViewed);
  onMarkViewedRef.current = onMarkViewed;

  const currentFlash = flashes[index];

  const stopTimer = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    startedAtRef.current = null;
  }, []);

  const goNext = useCallback(() => {
    stopTimer();
    elapsedMsRef.current = 0;
    pausedRef.current = false;
    videoStartedForIdRef.current = null;
    setIndex((prev) => {
      if (prev + 1 < flashes.length) {
        return prev + 1;
      }
      window.setTimeout(() => onCloseRef.current(), 0);
      return prev;
    });
  }, [flashes.length, stopTimer]);

  const goPrev = useCallback(() => {
    stopTimer();
    elapsedMsRef.current = 0;
    pausedRef.current = false;
    videoStartedForIdRef.current = null;
    setIndex((prev) => Math.max(0, prev - 1));
  }, [stopTimer]);

  const runLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const tick = (now: number) => {
      if (pausedRef.current || startedAtRef.current === null) return;
      const elapsed = Math.max(0, now - startedAtRef.current);
      elapsedMsRef.current = elapsed;
      const pct = Math.min(1, elapsed / durationRef.current);
      setProgress(pct);
      if (pct >= 1) {
        goNext();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [goNext]);

  const startCountdown = useCallback(
    (durationMs: number, maxMs = FLASH_VIEW_DURATION_MS) => {
      stopTimer();
      const safeDuration = Math.max(1000, Math.min(maxMs, durationMs));
      durationRef.current = safeDuration;
      elapsedMsRef.current = 0;
      setProgress(0);
      if (pausedRef.current) return;
      startedAtRef.current = performance.now();
      runLoop();
    },
    [runLoop, stopTimer]
  );

  const togglePause = useCallback(() => {
    if (loading || loadError) return;
    if (!pausedRef.current) {
      // Pause timer & video at exact current progress
      if (startedAtRef.current !== null) {
        elapsedMsRef.current = Math.min(
          durationRef.current,
          Math.max(0, performance.now() - startedAtRef.current)
        );
      }
      stopTimer();
      pausedRef.current = true;
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
    } else {
      // Resume timer & video from saved progress
      pausedRef.current = false;
      if (videoRef.current && videoRef.current.paused) {
        void videoRef.current.play().catch(() => undefined);
      }
      startedAtRef.current = performance.now() - elapsedMsRef.current;
      runLoop();
    }
  }, [loadError, loading, runLoop, stopTimer]);

  const handleSurfacePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleSurfacePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = pointerStartRef.current;
      pointerStartRef.current = null;
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) goNext();
        else goPrev();
      } else {
        togglePause();
      }
    },
    [goNext, goPrev, togglePause]
  );

  const handleSurfacePointerCancel = useCallback(() => {
    pointerStartRef.current = null;
  }, []);

  // Close cleanly if all flashes were removed/expired while open
  useEffect(() => {
    if (flashes.length === 0) {
      onCloseRef.current();
    } else if (index >= flashes.length) {
      setIndex(Math.max(0, flashes.length - 1));
    }
  }, [flashes.length, index]);

  // Load & decrypt current Flash media (cached in IndexedDB for instant replay within 24h)
  useEffect(() => {
    if (!currentFlash) return;
    let cancelled = false;
    stopTimer();
    elapsedMsRef.current = 0;
    pausedRef.current = false;
    videoStartedForIdRef.current = null;
    setLoading(true);
    setLoadError('');
    setProgress(0);
    setVideoReady(false);

    if (mediaUrlRef.current) {
      URL.revokeObjectURL(mediaUrlRef.current);
      mediaUrlRef.current = null;
    }
    setMediaUrl(null);

    const loadMedia = async () => {
      try {
        const blobKey = getFlashBlobKey(currentFlash.id);
        let blob = await loadAttachmentBlob(blobKey);
        if (!blob) {
          const bytes = await downloadAndDecryptAttachment(currentFlash.filePointer, true);
          blob = new Blob([bytes as unknown as BlobPart], { type: currentFlash.mimeType });
          void saveAttachmentBlob(blobKey, blob);
        }
        if (cancelled) return;
        const nextUrl = URL.createObjectURL(blob);
        mediaUrlRef.current = nextUrl;
        setMediaUrl(nextUrl);
        setLoading(false);
        onMarkViewedRef.current(currentFlash.id);
        if (currentFlash.mediaType === 'image') {
          startCountdown(FLASH_VIEW_DURATION_MS);
        }
      } catch (err) {
        if (cancelled) return;
        setLoading(false);
        setLoadError(
          err instanceof Error ? err.message : 'Não foi possível carregar este Flash.'
        );
        onMarkViewedRef.current(currentFlash.id);
        startCountdown(FLASH_VIEW_DURATION_MS);
      }
    };

    void loadMedia();

    return () => {
      cancelled = true;
      stopTimer();
    };
  }, [currentFlash?.id, currentFlash?.mediaType, currentFlash?.mimeType, startCountdown, stopTimer]);

  // Prefetch next Flash media into IndexedDB so advancing is instantaneous
  useEffect(() => {
    const nextFlash = flashes[index + 1];
    if (!nextFlash) return;
    let cancelled = false;
    const prefetch = async () => {
      try {
        const blobKey = getFlashBlobKey(nextFlash.id);
        const existing = await loadAttachmentBlob(blobKey);
        if (existing || cancelled) return;
        const bytes = await downloadAndDecryptAttachment(nextFlash.filePointer, true);
        if (cancelled) return;
        const blob = new Blob([bytes as unknown as BlobPart], { type: nextFlash.mimeType });
        await saveAttachmentBlob(blobKey, blob);
      } catch {
        // Best-effort prefetch; current loader will retry if needed
      }
    };
    void prefetch();
    return () => {
      cancelled = true;
    };
  }, [flashes, index]);

  // Cleanup blob URL on unmount
  useEffect(() => {
    return () => {
      stopTimer();
      if (mediaUrlRef.current) {
        URL.revokeObjectURL(mediaUrlRef.current);
        mediaUrlRef.current = null;
      }
    };
  }, [stopTimer]);

  // Keyboard Escape / Arrow navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, togglePause]);

  if (!currentFlash) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Flash de ${ownerName}`}
      className="fixed inset-0 z-[90] bg-black flex flex-col select-none"
    >
      {/* Top progress bars & header */}
      <div className="absolute top-0 inset-x-0 z-20 pt-3 px-3 pb-8 bg-gradient-to-b from-black/80 via-black/35 to-transparent pointer-events-none">
        <div className="flex items-center gap-1 mb-3">
          {flashes.map((f, i) => {
            const widthPct =
              i < index ? 100 : i === index ? Math.round(progress * 1000) / 10 : 0;
            return (
              <div
                key={f.id}
                className="flex-1 h-[3px] rounded-full bg-white/30 overflow-hidden"
              >
                <div
                  className="h-full bg-white transition-none"
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 pointer-events-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center overflow-hidden border border-white/30 shrink-0">
              {ownerAvatarDataUrl && isValidSafeAvatarDataUrl(ownerAvatarDataUrl) ? (
                <img
                  src={ownerAvatarDataUrl}
                  alt={ownerName}
                  className="h-full w-full object-cover"
                />
              ) : (
                ownerName.slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate leading-tight">
                {ownerName}
              </p>
              <p className="text-[11px] text-white/75 leading-tight mt-0.5">
                Flash · {formatFlashAge(currentFlash.createdAt)} ·{' '}
                {currentFlash.mediaType === 'video' ? 'até 20s' : '5s'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {currentFlash.mediaType === 'video' && (
              <button
                type="button"
                onClick={() => setMuted((v) => !v)}
                aria-label={muted ? 'Ativar som' : 'Silenciar vídeo'}
                title={muted ? 'Ativar som' : 'Silenciar vídeo'}
                className="h-9 w-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            )}
            {isOwn && onDeleteFlash && (
              <button
                type="button"
                onClick={() => onDeleteFlash(currentFlash.id)}
                aria-label="Excluir este Flash"
                title="Excluir este Flash"
                className="h-9 w-9 rounded-full bg-black/50 hover:bg-red-600/80 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar Flash"
              title="Fechar Flash"
              className="h-9 w-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main fullscreen media area with left/right tap navigation */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
        {loading && (
          <div className="flex flex-col items-center gap-2 text-white/80 z-10">
            <Loader2 className="w-8 h-8 animate-spin text-teal-400" />
            <span className="text-xs">Abrindo Flash cifrado...</span>
          </div>
        )}

        {!loading && loadError && (
          <div className="px-6 text-center text-white/85 z-10">
            <p className="text-sm font-medium">{loadError}</p>
          </div>
        )}

        {!loading && !loadError && mediaUrl && currentFlash.mediaType === 'image' && (
          <img
            src={mediaUrl}
            alt={`Flash de ${ownerName}`}
            className="w-full h-full object-contain"
          />
        )}

        {!loading && !loadError && mediaUrl && currentFlash.mediaType === 'video' && (
          <>
            {!videoReady && (
              <div className="absolute inset-0 flex items-center justify-center z-10 bg-black">
                <Loader2 className="w-8 h-8 animate-spin text-teal-400" />
              </div>
            )}
            <video
              ref={videoRef}
              src={mediaUrl}
              preload="auto"
              autoPlay
              playsInline
              muted={muted}
              controls={false}
              disablePictureInPicture
              disableRemotePlayback
              poster={TRANSPARENT_POSTER}
              onPlaying={(e) => {
                setVideoReady(true);
                if (videoStartedForIdRef.current === currentFlash.id) return;
                videoStartedForIdRef.current = currentFlash.id;
                const dur = e.currentTarget.duration;
                const ms =
                  Number.isFinite(dur) && dur > 0
                    ? Math.min(FLASH_MAX_VIDEO_VIEW_MS, Math.round(dur * 1000))
                    : FLASH_MAX_VIDEO_VIEW_MS;
                startCountdown(ms, FLASH_MAX_VIDEO_VIEW_MS);
              }}
              onEnded={goNext}
              className={`w-full h-full object-contain ${videoReady ? 'opacity-100' : 'opacity-0'}`}
            />
          </>
        )}

        {/* Full-screen interactive surface: tap anywhere to pause/resume, swipe horizontally to navigate */}
        <div
          role="button"
          tabIndex={0}
          aria-label="Tocar para pausar ou continuar o Flash"
          onPointerDown={handleSurfacePointerDown}
          onPointerUp={handleSurfacePointerUp}
          onPointerCancel={handleSurfacePointerCancel}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              togglePause();
            }
          }}
          className="absolute inset-0 z-10 bg-transparent cursor-pointer touch-pan-y focus:outline-none"
        />

        {/* Anonymous view counter visible only to the Flash owner (count only, never viewer identities) */}
        {isOwn && (() => {
          const viewCount = currentFlash.viewerHashes?.length ?? 0;
          return (
            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
              <div
                className="inline-flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg tabular-nums"
                aria-label={`${viewCount} ${viewCount === 1 ? 'visualização' : 'visualizações'}`}
              >
                <Eye className="w-4 h-4 text-teal-300 shrink-0" />
                <span>
                  {viewCount} {viewCount === 1 ? 'visualização' : 'visualizações'}
                </span>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
};
