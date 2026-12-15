import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, Edit3, KeyRound, QrCode, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  exportContactCode,
  exportDisposableContactCode,
  exportDisposableKeyFileContent,
  exportKeyFileContent,
  generateDisposableAlias,
} from '../lib/crypto';
import type { PendingAliasRecord, UserIdentity } from '../types';
import { QRCodeView } from './QRCodeView';
import { PWAInstallButton } from './PWAInstallButton';

interface MyKeyModalProps {
  identity: UserIdentity;
  onUpdateDisplayName: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onCreateDisposableAlias?: (alias: PendingAliasRecord) => void;
  onClose?: () => void;
  isModal?: boolean;
}

export const MyKeyPanel: React.FC<MyKeyModalProps> = ({
  identity,
  onUpdateDisplayName,
  onCreateDisposableAlias,
  onClose,
  isModal = false,
}) => {
  const [keyMode, setKeyMode] = useState<'main' | 'disposable'>('main');
  const [disposableAlias, setDisposableAlias] = useState<PendingAliasRecord | null>(null);
  const [generatingAlias, setGeneratingAlias] = useState(false);

  const [contactCode, setContactCode] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(identity.displayName);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');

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

  const handleExportKeyFile = async () => {
    const content =
      keyMode === 'disposable' && disposableAlias
        ? await exportDisposableKeyFileContent(disposableAlias)
        : await exportKeyFileContent(identity);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug =
      identity.displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'contato';
    const a = document.createElement('a');
    a.href = url;
    a.download = keyMode === 'disposable' ? `selo-${slug}-descartavel.key` : `selo-${slug}.key`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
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
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Minha Chave de Contato</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Compartilhe sua chave principal ou gere uma <strong className="text-slate-800 dark:text-slate-100">Chave Descartável</strong> exclusiva para um único contato.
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
            <div className="h-11 w-11 rounded-full bg-teal-700 text-white font-semibold flex items-center justify-center shrink-0">
              {identity.displayName.slice(0, 2).toUpperCase()}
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Código Copiado' : 'Copiar Código'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportKeyFile}
            className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Exportar Arquivo .key</span>
          </button>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            A outra pessoa deve abrir <strong className="text-slate-700 dark:text-slate-200">Adicionar Contato → Ler QR Code</strong> ou colar o código.
          </p>
          <button
            type="button"
            onClick={() => setShowQR((v) => !v)}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <QrCode className="w-4 h-4" />
            <span>{showQR ? 'Ocultar QR Code' : 'Mostrar QR Code'}</span>
          </button>
        </div>

        {showQR && contactCode && (
          <div className="pt-2 flex justify-center">
            <QRCodeView value={contactCode} size={208} label="Escaneie para adicionar contato" />
          </div>
        )}
      </div>

      <PWAInstallButton />
    </div>
  );
};
