import React, { useState } from 'react';
import {
  Check,
  Copy,
  X,
} from 'lucide-react';
import { copyTextToClipboard } from '../lib/clipboard';

interface PacketExportModalProps {
  recipientName: string;
  packet: string;
  messageId: string;
  onClose: () => void;
}

export const PacketExportModal: React.FC<PacketExportModalProps> = ({
  recipientName,
  packet,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(packet);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl space-y-4 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Enviar Pacote Offline</h3>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
              Envelope selado exclusivamente para <strong>{recipientName}</strong> — remetente, destinatário, horário e mensagem ficam ocultos.
            </p>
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

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5">
            <p className="font-mono text-xs text-slate-700 dark:text-slate-200 break-all select-all max-h-32 overflow-y-auto leading-relaxed">
              {packet}
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Pacote Copiado' : 'Copiar Pacote'}</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
          {packet.startsWith('SELO-SS2:')
            ? 'Remetente selado PQ híbrido (ML-KEM-768) · Double Ratchet · AES-256-GCM'
            : packet.startsWith('SELO-SS1:')
            ? 'Remetente selado · ECDH P-256 · Double Ratchet · AES-256-GCM'
            : 'ECDH P-256 · Double Ratchet · AES-256-GCM'}
        </p>
      </div>
    </div>
  );
};
