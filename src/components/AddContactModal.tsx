import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { isNativeCapacitorRuntime, isRelayServerAvailable } from '../lib/serverEndpoint';
import type { Contact, NearbyPeer } from '../types';

interface AddContactPanelProps {
  existingContacts: Contact[];
  nearbyPeers: NearbyPeer[];
  relayConnected: boolean;
  discoverable: boolean;
  onToggleDiscoverable: () => void;
  onOpenSettings?: () => void;
  onAddContact: (contact: Contact) => void;
  onSendNetworkRequest: (peer: { peerId: string }) => void;
  onClose?: () => void;
  isModal?: boolean;
}

export const AddContactPanel: React.FC<AddContactPanelProps> = ({
  existingContacts,
  nearbyPeers,
  relayConnected,
  discoverable,
  onToggleDiscoverable,
  onOpenSettings,
  onAddContact,
  onSendNetworkRequest,
  onClose,
  isModal = false,
}) => {
  const [requestedPeers, setRequestedPeers] = useState<Record<string, boolean>>({});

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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Adicionar Contato
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Ative sua visibilidade abaixo para aparecer na rede local e conectar-se com quem estiver por perto.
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
