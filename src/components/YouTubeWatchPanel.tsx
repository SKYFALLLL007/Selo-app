import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Play,
  RefreshCw,
  Search,
  Send,
  Tv,
  Volume2,
  X,
} from 'lucide-react';
import { buildApiUrl, isRelayServerAvailable } from '../lib/serverEndpoint';
import { extractYouTubeVideoId } from '../lib/wirePayload';
import type { YouTubeSyncEvent } from '../types';

interface YTPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    elementId: string,
    options: {
      videoId?: string;
      host?: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Navegador indisponível.'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT?.Player) resolve(window.YT);
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Não foi possível carregar o player do YouTube (verifique a conexão).'));
      };
      document.head.appendChild(script);
    }

    window.setTimeout(() => {
      if (window.YT?.Player) resolve(window.YT);
    }, 1500);
  });

  return ytApiPromise;
}

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channel: string;
  duration: string;
  thumbnail: string;
}

export interface WatchTogetherState {
  videoId: string | null;
  title?: string;
  playing: boolean;
  time: number;
  updatedAt: number;
  remoteTick: number;
  lastAction?: YouTubeSyncEvent['action'];
}

interface YouTubeWatchPanelProps {
  peerName: string;
  relayConnected: boolean;
  watchState: WatchTogetherState | undefined;
  onSendSyncEvent: (event: YouTubeSyncEvent) => Promise<void>;
  onClosePanel: () => void;
}

export const YouTubeWatchPanel: React.FC<YouTubeWatchPanelProps> = ({
  peerName,
  relayConnected,
  watchState,
  onSendSyncEvent,
  onClosePanel,
}) => {
  const containerId = useId().replace(/:/g, '_');
  const [queryInput, setQueryInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<YouTubeSearchResult[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [apiError, setApiError] = useState('');
  const [playerReady, setPlayerReady] = useState(false);

  const playerRef = useRef<YTPlayerInstance | null>(null);
  const currentVideoIdRef = useRef<string | null>(null);
  const suppressSyncUntilRef = useRef<number>(0);
  const sendSyncRef = useRef(onSendSyncEvent);
  const watchStateRef = useRef(watchState);
  sendSyncRef.current = onSendSyncEvent;
  watchStateRef.current = watchState;

  const activeVideoId = watchState?.videoId || null;

  useEffect(() => {
    if (!activeVideoId) {
      if (playerRef.current) {
        playerRef.current.destroy();
        playerRef.current = null;
        currentVideoIdRef.current = null;
        setPlayerReady(false);
      }
      return;
    }

    let cancelled = false;
    setApiError('');

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;
        const latestState = watchStateRef.current;
        if (playerRef.current) {
          if (currentVideoIdRef.current !== activeVideoId) {
            currentVideoIdRef.current = activeVideoId;
            suppressSyncUntilRef.current = Date.now() + 1800;
            const startSec = latestState?.time || 0;
            if (latestState?.playing) {
              playerRef.current.loadVideoById(activeVideoId, startSec);
            } else {
              playerRef.current.cueVideoById(activeVideoId, startSec);
            }
          }
          return;
        }

        currentVideoIdRef.current = activeVideoId;
        suppressSyncUntilRef.current = Date.now() + 2000;
        playerRef.current = new YT.Player(`yt_host_${containerId}`, {
          videoId: activeVideoId,
          host: 'https://www.youtube.com',
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            autoplay: latestState?.playing ? 1 : 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled || !playerRef.current) return;
              const readyState = watchStateRef.current;
              setPlayerReady(true);
              suppressSyncUntilRef.current = Date.now() + 1800;
              if (readyState?.time && readyState.time > 1) {
                playerRef.current.seekTo(readyState.time, true);
              }
              if (readyState?.playing) {
                playerRef.current.playVideo();
              }
            },
            onStateChange: (ev) => {
              if (Date.now() < suppressSyncUntilRef.current) return;
              const vid = currentVideoIdRef.current;
              if (!vid || !playerRef.current) return;
              const nowTime = playerRef.current.getCurrentTime?.() || 0;

              if (ev.data === 1) {
                void sendSyncRef.current({
                  action: 'play',
                  videoId: vid,
                  title: watchStateRef.current?.title,
                  time: nowTime,
                  sentAt: Date.now(),
                });
              } else if (ev.data === 2) {
                void sendSyncRef.current({
                  action: 'pause',
                  videoId: vid,
                  title: watchStateRef.current?.title,
                  time: nowTime,
                  sentAt: Date.now(),
                });
              }
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setApiError(err instanceof Error ? err.message : 'Erro ao iniciar player do YouTube.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeVideoId, containerId]);

  useEffect(() => {
    if (!playerRef.current || !playerReady || !watchState?.videoId) return;
    if (watchState.remoteTick === 0) return;

    suppressSyncUntilRef.current = Date.now() + 1800;

    if (currentVideoIdRef.current !== watchState.videoId) {
      currentVideoIdRef.current = watchState.videoId;
      if (watchState.playing) {
        playerRef.current.loadVideoById(watchState.videoId, watchState.time);
      } else {
        playerRef.current.cueVideoById(watchState.videoId, watchState.time);
      }
      return;
    }

    const elapsedSinceSend = watchState.playing
      ? Math.max(0, (Date.now() - watchState.updatedAt) / 1000)
      : 0;
    const targetTime = watchState.time + elapsedSinceSend;
    const localTime = playerRef.current.getCurrentTime?.() || 0;

    if (Math.abs(localTime - targetTime) > 1.5 || watchState.lastAction === 'seek') {
      playerRef.current.seekTo(targetTime, true);
    }

    if (watchState.playing) {
      playerRef.current.playVideo();
    } else {
      playerRef.current.pauseVideo();
    }
  }, [
    playerReady,
    watchState?.remoteTick,
    watchState?.videoId,
    watchState?.playing,
    watchState?.time,
    watchState?.updatedAt,
    watchState?.lastAction,
  ]);

  useEffect(() => {
    return () => {
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, []);

  const handleSelectVideo = async (videoId: string, title?: string) => {
    setErrorMsg('');
    setShowResults(false);
    setShowSearch(false);
    setIsMinimized(false);
    await onSendSyncEvent({
      action: 'load',
      videoId,
      title,
      time: 0,
      sentAt: Date.now(),
    });
  };

  const handleSearchOrLoad = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryInput.trim();
    if (!q || searching) return;
    setErrorMsg('');

    const directId = extractYouTubeVideoId(q);
    if (directId) {
      setQueryInput('');
      await handleSelectVideo(directId);
      return;
    }

    setSearching(true);
    try {
      if (!isRelayServerAvailable()) {
        throw new Error(
          'A busca por palavra precisa do Servidor do Relé em Ajustes (ou cole direto o link do vídeo do YouTube acima).'
        );
      }
      const resp = await fetch(buildApiUrl(`/api/youtube/search?q=${encodeURIComponent(q)}`), {
        signal: AbortSignal.timeout(5000),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'O servidor de busca não respondeu em JSON. Cole o link direto do vídeo acima ou verifique o Servidor do Relé em Ajustes.'
        );
      }
      const data = (await resp.json()) as { results?: YouTubeSearchResult[]; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Falha ao buscar vídeos no YouTube.');
      }
      const list = Array.isArray(data.results) ? data.results : [];
      setResults(list);
      setShowResults(true);
      if (list.length === 0) {
        setErrorMsg('Nenhum vídeo encontrado para essa busca.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao buscar no YouTube.');
    } finally {
      setSearching(false);
    }
  };

  const handleManualSync = async () => {
    if (!activeVideoId || !playerRef.current) return;
    const currentTime = playerRef.current.getCurrentTime?.() || 0;
    const state = playerRef.current.getPlayerState?.();
    await onSendSyncEvent({
      action: state === 1 ? 'play' : 'seek',
      videoId: activeVideoId,
      title: watchState?.title,
      time: currentTime,
      sentAt: Date.now(),
    });
  };

  const handleForcePlay = () => {
    playerRef.current?.playVideo();
  };

  const handleCloseBoth = async () => {
    if (activeVideoId) {
      await onSendSyncEvent({
        action: 'close',
        videoId: '',
        time: 0,
        sentAt: Date.now(),
      });
    }
    onClosePanel();
  };

  const searchExpanded = !activeVideoId || showSearch;

  return (
    <section
      aria-label="Vídeo fixado do YouTube"
      className={`shrink-0 border-b ${
        activeVideoId
          ? 'bg-slate-950 text-slate-100 border-slate-800'
          : 'bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Compact Pinned Header Bar */}
      <div
        className={`px-3 sm:px-4 py-2 flex items-center justify-between gap-2 ${
          activeVideoId ? 'border-b border-slate-800/80' : ''
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Tv className={`w-4 h-4 shrink-0 ${activeVideoId ? 'text-teal-400' : 'text-teal-700 dark:text-teal-400'}`} />
          <span className="text-sm font-semibold truncate">
            {watchState?.title ? watchState.title : `YouTube com ${peerName}`}
          </span>
          <span
            className={`text-xs hidden sm:inline whitespace-nowrap shrink-0 ${
              activeVideoId ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {relayConnected ? '· Fixado e sincronizado' : '· Fixado localmente'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeVideoId && (
            <>
              <button
                type="button"
                onClick={() => setShowSearch((v) => !v)}
                className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  showSearch
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{showSearch ? 'Fechar busca' : 'Trocar vídeo'}</span>
                <span className="sm:hidden">{showSearch ? 'Fechar' : 'Buscar'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized((v) => !v)}
                className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                aria-label={isMinimized ? 'Expandir vídeo fixado' : 'Compactar vídeo fixado'}
              >
                {isMinimized ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Expandir</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Compactar</span>
                  </>
                )}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleCloseBoth}
            className={`min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
              activeVideoId
                ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
            aria-label="Fechar player do YouTube"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Collapsible Search & Results Drawer */}
      {searchExpanded && (
        <div
          className={`px-3 sm:px-4 py-2.5 space-y-2.5 ${
            activeVideoId ? 'bg-slate-900 border-b border-slate-800' : ''
          }`}
        >
          <form onSubmit={handleSearchOrLoad} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => {
                  setQueryInput(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="Pesquisar no YouTube ou colar link..."
                className={`w-full h-11 rounded-xl border pl-9 pr-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                  activeVideoId
                    ? 'border-slate-700 bg-slate-950 text-white placeholder:text-slate-400'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500'
                }`}
              />
            </div>
            <button
              type="submit"
              disabled={!queryInput.trim() || searching}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="w-4 h-4" />
              <span>{searching ? 'Buscando...' : 'Buscar'}</span>
            </button>
          </form>

          {errorMsg && <p className="text-sm font-medium text-red-500 dark:text-red-400">{errorMsg}</p>}

          {showResults && results.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
              {results.map((item) => (
                <button
                  key={item.videoId}
                  type="button"
                  onClick={() => void handleSelectVideo(item.videoId, item.title)}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-left text-slate-900 dark:text-slate-100 hover:border-teal-600 hover:bg-teal-50/40 dark:hover:bg-teal-950/40 transition-colors cursor-pointer"
                >
                  <div className="relative w-24 aspect-video rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                    <img
                      src={item.thumbnail}
                      alt={item.title}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <span className="absolute bottom-1 right-1 rounded bg-slate-900/80 px-1 py-0.5 text-[11px] font-mono text-white tabular-nums">
                      {item.duration}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{item.channel}</p>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400">
                      <Send className="w-3.5 h-3.5" />
                      <span>Fixar e assistir</span>
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pinned Video Stage (Always mounted while activeVideoId exists so playback never resets) */}
      {activeVideoId && (
        <div className="px-3 sm:px-4 py-2">
          {apiError && <p className="text-xs font-medium text-red-400 mb-2">{apiError}</p>}

          <div
            className={
              isMinimized
                ? 'flex items-center justify-between gap-3'
                : 'flex flex-col items-center gap-2'
            }
          >
            <div
              className={
                isMinimized
                  ? 'w-28 h-16 rounded-lg overflow-hidden bg-black border border-slate-800 shrink-0'
                  : 'w-full max-w-lg h-[175px] sm:h-[215px] md:h-[245px] rounded-xl overflow-hidden bg-black border border-slate-800'
              }
            >
              <div id={`yt_host_${containerId}`} className="w-full h-full" />
            </div>

            <div
              className={
                isMinimized
                  ? 'flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2'
                  : 'w-full max-w-lg flex items-center justify-between gap-2 text-[11px] text-slate-400'
              }
            >
              {isMinimized ? (
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-100 truncate">
                    {watchState?.title || 'Vídeo do YouTube fixado'}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    Assistindo fixado · converse ou mande áudio abaixo
                  </p>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 min-w-0 text-xs">
                  <Volume2 className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                  <span className="truncate">
                    Vídeo fixado acima · converse ou envie áudio abaixo
                  </span>
                </span>
              )}

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleForcePlay}
                  className="min-h-[32px] inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3 h-3" />
                  <span>Tocar Som</span>
                </button>
                <button
                  type="button"
                  onClick={handleManualSync}
                  className="min-h-[32px] inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Sincronizar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
