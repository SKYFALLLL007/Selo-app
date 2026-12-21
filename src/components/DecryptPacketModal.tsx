import React, { useRef, useState } from 'react';
import {
  ClipboardPaste,
  LockOpen,
  X,
} from 'lucide-react';
import {
  decryptMessageFromContact,
  parseOfflineMessagePacket,
} from '../lib/crypto';
import {
  compactBytesToRatchetEnvelope,
  parseRatchetTextPacket,
  ratchetDecryptBytes,
} from '../lib/ratchet';
import { decodeWirePayload } from '../lib/wirePayload';
import {
  OFFLINE_SEALED_ROUTING_ID,
  unsealMessageEnvelope,
} from '../lib/sealedSender';
import { readTextFromClipboard } from '../lib/clipboard';
import { seloSentinelAI } from '../lib/seloSentinelAI';
import type { ChatMessage, Contact, RatchetState, UserIdentity } from '../types';

interface DecryptPacketPanelProps {
  identity: UserIdentity;
  contacts: Contact[];
  onUpdateContactRatchet: (peerId: string, nextRatchet: RatchetState) => void;
  onDecryptedMessage: (message: ChatMessage) => void;
  onClose?: () => void;
  isModal?: boolean;
}

export const DecryptPacketPanel: React.FC<DecryptPacketPanelProps> = ({
  identity,
  contacts,
  onUpdateContactRatchet,
  onDecryptedMessage,
  onClose,
  isModal = false,
}) => {
  const [rawPacket, setRawPacket] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const packetInputRef = useRef<HTMLTextAreaElement | null>(null);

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

  const handlePaste = async () => {
    setErrorMsg('');
    const result = await readTextFromClipboard(packetInputRef.current);
    if (result.ok) {
      setRawPacket(result.text);
      setErrorMsg('');
      return;
    }
    if (result.empty) {
      setErrorMsg('A área de transferência está vazia. Copie o código cifrado primeiro.');
    } else {
      packetInputRef.current?.focus();
      setErrorMsg(
        'Toque e segure no campo abaixo e escolha "Colar" (o aparelho bloqueou a leitura automática).'
      );
    }
  };

  const handleDecryptText = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const rawTrimmed = rawPacket.trim();
    if (!rawTrimmed) {
      setErrorMsg('Cole o pacote criptografado.');
      return;
    }

    let trimmed = rawTrimmed;
    if (rawTrimmed.startsWith('{')) {
      try {
        const parsedJson = JSON.parse(rawTrimmed) as { format?: unknown; packet?: unknown };
        if (parsedJson?.format === 'selo-msg-v1' && typeof parsedJson.packet === 'string') {
          trimmed = parsedJson.packet.trim();
        }
      } catch {
        // Ignore non-JSON or legacy envelope parsing below
      }
    }

    try {
      // 1) Sealed Sender offline packet (SELO-SS2 PQ hybrid / SELO-SS1)
      const compactNormalized = trimmed.replace(/\s+/g, '');
      if (
        compactNormalized.startsWith('SELO-SS2:') ||
        compactNormalized.startsWith('SELO-SS1:')
      ) {
        const candidateIdentities: UserIdentity[] = [identity];
        const seenIds = new Set<string>([identity.peerId]);
        for (const c of contacts) {
          if (c.myLocalIdentity && !seenIds.has(c.myLocalIdentity.peerId)) {
            seenIds.add(c.myLocalIdentity.peerId);
            candidateIdentities.push(c.myLocalIdentity);
          }
        }

        let unsealed: Awaited<ReturnType<typeof unsealMessageEnvelope>> | null = null;
        for (const candidate of candidateIdentities) {
          try {
            unsealed = await unsealMessageEnvelope({
              myIdentity: candidate,
              routingId: OFFLINE_SEALED_ROUTING_ID,
              sealedEnvelope: compactNormalized,
            });
            break;
          } catch {
            // Try next local identity (incognito alias)
          }
        }

        if (!unsealed) {
          throw new Error(
            'Não foi possível abrir o envelope selado. Ele foi cifrado para outra chave ou está adulterado.'
          );
        }
        if (unsealed.iv !== 'dr3') {
          throw new Error('Formato interno do envelope selado incompatível.');
        }

        const env = parseRatchetTextPacket(unsealed.ciphertext);
        if (!env) {
          throw new Error('Pacote interno SELO-DR3 inválido ou corrompido.');
        }
        if (env.fromPeerId !== unsealed.fromPeerId) {
          throw new Error('Remetente interno incompatível com o envelope selado.');
        }

        const { sender, res, plaintext } = await decryptRatchetEnvelopeWithContacts(env);
        if (
          sender.publicKeyJwk.x !== unsealed.fromPublicKeyJwk.x ||
          sender.publicKeyJwk.y !== unsealed.fromPublicKeyJwk.y
        ) {
          throw new Error('Chave pública do remetente não corresponde ao contato salvo.');
        }

        onUpdateContactRatchet(sender.peerId, res.nextRatchet);
        onDecryptedMessage({
          id: env.id,
          contactPeerId: sender.peerId,
          direction: 'incoming',
          plaintext,
          timestamp: unsealed.timestamp || env.ts,
          transport: 'offline-packet',
          status: 'received',
          ratchetStep: res.stepNumber,
        });
        const sealLabel = compactNormalized.startsWith('SELO-SS2:')
          ? 'SELO-SS2 PQ híbrido'
          : 'SELO-SS1';
        setRawPacket('');
        setSuccessMsg(
          `Mensagem de ${sender.displayName} aberta (${sealLabel} · chave única #${res.stepNumber}).`
        );
        if (isModal && onClose) {
          window.setTimeout(onClose, 900);
        }
        return;
      }

      // 2) Ratchet packet (SELO-DR3)
      if (compactNormalized.startsWith('SELO-DR3:')) {
        const env = parseRatchetTextPacket(compactNormalized);
        if (!env) {
          throw new Error('Pacote SELO-DR3 inválido ou corrompido.');
        }
        const { sender, res, plaintext } = await decryptRatchetEnvelopeWithContacts(env);
        onUpdateContactRatchet(sender.peerId, res.nextRatchet);
        onDecryptedMessage({
          id: env.id,
          contactPeerId: sender.peerId,
          direction: 'incoming',
          plaintext,
          timestamp: env.ts,
          transport: 'offline-packet',
          status: 'received',
          ratchetStep: res.stepNumber,
        });
        setRawPacket('');
        setSuccessMsg(
          `Mensagem de ${sender.displayName} decifrada com sucesso (chave única #${res.stepNumber}).`
        );
        if (isModal && onClose) {
          window.setTimeout(onClose, 900);
        }
        return;
      }

      // 2) Legacy / direct envelope
      const envelope = parseOfflineMessagePacket(trimmed);
      if (envelope.fromPeerId === identity.peerId) {
        setErrorMsg('Este pacote foi gerado por você mesmo. Envie-o para o destinatário.');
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
      const reason =
        err instanceof Error
          ? err.message
          : 'Falha ao decifrar. O pacote pode estar adulterado ou usar outra chave.';
      seloSentinelAI.recordThreat({
        type: 'REPLAY_PREVENTED',
        severity: 'high',
        source: 'Decodificador Offline',
        description: `Pacote cifrado rejeitado na verificação criptográfica: ${reason}`,
        mitigationAction: 'Pacote adulterado ou inválido descartado sem gravar na conversa.',
        dedupeKey: `decrypt-offline:${reason.slice(0, 24)}`,
        dedupeMs: 4_000,
      });
      setErrorMsg(reason);
    }
  };

  return (
    <div className="flex flex-col gap-3 sm:gap-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100">Decifrar Mensagem Offline</h2>
          <p className="mt-0.5 sm:mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Cole um pacote criptografado recebido para decifrar e salvar na conversa.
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

      <form onSubmit={handleDecryptText} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="packet-input" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Pacote Criptografado
          </label>
          <button
            type="button"
            onClick={handlePaste}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Colar</span>
          </button>
        </div>

        <textarea
          ref={packetInputRef}
          id="packet-input"
          value={rawPacket}
          onChange={(e) => {
            setRawPacket(e.target.value);
            setErrorMsg('');
          }}
          placeholder="Cole aqui o pacote cifrado (ex: SELO-SS2:... ou SELO-DR3:...)"
          className="w-full h-28 sm:h-36 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none leading-relaxed"
        />

        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/40 p-3 text-xs font-medium text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/40 p-3 text-xs font-medium text-teal-800 dark:text-teal-200">
            {successMsg}
          </div>
        )}

        <button
          type="submit"
          className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer shadow-sm"
        >
          <LockOpen className="w-4 h-4" />
          <span>Decifrar Mensagem</span>
        </button>
      </form>
    </div>
  );
};
