import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  QrCode,
  ScanLine,
  Volume2,
  VolumeX,
  X,
  AlertTriangle,
} from 'lucide-react';

interface BarcodeDetectorLike {
  detect: (source: HTMLCanvasElement | HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

const toEnglishDigits = (str: string): string =>
  (str || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));

const playBeep = () => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = 1046;
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.13);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 300);
  } catch {
    // Ignore blocked audio contexts
  }
};

interface BarcodeTraceScannerModalProps {
  onDetected: (code: string) => void;
  onClose: () => void;
}

/**
 * Clean camera scanner modal supporting both QR codes (via jsQR)
 * and 1D barcodes such as Code128 / EAN-13 / Code39 (via native BarcodeDetector when available),
 * plus a manual / laser-gun entry field for typing reference codes (REF-...).
 */
export const BarcodeTraceScannerModal: React.FC<BarcodeTraceScannerModalProps> = ({
  onDetected,
  onClose,
}) => {
  const [manualCode, setManualCode] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [supports1D, setSupports1D] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const busyDetectRef = useRef(false);
  const completedRef = useRef(false);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const soundRef = useRef(soundEnabled);

  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const emitCode = useCallback(
    (raw: string) => {
      if (completedRef.current) return;
      const clean = toEnglishDigits(raw || '').trim();
      if (!clean) return;
      completedRef.current = true;
      if (soundRef.current) playBeep();
      stopCamera();
      onDetected(clean);
    },
    [onDetected, stopCamera]
  );

  const startCamera = useCallback(async () => {
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'دسترسی دوربین در این مرورگر در دسترس نیست (یا صفحه روی HTTPS نیست). کد ارجاع را تایپ کنید یا از بارکدخوان لیزری استفاده کنید.'
      );
      return;
    }

    // Initialize native 1D+QR BarcodeDetector if supported (Chrome/Android/Edge)
    try {
      const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      if (Ctor) {
        detectorRef.current = new Ctor({
          formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'itf', 'upc_a'],
        });
        setSupports1D(true);
      }
    } catch {
      detectorRef.current = null;
      setSupports1D(false);
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      streamRef.current = stream;
      setCameraActive(true);

      requestAnimationFrame(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        void video.play().catch(() => {});

        const tick = () => {
          if (completedRef.current || !streamRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;

          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);

              // 1. Fast QR detection (works in all browsers including Safari/iOS)
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const qr = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (qr?.data) {
                emitCode(qr.data);
                return;
              }

              // 2. Native 1D barcode / QR detection (Code128, EAN, etc.)
              if (detectorRef.current && !busyDetectRef.current) {
                busyDetectRef.current = true;
                detectorRef.current
                  .detect(c)
                  .then((codes) => {
                    if (codes && codes.length > 0 && codes[0].rawValue) {
                      emitCode(codes[0].rawValue);
                    }
                  })
                  .catch(() => {})
                  .finally(() => {
                    busyDetectRef.current = false;
                  });
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      });
    } catch {
      stopCamera();
      setCameraError(
        'امکان باز کردن دوربین وجود ندارد. مجوز دوربین مرورگر را بررسی کنید یا کد ارجاع / بارکد را در کادر پایین وارد نمایید.'
      );
    }
  }, [emitCode, stopCamera]);

  useEffect(() => {
    void startCamera();
    return () => {
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    emitCode(manualCode);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#171717]/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-md border border-[#E5E5DF] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#0F5C52] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <QrCode className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">اسکن بارکد / QR برای رهگیری</h3>
              <p className="text-[11px] text-white/80 truncate">
                {supports1D
                  ? 'پشتیبانی از بارکد خطی (Code128) و کد QR'
                  : 'پشتیبانی از کد QR، بارکدخوان لیزری و ورود دستی'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? 'قطع صدای بوق' : 'روشن کردن صدای بوق'}
              className="p-1.5 rounded-lg hover:bg-white/15 transition"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 opacity-70" />}
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="p-1.5 rounded-lg hover:bg-white/15 transition"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {/* Camera Viewport */}
        <div className="p-4 space-y-3">
          {cameraActive ? (
            <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-[#C6E2DC] aspect-[4/3] flex items-center justify-center">
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-56 h-40 rounded-xl border-2 border-[#34D399] shadow-[0_0_0_9999px_rgba(11,20,18,0.45)] relative overflow-hidden">
                  <div className="w-full h-0.5 bg-[#34D399] shadow-[0_0_8px_#34D399] absolute top-1/2 -translate-y-1/2 animate-pulse" />
                </div>
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-semibold flex items-center gap-1 hover:bg-slate-900 transition"
              >
                <CameraOff className="w-3.5 h-3.5" />
                <span>توقف دوربین</span>
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#D4D4CC] bg-[#FBFBF9] p-5 text-center space-y-2.5">
              {cameraError ? (
                <div className="flex items-start gap-2 text-right text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{cameraError}</span>
                </div>
              ) : (
                <div className="text-xs text-[#5C5C57]">دوربین متوقف است.</div>
              )}
              <button
                type="button"
                onClick={() => void startCamera()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F5C52] hover:bg-[#0B463E] text-white text-xs font-bold transition"
              >
                <Camera className="w-4 h-4" />
                <span>روشن کردن مجدد دوربین</span>
              </button>
            </div>
          )}

          {/* Direct Code / Hardware Scanner Input */}
          <form onSubmit={handleManualSubmit} className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-[#5C5C57]">
              یا کد ارجاع زیر بارکد / شماره QR را تایپ یا با بارکدخوان بزنید:
            </label>
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <ScanLine className="w-4 h-4 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="ltr"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="REF-... یا FAB-..."
                  className="w-full bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg pr-8 pl-2.5 py-2 text-xs font-mono font-bold text-[#171717] outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="px-4 py-2 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 text-white rounded-lg text-xs font-bold shrink-0 transition"
              >
                رهگیری
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
