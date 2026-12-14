import React, { useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Image as ImageIcon,
  LockOpen,
  Mic,
  MicOff,
  QrCode,
  Radio,
  Upload,
  X,
} from 'lucide-react';
import { decodeAudioFileToPacket, startAcousticMicListener, type LiveMicListener } from '../lib/acoustic';
import {
  decryptCompactBinaryPacket,
  decryptMessageFromContact,
  parseOfflineMessagePacket,
} from '../lib/crypto';
import {
  compactBytesToRatchetEnvelope,
  parseRatchetTextPacket,
  ratchetDecryptBytes,
} from '../lib/ratchet';
import { extractPacketFromPng } from '../lib/steganography';
import { decodeWirePayload } from '../lib/wirePayload';
import type { ChatMessage, Contact, RatchetState, UserIdentity } from '../types';
import { QRScannerModal } from './QRScannerModal';

interface DecryptPacketPanelProps {
  identity: UserIdentity;
  contacts: Contact[];
  onUpdateContactRatchet: (peerId: string, nextRatchet: RatchetState) => void;
  onDecryptedMessage: (message: ChatMessage) => void;
  onClose?: () => void;
  isModal?: boolean;
}

type DecryptTab = 'text' | 'stego' | 'acoustic';

export const DecryptPacketPanel: React.FC<DecryptPacketPanelProps> = ({
  identity,
  contacts,
  onUpdateContactRatchet,
  onDecryptedMessage,
  onClose,
  isModal = false,
}) => {
  const [tab, setTab] = useState<DecryptTab>('text');
  const [rawPacket, setRawPacket] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Acoustic live listening state
  const [listening, setListening] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [acousticPhase, setAcousticPhase] = useState<'idle' | 'listening' | 'signal-detected'>('idle');
  const [signalElapsedSec, setSignalElapsedSec] = useState(0);
  const [showScanner, setShowScanner] = useState(false);
  const micListenerRef = useRef<LiveMicListener | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pngInputRef = useRef<HTMLInputElement>(null);
  const wavInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      micListenerRef.current?.stop();
    };
  }, []);

  const decryptRatchetEnvelopeWithContacts = async (
    env: ReturnType<typeof compactBytesToRatchetEnvelope>
  ) => {
    if (
      env.fromPeerId === identity.peerId ||
      contacts.some((c) => c.myLocalIdentity?.peerId === env.fromPeerId)
    ) {
      throw new Error('Este pacote foi enviado por você mesmo. Envie-o ao destinatário.');
    }
    const sender = contacts.find((c) => c.peerId === env.fromPeerId);
    if (!sender) {
      if (env.toPeerId !== identity.peerId && !contacts.some((c) => c.myLocalIdentity?.peerId === env.toPeerId)) {
        throw new Error('Este pacote foi criptografado para outro destinatário.');
      }
      throw new Error(`Remetente desconhecido (${env.fromPeerId}). Adicione a chave desse contato primeiro.`);
    }
    const effectiveId = sender.myLocalIdentity || identity;
    if (env.toPeerId !== effectiveId.peerId) {
      throw new Error('Este pacote foi criptografado para outro destinatário.');
    }
    const res = await ratchetDecryptBytes(effectiveId, sender, env);
    const decoded = decodeWirePayload(res.data);
    if (decoded.kind !== 'text') {
      throw new Error('Este pacote contém mídia ou controle interno.');
    }
    return { sender, res, plaintext: decoded.text };
  };

  const handleBinaryPayload = async (bytes: Uint8Array, transport: 'stego-png' | 'acoustic') => {
    if (bytes[0] === 0x54 || bytes[0] === 0x55) {
      const env = compactBytesToRatchetEnvelope(bytes);
      const { sender, res, plaintext } = await decryptRatchetEnvelopeWithContacts(env);
      onUpdateContactRatchet(sender.peerId, res.nextRatchet);
      onDecryptedMessage({
        id: env.id,
        contactPeerId: sender.peerId,
        direction: 'incoming',
        plaintext,
        timestamp: env.ts,
        transport,
        status: 'received',
        ratchetStep: res.stepNumber,
      });
      setSuccessMsg(`Mensagem de ${sender.displayName} decifrada (chave única #${res.stepNumber}).`);
      if (isModal && onClose) {
        window.setTimeout(onClose, 900);
      }
      return;
    }

    const result = await decryptCompactBinaryPacket(identity, contacts, bytes);
    onDecryptedMessage({
      id: result.id,
      contactPeerId: result.contactPeerId,
      direction: 'incoming',
      plaintext: result.plaintext,
      timestamp: result.timestamp,
      transport,
      status: 'received',
    });
    setSuccessMsg(`Mensagem de ${result.senderName} decifrada e salva na conversa.`);
    if (isModal && onClose) {
      window.setTimeout(onClose, 900);
    }
  };

  const handlePaste = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        setRawPacket(txt);
        setErrorMsg('');
      }
    } catch {
      setErrorMsg('Cole o texto cifrado manualmente no campo abaixo.');
    }
  };

  const handleImportMsgFile = async (file: File) => {
    try {
      if (file.size > 256 * 1024) {
        setErrorMsg('Arquivo .msg muito grande.');
        return;
      }
      const txt = await file.text();
      setRawPacket(txt);
      setErrorMsg('');
    } catch {
      setErrorMsg('Não foi possível ler o arquivo .msg.');
    }
  };

  const handleDecryptText = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    try {
      let token = rawPacket.trim();
      if (token.startsWith('{')) {
        try {
          const parsedJson = JSON.parse(token) as Record<string, unknown>;
          if (typeof parsedJson.packet === 'string') token = parsedJson.packet.trim();
        } catch {
          throw new Error('Arquivo de mensagem .msg inválido.');
        }
      }

      const drEnvelope = parseRatchetTextPacket(token);
      if (drEnvelope) {
        const { sender, res, plaintext } = await decryptRatchetEnvelopeWithContacts(drEnvelope);
        onUpdateContactRatchet(sender.peerId, res.nextRatchet);
        onDecryptedMessage({
          id: drEnvelope.id,
          contactPeerId: sender.peerId,
          direction: 'incoming',
          plaintext,
          timestamp: drEnvelope.ts,
          transport: 'offline-packet',
          status: 'received',
          ratchetStep: res.stepNumber,
        });
        setRawPacket('');
        setSuccessMsg(`Mensagem de ${sender.displayName} decifrada (chave única #${res.stepNumber}).`);
        if (isModal && onClose) {
          window.setTimeout(onClose, 900);
        }
        return;
      }

      const envelope = parseOfflineMessagePacket(token);

      if (envelope.fromPeerId === identity.peerId) {
        setErrorMsg('Este pacote foi gerado por você mesmo. Envie-o ao destinatário para que ele decifre.');
        return;
      }

      if (envelope.toPeerId !== identity.peerId) {
        setErrorMsg('Este pacote foi criptografado para outro destinatário.');
        return;
      }

      const senderContact = contacts.find((c) => c.peerId === envelope.fromPeerId);
      if (!senderContact) {
        setErrorMsg(
          `Remetente desconhecido (${envelope.fromName} · ${envelope.fromPeerId}). Adicione primeiro a chave desse contato.`
        );
        return;
      }

      const plaintext = await decryptMessageFromContact(
        identity,
        senderContact.publicKeyJwk,
        envelope.fromPeerId,
        envelope.toPeerId,
        envelope.ts,
        envelope.ciphertext,
        envelope.iv
      );

      onDecryptedMessage({
        id: envelope.id,
        contactPeerId: senderContact.peerId,
        direction: 'incoming',
        plaintext,
        timestamp: envelope.ts,
        transport: 'offline-packet',
        status: 'received',
      });

      setRawPacket('');
      setSuccessMsg(`Mensagem de ${senderContact.displayName} decifrada e salva na conversa.`);
      if (isModal && onClose) {
        window.setTimeout(onClose, 900);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Falha ao decifrar. O pacote pode estar adulterado ou usar outra chave.'
      );
    }
  };

  const handleStegoFile = async (file: File) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const bytes = await extractPacketFromPng(file);
      await handleBinaryPayload(bytes, 'stego-png');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao extrair mensagem da imagem.');
    }
  };

  const handleWavFile = async (file: File) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const bytes = await decodeAudioFileToPacket(file);
      await handleBinaryPayload(bytes, 'acoustic');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao decodificar arquivo de áudio.');
    }
  };

  const handleToggleMic = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (listening) {
      micListenerRef.current?.stop();
      micListenerRef.current = null;
      setListening(false);
      setAcousticPhase('idle');
      setSignalElapsedSec(0);
      setMicLevel(0);
      return;
    }

    try {
      setListening(true);
      setAcousticPhase('listening');
      setSignalElapsedSec(0);
      const listener = await startAcousticMicListener({
        onLevel: (lvl) => setMicLevel(lvl),
        onStatusChange: (status, elapsed) => {
          setAcousticPhase(status);
          setSignalElapsedSec(elapsed);
        },
        onPacketDetected: async (bytes) => {
          setListening(false);
          setAcousticPhase('idle');
          setSignalElapsedSec(0);
          setMicLevel(0);
          micListenerRef.current = null;
          try {
            await handleBinaryPayload(bytes, 'acoustic');
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Sinal recebido, mas falhou ao decifrar.');
          }
        },
        onError: (msg) => {
          setListening(false);
          setAcousticPhase('idle');
          setSignalElapsedSec(0);
          setMicLevel(0);
          setErrorMsg(msg);
        },
      });
      micListenerRef.current = listener;
    } catch (err) {
      setListening(false);
      setAcousticPhase('idle');
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível iniciar o microfone.');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Decifrar Mensagem Offline</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Abra pacotes <span className="font-mono text-slate-800 dark:text-slate-200">.msg</span>, leia QR Codes pela câmera, extraia mensagens em <strong>Fotos Seladas (.png)</strong> ou receba pelo <strong>Modem Acústico</strong>.
          </p>
        </div>
        {isModal && onClose && (
          <button
            type="button"
            onClick={() => {
              micListenerRef.current?.stop();
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1">
        <button
          type="button"
          onClick={() => {
            setTab('text');
            setErrorMsg('');
          }}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'text'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Copy className="w-4 h-4 shrink-0" />
          <span>Texto / QR</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('stego');
            setErrorMsg('');
          }}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'stego'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <ImageIcon className="w-4 h-4 shrink-0" />
          <span>Foto Selada</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('acoustic');
            setErrorMsg('');
          }}
          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'acoustic'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Radio className="w-4 h-4 shrink-0" />
          <span>Modem Som</span>
        </button>
      </div>

      {tab === 'text' && (
        <form onSubmit={handleDecryptText} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="packet-input" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pacote Criptografado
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
                onClick={handlePaste}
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
                <span>Arquivo .msg</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".msg,.json,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImportMsgFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <textarea
            id="packet-input"
            rows={5}
            value={rawPacket}
            onChange={(e) => setRawPacket(e.target.value)}
            placeholder="SELO-DR3:... ou SELO-MSG-V1:..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/70 p-3.5 font-mono text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none"
          />

          <button
            type="submit"
            disabled={!rawPacket.trim()}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <LockOpen className="w-4 h-4" />
            <span>Decifrar e Abrir na Conversa</span>
          </button>
        </form>
      )}

      {tab === 'stego' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Extrair Mensagem de Foto Selada (.png)</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Selecione a imagem PNG recebida. O Selo lê os bits ocultos da foto e decifra a mensagem apenas se ela tiver sido selada para você.
            </p>
          </div>

          <button
            type="button"
            onClick={() => pngInputRef.current?.click()}
            className="w-full min-h-[120px] rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-teal-600 hover:bg-teal-50/30 dark:hover:bg-teal-950/30 transition-colors flex flex-col items-center justify-center gap-2 p-6 text-center cursor-pointer"
          >
            <ImageIcon className="w-7 h-7 text-teal-700 dark:text-teal-400" />
            <span className="text-sm font-medium text-slate-800 dark:text-slate-100">Selecionar Foto Selada (.png)</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">Use o arquivo PNG original sem compressão</span>
          </button>
          <input
            ref={pngInputRef}
            type="file"
            accept="image/png"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleStegoFile(f);
              e.target.value = '';
            }}
          />
        </div>
      )}

      {tab === 'acoustic' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Receber por Modem Acústico (Som ou .wav)</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong>Ordem importante:</strong> clique primeiro em <strong>Escutar Microfone</strong> neste aparelho e só depois toque em <strong>Transmitir pelo Alto-Falante</strong> no aparelho que envia (ou importe um arquivo <span className="font-mono">.wav</span>).
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className={acousticPhase === 'signal-detected' ? 'font-semibold text-teal-700 dark:text-teal-400' : 'text-slate-600 dark:text-slate-300'}>
                {acousticPhase === 'signal-detected'
                  ? `Sinal do Selo detectado! Recebendo pacote (${signalElapsedSec.toFixed(1)}s)...`
                  : listening
                  ? 'Microfone ativo — aguardando início da transmissão...'
                  : 'Microfone em espera'}
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                Áudio: {Math.round(micLevel * 100)}%
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  acousticPhase === 'signal-detected' ? 'bg-teal-600' : 'bg-slate-500'
                }`}
                style={{ width: `${Math.round(micLevel * 100)}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleToggleMic}
                className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer ${
                  listening ? 'bg-red-600 hover:bg-red-700' : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {listening ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Parar Escuta</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>Escutar Microfone</span>
                  </>
                )}
              </button>

              {listening ? (
                <button
                  type="button"
                  onClick={() => {
                    const ok = micListenerRef.current?.tryDecodeNow();
                    if (!ok) {
                      setErrorMsg('Ainda não foi possível fechar um pacote completo. Aproxime mais os aparelhos, aumente o volume ou tente via arquivo .wav.');
                    }
                  }}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-teal-700 dark:border-teal-600 bg-teal-50 dark:bg-teal-950/60 px-4 py-2.5 text-sm font-medium text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors cursor-pointer"
                >
                  <LockOpen className="w-4 h-4" />
                  <span>Tentar Decodificar Agora</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => wavInputRef.current?.click()}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Importar Áudio .wav</span>
                </button>
              )}
              <input
                ref={wavInputRef}
                type="file"
                accept="audio/wav,audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleWavFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
          {errorMsg}
        </p>
      )}

      {successMsg && (
        <p className="text-xs font-medium text-teal-700 dark:text-teal-400" role="status">
          {successMsg}
        </p>
      )}

      {showScanner && (
        <QRScannerModal
          title="Escanear Pacote Offline"
          subtitle="Aponte a câmera para o QR Code da mensagem cifrada para preencher o pacote."
          onScan={(text) => {
            setErrorMsg('');
            setRawPacket(text);
            setShowScanner(false);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}
    </div>
  );
};
