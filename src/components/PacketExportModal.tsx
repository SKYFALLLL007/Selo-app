import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  QrCode,
  Upload,
  X,
} from 'lucide-react';
import { embedPacketInPng } from '../lib/steganography';
import { QRCodeView } from './QRCodeView';

export type ExportModalTab = 'text' | 'stego' | 'qr';

interface PacketExportModalProps {
  recipientName: string;
  packet: string;
  compactBytes?: Uint8Array;
  messageId: string;
  initialTab?: ExportModalTab;
  onClose: () => void;
}

export const PacketExportModal: React.FC<PacketExportModalProps> = ({
  recipientName,
  packet,
  compactBytes,
  messageId,
  initialTab = 'text',
  onClose,
}) => {
  const [tab, setTab] = useState<ExportModalTab>(initialTab);
  const [copied, setCopied] = useState(false);

  // Steganography state
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [stegoPreviewUrl, setStegoPreviewUrl] = useState<string>('');
  const [stegoBlob, setStegoBlob] = useState<Blob | null>(null);
  const [stegoError, setStegoError] = useState<string>('');
  const [stegoBusy, setStegoBusy] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (tab !== 'stego' || !compactBytes) return;
    let active = true;
    let generatedUrl = '';
    setStegoBusy(true);
    setStegoError('');

    embedPacketInPng(compactBytes, coverFile)
      .then(({ blob, previewUrl }) => {
        if (!active) {
          URL.revokeObjectURL(previewUrl);
          return;
        }
        generatedUrl = previewUrl;
        setStegoBlob(blob);
        setStegoPreviewUrl(previewUrl);
      })
      .catch((err) => {
        if (active) {
          setStegoError(err instanceof Error ? err.message : 'Erro ao gerar imagem selada.');
        }
      })
      .finally(() => {
        if (active) setStegoBusy(false);
      });

    return () => {
      active = false;
      if (generatedUrl) URL.revokeObjectURL(generatedUrl);
    };
  }, [tab, compactBytes, coverFile]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(packet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadMsg = () => {
    const fileContent = JSON.stringify(
      {
        format: 'selo-msg-v1',
        recipient: recipientName,
        id: messageId,
        createdAt: new Date().toISOString(),
        packet,
      },
      null,
      2
    );
    const blob = new Blob([fileContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mensagem-${messageId.slice(0, 8)}.msg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadStegoPng = () => {
    if (!stegoBlob) return;
    const url = URL.createObjectURL(stegoBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `foto-selada-${messageId.slice(0, 8)}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl space-y-4 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Enviar Pacote Offline</h3>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
              Mensagem cifrada exclusivamente para <strong>{recipientName}</strong>.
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

        {/* Transport Selector Tabs */}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => setTab('text')}
            className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'text'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Copy className="w-3.5 h-3.5 shrink-0" />
            <span>Texto/.msg</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('stego')}
            disabled={!compactBytes}
            className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 ${
              tab === 'stego'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Foto PNG</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('qr')}
            className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'qr'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            <span>QR Code</span>
          </button>
        </div>

        {tab === 'text' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5">
              <p className="font-mono text-xs text-slate-700 dark:text-slate-200 break-all select-all max-h-32 overflow-y-auto leading-relaxed">
                {packet}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Pacote Copiado' : 'Copiar Pacote'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadMsg}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Arquivo .msg</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'stego' && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong>Foto Selada:</strong> A mensagem criptografada fica oculta nos bits invisíveis desta imagem PNG. Envie o arquivo PNG original (sem comprimir em JPEG) para o destinatário abrir na aba <strong>Decifrar → Foto Selada</strong>.
            </p>

            {stegoError ? (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{stegoError}</p>
            ) : stegoBusy || !stegoPreviewUrl ? (
              <div className="h-44 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                Selando mensagem na imagem...
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950">
                <img
                  src={stegoPreviewUrl}
                  alt="Foto Selada contendo pacote criptografado oculto"
                  className="w-full h-44 object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{coverFile ? 'Trocar Foto de Capa' : 'Usar Minha Foto'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadStegoPng}
                disabled={!stegoBlob || stegoBusy}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Foto Selada (.png)</span>
              </button>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setCoverFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        )}

        {tab === 'qr' && (
          <div className="flex justify-center py-2">
            <QRCodeView value={packet} size={216} label="Pacote cifrado offline" />
          </div>
        )}

        <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
          Criptografia ECDH P-256 · Double Ratchet · AES-256-GCM
        </p>
      </div>
    </div>
  );
};
