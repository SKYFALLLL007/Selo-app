import React, { useEffect, useState } from 'react';
import { Delete, Lock, ShieldAlert, Trash2 } from 'lucide-react';
import { verifyPinOutcome } from '../lib/pinLock';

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
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [checking, setChecking] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [nowTs, setNowTs] = useState(Date.now());
  const [confirmWipe, setConfirmWipe] = useState(false);

  const cooldownSec = Math.max(0, Math.ceil((lockedUntil - nowTs) / 1000));

  useEffect(() => {
    if (lockedUntil <= Date.now()) return;
    const timer = window.setInterval(() => setNowTs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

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
        setPin('');
        setFailedCount(0);
        onUnlock();
      } else if (outcome === 'duress') {
        setPin('');
        setFailedCount(0);
        (onDuressUnlock || onUnlock)();
      } else {
        const nextFails = failedCount + 1;
        setFailedCount(nextFails);
        setPin('');
        if (nextFails >= 5) {
          setLockedUntil(Date.now() + 15_000);
          setNowTs(Date.now());
          setErrorMsg('Muitas tentativas. Aguarde 15 segundos.');
        } else {
          setErrorMsg('PIN incorreto. Tente novamente.');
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
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={8}
            value={pin}
            disabled={checking || cooldownSec > 0}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
              setPin(digits);
              if (errorMsg) setErrorMsg('');
            }}
            placeholder="Digite seu PIN (4–8 dígitos)"
            aria-label="PIN de desbloqueio"
            className="w-full h-12 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 text-center font-mono text-xl tracking-[0.35em] text-slate-900 dark:text-white placeholder:text-sm placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            autoFocus
          />

          {errorMsg && (
            <p className="text-sm font-medium text-red-600 dark:text-red-400 text-center" role="alert">
              {cooldownSec > 0 ? `Aguarde ${cooldownSec}s para tentar novamente.` : errorMsg}
            </p>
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
