import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Edit3,
  Eye,
  Film,
  Image as ImageIcon,
  KeyRound,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  exportContactCode,
  exportDisposableContactCode,
  generateDisposableAlias,
} from '../lib/crypto';
import { compressProfileAvatar } from '../lib/avatar';
import { setRelayKeepAlive } from '../lib/serverEndpoint';
import { FlashCameraModal } from './FlashCameraModal';
import type { PendingAliasRecord, UserIdentity } from '../types';

interface MyKeyModalProps {
  identity: UserIdentity;
  onUpdateDisplayName: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateAvatar?: (avatarDataUrl: string) => void;
  onCreateDisposableAlias?: (alias: PendingAliasRecord) => void;
  onPostFlash?: (file: File) => Promise<{ ok: boolean; error?: string }>;
  onOpenOwnFlashes?: () => void;
  ownFlashCount?: number;
  ownFlashViewsTotal?: number;
  onClose?: () => void;
  isModal?: boolean;
}

export const MyKeyPanel: React.FC<MyKeyModalProps> = ({
  identity,
  onUpdateDisplayName,
  onUpdateAvatar,
  onCreateDisposableAlias,
  onPostFlash,
  onOpenOwnFlashes,
  ownFlashCount = 0,
  ownFlashViewsTotal = 0,
  onClose,
  isModal = false,
}) => {
  const [keyMode, setKeyMode] = useState<'main' | 'disposable'>('main');
  const [disposableAlias, setDisposableAlias] = useState<PendingAliasRecord | null>(null);
  const [generatingAlias, setGeneratingAlias] = useState(false);

  const [contactCode, setContactCode] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(identity.displayName);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [showFlashPicker, setShowFlashPicker] = useState(false);
  const [flashCameraMode, setFlashCameraMode] = useState<'photo' | 'video' | null>(null);
  const [flashBusy, setFlashBusy] = useState(false);
  const [flashError, setFlashError] = useState('');
  const [flashSuccess, setFlashSuccess] = useState('');
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const flashImageInputRef = useRef<HTMLInputElement | null>(null);
  const flashVideoInputRef = useRef<HTMLInputElement | null>(null);
  const pickerReleaseTimerRef = useRef<number | null>(null);

  const clearPickerReleaseTimer = useCallback(() => {
    if (pickerReleaseTimerRef.current !== null) {
      window.clearTimeout(pickerReleaseTimerRef.current);
      pickerReleaseTimerRef.current = null;
    }
  }, []);

  const openFlashGalleryPicker = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input) return;
      clearPickerReleaseTimer();
      setRelayKeepAlive('flash-picker', true);
      const handleFocusBack = () => {
        window.removeEventListener('focus', handleFocusBack);
        clearPickerReleaseTimer();
        // Give Android WebView time to fire onChange before releasing keep-alive
        pickerReleaseTimerRef.current = window.setTimeout(() => {
          pickerReleaseTimerRef.current = null;
          setRelayKeepAlive('flash-picker', false);
        }, 2500);
      };
      window.addEventListener('focus', handleFocusBack);
      input.click();
    },
    [clearPickerReleaseTimer]
  );

  useEffect(() => {
    setRelayKeepAlive('flash-camera', Boolean(flashCameraMode));
    return () => {
      setRelayKeepAlive('flash-camera', false);
    };
  }, [flashCameraMode]);

  useEffect(() => {
    return () => {
      clearPickerReleaseTimer();
      setRelayKeepAlive('flash-picker', false);
      setRelayKeepAlive('flash-upload', false);
    };
  }, [clearPickerReleaseTimer]);

  const handleFlashSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    clearPickerReleaseTimer();
    setRelayKeepAlive('flash-picker', false);
    if (!file || !onPostFlash) return;
    setFlashError('');
    setFlashSuccess('');
    setShowFlashPicker(false);
    setFlashBusy(true);
    setRelayKeepAlive('flash-upload', true);
    try {
      const res = await onPostFlash(file);
      if (res.ok) {
        setFlashSuccess('Flash publicado! Expira automaticamente em 24h.');
        window.setTimeout(() => setFlashSuccess(''), 3200);
      } else {
        setFlashError(res.error || 'Não foi possível publicar o Flash.');
      }
    } catch (err) {
      setFlashError(err instanceof Error ? err.message : 'Não foi possível publicar o Flash.');
    } finally {
      setRelayKeepAlive('flash-upload', false);
      setFlashBusy(false);
    }
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUpdateAvatar) return;
    setAvatarError('');
    setAvatarBusy(true);
    try {
      const dataUrl = await compressProfileAvatar(file);
      onUpdateAvatar(dataUrl);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Falha ao carregar foto.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const createNewDisposableAlias = useCallback(async () => {
    setGeneratingAlias(true);
    try {
      const alias = await generateDisposableAlias(identity.displayName);
      setDisposableAlias(alias);
      onCreateDisposableAlias?.(alias);
    } finally {
      setGeneratingAlias(false);
    }
  }, [identity.displayName, onCreateDisposableAlias]);

  useEffect(() => {
    setNameInput(identity.displayName);
  }, [identity.displayName]);

  useEffect(() => {
    let cancelled = false;
    if (keyMode === 'main') {
      exportContactCode(identity).then((code) => {
        if (!cancelled) setContactCode(code);
      });
    } else if (disposableAlias) {
      exportDisposableContactCode(disposableAlias).then((code) => {
        if (!cancelled) setContactCode(code);
      });
    } else {
      void createNewDisposableAlias();
    }
    return () => {
      cancelled = true;
    };
  }, [keyMode, identity, disposableAlias, createNewDisposableAlias]);

  const handleCopy = async () => {
    if (!contactCode) return;
    try {
      await navigator.clipboard.writeText(contactCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback selection
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingName) return;
    const trimmed = nameInput.trim().slice(0, 32);
    if (trimmed.length < 2) {
      setNameError('Digite um nome com pelo menos 2 caracteres.');
      return;
    }
    setSavingName(true);
    setNameError('');
    try {
      const res = await onUpdateDisplayName(trimmed);
      if (res.ok) {
        setEditingName(false);
      } else {
        setNameError(res.error || 'Esse nome já está registrado no servidor.');
      }
    } finally {
      setSavingName(false);
    }
  };

  const shownFingerprint =
    keyMode === 'disposable' && disposableAlias ? disposableAlias.fingerprint : identity.fingerprint;
  const shownId =
    keyMode === 'disposable' && disposableAlias ? disposableAlias.mailboxId : identity.peerId;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Meu Perfil</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Gerencie sua foto, seus Flashes e sua chave principal ou <strong className="text-slate-800 dark:text-slate-100">Chave Descartável</strong>.
          </p>
        </div>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Mode toggle: Main vs Disposable */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1">
        <button
          type="button"
          onClick={() => {
            setKeyMode('main');
            setCopied(false);
          }}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
            keyMode === 'main'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <KeyRound className="w-4 h-4 shrink-0" />
          <span>Chave Principal</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setKeyMode('disposable');
            setCopied(false);
          }}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
            keyMode === 'disposable'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0 text-teal-700 dark:text-teal-400" />
          <span>Chave Descartável</span>
        </button>
      </div>

      {/* Identity summary */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <button
                type="button"
                disabled={!onUpdateAvatar || avatarBusy}
                onClick={() => avatarInputRef.current?.click()}
                className="relative h-14 w-14 rounded-full bg-teal-700 text-white font-semibold flex items-center justify-center overflow-hidden cursor-pointer disabled:cursor-default focus:outline-none focus:ring-2 focus:ring-teal-500"
                title={onUpdateAvatar ? 'Alterar foto de perfil' : undefined}
                aria-label="Alterar foto de perfil"
              >
                {identity.avatarDataUrl ? (
                  <img
                    src={identity.avatarDataUrl}
                    alt={identity.displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-lg">{identity.displayName.slice(0, 2).toUpperCase()}</span>
                )}
              </button>
              {onUpdateAvatar && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/*"
                    className="hidden"
                    onChange={(e) => void handleAvatarSelected(e)}
                  />
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={() => avatarInputRef.current?.click()}
                    className="absolute -bottom-1 -right-1 h-6 w-6 rounded-full bg-slate-900 dark:bg-teal-600 text-white flex items-center justify-center border-2 border-white dark:border-slate-900 cursor-pointer hover:bg-slate-800 dark:hover:bg-teal-500"
                    title="Alterar foto de perfil"
                    aria-label="Alterar foto de perfil"
                  >
                    <Camera className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
            <div className="min-w-0">
              {editingName ? (
                <div className="space-y-1.5">
                  <form onSubmit={(e) => void handleSaveName(e)} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => {
                        setNameInput(e.target.value);
                        setNameError('');
                      }}
                      maxLength={32}
                      className="h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      autoFocus
                    />
                    <button
                      type="submit"
                      disabled={savingName}
                      className="h-11 px-3.5 rounded-lg bg-slate-900 dark:bg-teal-700 text-white text-sm font-medium hover:bg-slate-800 dark:hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {savingName ? 'Verificando...' : 'Salvar'}
                    </button>
                  </form>
                  {nameError && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">
                      {nameError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">{identity.displayName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setNameError('');
                      setEditingName(true);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title="Editar apelido"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                </div>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5 truncate">
                Impressão digital: {shownFingerprint}
              </p>
            </div>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {keyMode === 'disposable' ? `Caixa: ${shownId}` : `ID: ${shownId}`}
          </div>
        </div>

        {(onPostFlash || onUpdateAvatar) && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <input
              ref={flashImageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              className="hidden"
              onChange={(e) => void handleFlashSelected(e)}
            />
            <input
              ref={flashVideoInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              className="hidden"
              onChange={(e) => void handleFlashSelected(e)}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex-1 min-w-[170px] space-y-0.5">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Flash de foto (5s) ou vídeo curto (até 20s) · some após 24h.
                </p>
                {onUpdateAvatar && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Toque na câmera sobre sua foto acima para alterar o perfil.
                    {identity.avatarDataUrl && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          disabled={avatarBusy}
                          onClick={() => {
                            setAvatarError('');
                            onUpdateAvatar('');
                          }}
                          className="text-red-600 dark:text-red-400 hover:underline font-medium cursor-pointer disabled:opacity-50"
                        >
                          Remover foto
                        </button>
                      </>
                    )}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {ownFlashCount > 0 && onOpenOwnFlashes && (
                  <button
                    type="button"
                    onClick={onOpenOwnFlashes}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-teal-600/40 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-950/50 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition-colors cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Ver ({ownFlashCount})</span>
                    {ownFlashViewsTotal > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 pl-1 border-l border-teal-600/30 dark:border-teal-400/30 tabular-nums"
                        title={`${ownFlashViewsTotal} ${ownFlashViewsTotal === 1 ? 'visualização' : 'visualizações'} (anônimo)`}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{ownFlashViewsTotal}</span>
                      </span>
                    )}
                  </button>
                )}
                {onPostFlash && (
                  <button
                    type="button"
                    disabled={flashBusy}
                    onClick={() => {
                      setFlashError('');
                      setFlashSuccess('');
                      setShowFlashPicker((v) => !v);
                    }}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{flashBusy ? 'Enviando...' : 'Adicionar Flash'}</span>
                  </button>
                )}
              </div>
            </div>

            {showFlashPicker && onPostFlash && !flashBusy && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFlashPicker(false);
                      setFlashError('');
                      setFlashSuccess('');
                      setFlashCameraMode('photo');
                    }}
                    className="min-h-[40px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>Tirar foto</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowFlashPicker(false);
                      setFlashError('');
                      setFlashSuccess('');
                      setFlashCameraMode('video');
                    }}
                    className="min-h-[40px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Film className="w-4 h-4 shrink-0" />
                    <span>Gravar vídeo (20s)</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openFlashGalleryPicker(flashImageInputRef.current)}
                    className="min-h-[38px] flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span>Foto da galeria</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openFlashGalleryPicker(flashVideoInputRef.current)}
                    className="min-h-[38px] flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    <Film className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span>Vídeo da galeria</span>
                  </button>
                </div>
              </div>
            )}

            {avatarError && (
              <p className="w-full text-xs font-medium text-red-600 dark:text-red-400">{avatarError}</p>
            )}
            {flashError && (
              <p className="w-full text-xs font-medium text-red-600 dark:text-red-400">{flashError}</p>
            )}
            {flashSuccess && (
              <p className="w-full text-xs font-medium text-emerald-700 dark:text-emerald-400">{flashSuccess}</p>
            )}
          </div>
        )}

        {keyMode === 'disposable' && (
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-teal-800 dark:text-teal-300 leading-relaxed flex-1">
              Identidade ECDH isolada e caixa descartável exclusiva (<span className="font-mono">SELO-KEY-V2</span>). Mesmo que duas pessoas comparem seus contatos, não conseguem correlacionar que é você.
            </p>
            <button
              type="button"
              disabled={generatingAlias}
              onClick={() => void createNewDisposableAlias()}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-950/60 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{generatingAlias ? 'Gerando...' : 'Gerar Novo ID Descartável'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Contact Code Block */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>{keyMode === 'disposable' ? 'Código Descartável (SELO-KEY-V2)' : 'Código de Contato'}</span>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">Chave pública ECDH P-256</span>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5">
          <p className="font-mono text-sm text-slate-700 dark:text-slate-200 break-all select-all leading-relaxed max-h-28 overflow-y-auto">
            {contactCode || 'Gerando código...'}
          </p>
        </div>

        <div>
          <button
            type="button"
            onClick={handleCopy}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap shadow-sm"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Código Copiado' : 'Copiar Código'}</span>
          </button>
        </div>
      </div>

      {flashCameraMode && onPostFlash && (
        <FlashCameraModal
          initialMode={flashCameraMode}
          onCapture={async (file) => {
            setFlashError('');
            setFlashSuccess('');
            const res = await onPostFlash(file);
            if (res.ok) {
              setFlashSuccess('Flash publicado! Expira automaticamente em 24h.');
              window.setTimeout(() => setFlashSuccess(''), 3200);
            }
            return res;
          }}
          onClose={() => setFlashCameraMode(null)}
        />
      )}
    </div>
  );
};
