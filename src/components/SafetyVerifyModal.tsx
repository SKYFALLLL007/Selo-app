import React from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck, Shuffle, Unlink, X } from 'lucide-react';
import type { Contact } from '../types';

interface SafetyVerifyModalProps {
  contact: Contact;
  onToggleVerified: (peerId: string) => void;
  onResetRatchet: (peerId: string) => void;
  onRotateAlias?: (peerId: string) => void;
  onManageContact?: (peerId: string) => void;
  onClose: () => void;
}

export const SafetyVerifyModal: React.FC<SafetyVerifyModalProps> = ({
  contact,
  onToggleVerified,
  onResetRatchet,
  onRotateAlias,
  onManageContact,
  onClose,
}) => {
  const steps = contact.ratchet?.totalRatchetSteps ?? 0;
  const isIsolatedKey = Boolean(contact.myLocalIdentity);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {contact.verified ? (
              <ShieldCheck className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Verificação de Segurança</h3>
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

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Compare os números e símbolos abaixo com os que aparecem no aparelho de <strong>{contact.displayName}</strong>. Se forem idênticos, a conversa está protegida contra interceptação.
        </p>

        {contact.keyChangeBlocked && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-800 dark:text-red-200 space-y-1.5"
          >
            <p className="font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Troca de chave detectada — envios pausados</span>
            </p>
            <p className="leading-relaxed">
              Uma chave diferente tentou se passar por <strong>{contact.displayName}</strong>. A chave original foi mantida travada por segurança. Confirme por outro canal antes de liberar.
            </p>
            {contact.pendingNewKeyFingerprint && (
              <p className="font-mono text-[11px] pt-1 border-t border-red-200/70 dark:border-red-900/50">
                Chave nova bloqueada: {contact.pendingNewKeyFingerprint}
              </p>
            )}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-5 text-center space-y-3">
          <div className="font-mono text-2xl font-semibold tracking-wider text-slate-900 dark:text-slate-100 tabular-nums">
            {contact.safetyDigits}
          </div>
          <div className="flex items-center justify-center gap-4 text-2xl text-teal-700 dark:text-teal-400">
            {contact.safetySymbols.map((sym, idx) => (
              <span key={idx}>{sym}</span>
            ))}
          </div>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/80 dark:border-slate-800">
            Chave do contato: {contact.fingerprint}
          </p>
        </div>

        {/* Disposable Mailbox / Zero-Correlation status */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Identificadores Descartáveis (Zero Correlação)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isIsolatedKey
                  ? 'Chave local isolada + caixa postal exclusiva ativa'
                  : 'Caixa de entrega descartável rotativa'}
              </p>
            </div>
            {onRotateAlias && (
              <button
                type="button"
                onClick={() => onRotateAlias(contact.peerId)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-950/60 px-2.5 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Rotacionar Caixa</span>
              </button>
            )}
          </div>
          {(contact.myAliasId || contact.theirAliasId) && (
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              {contact.myAliasId && <p className="truncate">Sua caixa local: {contact.myAliasId}</p>}
              {contact.theirAliasId && <p className="truncate">Caixa do contato: {contact.theirAliasId}</p>}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Rotação automática (Double Ratchet)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {steps > 0
                ? `Ativa · ${steps} ${steps === 1 ? 'chave descartável usada' : 'chaves descartáveis usadas'}`
                : 'Pronta · Uma nova chave será gerada a cada mensagem'}
            </p>
          </div>
          {steps > 0 && (
            <button
              type="button"
              onClick={() => {
                onResetRatchet(contact.peerId);
                onClose();
              }}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
              title="Use apenas se um dos aparelhos tiver apagado o histórico"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Ressincronizar</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              onToggleVerified(contact.peerId);
              onClose();
            }}
            className={`flex-1 min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
              contact.verified
                ? 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                : 'bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            {contact.verified ? 'Remover Verificação' : 'Marcar como Verificado'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Fechar
          </button>
        </div>

        {onManageContact && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onManageContact(contact.peerId);
            }}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-4 py-2 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100/70 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
          >
            <Unlink className="w-3.5 h-3.5" />
            <span>Apagar Contato ou Desvincular Silenciosamente</span>
          </button>
        )}
      </div>
    </div>
  );
};
