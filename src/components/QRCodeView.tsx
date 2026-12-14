import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QRCodeViewProps {
  value: string;
  size?: number;
  label?: string;
}

export const QRCodeView: React.FC<QRCodeViewProps> = ({ value, size = 196, label }) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    setError(false);
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 text-center text-xs text-slate-500 dark:text-slate-400"
        style={{ width: size, height: size }}
      >
        Conteúdo extenso demais para QR Code. Use o código copiado ou arquivo.
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 animate-pulse"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white p-3">
        <img
          src={dataUrl}
          alt={label || 'QR Code criptográfico'}
          width={size}
          height={size}
          className="block rounded-lg"
          referrerPolicy="no-referrer"
        />
      </div>
      {label && <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>}
    </div>
  );
};
