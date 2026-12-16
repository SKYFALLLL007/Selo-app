import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Eye,
  Play,
  RotateCcw,
  Send,
  Smartphone,
  Waves,
  X,
} from 'lucide-react';
import {
  hasTactileVibrationSupport,
  normalizeTactilePattern,
  playTactilePulse,
  summarizeTactilePattern,
  TACTILE_PRESETS,
  triggerSingleShortHaptic,
  type TactilePlaybackHandle,
} from '../lib/tactilePulse';

interface TactilePulseModalProps {
  contactName: string;
  relayConnected: boolean;
  sending: boolean;
  onSendPulse: (patternMs: number[]) => Promise<boolean>;
  onClose: () => void;
}

export const TactilePulseModal: React.FC<TactilePulseModalProps> = ({
  contactName,
  relayConnected,
  sending,
  onSendPulse,
  onClose,
}) => {
  const [patternMs, setPatternMs] = useState<number[]>([]);
  const [isPressing, setIsPressing] = useState(false);
  const [testingIndex, setTestingIndex] = useState<number | null>(null);
  const [isTestActive, setIsTestActive] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string>('');

  const pressStartAtRef = useRef<number | null>(null);
  const lastReleaseAtRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const playbackRef = useRef<TactilePlaybackHandle | null>(null);

  const supportInfo = useMemo(() => hasTactileVibrationSupport(), []);
  const summary = useMemo(() => summarizeTactilePattern(patternMs), [patternMs]);

  useEffect(() => {
    return () => {
      playbackRef.current?.cancel();
      playbackRef.current = null;
    };
  }, []);

  const stopTestPlayback = () => {
    playbackRef.current?.cancel();
    playbackRef.current = null;
    setTestingIndex(null);
    setIsTestActive(false);
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (sending) return;
    e.preventDefault();
    stopTestPlayback();
    setStatusFeedback('');

    if (activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture error on older WebViews
    }

    const now = performance.now();
    if (lastReleaseAtRef.current !== null && patternMs.length > 0 && patternMs.length < 30) {
      const gap = Math.round(now - lastReleaseAtRef.current);
      const clampedGap = Math.min(1200, Math.max(40, gap));
      setPatternMs((prev) => {
        if (prev.length === 0 || prev.length >= 30 || prev.length % 2 === 0) return prev;
        return normalizeTactilePattern([...prev, clampedGap]);
      });
    }

    pressStartAtRef.current = now;
    setIsPressing(true);
    triggerSingleShortHaptic(32);
  };

  const finishPress = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const startedAt = pressStartAtRef.current;
    pressStartAtRef.current = null;
    setIsPressing(false);

    if (startedAt === null) return;
    const now = performance.now();
    const holdMs = Math.min(1200, Math.max(45, Math.round(now - startedAt)));
    lastReleaseAtRef.current = now;

    setPatternMs((prev) => {
      if (prev.length >= 31) return prev;
      // Ensure odd-index gaps exist if user tapped before state settled
      const next = prev.length % 2 === 1 ? [...prev, 80, holdMs] : [...prev, holdMs];
      return normalizeTactilePattern(next);
    });
  };

  const handleApplyPreset = (presetPattern: number[]) => {
    stopTestPlayback();
    setStatusFeedback('');
    lastReleaseAtRef.current = null;
    setPatternMs(normalizeTactilePattern(presetPattern));
  };

  const handleClear = () => {
    stopTestPlayback();
    setStatusFeedback('');
    pressStartAtRef.current = null;
    lastReleaseAtRef.current = null;
    setPatternMs([]);
  };

  const handleTestLocally = () => {
    if (patternMs.length === 0) return;
    stopTestPlayback();
    setStatusFeedback('');
    const handle = playTactilePulse(patternMs, {
      onStepChange: (vibrating, stepIndex) => {
        setIsTestActive(vibrating);
        setTestingIndex(stepIndex >= 0 ? stepIndex : null);
      },
      onComplete: () => {
        setIsTestActive(false);
        setTestingIndex(null);
      },
    });
    playbackRef.current = handle;
    if (!handle.hardwareTriggered) {
      setStatusFeedback('Vibração indisponível neste navegador — reproduzindo o pulso visual.');
    }
  };

  const handleSubmit = async () => {
    if (patternMs.length === 0 || !relayConnected || sending) return;
    stopTestPlayback();
    const ok = await onSendPulse(patternMs);
    if (ok) {
      onClose();
    } else {
      setStatusFeedback('Não foi possível enviar o pulso agora. Verifique a Rede Local.');
    }
  };

  const limitReached = patternMs.length >= 31 || summary.totalMs >= 9600;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tactile-pulse-title"
    >
      <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Waves className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
              <h3
                id="tactile-pulse-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                Pulso Tátil para {contactName}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Toque ou segure no botão para gravar um ritmo. O aparelho do contato vibra ao vivo sem salvar nada na conversa.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Touch Pad */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={sending || limitReached}
            onPointerDown={handlePadPointerDown}
            onPointerUp={finishPress}
            onPointerCancel={finishPress}
            onContextMenu={(e) => e.preventDefault()}
            className={`relative w-full min-h-[164px] rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-2.5 px-4 py-5 select-none touch-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
              isPressing || isTestActive
                ? 'border-teal-600 dark:border-teal-400 bg-teal-600/15 dark:bg-teal-500/20 scale-[0.99]'
                : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 hover:border-teal-500 dark:hover:border-teal-500'
            }`}
          >
            <span
              className={`h-16 w-16 rounded-full flex items-center justify-center transition-transform ${
                isPressing || isTestActive
                  ? 'bg-teal-700 text-white scale-110 shadow-lg shadow-teal-700/30'
                  : 'bg-teal-700/10 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300'
              }`}
            >
              <Activity className="w-7 h-7" />
            </span>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {limitReached
                ? 'Limite de duração atingido'
                : isPressing
                ? 'Gravando toque...'
                : isTestActive
                ? 'Reproduzindo pulso...'
                : 'Toque ou segure aqui para pulsar'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Toque curto = pulso leve · Segurar = pulso longo
            </span>
          </button>

          {/* Rhythm Strip Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="font-medium">
                {summary.tapCount === 0
                  ? 'Nenhum toque gravado'
                  : `${summary.tapCount} ${summary.tapCount === 1 ? 'toque' : 'toques'}`}
              </span>
              <span>{(summary.totalMs / 1000).toFixed(2)} s</span>
            </div>
            <div className="min-h-[28px] flex flex-wrap items-center gap-1.5">
              {patternMs.length === 0 ? (
                <span className="text-xs text-slate-400 dark:text-slate-500">
                  Use o pad acima ou escolha um ritmo pronto abaixo.
                </span>
              ) : (
                patternMs.map((ms, idx) => {
                  const isPulse = idx % 2 === 0;
                  const isActiveStep = testingIndex === idx;
                  if (!isPulse) {
                    return (
                      <span
                        key={`${idx}-${ms}`}
                        className="h-1.5 rounded-full bg-slate-300 dark:bg-slate-700"
                        style={{ width: `${Math.max(6, Math.min(28, Math.round(ms / 25)))}px` }}
                        title={`Pausa de ${ms}ms`}
                      />
                    );
                  }
                  return (
                    <span
                      key={`${idx}-${ms}`}
                      className={`h-6 rounded-lg px-1.5 inline-flex items-center justify-center text-[11px] font-medium tabular-nums transition-colors ${
                        isActiveStep
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-teal-700 text-white'
                      }`}
                      style={{ minWidth: `${Math.max(26, Math.min(72, Math.round(ms / 11)))}px` }}
                    >
                      {ms}ms
                    </span>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Presets */}
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Atalhos rápidos
          </p>
          <div className="grid grid-cols-3 gap-2">
            {TACTILE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.patternMs)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Hardware & Fallback Note */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3 py-2.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          {supportInfo.supported ? (
            <Smartphone className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
          ) : (
            <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <p className="font-medium text-slate-800 dark:text-slate-200">
              {supportInfo.supported
                ? 'Vibração nativa detectada neste dispositivo'
                : 'Navegador sem vibração física (modo visual ativo)'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Se o celular do contato estiver com a vibração desligada, ele recebe um pulso visual discreto na tela que some sozinho.
            </p>
          </div>
        </div>

        {statusFeedback && (
          <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
            {statusFeedback}
          </p>
        )}

        {!relayConnected && (
          <p className="text-xs font-medium text-red-700 dark:text-red-300">
            Conecte-se à Rede Local para enviar pulsos em tempo real.
          </p>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleTestLocally}
            disabled={patternMs.length === 0 || sending}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            <span>Testar aqui</span>
          </button>

          <button
            type="button"
            onClick={handleClear}
            disabled={patternMs.length === 0 || sending}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            aria-label="Limpar ritmo"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Limpar</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={patternMs.length === 0 || !relayConnected || sending}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span>{sending ? 'Enviando...' : 'Enviar Pulso E2EE'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface TactileVisualIndicatorProps {
  peerName: string;
  vibratingNow: boolean;
  hardwareTriggered: boolean;
  onDismiss: () => void;
}

export const TactileVisualIndicator: React.FC<TactileVisualIndicatorProps> = ({
  peerName,
  vibratingNow,
  hardwareTriggered,
  onDismiss,
}) => {
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,340px)] pointer-events-auto">
      <div
        className={`rounded-2xl border px-3.5 py-2.5 shadow-xl backdrop-blur-md transition-all flex items-center justify-between gap-3 ${
          vibratingNow
            ? 'border-teal-500 bg-teal-900/95 text-white scale-[1.02]'
            : 'border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition-transform ${
              vibratingNow
                ? 'bg-white text-teal-800 scale-110'
                : 'bg-teal-700/15 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300'
            }`}
          >
            <Waves className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate">
              Pulso tátil de {peerName}
            </p>
            <p
              className={`text-[11px] truncate ${
                vibratingNow ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {hardwareTriggered
                ? 'Vibrando no ritmo cifrado · zero histórico'
                : 'Pulso visual discreto · zero histórico'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl transition-colors cursor-pointer shrink-0 ${
            vibratingNow
              ? 'text-white/80 hover:bg-white/15'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          aria-label="Dispensar pulso visual"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
