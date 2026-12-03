import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';

export default function BarcodeCameraModal({ isOpen, onClose, onDetected }) {
  const [error, setError] = useState(null);
  const scannerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    let cancelled = false;
    setError(null);

    // En conexiones Wi-Fi locales sin HTTPS (http://192.168...), los celulares bloquean el video en vivo
    // por seguridad, pero SÍ permiten abrir la cámara nativa por foto (botón de abajo).
    if (!window.isSecureContext) {
      setError(
        'Por estar en red Wi-Fi local (sin HTTPS), el navegador del celu pide sacar foto al código con el botón verde de abajo.'
      );
      return undefined;
    }

    import('html5-qrcode')
      .then(async ({ Html5Qrcode }) => {
        if (cancelled) return;
        const html5QrCode = new Html5Qrcode('barcode-reader-region');
        scannerRef.current = html5QrCode;

        try {
          await html5QrCode.start(
            { facingMode: 'environment' },
            { fps: 12, qrbox: { width: 260, height: 140 } },
            (decodedText) => {
              const cleanCode = decodedText.trim();
              if (/^\d{8,14}$/.test(cleanCode)) {
                html5QrCode
                  .stop()
                  .catch(() => {})
                  .finally(() => {
                    scannerRef.current = null;
                    onDetected(cleanCode);
                  });
              }
            },
            () => {}
          );
        } catch {
          if (!cancelled) {
            setError('Usá el botón de abajo para leer el código con la cámara de tu celular.');
          }
        }
      })
      .catch(() => {
        if (!cancelled) setError('Error al cargar el lector.');
      });

    return () => {
      cancelled = true;
      if (scannerRef.current) {
        scannerRef.current
          .stop()
          .catch(() => {})
          .finally(() => {
            scannerRef.current = null;
          });
      }
    };
  }, [isOpen, onDetected]);

  // Lector directo desde foto nativa del celular (funciona incluso en http://192.168.x.x sin HTTPS!)
  const handleNativePhotoCapture = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      const tempScanner = new Html5Qrcode('barcode-file-fallback');
      const decoded = await tempScanner.scanFile(file, false);
      const clean = decoded.trim();
      tempScanner.clear();
      if (/^\d{8,14}$/.test(clean)) {
        onDetected(clean);
      } else {
        setError(`Código leído (${clean}), pero no parece un código de supermercado.`);
      }
    } catch {
      setError('No se distinguió el código en la foto. Intentá acercarte un poco más con buena luz.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <span className="flex items-center gap-2 text-sm font-bold text-white">
            <Camera className="h-4 w-4 text-emerald-400" /> Escanear producto
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4">
          {window.isSecureContext ? (
            <div
              id="barcode-reader-region"
              className="min-h-[220px] overflow-hidden rounded-2xl bg-slate-950"
            />
          ) : null}
          <div id="barcode-file-fallback" className="hidden" />

          {error ? (
            <p className="mb-3 mt-2 rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs leading-relaxed text-slate-300">
              {error}
            </p>
          ) : null}

          {/* Botón universal que abre la cámara nativa del celular aun en Wi-Fi local sin HTTPS */}
          <label className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3 text-xs font-bold text-slate-950 transition hover:bg-emerald-400">
            <ImagePlus className="h-4 w-4" />
            Sacar foto al código con la cámara
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleNativePhotoCapture}
              className="hidden"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
