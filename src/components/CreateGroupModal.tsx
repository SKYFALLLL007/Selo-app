import React, { useMemo, useState } from 'react';
import { Check, ShieldCheck, Users, X } from 'lucide-react';
import { MAX_GROUP_MEMBERS, type Contact } from '../types';

interface CreateGroupModalProps {
  contacts: Contact[];
  onCreateGroup: (name: string, selectedPeerIds: string[]) => void;
  onClose: () => void;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  contacts,
  onCreateGroup,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState('');

  const availableContacts = useMemo(
    () => contacts.filter((c) => !c.keyChangeBlocked),
    [contacts]
  );

  const maxSelectable = MAX_GROUP_MEMBERS - 1; // +1 for the creator

  const toggleContact = (peerId: string) => {
    setError('');
    setSelectedIds((prev) => {
      if (prev.includes(peerId)) {
        return prev.filter((id) => id !== peerId);
      }
      if (prev.length >= maxSelectable) {
        setError(`Limite máximo de ${MAX_GROUP_MEMBERS} pessoas por grupo (contando você).`);
        return prev;
      }
      return [...prev, peerId];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError('Digite um nome para o grupo (mínimo 2 caracteres).');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Selecione pelo menos 1 contato para criar o grupo.');
      return;
    }
    onCreateGroup(cleanName.slice(0, 48), selectedIds);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-teal-50 dark:bg-teal-950/80 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                Novo Grupo
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Até {MAX_GROUP_MEMBERS} pessoas · criptografado ponta a ponta
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            <div className="space-y-1.5">
              <label
                htmlFor="selo-group-name"
                className="text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Nome do grupo
              </label>
              <input
                id="selo-group-name"
                type="text"
                maxLength={48}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError('');
                }}
                placeholder="Ex.: Família, Trabalho, Amigos"
                autoFocus
                className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Escolher participantes
                </span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {selectedIds.length + 1}/{MAX_GROUP_MEMBERS}
                </span>
              </div>

              {availableContacts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Adicione pelo menos um contato antes de criar um grupo.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-64 overflow-y-auto">
                  {availableContacts.map((contact) => {
                    const checked = selectedIds.includes(contact.peerId);
                    return (
                      <button
                        key={contact.peerId}
                        type="button"
                        onClick={() => toggleContact(contact.peerId)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          checked
                            ? 'bg-teal-50/70 dark:bg-teal-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {contact.avatarDataUrl ? (
                            <img
                              src={contact.avatarDataUrl}
                              alt=""
                              className="h-8 w-8 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center shrink-0">
                              {contact.displayName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {contact.displayName}
                          </span>
                        </div>
                        <div
                          className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-teal-700 border-teal-700 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
              <span>
                Cada mensagem é cifrada separadamente para cada participante com as chaves 1-a-1. O servidor não vê o nome nem quem está no grupo.
              </span>
            </div>

            {error && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/50 dark:bg-slate-900/50">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={availableContacts.length === 0}
              className="min-h-[40px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Criar grupo
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
