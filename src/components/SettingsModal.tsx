import React, { useState } from 'react';
import {
  Archive,
  Bell,
  Brain,
  Captions,
  Check,
  Download,
  EyeOff,
  FileCheck2,
  Image as ImageIcon,
  Lock,
  LockOpen,
  Moon,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
  Type,
  UserX,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import {
  clearDuressPin,
  clearPinLock,
  isValidPinFormat,
  setupDuressPin,
  setupPinLock,
  updatePinAutoLock,
  verifyPinLock,
  type PinAutoLockMinutes,
  type PinLockConfig,
} from '../lib/pinLock';
import type {
  AppearancePreferences,
  BackgroundLiveAudioMode,
  BackgroundLivePhotoMode,
  FontScale,
  LivePhotoSourceMode,
  ThemeMode,
} from '../lib/preferences';
import {
  getBlindPushDiagnosticHint,
  hasNativeAndroidNotifications,
  isIosDevice,
  isRunningInIframe,
  isStandalonePwa,
  type SeloNotificationPermission,
} from '../lib/notifications';
import {
  DEFAULT_PUBLIC_RELAY_URL,
  getConfiguredServerBaseUrl,
  isNativeCapacitorRuntime,
  loadCustomServerUrl,
  saveCustomServerUrl,
  testSeloServerHealth,
} from '../lib/serverEndpoint';
import { SELO_APP_VERSION } from '../lib/appVersion';
import {
  applyReadyOtaUpdateNow,
  formatApkSize,
  getApkDownloadHref,
  getInstalledApkInfo,
  triggerNativeApkInstall,
  type ApkLatestInfo,
  type ApkUpdateStatusDetail,
  type InstalledApkInfo,
  type OtaStatusDetail,
} from '../lib/appUpdater';

interface SettingsModalProps {
  appearance: AppearancePreferences;
  onChangeAppearance: (next: AppearancePreferences) => void;
  pinConfig: PinLockConfig | null;
  onPinConfigChange: (next: PinLockConfig | null) => void;
  onLockNow: () => void;
  notifPermission: SeloNotificationPermission;
  blindPushEnabled?: boolean;
  blindPushSupported?: boolean;
  blindPushBusy?: boolean;
  blindPushError?: string;
  onToggleBlindPush?: () => void;
  searchable?: boolean;
  onToggleSearchable?: () => void;
  onOpenVault?: () => void;
  onOpenSentinel?: () => void;
  apkLatestInfo?: ApkLatestInfo | null;
  installedApkInfo?: InstalledApkInfo;
  otaStatus?: OtaStatusDetail | null;
  apkUpdateStatus?: ApkUpdateStatusDetail | null;
  checkingUpdates?: boolean;
  onCheckUpdates?: () => void;
  onWipeAllLocalData?: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  appearance,
  onChangeAppearance,
  pinConfig,
  onPinConfigChange,
  onLockNow,
  notifPermission,
  blindPushEnabled = false,
  blindPushSupported = false,
  blindPushBusy = false,
  blindPushError = '',
  onToggleBlindPush,
  searchable = true,
  onToggleSearchable,
  onOpenVault,
  onOpenSentinel,
  apkLatestInfo = null,
  installedApkInfo,
  otaStatus = null,
  apkUpdateStatus = null,
  checkingUpdates = false,
  onCheckUpdates,
  onWipeAllLocalData,
  onClose,
}) => {
  const [confirmingWipe, setConfirmingWipe] = useState(false);
  const [pinMode, setPinMode] = useState<'idle' | 'setup' | 'disable' | 'duress-setup' | 'duress-disable'>('idle');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState<PinAutoLockMinutes>(
    pinConfig?.autoLockMinutes ?? 1
  );
  const [pinError, setPinError] = useState('');
  const [pinSuccess, setPinSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const [savedServerUrl, setSavedServerUrl] = useState(() => loadCustomServerUrl());
  const [serverUrlInput, setServerUrlInput] = useState(() => getConfiguredServerBaseUrl());
  const [serverTestBusy, setServerTestBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  const [serverSuccess, setServerSuccess] = useState('');
  const isNativeApk = isNativeCapacitorRuntime();

  const setTheme = (theme: ThemeMode) => {
    onChangeAppearance({ ...appearance, theme });
  };

  const setFontScale = (fontScale: FontScale) => {
    onChangeAppearance({ ...appearance, fontScale });
  };

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError('');
    setServerSuccess('');
    if (serverTestBusy) return;

    const trimmed = serverUrlInput.trim();
    if (!trimmed) {
      saveCustomServerUrl('');
      setSavedServerUrl('');
      setServerUrlInput(getConfiguredServerBaseUrl());
      setServerSuccess(
        isNativeApk
          ? `Restaurado para o servidor padrão do Selo (${DEFAULT_PUBLIC_RELAY_URL}).`
          : 'Restaurado para usar o próprio servidor deste site.'
      );
      return;
    }

    setServerTestBusy(true);
    try {
      const result = await testSeloServerHealth(trimmed);
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      const saved = saveCustomServerUrl(result.normalizedUrl);
      setSavedServerUrl(saved);
      setServerUrlInput(saved);
      setServerSuccess('Servidor Selo conectado com sucesso!');
    } finally {
      setServerTestBusy(false);
    }
  };

  const handleClearServerUrl = () => {
    saveCustomServerUrl('');
    setSavedServerUrl('');
    setServerUrlInput(getConfiguredServerBaseUrl());
    setServerError('');
    setServerSuccess(
      isNativeApk
        ? `Restaurado para o servidor padrão do Selo (${DEFAULT_PUBLIC_RELAY_URL}).`
        : 'Restaurado para o servidor padrão deste site.'
    );
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinSuccess('');
    if (busy) return;

    if (pinConfig) {
      const ok = await verifyPinLock(currentPin);
      if (!ok) {
        setPinError('PIN atual incorreto.');
        return;
      }
    }

    if (!isValidPinFormat(newPin)) {
      setPinError('O novo PIN deve ter entre 4 e 8 dígitos numéricos.');
      return;
    }

    if (newPin !== confirmPin) {
      setPinError('A confirmação do PIN não confere.');
      return;
    }

    setBusy(true);
    try {
      const saved = await setupPinLock(newPin, autoLockMinutes);
      onPinConfigChange(saved);
      setPinMode('idle');
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setPinSuccess('PIN local ativado com sucesso.');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Falha ao salvar PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisablePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinSuccess('');
    if (busy) return;
    setBusy(true);
    try {
      const ok = await verifyPinLock(currentPin);
      if (!ok) {
        setPinError('PIN atual incorreto.');
        return;
      }
      clearPinLock();
      onPinConfigChange(null);
      setPinMode('idle');
      setCurrentPin('');
      setPinSuccess('Bloqueio por PIN removido.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeAutoLock = (mins: PinAutoLockMinutes) => {
    setAutoLockMinutes(mins);
    if (pinConfig) {
      const updated = updatePinAutoLock(mins);
      if (updated) onPinConfigChange(updated);
    }
  };

  const handleSaveDuressPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinSuccess('');
    if (busy) return;
    if (!isValidPinFormat(newPin)) {
      setPinError('O PIN de coação deve ter entre 4 e 8 dígitos numéricos.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('A confirmação do PIN de coação não confere.');
      return;
    }
    setBusy(true);
    try {
      const updated = await setupDuressPin(newPin, currentPin);
      onPinConfigChange(updated);
      setPinMode('idle');
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setPinSuccess('PIN de Coação (Modo Isca) ativado.');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Falha ao salvar PIN de coação.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableDuressPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinSuccess('');
    if (busy) return;
    setBusy(true);
    try {
      const updated = await clearDuressPin(currentPin);
      if (updated) onPinConfigChange(updated);
      setPinMode('idle');
      setCurrentPin('');
      setPinSuccess('PIN de Coação removido.');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Falha ao remover PIN de coação.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl space-y-5 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              Aparência e Segurança Local
            </h3>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
              Ajuste o tema, o tamanho das letras e o bloqueio por PIN neste aparelho.
            </p>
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

        {/* Wipe Local Keys & History */}
        <div className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/25 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-red-900 dark:text-red-200">
              <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>Apagar Chaves e Histórico Local</span>
            </span>
          </div>
          <p className="text-xs text-red-700/90 dark:text-red-300/80 leading-relaxed">
            Apaga permanentemente sua identidade, chaves criptográficas, contatos e mensagens deste aparelho para você começar do zero.
          </p>
          {!confirmingWipe ? (
            <button
              type="button"
              onClick={() => setConfirmingWipe(true)}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold px-4 py-2 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Apagar Chaves e Histórico Local</span>
            </button>
          ) : (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold text-red-900 dark:text-red-100">
                Tem certeza? Esta ação apagará tudo deste dispositivo e não pode ser desfeita.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingWipe(false);
                    onWipeAllLocalData?.();
                  }}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-bold px-3 py-2 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Sim, Apagar Tudo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingWipe(false)}
                  className="min-h-[42px] inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium px-4 py-2 cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Theme Mode */}
        <div className="space-y-2">
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {appearance.theme === 'dark' ? (
              <Moon className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            ) : (
              <Sun className="w-4 h-4 text-teal-700" />
            )}
            <span>Tema da Tela</span>
          </span>
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                appearance.theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sun className="w-4 h-4" />
              <span>Modo Claro</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                appearance.theme === 'dark'
                  ? 'bg-slate-950 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Moon className="w-4 h-4" />
              <span>Modo Escuro</span>
            </button>
          </div>
        </div>

        {/* Font Scale */}
        <div className="space-y-2">
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Type className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Tamanho da Letra</span>
          </span>
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {(
              [
                { id: 'normal', label: 'Padrão' },
                { id: 'large', label: 'Grande' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFontScale(opt.id)}
                className={`min-h-[42px] rounded-lg px-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  appearance.fontScale === opt.id
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Accessibility: Audio <-> Text */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Captions className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Transformar Áudios em Texto
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {appearance.autoTranscribeAudio
                    ? 'Ativo · Transcreve automaticamente áudios recebidos no chat'
                    : 'Manual · Use o botão "Ler em Texto" em cada áudio'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onChangeAppearance({
                  ...appearance,
                  autoTranscribeAudio: !appearance.autoTranscribeAudio,
                })
              }
              className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                appearance.autoTranscribeAudio
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              {appearance.autoTranscribeAudio ? 'Automático' : 'Manual'}
            </button>
          </div>

          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Volume2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Botão "Ouvir" nas Mensagens Escritas
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {appearance.speakTextMessages
                    ? 'Ativo · Permite ouvir textos falados em voz alta no chat'
                    : 'Ajuda quem não sabe ler a ouvir mensagens de texto'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onChangeAppearance({
                  ...appearance,
                  speakTextMessages: !appearance.speakTextMessages,
                })
              }
              className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                appearance.speakTextMessages
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              {appearance.speakTextMessages ? 'Ativo' : 'Ativar'}
            </button>
          </div>
        </div>

        {/* Anti-Screenshot / Screen Capture Protection */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Bloqueador de Captura de Tela</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {appearance.antiScreenshot !== false
                  ? 'Ativo (protege contra prints e gravações)'
                  : 'Desativado'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeAppearance({
                ...appearance,
                antiScreenshot: appearance.antiScreenshot === false,
              })
            }
            className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              appearance.antiScreenshot !== false
                ? 'bg-teal-700 text-white'
                : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
            }`}
          >
            {appearance.antiScreenshot !== false ? 'Ativo' : 'Desativado'}
          </button>
        </div>

        {/* Metadata EXIF/GPS Stripper */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileCheck2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Limpeza de Metadados (EXIF/GPS)</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {appearance.stripMetadata !== false
                  ? 'Remove câmera, GPS, hora e tags ocultas antes de enviar fotos e arquivos'
                  : 'Desativado (envia metadados originais)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeAppearance({
                ...appearance,
                stripMetadata: appearance.stripMetadata === false,
              })
            }
            className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              appearance.stripMetadata !== false
                ? 'bg-teal-700 text-white'
                : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
            }`}
          >
            {appearance.stripMetadata !== false ? 'Ativo' : 'Desativado'}
          </button>
        </div>

        {/* Sealed Sender + Padding */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <EyeOff className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Remetente Oculto + Padding</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {appearance.sealedSender !== false
                  ? 'Oculta quem enviou do relê e padroniza tamanhos de pacote'
                  : 'Modo compatível padrão'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeAppearance({
                ...appearance,
                sealedSender: appearance.sealedSender === false,
              })
            }
            className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              appearance.sealedSender !== false
                ? 'bg-teal-700 text-white'
                : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
            }`}
          >
            {appearance.sealedSender !== false ? 'Ativo' : 'Desativado'}
          </button>
        </div>

        {/* Blind Push (App Closed / Background) */}
        {onToggleBlindPush && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    Alertas com App Fechado (Push Cego)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {!blindPushSupported
                      ? getBlindPushDiagnosticHint()
                      : hasNativeAndroidNotifications() && notifPermission === 'denied'
                      ? 'Permissão bloqueada no Android. Libere as notificações do Selo nas Configurações do aparelho.'
                      : blindPushEnabled && notifPermission === 'granted'
                      ? hasNativeAndroidNotifications()
                        ? 'Ativo · Escuta nativa no Android avisa com o app minimizado ou fechado (sem Google/Firebase)'
                        : 'Ativo · Avisa na tela sem enviar conteúdo, contatos ou remetente'
                      : hasNativeAndroidNotifications()
                      ? 'Desligado · Ative para receber notificações no Android mesmo com o Selo fechado'
                      : 'Desligado (silêncio máximo sem passar por Apple/Google)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleBlindPush}
                disabled={blindPushBusy || notifPermission === 'denied'}
                className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
                  blindPushEnabled && notifPermission === 'granted'
                    ? 'bg-teal-700 text-white'
                    : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                {blindPushBusy
                  ? 'Salvando...'
                  : blindPushEnabled && notifPermission === 'granted'
                  ? 'Ativo'
                  : 'Ativar'}
              </button>
            </div>
            {!blindPushSupported && isRunningInIframe() && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 transition-colors"
              >
                Abrir Selo em Nova Aba
              </a>
            )}
            {!blindPushSupported && !isRunningInIframe() && isIosDevice() && !isStandalonePwa() && (
              <ol className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1 text-xs text-slate-600 dark:text-slate-300 list-decimal list-inside">
                <li>Abra este link no <strong>Safari</strong> (não no Chrome ou dentro de outro app).</li>
                <li>Toque em <strong>Compartilhar</strong> e escolha <strong>Adicionar à Tela de Início</strong>.</li>
                <li>Feche o navegador, abra o ícone do <strong>Selo</strong> na tela inicial e toque em <strong>Ativar</strong>.</li>
              </ol>
            )}
            {blindPushError && (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300" role="alert">
                {blindPushError}
              </p>
            )}
          </div>
        )}

        {/* Background Live Audio Mode */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <Waves className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Áudio rápido no Pulso Tátil (App fechado)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Define se um áudio curto enviado junto com o pulso pode tocar automaticamente quando o Selo estiver fechado no Android.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'always', label: 'Tocar sempre' },
                { id: 'headset', label: 'Só no fone' },
                { id: 'off', label: 'Desligado' },
              ] as const satisfies ReadonlyArray<{ id: BackgroundLiveAudioMode; label: string }>
            ).map((opt) => {
              const activeMode = appearance.backgroundLiveAudio ?? 'always';
              const isSelected = activeMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onChangeAppearance({ ...appearance, backgroundLiveAudio: opt.id })
                  }
                  className={`min-h-[38px] rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Photo Privacy Mode */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <ImageIcon className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Foto ao vivo no Pulso Tátil (Privacidade)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Controla quando uma foto instantânea pode abrir na sua tela e se aceita imagens enviadas pelo contato ou apenas a sua foto secreta.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Quando exibir na tela
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'always', label: 'Sempre' },
                  { id: 'open-only', label: 'Só app aberto' },
                  { id: 'off', label: 'Desligado' },
                ] as const satisfies ReadonlyArray<{ id: BackgroundLivePhotoMode; label: string }>
              ).map((opt) => {
                const activeMode = appearance.backgroundLivePhoto ?? 'always';
                const isSelected = activeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onChangeAppearance({ ...appearance, backgroundLivePhoto: opt.id })
                    }
                    className={`min-h-[38px] rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Qual foto permitir
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'both', label: 'Enviada ou minha' },
                  { id: 'secret-only', label: 'Só minha foto secreta' },
                ] as const satisfies ReadonlyArray<{ id: LivePhotoSourceMode; label: string }>
              ).map((opt) => {
                const activeSource = appearance.livePhotoSourcePrivacy ?? 'both';
                const isSelected = activeSource === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      onChangeAppearance({ ...appearance, livePhotoSourcePrivacy: opt.id })
                    }
                    className={`min-h-[38px] rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Name Directory Search Toggle */}
        {onToggleSearchable && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Search className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Busca pelo seu nome</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {searchable
                    ? 'Quem souber seu apelido pode encontrar você no Buscar e enviar a chave direto pelo Selo'
                    : 'Seu perfil fica oculto nas buscas por nome'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleSearchable}
              className={`min-h-[40px] px-3.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                searchable
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              {searchable ? 'Ativa' : 'Oculta'}
            </button>
          </div>
        )}

        {/* Relay Server URL (APK & Custom Relays) */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Server className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                Servidor do Relé (Online e YouTube)
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
              {savedServerUrl ? 'Personalizado' : isNativeApk ? 'Padrão Selo' : 'Padrão'}
            </span>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isNativeApk
              ? 'Este APK já vem conectado de fábrica ao servidor público do Selo. Opcionalmente, você pode informar outro servidor próprio abaixo.'
              : 'No navegador, o Selo já usa este próprio site. Opcionalmente, você pode apontar para outro servidor Selo público.'}
          </p>

          <form onSubmit={handleSaveServerUrl} className="space-y-2.5">
            <input
              type="url"
              value={serverUrlInput}
              onChange={(e) => {
                setServerUrlInput(e.target.value);
                setServerError('');
                setServerSuccess('');
              }}
              placeholder={DEFAULT_PUBLIC_RELAY_URL}
              className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={serverTestBusy}
                className="flex-1 min-h-[40px] rounded-xl bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs sm:text-sm font-medium text-white cursor-pointer disabled:opacity-50"
              >
                {serverTestBusy ? 'Testando conexão...' : 'Testar e Salvar'}
              </button>
              {savedServerUrl && (
                <button
                  type="button"
                  onClick={handleClearServerUrl}
                  className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>
          </form>

          {serverSuccess && (
            <p className="text-xs sm:text-sm font-medium text-teal-700 dark:text-teal-400 flex items-center gap-1.5">
              <Check className="w-4 h-4 shrink-0" />
              <span>{serverSuccess}</span>
            </p>
          )}
          {serverError && (
            <p className="text-xs sm:text-sm font-medium text-red-600 dark:text-red-400" role="alert">
              {serverError}
            </p>
          )}
        </div>

        {/* PIN Lock Section */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {pinConfig ? (
                <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              ) : (
                <LockOpen className="w-4 h-4 text-slate-500 shrink-0" />
              )}
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                Bloqueio por PIN Local
              </span>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {pinConfig ? 'Ativo' : 'Desativado'}
            </span>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Exige um PIN numérico para abrir suas conversas e chaves salvas neste aparelho.
          </p>

          {pinSuccess && (
            <p className="text-sm font-medium text-teal-700 dark:text-teal-400 flex items-center gap-1.5">
              <Check className="w-4 h-4" />
              <span>{pinSuccess}</span>
            </p>
          )}
          {pinError && (
            <p className="text-sm font-medium text-red-600 dark:text-red-400" role="alert">
              {pinError}
            </p>
          )}

          {pinMode === 'idle' && (
            <div className="space-y-3">
              {pinConfig && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Tempo para bloquear automaticamente ao sair do app
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { v: 0, label: 'Imediato' },
                        { v: 1, label: '1 min' },
                        { v: 5, label: '5 min' },
                        { v: -1, label: 'Manual' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.v}
                        type="button"
                        onClick={() => handleChangeAutoLock(opt.v)}
                        className={`min-h-[38px] rounded-lg border px-2 text-xs font-medium cursor-pointer transition-colors ${
                          autoLockMinutes === opt.v
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPinError('');
                    setPinSuccess('');
                    setPinMode('setup');
                  }}
                  className="min-h-[42px] flex-1 rounded-xl bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  {pinConfig ? 'Alterar PIN' : 'Criar PIN de Bloqueio'}
                </button>
                {pinConfig && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onLockNow();
                      }}
                      className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                    >
                      Bloquear Agora
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPinError('');
                        setPinSuccess('');
                        setPinMode('disable');
                      }}
                      className="min-h-[42px] rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer whitespace-nowrap"
                    >
                      Remover PIN
                    </button>
                  </>
                )}
              </div>

              {pinConfig && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <UserX className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>PIN de Coação (Modo Isca)</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {pinConfig.duressEnabled
                        ? 'Ativo · Ao digitar este PIN, apaga tudo e abre um perfil isca'
                        : 'Opcional · Abre um perfil limpo destruindo os dados reais em emergência'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setPinError('');
                        setPinSuccess('');
                        setCurrentPin('');
                        setNewPin('');
                        setConfirmPin('');
                        setPinMode('duress-setup');
                      }}
                      className="min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                    >
                      {pinConfig.duressEnabled ? 'Alterar' : 'Configurar'}
                    </button>
                    {pinConfig.duressEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          setPinError('');
                          setPinSuccess('');
                          setCurrentPin('');
                          setPinMode('duress-disable');
                        }}
                        className="min-h-[36px] rounded-lg border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer whitespace-nowrap"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {pinMode === 'setup' && (
            <form onSubmit={handleSavePin} className="space-y-3">
              {pinConfig && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="PIN atual"
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  required
                />
              )}
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="Novo PIN (4 a 8 dígitos)"
                className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                required
                autoFocus
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="Repita o novo PIN"
                className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                required
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 min-h-[42px] rounded-xl bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Salvar PIN'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinMode('idle');
                    setPinError('');
                  }}
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {pinMode === 'disable' && (
            <form onSubmit={handleDisablePin} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="Digite o PIN atual para remover"
                className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                required
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 min-h-[42px] rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 cursor-pointer"
                >
                  Remover PIN
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinMode('idle');
                    setPinError('');
                  }}
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {pinMode === 'duress-setup' && (
            <form onSubmit={handleSaveDuressPin} className="space-y-3">
              <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                O PIN de coação deve ser diferente do PIN principal. Quando digitado na tela de bloqueio, ele destrói os dados reais e abre um perfil limpo imediatamente.
              </p>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="Confirme seu PIN principal atual"
                className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                required
                autoFocus
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="Novo PIN de Coação (4 a 8 dígitos)"
                className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                required
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="Repita o PIN de Coação"
                className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                required
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 min-h-[42px] rounded-xl bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Ativar PIN de Coação'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinMode('idle');
                    setPinError('');
                  }}
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {pinMode === 'duress-disable' && (
            <form onSubmit={handleDisableDuressPin} className="space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="Digite o PIN principal para remover o PIN de coação"
                className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                required
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 min-h-[42px] rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 cursor-pointer"
                >
                  Remover Coação
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinMode('idle');
                    setPinError('');
                  }}
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Encrypted Vault Backup (.selo) */}
        {onOpenVault && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Archive className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                Cofre de Backup Criptografado (.selo)
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Exporte ou restaure suas chaves privadas, contatos e histórico em um arquivo único protegido por senha (AES-256-GCM + PBKDF2), sem passar por nenhuma nuvem.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenVault();
              }}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium px-4 py-2 cursor-pointer transition-colors"
            >
              <Archive className="w-4 h-4" />
              <span>Abrir Gerenciador de Cofre (.selo)</span>
            </button>
          </div>
        )}

        {/* Selo Sentinel AI™ Guardian */}
        {onOpenSentinel && (
          <div className="rounded-2xl border border-teal-200 dark:border-teal-900/50 bg-teal-50/50 dark:bg-teal-950/20 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 animate-pulse" />
              <span className="text-sm font-semibold text-zinc-900 dark:text-white">
                Selo Sentinel AI™ (Guardian de Segurança)
              </span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Monitoramento heurístico autônomo, detecção de anomalias em tempo real e barreiras contra ataques, operando sem comprometer a privacidade E2EE.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSentinel();
              }}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium px-4 py-2 cursor-pointer transition-colors shadow-sm"
            >
              <Brain className="w-4 h-4" />
              <span>Abrir Painel Sentinel AI</span>
            </button>
          </div>
        )}

        {/* Android APK & Auto-Updater */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Smartphone className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {isNativeApk ? 'Atualizações do Selo (Android)' : 'Aplicativo Android (APK)'}
              </span>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              v{isNativeApk ? (installedApkInfo || getInstalledApkInfo()).versionName : apkLatestInfo?.versionName || SELO_APP_VERSION}
            </span>
          </div>

          {isNativeApk ? (
            <div className="space-y-2.5">
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                O Selo baixa melhorias de interface silenciosamente e permite atualizar o APK por aqui sem perder suas conversas.
              </p>

              {otaStatus?.status === 'ready' && (
                <button
                  type="button"
                  onClick={() => applyReadyOtaUpdateNow()}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold px-4 py-2 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Aplicar atualização rápida agora</span>
                </button>
              )}

              {apkLatestInfo &&
                apkLatestInfo.versionCode > (installedApkInfo || getInstalledApkInfo()).versionCode &&
                apkLatestInfo.directDownloadReady && (
                  <button
                    type="button"
                    disabled={apkUpdateStatus?.status === 'downloading'}
                    onClick={() =>
                      triggerNativeApkInstall(apkLatestInfo.downloadUrl, apkLatestInfo.sha256)
                    }
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 cursor-pointer transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {apkUpdateStatus?.status === 'downloading'
                        ? `Baixando v${apkLatestInfo.versionName}... ${apkUpdateStatus.percent ?? 0}%`
                        : `Atualizar APK para v${apkLatestInfo.versionName}`}
                    </span>
                  </button>
                )}

              {onCheckUpdates && (
                <button
                  type="button"
                  disabled={checkingUpdates || otaStatus?.status === 'checking' || otaStatus?.status === 'downloading'}
                  onClick={onCheckUpdates}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium px-4 py-2 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${checkingUpdates ? 'animate-spin' : ''}`} />
                  <span>{checkingUpdates ? 'Verificando...' : 'Verificar Atualizações Agora'}</span>
                </button>
              )}

              {otaStatus?.status === 'up_to_date' &&
                (!apkLatestInfo ||
                  apkLatestInfo.versionCode <= (installedApkInfo || getInstalledApkInfo()).versionCode) && (
                  <p className="text-xs font-medium text-teal-700 dark:text-teal-400 flex items-center gap-1.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Você já está usando a versão mais recente.</span>
                  </p>
                )}

              {(otaStatus?.status === 'error' || apkUpdateStatus?.status === 'error' || apkUpdateStatus?.status === 'permission_needed') && (
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300 leading-relaxed">
                  {apkUpdateStatus?.error || otaStatus?.error}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {apkLatestInfo?.sizeBytes
                  ? `Instalador direto para Android · Versão ${apkLatestInfo.versionName} · ${formatApkSize(apkLatestInfo.sizeBytes)}`
                  : `Instalador para Android · Versão ${apkLatestInfo?.versionName || SELO_APP_VERSION}`}
              </p>
              <a
                href={getApkDownloadHref(apkLatestInfo)}
                target="_blank"
                rel="noopener noreferrer"
                download="Selo.apk"
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold px-4 py-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Selo para Android (.apk)</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
