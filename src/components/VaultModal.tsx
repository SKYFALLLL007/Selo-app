import React, { useState, useRef } from 'react';
import {
  Archive,
  ArrowDownToLine,
  CheckCircle2,
  FileCheck2,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  createEncryptedVault,
  decryptEncryptedVault,
  downloadVaultFile,
  shareVaultFile,
  type SeloVaultPayload,
} from '../lib/vault';
import type { Contact, ChatMessage, UserIdentity } from '../types';
import type { PinLockConfig } from '../lib/pinLock';
import type { AppearancePreferences } from '../lib/preferences';

interface VaultModalProps {
  identity: UserIdentity | null;
  contacts: Contact[];
  messages: ChatMessage[];
  pinConfig: PinLockConfig | null;
  appearance: AppearancePreferences;
  searchable: boolean;
  revokedPeers?: string[];
  onRestoreVault: (payload: SeloVaultPayload) => void;
  onClose: () => void;
  initialTab?: 'export' | 'import';
}

export const VaultModal: React.FC<VaultModalProps> = ({
  identity,
  contacts,
  messages,
  pinConfig,
  appearance,
  searchable,
  revokedPeers = [],
  onRestoreVault,
  onClose,
  initialTab = 'export',
}) => {
  const [tab, setTab] = useState<'export' | 'import'>(
    !identity ? 'import' : initialTab
  );

  // Export states
  const [exportPass, setExportPass] = useState('');
  const [exportConfirmPass, setExportConfirmPass] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportSuccess, setExportSuccess] = useState('');

  // Import states
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPass, setImportPass] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [unlockedPayload, setUnlockedPayload] = useState<SeloVaultPayload | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [lastBlob, setLastBlob] = useState<Blob | null>(null);

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identity) return;
    setExportError('');
    setExportSuccess('');
    setLastBlob(null);

    if (exportPass.length < 6) {
      setExportError('A senha do cofre deve ter no mínimo 6 caracteres.');
      return;
    }
    if (exportPass !== exportConfirmPass) {
      setExportError('A confirmação da senha não confere.');
      return;
    }

    setExporting(true);
    try {
      const payload: SeloVaultPayload = {
        v: 1,
        app: 'selo',
        exportedAt: Date.now(),
        identity,
        contacts,
        messages: messages.filter((m) => m.expiresAt === undefined || m.expiresAt > Date.now()),
        pinConfig,
        appearance,
        searchable,
        revokedPeers,
      };

      const blob = await createEncryptedVault(payload, exportPass);
      setLastBlob(blob);
      const res = await downloadVaultFile(blob, identity.displayName);
      if (res.ok) {
        setExportSuccess(
          `Arquivo de cofre (.selo) salvo com sucesso em: ${res.location || 'Downloads'}. Guarde a senha criada — ela é necessária para restaurar este arquivo.`
        );
      } else {
        setExportError(res.error || 'Não foi possível concluir o download do cofre.');
      }
      setExportPass('');
      setExportConfirmPass('');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Falha ao criar cofre criptografado.');
    } finally {
      setExporting(false);
    }
  };

  const handleSelectFile = (file: File) => {
    setImportError('');
    setUnlockedPayload(null);
    if (!file.name.endsWith('.selo') && !file.name.endsWith('.vault') && !file.name.endsWith('.bin')) {
      // Still allow but warn
    }
    setImportFile(file);
  };

  const handleUnlockImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) {
      setImportError('Selecione um arquivo de cofre (.selo).');
      return;
    }
    if (!importPass.trim()) {
      setImportError('Digite a senha do cofre.');
      return;
    }

    setImportError('');
    setImporting(true);
    try {
      const buffer = await importFile.arrayBuffer();
      const payload = await decryptEncryptedVault(new Uint8Array(buffer), importPass);
      setUnlockedPayload(payload);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Falha ao decifrar o cofre.');
      setUnlockedPayload(null);
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmRestore = () => {
    if (!unlockedPayload) return;
    onRestoreVault(unlockedPayload);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-2xl space-y-5 max-h-[92dvh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Cofre Criptografado de Backup
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Transfira suas chaves e conversas entre aparelhos com zero nuvem
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            disabled={!identity}
            onClick={() => {
              setTab('export');
              setExportError('');
              setExportSuccess('');
            }}
            className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
              tab === 'export'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <ArrowDownToLine className="w-4 h-4" />
            <span>Exportar Cofre</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('import');
              setImportError('');
            }}
            className={`min-h-[40px] flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'import'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>Restaurar Cofre</span>
          </button>
        </div>

        {tab === 'export' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>
                O arquivo <strong className="text-slate-800 dark:text-slate-100">.selo</strong> contém sua chave privada, contatos e histórico de mensagens. Ele é protegido por criptografia <strong className="text-teal-700 dark:text-teal-400">AES-256-GCM com PBKDF2 (150.000 iterações)</strong>.
              </p>
              <p className="text-amber-700 dark:text-amber-400 font-medium">
                Memorize ou anote a senha criada abaixo. Sem ela, é matematicamente impossível abrir o cofre.
              </p>
            </div>

            <form onSubmit={handleExport} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                  Senha para trancar o cofre (mínimo 6 dígitos)
                </label>
                <input
                  type="password"
                  value={exportPass}
                  onChange={(e) => setExportPass(e.target.value)}
                  placeholder="Crie uma senha forte..."
                  required
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                  Confirme a senha
                </label>
                <input
                  type="password"
                  value={exportConfirmPass}
                  onChange={(e) => setExportConfirmPass(e.target.value)}
                  placeholder="Repita a mesma senha..."
                  required
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              {exportError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                  {exportError}
                </p>
              )}

              {exportSuccess && (
                <div className="space-y-2">
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <p>{exportSuccess}</p>
                  </div>
                  {lastBlob && (
                    <button
                      type="button"
                      onClick={() => void shareVaultFile(lastBlob, identity?.displayName || 'meu-selo')}
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-teal-700/40 bg-teal-50 dark:bg-teal-950/60 px-4 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors cursor-pointer"
                    >
                      <ArrowDownToLine className="w-4 h-4" />
                      <span>Compartilhar / Salvar Cópia Extra (.selo)</span>
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={exporting || exportPass.length < 6}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>{exporting ? 'Criptografando cofre...' : 'Baixar Cofre Criptografado (.selo)'}</span>
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            {!unlockedPayload ? (
              <form onSubmit={handleUnlockImport} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    Arquivo de Cofre (.selo)
                  </label>
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-4 sm:p-6 text-center hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".selo,.vault,.bin"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSelectFile(f);
                        e.target.value = '';
                      }}
                    />
                    {importFile ? (
                      <div className="flex items-center justify-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-400">
                        <FileCheck2 className="w-5 h-5 shrink-0" />
                        <span className="truncate">{importFile.name}</span>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <Upload className="w-6 h-6 text-slate-400 mx-auto" />
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          Clique para escolher o arquivo <strong className="text-teal-700 dark:text-teal-400">.selo</strong>
                        </p>
                        <p className="text-xs text-slate-400 dark:text-slate-500">
                          O arquivo nunca sai do seu navegador
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                    Senha do Cofre
                  </label>
                  <input
                    type="password"
                    value={importPass}
                    onChange={(e) => setImportPass(e.target.value)}
                    placeholder="Digite a senha criada na exportação..."
                    required
                    className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {importError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                    {importError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={importing || !importFile || !importPass.trim()}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{importing ? 'Decifrando cofre...' : 'Destrancar e Conferir Cofre'}</span>
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/40 p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 text-teal-800 dark:text-teal-300 font-semibold text-sm">
                  <ShieldCheck className="w-5 h-5 text-teal-600" />
                  <span>Cofre Autenticado com Sucesso</span>
                </div>

                <div className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200 divide-y divide-teal-200/60 dark:divide-teal-900/60">
                  <div className="flex items-center justify-between py-1.5">
                    <span>Identidade:</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {unlockedPayload.identity.displayName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5">
                    <span>ID Selo:</span>
                    <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                      {unlockedPayload.identity.peerId}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5">
                    <span>Contatos salvos:</span>
                    <span className="font-semibold">{unlockedPayload.contacts.length}</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5">
                    <span>Mensagens no histórico:</span>
                    <span className="font-semibold">{unlockedPayload.messages.length}</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5">
                    <span>Exportado em:</span>
                    <span className="tabular-nums">
                      {new Date(unlockedPayload.exportedAt).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <p>
                    A restauração substituirá a chave e os contatos locais atuais pelos dados contidos neste cofre.
                  </p>
                </div>

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    className="flex-1 min-h-[44px] rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
                  >
                    Confirmar e Restaurar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockedPayload(null);
                      setImportPass('');
                    }}
                    className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
