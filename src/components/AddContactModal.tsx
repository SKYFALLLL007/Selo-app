import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  FileKey2,
  QrCode,
  Radio,
  Search,
  ShieldCheck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  computeSafetyVerification,
  derivePeerIdAndFingerprint,
  parseContactImport,
  type ParsedContactImport,
} from '../lib/crypto';
import type { Contact, ContactSource, DirectoryPeer, NearbyPeer, UserIdentity } from '../types';
import { QRScannerModal } from './QRScannerModal';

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

type AddTab = 'search-name' | 'paste-key' | 'local-network';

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
  const [activeTab, setActiveTab] = useState<AddTab>(relayConnected ? 'search-name' : 'paste-key');
  const [nameQuery, setNameQuery] = useState('');
  const [nameResults, setNameResults] = useState<DirectoryPeer[]>([]);
  const [searchingName, setSearchingName] = useState(false);

  const [rawInput, setRawInput] = useState('');
  const [customAlias, setCustomAlias] = useState('');
  const [importSource, setImportSource] = useState<ContactSource>('key-code');
  const [parsedPreview, setParsedPreview] = useState<{
    parsed: ParsedContactImport;
    safetyDigits: string;
    safetySymbols: string[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [requestedPeers, setRequestedPeers] = useState<Record<string, boolean>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [showScanner, setShowScanner] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setParsedPreview(null);
      setErrorMsg('');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const parsed = await parseContactImport(trimmed);
        if (parsed.peerId === identity.peerId) {
          if (!cancelled) {
            setParsedPreview(null);
            setErrorMsg('Esta é a sua própria chave de contato.');
          }
          return;
        }
        const safety = await computeSafetyVerification(identity.publicKeyJwk, parsed.publicKeyJwk);
        if (!cancelled) {
          setParsedPreview({
            parsed,
            safetyDigits: safety.digits,
            safetySymbols: safety.symbols,
          });
          setErrorMsg('');
        }
      } catch (err) {
        if (!cancelled) {
          setParsedPreview(null);
          setErrorMsg(err instanceof Error ? err.message : 'Chave inválida.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [rawInput, identity]);

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setImportSource('key-code');
        setRawInput(text);
      }
    } catch {
      setErrorMsg('Não foi possível acessar a área de transferência. Cole manualmente na caixa abaixo.');
    }
  };

  const handleFileLoad = async (file: File) => {
    try {
      if (file.size > 128 * 1024) {
        setErrorMsg('Arquivo muito grande para ser uma chave .key.');
        return;
      }
      const text = await file.text();
      setImportSource('key-file');
      setRawInput(text);
    } catch {
      setErrorMsg('Não foi possível ler o arquivo selecionado.');
    }
  };

  const handleConfirmAdd = () => {
    if (!parsedPreview) return;
    const { parsed, safetyDigits, safetySymbols } = parsedPreview;
    const contact: Contact = {
      peerId: parsed.peerId,
      displayName: customAlias.trim().slice(0, 32) || parsed.displayName,
      publicKeyJwk: parsed.publicKeyJwk,
      fingerprint: parsed.fingerprint,
      safetyDigits,
      safetySymbols,
      verified: false,
      source: importSource,
      addedAt: Date.now(),
      ...(parsed.mailboxId ? { theirAliasId: parsed.mailboxId } : {}),
    };
    onAddContact(contact);
    if (!parsed.isDisposable) {
      onSendNetworkRequest({ peerId: parsed.peerId });
    }
    setRawInput('');
    setCustomAlias('');
    setParsedPreview(null);
    onClose?.();
  };

  const handleConnectPeer = async (
    peer: Pick<NearbyPeer, 'peerId' | 'displayName' | 'publicKeyJwk'>,
    source: ContactSource
  ) => {
    const derived = await derivePeerIdAndFingerprint(peer.publicKeyJwk);
    const safety = await computeSafetyVerification(identity.publicKeyJwk, peer.publicKeyJwk);
    onAddContact({
      peerId: derived.peerId,
      displayName: peer.displayName,
      publicKeyJwk: peer.publicKeyJwk,
      fingerprint: derived.fingerprint,
      safetyDigits: safety.digits,
      safetySymbols: safety.symbols,
      verified: false,
      source,
      addedAt: Date.now(),
    });
    onSendNetworkRequest({ peerId: derived.peerId });
    setRequestedPeers((prev) => ({ ...prev, [derived.peerId]: true }));
    onClose?.();
  };

  const alreadyExists = parsedPreview
    ? existingContacts.some((c) => c.peerId === parsedPreview.parsed.peerId)
    : false;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Adicionar Contato</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Busque a pessoa pelo apelido direto no Selo (sem precisar de outros aplicativos), leia um QR Code ou cole uma chave.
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
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1">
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
          onClick={() => setActiveTab('paste-key')}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'paste-key'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <FileKey2 className="w-4 h-4 shrink-0" />
          <span>Chave / QR</span>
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
              Sem conexão com a rede no momento. Assim que conectar, você poderá buscar pelo nome, ou use a aba <strong>Chave / QR</strong> offline.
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
              Nenhuma pessoa encontrada com &ldquo;{nameQuery.trim()}&rdquo;. Confira o apelido ou use <strong>Chave / QR</strong>.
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
      ) : activeTab === 'paste-key' ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="contact-key-input" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Colar Chave, QR ou Arquivo .key
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowScanner(true)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-950/60 px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Ler QR Code</span>
                </button>
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Colar</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Arquivo .key</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".key,.json,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileLoad(file);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFileLoad(file);
              }}
              className={`rounded-xl border transition-colors ${
                isDragging
                  ? 'border-teal-600 bg-teal-50/40 dark:bg-teal-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/70'
              }`}
            >
              <textarea
                id="contact-key-input"
                rows={4}
                value={rawInput}
                onChange={(e) => {
                  setImportSource('key-code');
                  setRawInput(e.target.value);
                }}
                placeholder="Cole aqui o código iniciado por SELO-KEY-V1: ou SELO-KEY-V2: ou arraste o arquivo .key"
                className="w-full rounded-xl bg-transparent p-3.5 font-mono text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none"
              />
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                {errorMsg}
              </p>
            )}

            {parsedPreview && (
              <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/40 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 rounded-full bg-teal-700 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                      {parsedPreview.parsed.displayName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {parsedPreview.parsed.displayName}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums truncate">
                        {parsedPreview.parsed.fingerprint}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 dark:text-teal-300">
                      <ShieldCheck className="w-4 h-4" />
                      <span>Chave válida</span>
                    </span>
                    {parsedPreview.parsed.isDisposable && (
                      <span className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                        ID Descartável · Zero Correlação
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-teal-200/70 dark:border-teal-800/70 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <span>Código de verificação mútua:</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {parsedPreview.safetyDigits} · {parsedPreview.safetySymbols.join(' ')}
                  </span>
                </div>

                <div>
                  <label htmlFor="alias-input" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
                    Apelido local (opcional)
                  </label>
                  <input
                    id="alias-input"
                    type="text"
                    value={customAlias}
                    onChange={(e) => setCustomAlias(e.target.value)}
                    placeholder={parsedPreview.parsed.displayName}
                    maxLength={32}
                    className="w-full h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleConfirmAdd}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{alreadyExists ? 'Atualizar Contato e Enviar Minha Chave' : 'Salvar e Enviar Minha Chave'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Aparelhos Visíveis na Rede Local</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {relayConnected ? 'Conectado ao servidor local' : 'Servidor local desconectado'}
            </span>
          </div>

          {!relayConnected ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 py-4">
              A descoberta na rede local precisa que os aparelhos estejam no mesmo Wi-Fi ou Hotspot com o servidor local ativo. Sem rede, use a aba <strong>Chave / QR</strong>.
            </p>
          ) : nearbyPeers.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 py-4">
              Nenhum outro aparelho visível no momento. Use <strong>Buscar Nome</strong> para encontrar alguém mesmo offline, ou peça para a pessoa ativar <strong>Visível</strong>.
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

      {showScanner && (
        <QRScannerModal
          title="Escanear Chave de Contato"
          subtitle="Aponte a câmera para o QR Code da chave do contato ou envie uma foto do código."
          onScan={(text) => {
            setImportSource('qr');
            setRawInput(text);
            setShowScanner(false);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}
    </div>
  );
};
