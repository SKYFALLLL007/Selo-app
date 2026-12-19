import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Radio,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import type { Contact, ContactSource, DirectoryPeer, NearbyPeer, UserIdentity } from '../types';

interface AddContactPanelProps {
  identity: UserIdentity;
  existingContacts: Contact[];
  nearbyPeers: NearbyPeer[];
  relayConnected: boolean;
  searchDirectory: (query: string) => Promise<DirectoryPeer[]>;
  onAddContact: (contact: Contact) => void;
  onSendNetworkRequest: (peer: { peerId: string }) => void;
  onClose?: () => void;
  isModal?: boolean;
}

type AddTab = 'search-name' | 'local-network';

export const AddContactPanel: React.FC<AddContactPanelProps> = ({
  identity,
  existingContacts,
  nearbyPeers,
  relayConnected,
  searchDirectory,
  onAddContact,
  onSendNetworkRequest,
  onClose,
  isModal = false,
}) => {
  const [activeTab, setActiveTab] = useState<AddTab>('search-name');
  const [nameQuery, setNameQuery] = useState('');
  const [nameResults, setNameResults] = useState<DirectoryPeer[]>([]);
  const [searchingName, setSearchingName] = useState(false);
  const [requestedPeers, setRequestedPeers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const trimmed = nameQuery.trim();
    if (!relayConnected || trimmed.length < 2) {
      setNameResults([]);
      setSearchingName(false);
      return;
    }

    let cancelled = false;
    setSearchingName(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchDirectory(trimmed);
        if (!cancelled) {
          setNameResults(res);
        }
      } finally {
        if (!cancelled) setSearchingName(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [nameQuery, relayConnected, searchDirectory]);

  const handleConnectPeer = async (peer: DirectoryPeer | NearbyPeer, source: ContactSource) => {
    if (requestedPeers[peer.peerId]) return;

    const existing = existingContacts.find((c) => c.peerId === peer.peerId);
    if (existing) {
      onAddContact(existing);
      if (isModal && onClose) onClose();
      return;
    }

    onSendNetworkRequest({ peerId: peer.peerId });
    setRequestedPeers((prev) => ({ ...prev, [peer.peerId]: true }));
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Adicionar Contato</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Busque a pessoa pelo apelido direto no Selo ou conecte-se com aparelhos na rede local.
          </p>
        </div>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Mode Switch Tabs */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('search-name')}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'search-name'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Search className="w-4 h-4 shrink-0" />
          <span>Buscar Nome</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('local-network')}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'local-network'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Radio className="w-4 h-4 shrink-0" />
          <span>Próximos ({nearbyPeers.length})</span>
        </button>
      </div>

      {activeTab === 'search-name' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div>
            <label htmlFor="directory-search-input" className="block text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
              Buscar pessoa pelo nome ou ID Selo
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="directory-search-input"
                type="search"
                value={nameQuery}
                onChange={(e) => setNameQuery(e.target.value)}
                placeholder="Digite o apelido (ex: Maria, João...)"
                className="w-full h-12 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-4 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600"
                autoFocus
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Ao conectar, sua chave é enviada automaticamente para o contato pelo próprio Selo — mesmo que ele esteja offline agora.
            </p>
          </div>

          {!relayConnected ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 py-3">
              Sem conexão com a rede no momento. Assim que conectar, você poderá buscar pelo nome.
            </p>
          ) : nameQuery.trim().length < 2 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
              Digite pelo menos 2 letras do nome para procurar.
            </p>
          ) : searchingName ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-3">
              Procurando no Selo...
            </p>
          ) : nameResults.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 py-3">
              Nenhuma pessoa encontrada com &ldquo;{nameQuery.trim()}&rdquo;. Confira o apelido digitado.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {nameResults.map((peer) => {
                const isAdded = existingContacts.some((c) => c.peerId === peer.peerId);
                const sent = requestedPeers[peer.peerId];
                return (
                  <div key={peer.peerId} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <div className="h-10 w-10 rounded-full bg-teal-700 text-white text-sm font-semibold flex items-center justify-center">
                          {peer.displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
                            peer.online ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {peer.displayName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                          {peer.online ? 'Online agora' : 'Offline · Recebe ao entrar'} · {peer.peerId}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleConnectPeer(peer, 'directory')}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {sent || isAdded ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{sent ? 'Chave Enviada' : 'Abrir Chat'}</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Conectar</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Aparelhos Visíveis na Rede Local</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {relayConnected ? 'Conectado à rede' : 'Desconectado da rede'}
            </span>
          </div>

          {!relayConnected ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 py-4">
              A descoberta precisa de conexão com a rede ativa.
            </p>
          ) : nearbyPeers.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 py-4">
              Nenhum outro aparelho visível no momento. Use <strong>Buscar Nome</strong> para encontrar alguém pelo apelido.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {nearbyPeers.map((peer) => {
                const isAdded = existingContacts.some((c) => c.peerId === peer.peerId);
                const sent = requestedPeers[peer.peerId];
                return (
                  <div key={peer.peerId} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-10 w-10 rounded-full bg-slate-800 dark:bg-teal-700 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                        {peer.displayName.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">{peer.displayName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">{peer.peerId}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleConnectPeer(peer, 'local-network')}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {sent || isAdded ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{sent ? 'Solicitação Enviada' : 'Reconectar'}</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Conectar</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
