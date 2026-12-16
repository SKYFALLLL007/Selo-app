import React, { useState } from 'react';
import {
  Check,
  Eraser,
  ExternalLink,
  Globe,
  Plus,
  Search,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearNativeSandboxData,
  hasNativePrivateSandbox,
  openInPrivateSandbox,
  PRIVATE_APP_PRESETS,
  validateSandboxUrl,
  type PrivateSandboxApp,
} from '../lib/privateApps';

interface PrivateSandboxModalProps {
  apps: PrivateSandboxApp[];
  ephemeral: boolean;
  onChangeApps: (next: PrivateSandboxApp[]) => void;
  onChangeEphemeral: (ephemeral: boolean) => void;
  onClose: () => void;
}

export const PrivateSandboxModal: React.FC<PrivateSandboxModalProps> = ({
  apps,
  ephemeral,
  onChangeApps,
  onChangeEphemeral,
  onClose,
}) => {
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [ddgQuery, setDdgQuery] = useState('');
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [webFallbackApp, setWebFallbackApp] = useState<PrivateSandboxApp | null>(null);

  const nativeAvailable = hasNativePrivateSandbox();

  const handleLaunchApp = (app: PrivateSandboxApp) => {
    setFeedback('');
    setWebFallbackApp(null);
    if (nativeAvailable) {
      const ok = openInPrivateSandbox(app, ephemeral);
      if (!ok) {
        setFeedback('Não foi possível abrir este endereço na sandbox.');
      }
      return;
    }
    setWebFallbackApp(app);
  };

  const handleDuckDuckGoSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = ddgQuery.trim();
    const url = q
      ? `https://duckduckgo.com/?q=${encodeURIComponent(q)}`
      : 'https://duckduckgo.com/';
    handleLaunchApp({
      id: 'duckduckgo',
      name: q ? `DuckDuckGo: ${q}` : 'DuckDuckGo',
      url,
      shortLabel: 'DD',
      accentClass: 'bg-orange-600 text-white',
    });
  };

  const handleTogglePreset = (preset: PrivateSandboxApp) => {
    setFeedback('');
    const exists = apps.some((a) => a.id === preset.id);
    if (exists) {
      onChangeApps(apps.filter((a) => a.id !== preset.id));
    } else {
      onChangeApps([...apps, preset].slice(0, 16));
    }
  };

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFeedback('');
    const checked = validateSandboxUrl(customUrl);
    if (!checked.ok) {
      setFormError(checked.error);
      return;
    }
    const cleanName = (customName.trim() || checked.hostname.replace(/^www\./, '')).slice(0, 24);
    const shortLabel = cleanName.slice(0, 2).toUpperCase();
    const newApp: PrivateSandboxApp = {
      id: `custom-${crypto.randomUUID().slice(0, 8)}`,
      name: cleanName,
      url: checked.url,
      shortLabel,
      accentClass: 'bg-teal-700 text-white',
      isCustom: true,
    };
    onChangeApps([...apps, newApp].slice(0, 16));
    setCustomName('');
    setCustomUrl('');
    setFeedback(`${cleanName} adicionado ao seu espaço privado.`);
  };

  const handleRemoveApp = (id: string) => {
    onChangeApps(apps.filter((a) => a.id !== id));
  };

  const handleWipeSandbox = () => {
    setWebFallbackApp(null);
    const cleared = clearNativeSandboxData();
    setFeedback(
      cleared
        ? 'Cookies, histórico e cache da sandbox apagados.'
        : 'A limpeza da sandbox funciona dentro do APK do Android.'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="private-sandbox-title"
    >
      <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              <h3
                id="private-sandbox-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Espaço Privado em Sandbox
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Abre sites como Instagram, Facebook e Telegram em processo isolado dentro do Selo, sem acesso às suas chaves ou conversas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Fechar espaço privado"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Integrated DuckDuckGo Search */}
        <form
          onSubmit={handleDuckDuckGoSearch}
          className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
        >
          <input
            type="text"
            value={ddgQuery}
            onChange={(e) => setDdgQuery(e.target.value)}
            placeholder="Pesquisar no DuckDuckGo (na sandbox)..."
            className="flex-1 min-w-0 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-600"
          />
          <button
            type="submit"
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            <span>DuckDuckGo</span>
          </button>
        </form>

        {/* Sandbox Session Mode */}
        <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2 pt-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Privacidade da sessão na sandbox
            </span>
            <button
              type="button"
              onClick={handleWipeSandbox}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Limpar agora</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeEphemeral(true)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                ephemeral
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              Apagar tudo ao fechar
            </button>
            <button
              type="button"
              onClick={() => onChangeEphemeral(false)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                !ephemeral
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              Manter login isolado
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {ephemeral
              ? 'Cookies, histórico e cache são apagados automaticamente toda vez que você fecha a janela.'
              : 'Mantém suas contas logadas apenas dentro da sandbox separada, protegida pelo PIN do Selo.'}
          </p>
        </div>

        {/* Active Shortcuts */}
        {apps.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Seus atalhos no perfil ({apps.length})
            </p>
            <div className="space-y-1.5">
              {apps.map((app) => (
                <div
                  key={app.id}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 px-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() => handleLaunchApp(app)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer min-h-[40px]"
                  >
                    <span
                      className={`h-8 w-8 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 ${app.accentClass}`}
                    >
                      {app.shortLabel}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {app.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {app.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLaunchApp(app)}
                      className="min-h-[38px] rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
                    >
                      Abrir
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveApp(app.id)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      aria-label={`Remover ${app.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Preset Apps Catalog */}
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Escolher aplicativos populares
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PRIVATE_APP_PRESETS.map((preset) => {
              const added = apps.some((a) => a.id === preset.id);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleTogglePreset(preset)}
                  className={`min-h-[44px] rounded-xl border px-2.5 py-2 flex items-center gap-2 text-left transition-colors cursor-pointer ${
                    added
                      ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/50 text-teal-900 dark:text-teal-100'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <span
                    className={`h-7 w-7 rounded-lg text-[11px] font-bold flex items-center justify-center shrink-0 ${preset.accentClass}`}
                  >
                    {preset.shortLabel}
                  </span>
                  <span className="text-xs font-medium truncate flex-1">{preset.name}</span>
                  {added && <Check className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Site Form */}
        <form
          onSubmit={handleAddCustom}
          className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800"
        >
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Adicionar outro site ou web app
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Nome (ex.: Threads)"
              maxLength={24}
              className="h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <input
              type="text"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://threads.net"
              className="sm:col-span-2 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          {formError && (
            <p className="text-xs font-medium text-red-700 dark:text-red-400" role="alert">
              {formError}
            </p>
          )}
          <button
            type="submit"
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Adicionar atalho personalizado</span>
          </button>
        </form>

        {webFallbackApp && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <Globe className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-900 dark:text-amber-200">
                A sandbox isolada roda nativamente no APK Android atualizado. Neste navegador comum, você pode abrir em guia separada se preferir:
              </p>
            </div>
            <a
              href={webFallbackApp.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <span>Abrir {webFallbackApp.name}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {feedback && (
          <p className="text-xs font-medium text-teal-700 dark:text-teal-300">{feedback}</p>
        )}

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Aviso de rede: a sandbox isola dados e cookies no aparelho, mas não mascara seu IP para o provedor de internet (use uma VPN no celular se quiser ocultar sua rede externa).
        </p>
      </div>
    </div>
  );
};
