import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, Check, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { compressProfileAvatar } from '../lib/avatar';
import { MAX_GROUP_MEMBERS, type Contact } from '../types';

interface CreateGroupModalProps {
  contacts: Contact[];
  onCreateGroup: (name: string, selectedPeerIds: string[], avatarDataUrl?: string) => void;
  onClose: () => void;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  contacts,
  onCreateGroup,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [avatarDataUrl, setAvatarDataUrl] = useState('');
  const [processingAvatar, setProcessingAvatar] = useState(false);
  const [error, setError] = useState('');
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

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
        scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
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
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (selectedIds.length === 0) {
      setError('Selecione pelo menos 1 contato para criar o grupo.');
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onCreateGroup(cleanName.slice(0, 48), selectedIds, avatarDataUrl || undefined);
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingAvatar(true);
    setError('');
    try {
      const compressed = await compressProfileAvatar(file);
      setAvatarDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível usar essa imagem.');
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setProcessingAvatar(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 h-dvh w-full flex flex-col bg-white dark:bg-slate-900 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Novo Grupo"
    >
      <div className="shrink-0 px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-2xl mx-auto w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Voltar"
              className="h-10 w-10 -ml-2 rounded-xl inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="h-9 w-9 rounded-xl bg-teal-50 dark:bg-teal-950/80 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                Novo Grupo
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Até {MAX_GROUP_MEMBERS} pessoas · criptografado ponta a ponta
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="h-10 w-10 -mr-1 rounded-xl inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
        <div ref={scrollBodyRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
          <div className="max-w-2xl mx-auto w-full space-y-5">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            <div className="flex items-center gap-3.5">
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={processingAvatar}
                  aria-label="Adicionar foto do grupo"
                  title="Adicionar foto do grupo"
                  className="h-14 w-14 rounded-full bg-teal-50 dark:bg-teal-950/70 border border-dashed border-teal-300 dark:border-teal-800 text-teal-700 dark:text-teal-300 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-teal-100/70 dark:hover:bg-teal-950 transition-colors disabled:opacity-60"
                >
                  {avatarDataUrl ? (
                    <img
                      src={avatarDataUrl}
                      alt="Foto do grupo"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Camera className="w-5 h-5" />
                  )}
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  className="hidden"
                  onChange={(e) => void handleAvatarFileChange(e)}
                />
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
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
                {avatarDataUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarDataUrl('')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Remover foto</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Escolher membros
                </span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {selectedIds.length + 1}/{MAX_GROUP_MEMBERS}
                </span>
              </div>

              {availableContacts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                  Adicione pelo menos um contato antes de criar um grupo.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {availableContacts.map((contact) => {
                    const checked = selectedIds.includes(contact.peerId);
                    return (
                      <button
                        key={contact.peerId}
                        type="button"
                        onClick={() => toggleContact(contact.peerId)}
                        className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          checked
                            ? 'bg-teal-50/70 dark:bg-teal-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {contact.avatarDataUrl ? (
                            <img
                              src={contact.avatarDataUrl}
                              alt=""
                              className="h-9 w-9 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center shrink-0">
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
          </div>
        </div>

        <div className="shrink-0 px-4 sm:px-6 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="max-w-2xl mx-auto w-full space-y-3">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
              <span>
                Cada mensagem é cifrada separadamente para cada membro com as chaves 1-a-1. O servidor não vê o nome nem quem está no grupo.
              </span>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={availableContacts.length === 0}
                className="min-h-[44px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Criar grupo
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};
