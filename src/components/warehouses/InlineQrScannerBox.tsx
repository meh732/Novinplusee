import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  QrCode,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';

const toEnglishDigits = (str: string): string =>
  (str || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));

export interface QrScanFeedback {
  type: 'success' | 'warning' | 'error';
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface InlineQrScannerBoxProps {
  title?: string;
  subtitle?: string;
  placeholder?: string;
  onScanCode: (code: string) => QrScanFeedback;
  autoFocusInput?: boolean;
  disabled?: boolean;
  accent?: 'emerald' | 'blue' | 'amber' | 'violet';
  extraRight?: React.ReactNode;
}

const playBeep = (type: 'success' | 'warning' | 'error') => {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type === 'error' ? 'sawtooth' : 'sine';
    osc.frequency.value = type === 'success' ? 1046 : type === 'warning' ? 660 : 280;
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (type === 'error' ? 0.24 : 0.13));
    osc.start();
    osc.stop(ctx.currentTime + (type === 'error' ? 0.25 : 0.14));
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // AudioContext blocked or unsupported; ignore safely
  }
};

export const InlineQrScannerBox: React.FC<InlineQrScannerBoxProps> = ({
  title = 'اسکن لیبل QR با دوربین یا بارکدخوان',
  subtitle = 'لیبل طاقه یا کامپکت را با بارکدخوان لیزری بزنید (Enter خودکار) یا دوربین گوشی را روشن کنید.',
  placeholder = 'کد QR لیبل را اسکن یا تایپ کنید و Enter بزنید (مثلاً FAB-1404-...)',
  onScanCode,
  autoFocusInput = false,
  disabled = false,
  accent = 'blue',
  extraRight,
}) => {
  const [manualCode, setManualCode] = useState('');
  const [feedback, setFeedback] = useState<QrScanFeedback | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onScanRef = useRef(onScanCode);
  const soundRef = useRef(soundEnabled);

  useEffect(() => {
    onScanRef.current = onScanCode;
  }, [onScanCode]);

  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    if (autoFocusInput && !disabled) {
      inputRef.current?.focus();
    }
  }, [autoFocusInput, disabled]);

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

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleDetectedCode = useCallback((rawCode: string, fromCamera: boolean) => {
    const cleaned = toEnglishDigits(rawCode || '').trim();
    if (!cleaned) return;

    const now = Date.now();
    if (
      fromCamera &&
      lastScanRef.current.code.toLowerCase() === cleaned.toLowerCase() &&
      now - lastScanRef.current.at < 1600
    ) {
      return;
    }
    lastScanRef.current = { code: cleaned, at: now };

    const result = onScanRef.current(cleaned);
    setFeedback(result);
    if (soundRef.current) {
      playBeep(result.type);
    }
  }, []);

  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'دوربین در این مرورگر یا بدون HTTPS در دسترس نیست. می‌توانید کد QR را با بارکدخوان یا به‌صورت دستی وارد کنید.'
      );
      return;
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
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute('playsinline', 'true');
        void videoRef.current.play().catch(() => {});

        const tick = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || !streamRef.current) return;

          if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const qr = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (qr?.data) {
                handleDetectedCode(qr.data, true);
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      });
    } catch (err) {
      stopCamera();
      setCameraError(
        `امکان دسترسی به دوربین وجود ندارد (${err instanceof Error ? err.message : 'دسترسی رد شد'}).`
      );
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    const cleaned = toEnglishDigits(manualCode).trim();
    if (!cleaned) return;
    handleDetectedCode(cleaned, false);
    setManualCode('');
    inputRef.current?.focus();
  };

  const accentStyles = {
    blue: {
      wrapper: 'bg-blue-50/60 border-blue-200',
      iconBg: 'bg-blue-600 text-white',
      btn: 'bg-blue-600 hover:bg-blue-700 text-white',
      ring: 'focus:ring-blue-500/20 focus:border-blue-500',
    },
    emerald: {
      wrapper: 'bg-emerald-50/60 border-emerald-200',
      iconBg: 'bg-emerald-600 text-white',
      btn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      ring: 'focus:ring-emerald-500/20 focus:border-emerald-500',
    },
    amber: {
      wrapper: 'bg-amber-50/60 border-amber-200',
      iconBg: 'bg-amber-600 text-white',
      btn: 'bg-amber-600 hover:bg-amber-700 text-white',
      ring: 'focus:ring-amber-500/20 focus:border-amber-500',
    },
    violet: {
      wrapper: 'bg-violet-50/60 border-violet-200',
      iconBg: 'bg-violet-600 text-white',
      btn: 'bg-violet-600 hover:bg-violet-700 text-white',
      ring: 'focus:ring-violet-500/20 focus:border-violet-500',
    },
  }[accent];

  return (
    <div className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 ${accentStyles.wrapper}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm ${accentStyles.iconBg}`}>
            <QrCode className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-black text-slate-800 truncate">{title}</h4>
            <p className="text-[11px] text-slate-600 leading-relaxed">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {extraRight}
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            title={soundEnabled ? 'قطع صدای بوق اسکن' : 'فعال‌سازی صدای بوق اسکن'}
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-600" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (cameraActive) {
                stopCamera();
              } else {
                void startCamera();
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors shadow-sm disabled:opacity-50 ${
              cameraActive
                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            <span>{cameraActive ? 'خاموش کردن دوربین' : 'اسکن با دوربین'}</span>
          </button>
        </div>
      </div>

      {/* Hardware Barcode Scanner / Manual Entry Input */}
      <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <QrCode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            dir="ltr"
            disabled={disabled}
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder={placeholder}
            className={`w-full pr-9 pl-3 py-2.5 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-left focus:outline-none focus:ring-2 disabled:opacity-50 ${accentStyles.ring}`}
          />
        </div>
        <button
          type="submit"
          disabled={disabled || !manualCode.trim()}
          className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors shadow-sm disabled:opacity-50 shrink-0 ${accentStyles.btn}`}
        >
          ثبت کد QR
        </button>
      </form>

      {/* Live Camera Preview */}
      {cameraActive && (
        <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 max-w-md mx-auto">
          <video ref={videoRef} className="w-full h-56 sm:h-64 object-cover" muted playsInline />
          <canvas ref={canvasRef} className="hidden" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
          </div>
          <div className="absolute bottom-2 inset-x-2 flex items-center justify-between bg-slate-900/80 backdrop-blur-sm text-white text-[11px] px-3 py-1.5 rounded-xl">
            <span className="font-bold">کادر را روی برچسب QR طاقه/کامپکت نگه دارید</span>
            <button
              type="button"
              onClick={stopCamera}
              className="text-rose-300 hover:text-rose-200 font-bold"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      {cameraError && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{cameraError}</span>
        </div>
      )}

      {/* Instant Scan Feedback */}
      {feedback && (
        <div
          className={`p-2.5 sm:p-3 rounded-xl border text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : feedback.type === 'warning' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
          {feedback.actionLabel && feedback.onAction && (
            <button
              type="button"
              onClick={() => {
                feedback.onAction?.();
                setFeedback(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-white border border-current text-[11px] font-black hover:opacity-80 transition-opacity shrink-0"
            >
              {feedback.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
