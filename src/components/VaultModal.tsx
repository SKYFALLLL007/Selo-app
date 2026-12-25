import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  Cloud,
  FileCheck2,
  FolderOpen,
  Keyboard,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  clearAutoVaultCredentials,
  createEncryptedVault,
  decryptEncryptedVault,
  deleteZkVaultFromCloud,
  downloadVaultFile,
  fetchAndDecryptZkVault,
  loadAutoVaultCredentials,
  saveAutoVaultCredentials,
  saveZkVaultToCloud,
  shareVaultFile,
  ZK_MIN_PASSWORD_LENGTH,
  type SeloVaultPayload,
} from '../lib/vault';
import type { Contact, ChatMessage, UserIdentity } from '../types';
import type { PinLockConfig } from '../lib/pinLock';
import type { AppearancePreferences } from '../lib/preferences';
import { VaultSafeIcon } from './VaultSafeIcon';
import { SeloAdvancedKeyboard } from './SeloAdvancedKeyboard';

type VaultFieldId =
  | 'zkSaveName'
  | 'zkSavePass'
  | 'zkSaveConfirmPass'
  | 'zkDelName'
  | 'zkDelPass'
  | 'exportPass'
  | 'exportConfirmPass'
  | 'zkRestoreName'
  | 'zkRestorePass'
  | 'importPass';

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

function getPasswordStrength(pass: string): { label: string; score: number; color: string; tip?: string } {
  if (!pass) return { label: '', score: 0, color: 'bg-slate-200 dark:bg-slate-700' };

  let pool = 0;
  if (/[a-z]/.test(pass)) pool += 26;
  if (/[A-Z]/.test(pass)) pool += 26;
  if (/\d/.test(pass)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pass)) pool += 33;

  const words = pass.trim().split(/[\s\-._]+/);
  const isPassphrase = words.length >= 4 && words.every((w) => w.length >= 3);

  const entropyBits = isPassphrase
    ? Math.round(words.length * 13)
    : pool > 0
    ? Math.round(pass.length * (Math.log(pool) / Math.LN2))
    : 0;

  if (pass.length < ZK_MIN_PASSWORD_LENGTH) {
    return {
      label: `Curta (${pass.length}/${ZK_MIN_PASSWORD_LENGTH} caracteres mínimos)`,
      score: 1,
      color: 'bg-red-500',
      tip: `Use no mínimo ${ZK_MIN_PASSWORD_LENGTH} caracteres para proteger seu cofre.`,
    };
  }

  if (isPassphrase || entropyBits >= 75) {
    return {
      label: `Excelente · Frase-senha de alta entropia (~${entropyBits} bits)`,
      score: 4,
      color: 'bg-emerald-600',
      tip: 'Proteção máxima contra tentativas de adivinhar ou ataque de força bruta.',
    };
  }

  if (entropyBits >= 55) {
    return {
      label: `Muito forte (~${entropyBits} bits)`,
      score: 4,
      color: 'bg-emerald-500',
      tip: 'Excelente proteção combinada aos 600.000 ciclos PBKDF2.',
    };
  }

  if (entropyBits >= 40) {
    return {
      label: `Boa (~${entropyBits} bits)`,
      score: 3,
      color: 'bg-teal-500',
      tip: 'Boa segurança. Para nível máximo, adicione mais palavras ou símbolos.',
    };
  }

  return {
    label: `Razoável (~${entropyBits} bits) — use palavras mais longas ou símbolos`,
    score: 2,
    color: 'bg-amber-500',
    tip: 'Dica: juntar 4 ou mais palavras separadas cria uma frase-senha mais forte e fácil de lembrar.',
  };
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
  const [tab, setTab] = useState<'export' | 'import'>(!identity ? 'import' : initialTab);
  const [restoreSource, setRestoreSource] = useState<'cloud' | 'file'>('cloud');

  // Cloud ZK Save states
  const [autoCreds, setAutoCreds] = useState(() => loadAutoVaultCredentials());
  const [zkSaveName, setZkSaveName] = useState(() => loadAutoVaultCredentials()?.profileName || identity?.displayName || '');
  const [zkSavePass, setZkSavePass] = useState('');
  const [zkSaveConfirmPass, setZkSaveConfirmPass] = useState('');
  const [zkSaving, setZkSaving] = useState(false);
  const [zkSaveError, setZkSaveError] = useState('');
  const [zkSaveSuccess, setZkSaveSuccess] = useState('');
  const [maxStealthMode, setMaxStealthMode] = useState(false);

  // Cloud ZK Delete states
  const [showDeleteForm, setShowDeleteForm] = useState(false);
  const [zkDelName, setZkDelName] = useState(identity?.displayName || '');
  const [zkDelPass, setZkDelPass] = useState('');
  const [zkDeleting, setZkDeleting] = useState(false);
  const [zkDelError, setZkDelError] = useState('');
  const [zkDelSuccess, setZkDelSuccess] = useState('');

  // Local .selo Export states
  const [exportPass, setExportPass] = useState('');
  const [exportConfirmPass, setExportConfirmPass] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportSuccess, setExportSuccess] = useState('');
  const [lastBlob, setLastBlob] = useState<Blob | null>(null);

  // Cloud ZK Restore states
  const [zkRestoreName, setZkRestoreName] = useState(identity?.displayName || '');
  const [zkRestorePass, setZkRestorePass] = useState('');
  const [zkRestoring, setZkRestoring] = useState(false);
  const [zkRestoreError, setZkRestoreError] = useState('');

  // Local .selo Import states
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPass, setImportPass] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');

  // Shared authenticated preview
  const [unlockedPayload, setUnlockedPayload] = useState<SeloVaultPayload | null>(null);
  const [unlockedFrom, setUnlockedFrom] = useState<'cloud' | 'file' | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [vaultKeyboardOpen, setVaultKeyboardOpen] = useState(true);
  const [activeVaultField, setActiveVaultField] = useState<VaultFieldId>(() =>
    !identity ? 'zkRestoreName' : initialTab === 'import' ? 'zkRestoreName' : 'zkSavePass'
  );
  const [vaultCursorPos, setVaultCursorPos] = useState(0);
  const vaultFieldRefs = useRef<Record<VaultFieldId, HTMLInputElement | null>>({
    zkSaveName: null,
    zkSavePass: null,
    zkSaveConfirmPass: null,
    zkDelName: null,
    zkDelPass: null,
    exportPass: null,
    exportConfirmPass: null,
    zkRestoreName: null,
    zkRestorePass: null,
    importPass: null,
  });

  const handleSaveZkCloudRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);
  const handleDeleteZkCloudRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);
  const handleExportLocalRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);
  const handleUnlockZkCloudRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);
  const handleUnlockLocalFileRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);

  const vaultMetaRef = useRef({
    activeField: activeVaultField,
    zkSaveName,
    zkSavePass,
    zkSaveConfirmPass,
    zkDelName,
    zkDelPass,
    exportPass,
    exportConfirmPass,
    zkRestoreName,
    zkRestorePass,
    importPass,
  });
  vaultMetaRef.current = {
    activeField: activeVaultField,
    zkSaveName,
    zkSavePass,
    zkSaveConfirmPass,
    zkDelName,
    zkDelPass,
    exportPass,
    exportConfirmPass,
    zkRestoreName,
    zkRestorePass,
    importPass,
  };

  const zkStrength = useMemo(() => getPasswordStrength(zkSavePass), [zkSavePass]);

  const buildPayload = (): SeloVaultPayload | null => {
    if (!identity) return null;
    return {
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
  };

  const handleSaveZkCloud = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const payload = buildPayload();
    if (!payload) return;
    setZkSaveError('');
    setZkSaveSuccess('');

    if (zkSaveName.trim().length < 2) {
      setZkSaveError('Informe o nome do perfil (mínimo 2 caracteres).');
      return;
    }
    if (zkSavePass.length < ZK_MIN_PASSWORD_LENGTH) {
      setZkSaveError(`Use uma senha forte com no mínimo ${ZK_MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }
    if (zkSavePass !== zkSaveConfirmPass) {
      setZkSaveError('A confirmação da senha não confere.');
      return;
    }

    setZkSaving(true);
    try {
      const res = await saveZkVaultToCloud(payload, zkSaveName, zkSavePass);
      const kb = Math.max(1, Math.round(res.size / 1024));
      if (maxStealthMode) {
        clearAutoVaultCredentials();
        setAutoCreds(null);
        setZkSaveSuccess(
          `Cofre salvo na nuvem (${kb} KB · 600.000 ciclos PBKDF2). Modo Sigilo Máximo ativo: nenhuma credencial ou senha ficou salva neste aparelho.`
        );
      } else {
        const nextCreds = {
          profileName: zkSaveName.trim(),
          passphrase: zkSavePass,
          enabled: true,
          updatedAt: res.updatedAt,
          pendingSync: false,
        };
        saveAutoVaultCredentials(nextCreds);
        setAutoCreds(nextCreds);
        setZkSaveSuccess(
          `Cofre salvo (${kb} KB · 600.000 ciclos PBKDF2) e backup automático ativado. Contatos aceitos serão preservados se você reinstalar o app.`
        );
      }
      setZkSavePass('');
      setZkSaveConfirmPass('');
    } catch (err) {
      setZkSaveError(err instanceof Error ? err.message : 'Falha ao salvar cofre na nuvem.');
    } finally {
      setZkSaving(false);
    }
  };

  const handleDeleteZkCloud = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    setZkDelError('');
    setZkDelSuccess('');
    if (zkDelName.trim().length < 2 || !zkDelPass) {
      setZkDelError('Informe o nome do perfil e a senha do cofre para confirmar a exclusão.');
      return;
    }
    setZkDeleting(true);
    try {
      await deleteZkVaultFromCloud(zkDelName, zkDelPass);
      clearAutoVaultCredentials();
      setAutoCreds(null);
      setZkDelSuccess('Cofre apagado definitivamente da nuvem.');
      setZkDelPass('');
    } catch (err) {
      setZkDelError(err instanceof Error ? err.message : 'Não foi possível apagar o cofre.');
    } finally {
      setZkDeleting(false);
    }
  };

  const handleExportLocal = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const payload = buildPayload();
    if (!payload || !identity) return;
    setExportError('');
    setExportSuccess('');
    setLastBlob(null);

    if (exportPass.length < 6) {
      setExportError('A senha do arquivo deve ter no mínimo 6 caracteres.');
      return;
    }
    if (exportPass !== exportConfirmPass) {
      setExportError('A confirmação da senha não confere.');
      return;
    }

    setExporting(true);
    try {
      const blob = await createEncryptedVault(payload, exportPass);
      setLastBlob(blob);
      const res = await downloadVaultFile(blob, identity.displayName);
      if (res.ok) {
        setExportSuccess(
          `Arquivo .selo salvo em: ${res.location || 'Downloads'}. Guarde a senha para restaurar este backup.`
        );
      } else {
        setExportError(res.error || 'Não foi possível concluir o download do arquivo.');
      }
      setExportPass('');
      setExportConfirmPass('');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Falha ao criar arquivo criptografado.');
    } finally {
      setExporting(false);
    }
  };

  const handleUnlockZkCloud = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    setZkRestoreError('');
    if (zkRestoreName.trim().length < 2) {
      setZkRestoreError('Digite o nome de perfil usado ao salvar o cofre.');
      return;
    }
    if (!zkRestorePass) {
      setZkRestoreError('Digite a senha do cofre.');
      return;
    }
    setZkRestoring(true);
    try {
      const payload = await fetchAndDecryptZkVault(zkRestoreName, zkRestorePass);
      setUnlockedPayload(payload);
      setUnlockedFrom('cloud');
    } catch (err) {
      setZkRestoreError(err instanceof Error ? err.message : 'Não foi possível abrir o cofre.');
      setUnlockedPayload(null);
      setUnlockedFrom(null);
    } finally {
      setZkRestoring(false);
    }
  };

  const handleUnlockLocalFile = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!importFile) {
      setImportError('Selecione um arquivo de cofre (.selo).');
      return;
    }
    if (!importPass.trim()) {
      setImportError('Digite a senha do arquivo.');
      return;
    }
    setImportError('');
    setImporting(true);
    try {
      const buffer = await importFile.arrayBuffer();
      const payload = await decryptEncryptedVault(new Uint8Array(buffer), importPass);
      setUnlockedPayload(payload);
      setUnlockedFrom('file');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Falha ao decifrar o arquivo.');
      setUnlockedPayload(null);
      setUnlockedFrom(null);
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmRestore = () => {
    if (!unlockedPayload) return;
    if (unlockedFrom === 'cloud' && zkRestoreName.trim().length >= 2 && zkRestorePass.length >= ZK_MIN_PASSWORD_LENGTH) {
      const nextCreds = {
        profileName: zkRestoreName.trim(),
        passphrase: zkRestorePass,
        enabled: true,
        updatedAt: Date.now(),
        pendingSync: false,
      };
      saveAutoVaultCredentials(nextCreds);
      setAutoCreds(nextCreds);
    }
    onRestoreVault(unlockedPayload);
    onClose();
  };

  handleSaveZkCloudRef.current = handleSaveZkCloud;
  handleDeleteZkCloudRef.current = handleDeleteZkCloud;
  handleExportLocalRef.current = handleExportLocal;
  handleUnlockZkCloudRef.current = handleUnlockZkCloud;
  handleUnlockLocalFileRef.current = handleUnlockLocalFile;

  const activateVaultField = useCallback((field: VaultFieldId, cursor?: number | null) => {
    setActiveVaultField(field);
    setVaultKeyboardOpen(true);
    const val = vaultMetaRef.current[field] || '';
    setVaultCursorPos(
      typeof cursor === 'number' ? Math.min(Math.max(0, cursor), val.length) : val.length
    );
  }, []);

  const handleVaultKeyboardChange = useCallback((nextVal: string, nextCursor: number) => {
    const field = vaultMetaRef.current.activeField;
    setVaultCursorPos(nextCursor);
    switch (field) {
      case 'zkSaveName':
        setZkSaveName(nextVal);
        setZkSaveError('');
        break;
      case 'zkSavePass':
        setZkSavePass(nextVal);
        setZkSaveError('');
        break;
      case 'zkSaveConfirmPass':
        setZkSaveConfirmPass(nextVal);
        setZkSaveError('');
        break;
      case 'zkDelName':
        setZkDelName(nextVal);
        setZkDelError('');
        break;
      case 'zkDelPass':
        setZkDelPass(nextVal);
        setZkDelError('');
        break;
      case 'exportPass':
        setExportPass(nextVal);
        setExportError('');
        break;
      case 'exportConfirmPass':
        setExportConfirmPass(nextVal);
        setExportError('');
        break;
      case 'zkRestoreName':
        setZkRestoreName(nextVal);
        setZkRestoreError('');
        break;
      case 'zkRestorePass':
        setZkRestorePass(nextVal);
        setZkRestoreError('');
        break;
      case 'importPass':
        setImportPass(nextVal);
        setImportError('');
        break;
    }
  }, []);

  const handleVaultKeyboardSubmit = useCallback(() => {
    const meta = vaultMetaRef.current;
    switch (meta.activeField) {
      case 'zkSaveName':
        activateVaultField('zkSavePass', meta.zkSavePass.length);
        vaultFieldRefs.current.zkSavePass?.focus();
        break;
      case 'zkSavePass':
        activateVaultField('zkSaveConfirmPass', meta.zkSaveConfirmPass.length);
        vaultFieldRefs.current.zkSaveConfirmPass?.focus();
        break;
      case 'zkSaveConfirmPass':
        void handleSaveZkCloudRef.current?.();
        break;
      case 'zkDelName':
        activateVaultField('zkDelPass', meta.zkDelPass.length);
        vaultFieldRefs.current.zkDelPass?.focus();
        break;
      case 'zkDelPass':
        void handleDeleteZkCloudRef.current?.();
        break;
      case 'exportPass':
        activateVaultField('exportConfirmPass', meta.exportConfirmPass.length);
        vaultFieldRefs.current.exportConfirmPass?.focus();
        break;
      case 'exportConfirmPass':
        void handleExportLocalRef.current?.();
        break;
      case 'zkRestoreName':
        activateVaultField('zkRestorePass', meta.zkRestorePass.length);
        vaultFieldRefs.current.zkRestorePass?.focus();
        break;
      case 'zkRestorePass':
        void handleUnlockZkCloudRef.current?.();
        break;
      case 'importPass':
        void handleUnlockLocalFileRef.current?.();
        break;
    }
  }, [activateVaultField]);

  const handleVaultKeyboardClose = useCallback(() => {
    setVaultKeyboardOpen(false);
  }, []);

  useLayoutEffect(() => {
    const el = vaultFieldRefs.current[activeVaultField];
    if (!el) return;
    const val = vaultMetaRef.current[activeVaultField] || '';
    const clampedPos = Math.min(Math.max(0, vaultCursorPos), val.length);
    if (document.activeElement === el) {
      try {
        el.setSelectionRange(clampedPos, clampedPos);
      } catch {
        // Ignore selection error
      }
    }
    if (clampedPos >= val.length - 1) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [
    activeVaultField,
    vaultCursorPos,
    zkSaveName,
    zkSavePass,
    zkSaveConfirmPass,
    zkDelName,
    zkDelPass,
    exportPass,
    exportConfirmPass,
    zkRestoreName,
    zkRestorePass,
    importPass,
  ]);

  useEffect(() => {
    if (!vaultKeyboardOpen || unlockedPayload) return;
    const el = vaultFieldRefs.current[activeVaultField];
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      try {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {
        // Ignore scroll error
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeVaultField, vaultKeyboardOpen, unlockedPayload]);

  const activeVaultValue =
    activeVaultField === 'zkSaveName'
      ? zkSaveName
      : activeVaultField === 'zkSavePass'
      ? zkSavePass
      : activeVaultField === 'zkSaveConfirmPass'
      ? zkSaveConfirmPass
      : activeVaultField === 'zkDelName'
      ? zkDelName
      : activeVaultField === 'zkDelPass'
      ? zkDelPass
      : activeVaultField === 'exportPass'
      ? exportPass
      : activeVaultField === 'exportConfirmPass'
      ? exportConfirmPass
      : activeVaultField === 'zkRestoreName'
      ? zkRestoreName
      : activeVaultField === 'zkRestorePass'
      ? zkRestorePass
      : importPass;

  return (
    <div
      className={`fixed inset-0 z-50 h-dvh w-full bg-[#F6F7F9] dark:bg-slate-950 flex flex-col pt-[env(safe-area-inset-top)] ${
        vaultKeyboardOpen && !unlockedPayload ? '' : 'pb-[env(safe-area-inset-bottom)]'
      }`}
    >
      {/* Full-screen sticky header */}
      <header className="shrink-0 h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-2xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <VaultSafeIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
              Cofre Criptografado
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
              Cifragem total no aparelho
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!unlockedPayload && (
            <button
              type="button"
              onClick={() => setVaultKeyboardOpen((prev) => !prev)}
              title={
                vaultKeyboardOpen
                  ? 'Teclado Seguro Ativo (Toque para ocultar)'
                  : 'Abrir Teclado Seguro SeloChat'
              }
              aria-label="Alternar teclado seguro"
              className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                vaultKeyboardOpen
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-400 dark:border-emerald-600'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Keyboard className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Fechar cofre"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Scrollable body */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-xl mx-auto w-full px-4 py-5 space-y-5">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed text-center px-1">
            Zero acesso do servidor — seus dados são cifrados no seu aparelho e só abrem com a sua senha.
          </p>
          {/* Primary Tab Switcher */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 p-1">
            <button
              type="button"
              disabled={!identity}
              onClick={() => {
                setTab('export');
                setExportError('');
                setExportSuccess('');
                setZkSaveError('');
                setZkSaveSuccess('');
                activateVaultField('zkSavePass', zkSavePass.length);
              }}
              className={`min-h-[42px] flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                tab === 'export'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Lock className="w-4 h-4" />
              <span>Salvar / Backup</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('import');
                setImportError('');
                setZkRestoreError('');
                activateVaultField(
                  restoreSource === 'cloud' ? 'zkRestoreName' : 'importPass',
                  restoreSource === 'cloud' ? zkRestoreName.length : importPass.length
                );
              }}
              className={`min-h-[42px] flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'import'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Upload className="w-4 h-4" />
              <span>Restaurar</span>
            </button>
          </div>

          {tab === 'export' ? (
            <div className="space-y-5">
              {/* Zero-Knowledge Cloud Vault Card */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Cofre Nuvem Zero-Knowledge (Opcional)
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Tudo é trancado no seu aparelho antes de enviar com{' '}
                      <strong className="text-teal-700 dark:text-teal-400">
                        AES-256-GCM + PBKDF2 (600.000 ciclos)
                      </strong>
                      . Nem o servidor sabe seu nome de perfil ou senha.
                    </p>
                  </div>
                </div>

                {autoCreds ? (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-300 space-y-2">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                        <div className="min-w-0">
                          <p className="font-semibold">Backup automático ativo ({autoCreds.profileName})</p>
                          <p className="opacity-90 mt-0.5">
                            Seus contatos aceitos e bloqueios são sincronizados automaticamente na nuvem cifrada (600.000 ciclos).
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          clearAutoVaultCredentials();
                          setAutoCreds(null);
                        }}
                        className="shrink-0 text-[11px] font-semibold text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                      >
                        Desativar
                      </button>
                    </div>
                    <div className="pt-2 border-t border-emerald-200/60 dark:border-emerald-900/40 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          clearAutoVaultCredentials();
                          setAutoCreds(null);
                          setZkSaveSuccess('Modo Sigilo Máximo ativado: credenciais esquecidas deste aparelho. Seu cofre continua salvo na nuvem.');
                        }}
                        className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 underline hover:opacity-80 cursor-pointer"
                      >
                        Ativar Modo Sigilo Máximo (esquecer credenciais locais)
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <p>
                      Se você esquecer a senha ou o nome exato do perfil, ninguém consegue recuperar este cofre. Use uma senha longa e única.
                    </p>
                  </div>
                )}

                <form onSubmit={handleSaveZkCloud} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                      Nome de perfil do cofre
                    </label>
                    <input
                      ref={(el) => {
                        vaultFieldRefs.current.zkSaveName = el;
                      }}
                      type="text"
                      value={zkSaveName}
                      inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-form-type="other"
                      data-lpignore="true"
                      onFocus={(e) => activateVaultField('zkSaveName', e.currentTarget.selectionEnd)}
                      onClick={(e) => activateVaultField('zkSaveName', e.currentTarget.selectionEnd)}
                      onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? zkSaveName.length)}
                      onChange={(e) => {
                        setZkSaveName(e.target.value);
                        setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                      }}
                      placeholder="Ex.: Meu perfil"
                      required
                      className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                      Crie uma senha
                    </label>
                    <input
                      ref={(el) => {
                        vaultFieldRefs.current.zkSavePass = el;
                      }}
                      type="password"
                      value={zkSavePass}
                      inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-form-type="other"
                      data-lpignore="true"
                      onFocus={(e) => activateVaultField('zkSavePass', e.currentTarget.selectionEnd)}
                      onClick={(e) => activateVaultField('zkSavePass', e.currentTarget.selectionEnd)}
                      onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? zkSavePass.length)}
                      onChange={(e) => {
                        setZkSavePass(e.target.value);
                        setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                      }}
                      placeholder="Crie uma senha"
                      required
                      className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950"
                    />
                    {zkSavePass && (
                      <div className="mt-1.5 space-y-1">
                        <div className="grid grid-cols-4 gap-1 h-1.5">
                          {[1, 2, 3, 4].map((level) => (
                            <div
                              key={level}
                              className={`rounded-full ${
                                level <= zkStrength.score
                                  ? zkStrength.color
                                  : 'bg-slate-200 dark:bg-slate-800'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {zkStrength.label}
                        </p>
                        {zkStrength.tip && (
                          <p className="text-[11px] text-teal-700 dark:text-teal-400 leading-tight">
                            {zkStrength.tip}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                      Repita a senha
                    </label>
                    <input
                      ref={(el) => {
                        vaultFieldRefs.current.zkSaveConfirmPass = el;
                      }}
                      type="password"
                      value={zkSaveConfirmPass}
                      inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-form-type="other"
                      data-lpignore="true"
                      onFocus={(e) => activateVaultField('zkSaveConfirmPass', e.currentTarget.selectionEnd)}
                      onClick={(e) => activateVaultField('zkSaveConfirmPass', e.currentTarget.selectionEnd)}
                      onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? zkSaveConfirmPass.length)}
                      onChange={(e) => {
                        setZkSaveConfirmPass(e.target.value);
                        setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                      }}
                      placeholder="Repita a senha"
                      required
                      className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1.5">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={maxStealthMode}
                        onChange={(e) => setMaxStealthMode(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Modo Sigilo Máximo (não salvar senha no aparelho)
                        </span>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {maxStealthMode
                            ? 'Ativo: o cofre é salvo na nuvem com 600.000 ciclos PBKDF2, mas NENHUMA credencial fica armazenada no celular. Para restaurar no futuro, digite a senha manualmente.'
                            : 'Padrão: mantém a credencial protegida no cofre do aparelho para sincronizar contatos e bloqueios automaticamente.'}
                        </p>
                      </div>
                    </label>
                  </div>

                  {zkSaveError && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                      {zkSaveError}
                    </p>
                  )}

                  {zkSaveSuccess && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <p>{zkSaveSuccess}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={zkSaving || zkSavePass.length < ZK_MIN_PASSWORD_LENGTH}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <VaultSafeIcon className="w-4 h-4" />
                    <span>{zkSaving ? 'Trancando e enviando...' : 'Salvar Cofre na Nuvem'}</span>
                  </button>
                </form>

                {/* Collapsible Delete Cloud Vault */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteForm((v) => !v);
                      setZkDelError('');
                      setZkDelSuccess('');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{showDeleteForm ? 'Cancelar exclusão' : 'Apagar cofre da nuvem'}</span>
                  </button>

                  {showDeleteForm && (
                    <form onSubmit={handleDeleteZkCloud} className="mt-3 space-y-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20 p-3.5">
                      <p className="text-xs text-red-700 dark:text-red-300">
                        Confirme nome do perfil e senha para remover seu cofre cifrado do servidor.
                      </p>
                      <input
                        ref={(el) => {
                          vaultFieldRefs.current.zkDelName = el;
                        }}
                        type="text"
                        value={zkDelName}
                        inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        onFocus={(e) => activateVaultField('zkDelName', e.currentTarget.selectionEnd)}
                        onClick={(e) => activateVaultField('zkDelName', e.currentTarget.selectionEnd)}
                        onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? zkDelName.length)}
                        onChange={(e) => {
                          setZkDelName(e.target.value);
                          setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                        }}
                        placeholder="Nome de perfil do cofre"
                        required
                        className="w-full h-10 rounded-lg border border-red-200 dark:border-red-900 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500"
                      />
                      <input
                        ref={(el) => {
                          vaultFieldRefs.current.zkDelPass = el;
                        }}
                        type="password"
                        value={zkDelPass}
                        inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        onFocus={(e) => activateVaultField('zkDelPass', e.currentTarget.selectionEnd)}
                        onClick={(e) => activateVaultField('zkDelPass', e.currentTarget.selectionEnd)}
                        onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? zkDelPass.length)}
                        onChange={(e) => {
                          setZkDelPass(e.target.value);
                          setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                        }}
                        placeholder="Senha do cofre"
                        required
                        className="w-full h-10 rounded-lg border border-red-200 dark:border-red-900 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500"
                      />
                      {zkDelError && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                          {zkDelError}
                        </p>
                      )}
                      {zkDelSuccess && (
                        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                          {zkDelSuccess}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={zkDeleting}
                        className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{zkDeleting ? 'Apagando...' : 'Confirmar Exclusão Definitiva'}</span>
                      </button>
                    </form>
                  )}
                </div>
              </section>

              {/* Local Offline .selo File Card */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <ArrowDownToLine className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Arquivo Local .selo (100% Offline)
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Salve uma cópia cifrada com <strong className="text-teal-700 dark:text-teal-400">PBKDF2 (600.000 ciclos) + AES-256-GCM</strong> diretamente no seu aparelho, cartão ou armazenamento externo sem usar nenhum servidor.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleExportLocal} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                      Senha do arquivo (mínimo 6 caracteres)
                    </label>
                    <input
                      ref={(el) => {
                        vaultFieldRefs.current.exportPass = el;
                      }}
                      type="password"
                      value={exportPass}
                      inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-form-type="other"
                      data-lpignore="true"
                      onFocus={(e) => activateVaultField('exportPass', e.currentTarget.selectionEnd)}
                      onClick={(e) => activateVaultField('exportPass', e.currentTarget.selectionEnd)}
                      onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? exportPass.length)}
                      onChange={(e) => {
                        setExportPass(e.target.value);
                        setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                      }}
                      placeholder="Crie uma senha"
                      required
                      className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                      Confirme a senha
                    </label>
                    <input
                      ref={(el) => {
                        vaultFieldRefs.current.exportConfirmPass = el;
                      }}
                      type="password"
                      value={exportConfirmPass}
                      inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-form-type="other"
                      data-lpignore="true"
                      onFocus={(e) => activateVaultField('exportConfirmPass', e.currentTarget.selectionEnd)}
                      onClick={(e) => activateVaultField('exportConfirmPass', e.currentTarget.selectionEnd)}
                      onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? exportConfirmPass.length)}
                      onChange={(e) => {
                        setExportConfirmPass(e.target.value);
                        setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                      }}
                      placeholder="Repita a senha"
                      required
                      className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950"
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
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ArrowDownToLine className="w-4 h-4" />
                    <span>{exporting ? 'Criptografando arquivo...' : 'Baixar Arquivo .selo'}</span>
                  </button>
                </form>
              </section>
            </div>
          ) : (
            <div className="space-y-4">
              {!unlockedPayload ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                  {/* Restore sub-mode switcher */}
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreSource('cloud');
                        setImportError('');
                        activateVaultField('zkRestoreName', zkRestoreName.length);
                      }}
                      className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        restoreSource === 'cloud'
                          ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      <span>Cofre Nuvem</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreSource('file');
                        setZkRestoreError('');
                        activateVaultField('importPass', importPass.length);
                      }}
                      className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        restoreSource === 'file'
                          ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Arquivo .selo</span>
                    </button>
                  </div>

                  {restoreSource === 'cloud' ? (
                    <form onSubmit={handleUnlockZkCloud} className="space-y-3.5">
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        Digite o mesmo nome de perfil e a senha forte usados ao salvar. A decifragem acontece totalmente no seu aparelho.
                      </p>
                      <div>
                        <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                          Nome de perfil
                        </label>
                        <input
                          ref={(el) => {
                            vaultFieldRefs.current.zkRestoreName = el;
                          }}
                          type="text"
                          value={zkRestoreName}
                          inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          data-form-type="other"
                          data-lpignore="true"
                          onFocus={(e) => activateVaultField('zkRestoreName', e.currentTarget.selectionEnd)}
                          onClick={(e) => activateVaultField('zkRestoreName', e.currentTarget.selectionEnd)}
                          onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? zkRestoreName.length)}
                          onChange={(e) => {
                            setZkRestoreName(e.target.value);
                            setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                          }}
                          placeholder="Digite o nome de perfil..."
                          required
                          className={`w-full h-11 rounded-xl border bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:bg-white dark:focus:bg-slate-950 ${
                            vaultKeyboardOpen && activeVaultField === 'zkRestoreName'
                              ? 'border-teal-600 ring-2 ring-teal-600/30 bg-white dark:bg-slate-950'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                          Senha do cofre
                        </label>
                        <input
                          ref={(el) => {
                            vaultFieldRefs.current.zkRestorePass = el;
                          }}
                          type="password"
                          value={zkRestorePass}
                          inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          data-form-type="other"
                          data-lpignore="true"
                          onFocus={(e) => activateVaultField('zkRestorePass', e.currentTarget.selectionEnd)}
                          onClick={(e) => activateVaultField('zkRestorePass', e.currentTarget.selectionEnd)}
                          onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? zkRestorePass.length)}
                          onChange={(e) => {
                            setZkRestorePass(e.target.value);
                            setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                          }}
                          placeholder="Digite a senha do cofre"
                          required
                          className={`w-full h-11 rounded-xl border bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:bg-white dark:focus:bg-slate-950 ${
                            vaultKeyboardOpen && activeVaultField === 'zkRestorePass'
                              ? 'border-teal-600 ring-2 ring-teal-600/30 bg-white dark:bg-slate-950'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                          }`}
                        />
                      </div>

                      {zkRestoreError && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                          {zkRestoreError}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={zkRestoring || !zkRestoreName.trim() || !zkRestorePass}
                        className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-4 h-4" />
                        <span>{zkRestoring ? 'Abrindo e decifrando...' : 'Abrir Cofre na Nuvem'}</span>
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleUnlockLocalFile} className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                          Arquivo de Cofre (.selo)
                        </label>
                        <div
                          onClick={() => fileInputRef.current?.click()}
                          className="cursor-pointer border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-5 text-center hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                        >
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept=".selo,.vault,.bin"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                setImportError('');
                                setUnlockedPayload(null);
                                setImportFile(f);
                              }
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
                                Clique para escolher o arquivo{' '}
                                <strong className="text-teal-700 dark:text-teal-400">.selo</strong>
                              </p>
                              <p className="text-xs text-slate-400 dark:text-slate-500">
                                O arquivo nunca sai do seu aparelho
                              </p>
                            </div>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
                          Senha do arquivo
                        </label>
                        <input
                          ref={(el) => {
                            vaultFieldRefs.current.importPass = el;
                          }}
                          type="password"
                          value={importPass}
                          inputMode={vaultKeyboardOpen ? 'none' : 'text'}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          data-form-type="other"
                          data-lpignore="true"
                          onFocus={(e) => activateVaultField('importPass', e.currentTarget.selectionEnd)}
                          onClick={(e) => activateVaultField('importPass', e.currentTarget.selectionEnd)}
                          onSelect={(e) => setVaultCursorPos(e.currentTarget.selectionEnd ?? importPass.length)}
                          onChange={(e) => {
                            setImportPass(e.target.value);
                            setVaultCursorPos(e.currentTarget.selectionEnd ?? e.target.value.length);
                          }}
                          placeholder="Digite a senha criada na exportação"
                          required
                          className={`w-full h-11 rounded-xl border bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:bg-white dark:focus:bg-slate-950 ${
                            vaultKeyboardOpen && activeVaultField === 'importPass'
                              ? 'border-teal-600 ring-2 ring-teal-600/30 bg-white dark:bg-slate-950'
                              : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                          }`}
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
                        <span>{importing ? 'Decifrando arquivo...' : 'Destrancar e Conferir Arquivo'}</span>
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                  <div className="flex items-center gap-2 text-teal-800 dark:text-teal-300 font-semibold text-sm">
                    <ShieldCheck className="w-5 h-5 text-teal-600" />
                    <span>
                      {unlockedFrom === 'cloud'
                        ? 'Cofre Nuvem Autenticado com Sucesso'
                        : 'Arquivo .selo Autenticado com Sucesso'}
                    </span>
                  </div>

                  <div className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200 divide-y divide-slate-100 dark:divide-slate-800">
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
                      <span>Salvo em:</span>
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
                      className="flex-1 min-h-[46px] rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
                    >
                      Confirmar e Restaurar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUnlockedPayload(null);
                        setUnlockedFrom(null);
                        setImportPass('');
                        setZkRestorePass('');
                      }}
                      className="min-h-[46px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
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

      {vaultKeyboardOpen && !unlockedPayload && (
        <SeloAdvancedKeyboard
          value={activeVaultValue}
          cursorPosition={vaultCursorPos}
          onChange={handleVaultKeyboardChange}
          onSubmit={handleVaultKeyboardSubmit}
          onClose={handleVaultKeyboardClose}
          showSuggestions={false}
          privacyLabel="Cofre protegido · Teclado SeloChat"
        />
      )}
    </div>
  );
};
