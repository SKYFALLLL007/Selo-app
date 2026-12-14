import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, QrCode, Upload, X } from 'lucide-react';

interface QRScannerModalProps {
  title: string;
  subtitle: string;
  onScan: (decodedText: string) => void;
  onClose: () => void;
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

export const QRScannerModal: React.FC<QRScannerModalProps> = ({
  title,
  subtitle,
  onScan,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const doneRef = useRef(false);

  const [cameraError, setCameraError] = useState('');
  const [starting, setStarting] = useState(true);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let active = true;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Câmera não disponível neste navegador. Use a opção de ler QR de uma imagem.');
        setStarting(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        setStarting(false);

        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;
        const detector = DetectorCtor ? new DetectorCtor({ formats: ['qr_code'] }) : null;
        let lastScanTs = 0;

        const scanFrame = async (ts: number) => {
          if (!active || doneRef.current) return;
          if (ts - lastScanTs < 110) {
            rafRef.current = requestAnimationFrame(scanFrame);
            return;
          }
          lastScanTs = ts;

          const vid = videoRef.current;
          const canvas = canvasRef.current;
          if (vid && canvas && vid.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA && vid.videoWidth > 0) {
            if (detector) {
              try {
                const found = await detector.detect(vid);
                const val = found.find((b) => typeof b.rawValue === 'string' && b.rawValue.trim())?.rawValue;
                if (val && !doneRef.current) {
                  doneRef.current = true;
                  stopCamera();
                  onScan(val.trim());
                  return;
                }
              } catch {
                // Fall back to jsQR below
              }
            }

            canvas.width = vid.videoWidth;
            canvas.height = vid.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (code?.data && !doneRef.current) {
                doneRef.current = true;
                stopCamera();
                onScan(code.data.trim());
                return;
              }
            }
          }

          if (active && !doneRef.current) {
            rafRef.current = requestAnimationFrame(scanFrame);
          }
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch {
        if (active) {
          setCameraError(
            'Não foi possível acessar a câmera. Verifique a permissão ou carregue uma imagem com o QR Code.'
          );
          setStarting(false);
        }
      }
    };

    void start();

    return () => {
      active = false;
      stopCamera();
    };
  }, [onScan]);

  const handleImageUpload = async (file: File) => {
    setCameraError('');
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponível.');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imgData.data, imgData.width, imgData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (!code?.data) {
        setCameraError('Nenhum QR Code válido encontrado nesta imagem.');
        return;
      }
      doneRef.current = true;
      stopCamera();
      onScan(code.data.trim());
    } catch {
      setCameraError('Falha ao ler o QR Code desta imagem.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Fechar leitor"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative aspect-square w-full max-h-[320px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraError ? 'hidden' : 'block'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {!cameraError && (
            <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-teal-400/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
          )}

          {starting && !cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-sm">
              <Camera className="w-6 h-6 text-teal-400" />
              <span>Abrindo câmera...</span>
            </div>
          )}

          {cameraError && (
            <div className="p-5 text-center space-y-2 text-sm text-slate-200">
              <Camera className="w-7 h-7 text-slate-400 mx-auto" />
              <p>{cameraError}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Ler QR de Imagem</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancelar
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImageUpload(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>
    </div>
  );
};
