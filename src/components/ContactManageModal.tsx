import React, { useState } from 'react';
import { Eraser, ShieldOff, Trash2, Unlink, X } from 'lucide-react';
import type { Contact } from '../types';

export type ContactManageAction = 'clear' | 'delete' | 'unlink';

interface ContactManageModalProps {
  contact: Contact;
  initialAction?: ContactManageAction;
  onClearMessages: (peerId: string, clearBoth?: boolean) => void;
  onDeleteContact: (peerId: string) => void;
  onSilentUnlink: (peerId: string) => void;
  onClose: () => void;
}

export const ContactManageModal: React.FC<ContactManageModalProps> = ({
  contact,
  initialAction = 'unlink',
  onClearMessages,
  onDeleteContact,
  onSilentUnlink,
  onClose,
}) => {
  const [selectedAction, setSelectedAction] = useState<ContactManageAction>(initialAction);
  const [clearBoth, setClearBoth] = useState(false);

  const handleConfirm = () => {
    if (selectedAction === 'clear') {
      onClearMessages(contact.peerId, clearBoth);
    } else if (selectedAction === 'delete') {
      onDeleteContact(contact.peerId);
    } else {
      onSilentUnlink(contact.peerId);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl space-y-4 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
              Gerenciar {contact.displayName}
            </h3>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {contact.fingerprint} · {contact.safetySymbols.join(' ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2.5">
          {/* Option 1: Clear chat history only */}
          <button
            type="button"
            onClick={() => setSelectedAction('clear')}
            className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer flex items-start gap-3 ${
              selectedAction === 'clear'
                ? 'border-teal-700 bg-teal-50/70 dark:bg-teal-950/40'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
            }`}
          >
            <Eraser className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Limpar conversa
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                Apaga as mensagens e arquivos desta conversa. Você pode escolher apagar também no aparelho do contato.
              </p>
            </div>
          </button>

          {/* Option 2: Delete contact from list */}
          <button
            type="button"
            onClick={() => setSelectedAction('delete')}
            className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer flex items-start gap-3 ${
              selectedAction === 'delete'
                ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
            }`}
          >
            <Trash2 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Apagar contato da lista
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                Remove {contact.displayName} e todas as mensagens da sua lista de conversas.
              </p>
            </div>
          </button>

          {/* Option 3: Silent unlink & revoke */}
          <button
            type="button"
            onClick={() => setSelectedAction('unlink')}
            className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer flex items-start gap-3 ${
              selectedAction === 'unlink'
                ? 'border-red-600 bg-red-50/80 dark:bg-red-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
            }`}
          >
            <Unlink className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <span>Desvincular silenciosamente</span>
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                Apaga o contato e o histórico, destrói a sessão de criptografia e desativa a caixa descartável pareada.
              </p>
            </div>
          </button>
        </div>

        {selectedAction === 'clear' && (
          <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 space-y-1">
            <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-900 dark:text-slate-100 select-none">
              <input
                type="checkbox"
                checked={clearBoth}
                onChange={(e) => setClearBoth(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer shrink-0"
              />
              <span>Também limpar para {contact.displayName} (apagar nos 2 aparelhos)</span>
            </label>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 pl-6.5 leading-relaxed">
              Envia uma ordem criptografada para apagar as mensagens nos dois aparelhos. Os contatos continuam salvos e prontos para conversar normalmente, sem precisar ressincronizar.
            </p>
          </div>
        )}

        {selectedAction === 'unlink' && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200">
            <ShieldOff className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <span>
              Desvinculação 100% silenciosa: nenhuma notificação sai do seu aparelho e nenhum registro é salvo no servidor.
            </span>
          </div>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleConfirm}
            className={`flex-1 min-h-[44px] rounded-xl px-4 py-2 text-sm font-medium text-white cursor-pointer transition-colors ${
              selectedAction === 'unlink'
                ? 'bg-red-600 hover:bg-red-700'
                : selectedAction === 'delete'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {selectedAction === 'clear'
              ? clearBoth
                ? 'Limpar nos 2 Aparelhos'
                : 'Limpar Neste Aparelho'
              : selectedAction === 'delete'
              ? 'Apagar Contato'
              : 'Desvincular Silenciosamente'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
};
