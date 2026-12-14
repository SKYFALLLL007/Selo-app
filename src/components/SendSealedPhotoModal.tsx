import React, { useRef, useState } from 'react';
import { Flame, Image as ImageIcon, Lock, Send, Upload, X } from 'lucide-react';

interface SendSealedPhotoModalProps {
  recipientName: string;
  sending: boolean;
  onSendSealedPhoto: (secretText: string, coverFile: File | null, viewOnce?: boolean) => Promise<void>;
  onClose: () => void;
  defaultViewOnce?: boolean;
}

export const SendSealedPhotoModal: React.FC<SendSealedPhotoModalProps> = ({
  recipientName,
  sending,
  onSendSealedPhoto,
  onClose,
  defaultViewOnce = false,
}) => {
  const [secretText, setSecretText] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [viewOnce, setViewOnce] = useState(defaultViewOnce);
  const [errorMsg, setErrorMsg] = useState('');
  const coverInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = secretText.trim();
    if (!trimmed || sending) return;
    setErrorMsg('');
    try {
      await onSendSealedPhoto(trimmed, coverFile, viewOnce);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao selar e enviar foto.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Enviar Foto Selada na Rede</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Para {recipientName}</p>
            </div>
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

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          O Selo cifra sua mensagem secreta com Double Ratchet, oculta nos pixels de uma imagem PNG sem perda e envia o arquivo cifrado diretamente pela Rede Local.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="sealed-secret-input" className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              Mensagem oculta dentro da foto
            </label>
            <textarea
              id="sealed-secret-input"
              rows={3}
              required
              value={secretText}
              onChange={(e) => setSecretText(e.target.value)}
              placeholder="Escreva o texto que ficará escondido na imagem..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950 resize-none"
              autoFocus
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {coverFile ? coverFile.name : 'Capa padrão gerada pelo Selo'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {coverFile ? 'Sua imagem escolhida será usada como capa PNG' : 'Opcional: escolha uma foto da galeria'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{coverFile ? 'Trocar' : 'Escolher Foto'}</span>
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

          {/* View-once option */}
          <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={viewOnce}
              onChange={(e) => setViewOnce(e.target.checked)}
              className="h-4 w-4 rounded text-teal-700 focus:ring-teal-600 border-slate-300 dark:border-slate-700"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span className="h-4 px-1 rounded-full bg-teal-700 text-white font-bold text-[9px] flex items-center justify-center">
                  1x
                </span>
                <span>Visualização Única</span>
                <Flame className="w-3 h-3 text-amber-500" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                A foto e a mensagem oculta se autodestruirão imediatamente após a primeira abertura.
              </p>
            </div>
          </label>

          {errorMsg && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="submit"
              disabled={sending || !secretText.trim()}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <Send className="w-4 h-4" />
              <span>{sending ? 'Selando e enviando...' : 'Selar e Enviar'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
