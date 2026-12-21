import React, { useEffect, useState } from 'react';
import { Delete, Lock, ShieldAlert, Trash2 } from 'lucide-react';
import {
  getPinSecurityStatus,
  PIN_MAX_FAILED_BEFORE_WIPE,
  recordPinFailure,
  resetPinFailures,
  verifyPinOutcome,
} from '../lib/pinLock';
import { seloSentinelAI } from '../lib/seloSentinelAI';
import { seloMotorTelemetry } from '../lib/seloMotorTelemetry';

interface PinLockScreenProps {
  onUnlock: () => void;
  onDuressUnlock?: () => void;
  onEmergencyWipe: () => void;
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  onUnlock,
  onDuressUnlock,
  onEmergencyWipe,
}) => {
  const initialStatus = getPinSecurityStatus();
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState(() =>
    initialStatus.isLockedOut
      ? 'Muitas tentativas. Bloqueio progressivo ativo.'
      : ''
  );
  const [checking, setChecking] = useState(false);
  const [failedCount, setFailedCount] = useState(initialStatus.failedAttempts);
  const [lockedUntil, setLockedUntil] = useState(initialStatus.lockedUntil);
  const [wipeEnabled] = useState(initialStatus.wipeOnMaxAttempts);
  const [nowTs, setNowTs] = useState(Date.now());
  const [confirmWipe, setConfirmWipe] = useState(false);

  const cooldownSec = Math.max(0, Math.ceil((lockedUntil - nowTs) / 1000));

  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const timer = window.setInterval(() => setNowTs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (checking || cooldownSec > 0) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setErrorMsg('');
        setPin((prev) => (prev.length < 8 ? prev + e.key : prev));
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setErrorMsg('');
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter' && pin.length >= 4) {
        e.preventDefault();
        void tryVerify(pin);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const tryVerify = async (candidate: string) => {
    if (checking || cooldownSec > 0) return;
    if (candidate.length < 4) {
      setErrorMsg('Digite pelo menos 4 dígitos.');
      return;
    }
    setChecking(true);
    setErrorMsg('');
    try {
      const outcome = await verifyPinOutcome(candidate);
      if (outcome === 'real') {
        resetPinFailures();
        setPin('');
        setFailedCount(0);
        setLockedUntil(0);
        onUnlock();
      } else if (outcome === 'duress') {
        resetPinFailures();
        setPin('');
        setFailedCount(0);
        setLockedUntil(0);
        (onDuressUnlock || onUnlock)();
      } else {
        const failure = recordPinFailure();
        setFailedCount(failure.failedAttempts);
        setLockedUntil(failure.lockedUntil);
        setNowTs(Date.now());
        setPin('');

        if (failure.shouldWipe) {
          seloSentinelAI.recordThreat({
            type: 'ANOMALY_DETECTED',
            severity: 'critical',
            source: 'Cofre & PIN',
            description: `Limite de ${PIN_MAX_FAILED_BEFORE_WIPE} tentativas incorretas atingido.`,
            mitigationAction: 'Limpeza automática de emergência acionada.',
          });
          onEmergencyWipe();
          return;
        }

        if (failure.lockedUntil > Date.now()) {
          const secs = Math.max(1, Math.ceil((failure.lockedUntil - Date.now()) / 1000));
          seloSentinelAI.recordThreat({
            type: 'RATE_LIMIT_TRIGGERED',
            severity: failure.failedAttempts >= 8 ? 'critical' : 'high',
            source: 'Bloqueio de PIN',
            description: `${failure.failedAttempts} tentativas incorretas de desbloqueio.`,
            mitigationAction: `Cofre bloqueado progressivamente por ${secs}s contra força bruta.`,
          });
          seloMotorTelemetry.emit({
            module: 'vault',
            trace: 'core-vault',
            direction: 'block',
            label: `Força bruta bloqueada (${failure.failedAttempts} falhas)`,
            detail: `Espera progressiva de ${secs}s ativada`,
            status: 'blocked',
          });
          setErrorMsg(`Muitas tentativas. Aguarde ${secs}s.`);
        } else {
          const remaining = wipeEnabled
            ? ` (${Math.max(0, PIN_MAX_FAILED_BEFORE_WIPE - failure.failedAttempts)} antes de apagar)`
            : '';
          setErrorMsg(`PIN incorreto.${remaining}`);
        }
      }
    } finally {
      setChecking(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (checking || cooldownSec > 0 || pin.length >= 8) return;
    setErrorMsg('');
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    if (checking) return;
    setErrorMsg('');
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <div className="min-h-dvh bg-[#F6F7F9] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 shadow-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-teal-700 text-white flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Selo Bloqueado</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Digite seu PIN local para abrir suas conversas e chaves.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void tryVerify(pin);
          }}
          className="space-y-4"
        >
          <input
            type="password"
            inputMode="none"
            readOnly
            maxLength={8}
            value={pin}
            disabled={checking || cooldownSec > 0}
            placeholder="Digite seu PIN (4–8 dígitos)"
            aria-label="PIN de desbloqueio"
            className="w-full h-12 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 text-center font-mono text-xl tracking-[0.35em] text-slate-900 dark:text-white placeholder:text-sm placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 cursor-default select-none"
          />

          {(errorMsg || cooldownSec > 0) && (
            <div className="text-center space-y-0.5" role="alert">
              <p className="text-sm font-medium text-red-600 dark:text-red-400">
                {cooldownSec > 0
                  ? `Bloqueado contra força bruta · Aguarde ${cooldownSec}s.`
                  : errorMsg}
              </p>
              {failedCount >= 3 && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {failedCount} tentativa(s) incorreta(s)
                  {wipeEnabled ? ` · limite ${PIN_MAX_FAILED_BEFORE_WIPE}` : ''}
                </p>
              )}
            </div>
          )}

          {/* Accessible Touch Keypad */}
          <div className="grid grid-cols-3 gap-2.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={checking || cooldownSec > 0}
                onClick={() => handleDigit(digit)}
                className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-lg font-semibold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-[0.98] transition-all cursor-pointer tabular-nums"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              disabled={checking || pin.length === 0}
              onClick={handleBackspace}
              aria-label="Apagar último dígito"
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-40"
            >
              <Delete className="w-5 h-5" />
            </button>
            <button
              type="button"
              disabled={checking || cooldownSec > 0}
              onClick={() => handleDigit('0')}
              className="min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-lg font-semibold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-[0.98] transition-all cursor-pointer tabular-nums"
            >
              0
            </button>
            <button
              type="submit"
              disabled={checking || cooldownSec > 0 || pin.length < 4}
              className="min-h-[48px] rounded-xl bg-teal-700 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-45 cursor-pointer"
            >
              {checking ? '...' : 'Entrar'}
            </button>
          </div>
        </form>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-center">
          {!confirmWipe ? (
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
            >
              Esqueci o PIN · Apagar dados locais
            </button>
          ) : (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 space-y-2.5">
              <p className="text-xs text-red-700 dark:text-red-300 flex items-center justify-center gap-1.5 font-medium">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Isso apaga chaves, contatos e conversas deste aparelho.</span>
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onEmergencyWipe}
                  className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Confirmar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmWipe(false)}
                  className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Voltar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
