import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Captions,
  Download,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Image as ImageIcon,
  Loader2,
  Lock,
  LockOpen,
  Volume2,
  X,
} from 'lucide-react';
import { transcribeAudioBlob } from '../lib/audioTranscribe';
import { loadAttachmentBlob } from '../lib/fileStore';
import { formatFileSize, isPreviewableImageMime, sanitizeFileName } from '../lib/wirePayload';
import type { ChatMessage } from '../types';

interface AttachmentBubbleProps {
  message: ChatMessage;
  isOutgoing: boolean;
  onRevealStegoSecret: (message: ChatMessage, blob: Blob) => Promise<void>;
  onConsumeViewOnce?: (message: ChatMessage) => void;
  onSaveTranscript?: (messageId: string, transcript: string) => void;
  autoTranscribe?: boolean;
}

const SAFE_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
]);

export const AttachmentBubble: React.FC<AttachmentBubbleProps> = ({
  message,
  isOutgoing,
  onRevealStegoSecret,
  onConsumeViewOnce,
  onSaveTranscript,
  autoTranscribe = false,
}) => {
  const attachment = message.attachment;
  const isViewOnce = Boolean(attachment?.viewOnce || message.viewOnce);
  const isAlreadyViewed = Boolean(attachment?.isViewed || message.isViewed);

  const [blob, setBlob] = useState<Blob | null>(null);
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [loadingBlob, setLoadingBlob] = useState(!isAlreadyViewed);
  const [showSecret, setShowSecret] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState('');

  // Audio-to-text transcription state
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptError, setTranscriptError] = useState('');
  const [localTranscript, setLocalTranscript] = useState<string | undefined>(
    attachment?.audioTranscript
  );
  const autoTranscribedIdRef = useRef<string | null>(null);

  // View-once active viewing state
  const [viewingOnceOpen, setViewingOnceOpen] = useState(false);
  const ephemeralAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setLocalTranscript(attachment?.audioTranscript);
  }, [attachment?.audioTranscript, message.id]);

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
          url = URL.createObjectURL(loaded);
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
  }, [message.id, isAlreadyViewed, isOutgoing]);

  const baseMime = (attachment?.mimeType || '').split(';')[0].trim().toLowerCase();
  const isImage = Boolean(attachment) && isPreviewableImageMime(baseMime);
  const isAudio = Boolean(attachment) && SAFE_AUDIO_MIMES.has(baseMime);
  const effectiveTranscript = attachment?.audioTranscript || localTranscript;

  const handleTranscribeAudio = useCallback(async () => {
    if (!blob || !attachment || transcribing) return;
    setTranscribing(true);
    setTranscriptError('');
    try {
      const text = await transcribeAudioBlob(blob, attachment.mimeType);
      setLocalTranscript(text);
      onSaveTranscript?.(message.id, text);
    } catch (err) {
      setTranscriptError(
        err instanceof Error ? err.message : 'Não foi possível transformar o áudio em texto.'
      );
    } finally {
      setTranscribing(false);
    }
  }, [attachment, blob, message.id, onSaveTranscript, transcribing]);

  useEffect(() => {
    if (
      !autoTranscribe ||
      !isAudio ||
      isViewOnce ||
      isAlreadyViewed ||
      !blob ||
      effectiveTranscript ||
      transcribing ||
      autoTranscribedIdRef.current === message.id
    ) {
      return;
    }
    autoTranscribedIdRef.current = message.id;
    void handleTranscribeAudio();
  }, [
    autoTranscribe,
    blob,
    effectiveTranscript,
    handleTranscribeAudio,
    isAlreadyViewed,
    isAudio,
    isViewOnce,
    message.id,
    transcribing,
  ]);

  if (!attachment) return null;
  const safeName = sanitizeFileName(attachment.name);

  const handleDownload = () => {
    if (!blob || isViewOnce) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleRevealClick = async () => {
    if (isOutgoing) {
      setShowSecret((v) => !v);
      return;
    }
    if (attachment.revealedSecret !== undefined) {
      setShowSecret((v) => !v);
      return;
    }
    if (!blob || revealing) return;
    setRevealing(true);
    setRevealError('');
    try {
      await onRevealStegoSecret(message, blob);
      setShowSecret(true);
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : 'Não foi possível extrair a mensagem oculta.');
    } finally {
      setRevealing(false);
    }
  };

  const handleCloseAndDestroyViewOnce = () => {
    if (ephemeralAudioRef.current) {
      ephemeralAudioRef.current.pause();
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
            {isImage ? 'Foto de visualização única' : isAudio ? 'Áudio de visualização única' : 'Mídia de visualização única'}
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
                {isImage ? 'Foto de visualização única' : isAudio ? 'Áudio de visualização única' : 'Mídia de visualização única'}
              </span>
            </div>
            <span className="text-[11px] text-teal-700 dark:text-teal-400 font-medium flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              <span>Autodestrutivo</span>
            </span>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Esta mídia se apagará permanentemente logo após você {isAudio ? 'escutar' : 'abrir'}.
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
                  <div className="pt-2 space-y-2 text-left">
                    <button
                      type="button"
                      onClick={() => void handleTranscribeAudio()}
                      disabled={transcribing || !blob}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-3 py-2 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      {transcribing ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Transcrevendo áudio em texto...</span>
                        </>
                      ) : (
                        <>
                          <Captions className="w-4 h-4 text-teal-300" />
                          <span>{effectiveTranscript ? 'Atualizar texto do áudio' : 'Ler áudio em palavras (Texto)'}</span>
                        </>
                      )}
                    </button>
                    {effectiveTranscript && (
                      <div className="rounded-xl border border-white/15 bg-black/40 p-3 text-sm leading-relaxed text-white whitespace-pre-wrap break-words">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-300 mb-1">
                          Transcrição
                        </p>
                        <p>{effectiveTranscript}</p>
                      </div>
                    )}
                    {transcriptError && (
                      <p className="text-xs text-red-400 font-medium">{transcriptError}</p>
                    )}
                  </div>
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
              <span>{isImage ? 'Foto de visualização única' : isAudio ? 'Áudio de visualização única' : 'Mídia de visualização única'}</span>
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

          {isAudio && objectUrl && (
            <audio controls src={objectUrl} className="w-full max-w-[260px] h-9" />
          )}
        </div>
      </div>
    );
  }

  // 4. REGULAR ATTACHMENTS (PERSISTENT / NORMAL FILES & PHOTOS)
  const revealedText = isOutgoing ? message.plaintext : attachment.revealedSecret;

  return (
    <div className="space-y-2.5">
      {isImage && objectUrl ? (
        <div className="rounded-xl overflow-hidden border border-black/10 bg-black/5">
          <img
            src={objectUrl}
            alt={safeName}
            className="max-h-64 w-full object-contain"
            referrerPolicy="no-referrer"
          />
        </div>
      ) : isAudio && objectUrl ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm font-medium">
            <div className="flex items-center gap-2 min-w-0">
              <Volume2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{safeName}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleTranscribeAudio()}
              disabled={transcribing || !blob}
              aria-label="Transformar áudio em palavras"
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 ${
                isOutgoing
                  ? 'bg-white/15 hover:bg-white/25 text-white'
                  : 'bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-900'
              }`}
            >
              {transcribing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Lendo áudio...</span>
                </>
              ) : (
                <>
                  <Captions className="w-3.5 h-3.5" />
                  <span>{effectiveTranscript ? 'Rever texto' : 'Ler em Texto'}</span>
                </>
              )}
            </button>
          </div>

          <audio controls src={objectUrl} className="w-full max-w-[260px] h-10" />

          {effectiveTranscript && (
            <div
              className={`rounded-xl p-3 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                isOutgoing
                  ? 'bg-teal-800/75 text-white border border-white/15'
                  : 'bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
              }`}
            >
              <p
                className={`text-[11px] font-semibold uppercase tracking-wider mb-1 flex items-center gap-1 ${
                  isOutgoing ? 'text-teal-200' : 'text-teal-700 dark:text-teal-400'
                }`}
              >
                <Captions className="w-3.5 h-3.5" />
                <span>Áudio em palavras</span>
              </p>
              <p>{effectiveTranscript}</p>
            </div>
          )}

          {transcriptError && (
            <p className={`text-xs font-medium ${isOutgoing ? 'text-amber-200' : 'text-red-600 dark:text-red-400'}`}>
              {transcriptError}
            </p>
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

      {attachment.isStegoPng && (
        <div
          className={`rounded-xl p-2.5 text-xs space-y-2 ${
            isOutgoing
              ? 'bg-teal-800/70 text-white'
              : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              {isOutgoing ? 'Foto Selada enviada' : 'Foto Selada recebida'}
            </span>
            <button
              type="button"
              onClick={handleRevealClick}
              disabled={revealing || (!isOutgoing && !blob)}
              className={`min-h-[32px] inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                isOutgoing
                  ? 'bg-white/15 hover:bg-white/25 text-white'
                  : 'bg-teal-700 hover:bg-teal-800 text-white'
              }`}
            >
              {revealing ? (
                <span>Decifrando...</span>
              ) : showSecret && revealedText !== undefined ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Ocultar</span>
                </>
              ) : revealedText !== undefined ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Ver Texto</span>
                </>
              ) : (
                <>
                  <LockOpen className="w-3.5 h-3.5" />
                  <span>Revelar Mensagem</span>
                </>
              )}
            </button>
          </div>

          {showSecret && revealedText !== undefined && (
            <p
              className={`text-sm leading-relaxed whitespace-pre-wrap break-words pt-1.5 border-t ${
                isOutgoing ? 'border-white/20 text-teal-50' : 'border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
              }`}
            >
              {revealedText}
            </p>
          )}

          {revealError && <p className="text-xs text-red-500 dark:text-red-400 font-medium">{revealError}</p>}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 text-xs">
        <span className={`truncate tabular-nums ${isOutgoing ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'}`}>
          {safeName} · {formatFileSize(attachment.size)}
          {attachment.metadataStripped ? ' · Metadados limpos' : ''}
        </span>
        {blob ? (
          <button
            type="button"
            onClick={handleDownload}
            className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium cursor-pointer shrink-0 transition-colors ${
              isOutgoing
                ? 'bg-white/15 hover:bg-white/25 text-white'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Baixar</span>
          </button>
        ) : (
          !loadingBlob && (
            <span className={isOutgoing ? 'text-teal-100/80' : 'text-slate-400 dark:text-slate-500'}>
              Arquivo indisponível
            </span>
          )
        )}
      </div>
    </div>
  );
};
