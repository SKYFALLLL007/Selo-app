import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Search,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { isNativeCapacitorRuntime, isRelayServerAvailable } from '../lib/serverEndpoint';
import type { Contact, DirectoryPeer, NearbyPeer } from '../types';

interface AddContactPanelProps {
  existingContacts: Contact[];
  nearbyPeers: NearbyPeer[];
  relayConnected: boolean;
  isOnline?: boolean;
  onlinePeers?: Record<string, boolean>;
  discoverable: boolean;
  onToggleDiscoverable: () => void;
  onOpenSettings?: () => void;
  onAddContact: (contact: Contact) => void;
  onSendNetworkRequest: (peer: { peerId: string }) => void;
  onSearchDirectory?: (query: string) => Promise<DirectoryPeer[]>;
  onConnectDirectoryPeer?: (peer: DirectoryPeer) => Promise<void> | void;
  onClose?: () => void;
  isModal?: boolean;
}

export const AddContactPanel: React.FC<AddContactPanelProps> = ({
  existingContacts,
  nearbyPeers,
  relayConnected,
  isOnline = true,
  onlinePeers = {},
  discoverable,
  onToggleDiscoverable,
  onOpenSettings,
  onAddContact,
  onSendNetworkRequest,
  onSearchDirectory,
  onConnectDirectoryPeer,
  onClose,
  isModal = false,
}) => {
  const [requestedPeers, setRequestedPeers] = useState<Record<string, boolean>>({});
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [directoryResults, setDirectoryResults] = useState<DirectoryPeer[]>([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);

  useEffect(() => {
    const trimmed = directoryQuery.trim();
    if (!onSearchDirectory || !relayConnected || trimmed.length < 2) {
      setDirectoryResults([]);
      setSearchingDirectory(false);
      return;
    }

    let cancelled = false;
    setSearchingDirectory(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await onSearchDirectory(trimmed);
        if (!cancelled) {
          setDirectoryResults(results);
        }
      } catch {
        if (!cancelled) {
          setDirectoryResults([]);
        }
      } finally {
        if (!cancelled) {
          setSearchingDirectory(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [directoryQuery, relayConnected, onSearchDirectory]);

  const handleConnectPeer = (peer: NearbyPeer) => {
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

  const handleConnectFoundPeer = (peer: DirectoryPeer) => {
    const existing = existingContacts.find((c) => c.peerId === peer.peerId);
    if (existing) {
      onAddContact(existing);
      if (isModal && onClose) onClose();
      return;
    }
    if (onConnectDirectoryPeer) {
      void onConnectDirectoryPeer(peer);
      setRequestedPeers((prev) => ({ ...prev, [peer.peerId]: true }));
      if (isModal && onClose) onClose();
    }
  };

  const trimmedQuery = directoryQuery.trim();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Adicionar Contato
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Busque qualquer pessoa pelo nome ou conecte-se com quem estiver na rede.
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

      {/* Name Search on Selo Relay Server */}
      {onSearchDirectory && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Buscar pelo Nome no Selo
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {relayConnected ? 'Servidor conectado' : 'Desconectado'}
            </span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={directoryQuery}
              onChange={(e) => setDirectoryQuery(e.target.value)}
              placeholder="Digite o nome da conta no Selo"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
            {directoryQuery && (
              <button
                type="button"
                onClick={() => {
                  setDirectoryQuery('');
                  setDirectoryResults([]);
                }}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {trimmedQuery.length >= 2 && (
            !relayConnected ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                {isOnline
                  ? 'Conectando ao servidor do Selo para buscar...'
                  : 'Conecte-se à internet para buscar contas registradas.'}
              </p>
            ) : searchingDirectory ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                Procurando no Selo...
              </p>
            ) : directoryResults.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-1 leading-relaxed">
                Nenhuma conta encontrada para &ldquo;{trimmedQuery}&rdquo;. Verifique o nome ou peça para a pessoa abrir o Selo uma vez com internet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {directoryResults.map((peer) => {
                  const isAdded = existingContacts.some((c) => c.peerId === peer.peerId);
                  const sent = requestedPeers[peer.peerId];
                  const isPeerOnline = Boolean(
                    peer.online || (relayConnected && onlinePeers[peer.peerId])
                  );
                  return (
                    <div key={peer.peerId} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <div className="h-10 w-10 rounded-full bg-teal-700 text-white text-sm font-semibold flex items-center justify-center">
                            {peer.displayName.slice(0, 2).toUpperCase()}
                          </div>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-slate-900 ${
                              isPeerOnline ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {peer.displayName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {isPeerOnline ? 'Online agora' : 'Offline · Recebe ao entrar'}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleConnectFoundPeer(peer)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {sent || isAdded ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isAdded ? 'Abrir Chat' : 'Convite Enviado'}</span>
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
            )
          )}
        </div>
      )}

      {/* Same Hidden / Visible Network Toggle as Profile */}
      <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-3 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {relayConnected ? (
            <Wifi className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
          ) : (
            <WifiOff className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
              {relayConnected
                ? discoverable
                  ? 'Visível na rede local'
                  : 'Rede local conectada'
                : isNativeCapacitorRuntime() && !isRelayServerAvailable()
                ? 'APK offline (sem servidor)'
                : 'Modo offline puro'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {relayConnected
                ? discoverable
                  ? 'Outras pessoas na rede conseguem ver e conectar'
                  : 'Seu perfil está oculto para aparelhos próximos'
                : 'Conecte-se à rede para ficar visível'}
            </p>
          </div>
        </div>

        {!relayConnected &&
        isNativeCapacitorRuntime() &&
        !isRelayServerAvailable() &&
        onOpenSettings ? (
          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Configurar</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleDiscoverable}
            disabled={!relayConnected}
            className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
              discoverable
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {discoverable ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{discoverable ? 'Visível' : 'Oculto'}</span>
          </button>
        )}
      </div>

      {/* Nearby Devices on Local Network */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Aparelhos Visíveis na Rede ({nearbyPeers.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {relayConnected ? 'Conectado à rede' : 'Desconectado'}
          </span>
        </div>

        {!relayConnected ? (
          <p className="text-sm text-slate-600 dark:text-slate-300 py-3">
            A descoberta precisa de conexão com a rede ativa.
          </p>
        ) : nearbyPeers.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300 py-3 leading-relaxed">
            {discoverable
              ? 'Nenhum outro aparelho visível no momento. Peça para o outro contato ativar o botão Visível na tela Adicionar.'
              : 'Seu perfil está oculto. Toque em Oculto acima para ficar visível na rede local e aparecer para quem estiver próximo.'}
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
                      <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {peer.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                        {peer.peerId}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleConnectPeer(peer)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {sent || isAdded ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{sent ? 'Convite Enviado' : 'Abrir Chat'}</span>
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
    </div>
  );
};
