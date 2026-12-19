import React, { useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { DispatchOrder, FabricLabel } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import { getWarehouseFullPath } from '../../utils/warehouseUtils';
import {
  Camera,
  QrCode,
  X,
  CheckCircle2,
  AlertCircle,
  ScanLine,
  PackageCheck,
  Trash2,
} from 'lucide-react';

interface QrScannerModalProps {
  dispatchOrder: DispatchOrder;
  onClose: () => void;
  onFinalized?: () => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  dispatchOrder,
  onClose,
  onFinalized,
}) => {
  const {
    dispatchOrders,
    fabricLabels,
    warehouses,
    scanLabelForDispatch,
    unscanLabelFromDispatch,
    finalizeWarehouseDispatch,
  } = useAccounting();

  const liveOrder = useMemo(
    () => dispatchOrders.find((d) => d.id === dispatchOrder.id) || dispatchOrder,
    [dispatchOrders, dispatchOrder]
  );

  const [manualCode, setManualCode] = useState('');
  const [clerkName, setClerkName] = useState('انباردار شیفت');
  const [warehouseNotes, setWarehouseNotes] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanFeedback, setScanFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [finalizing, setFinalizing] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const handleCodeDetected = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const now = Date.now();
    if (
      lastScannedRef.current.code.toLowerCase() === clean.toLowerCase() &&
      now - lastScannedRef.current.at < 1800
    ) {
      return;
    }
    lastScannedRef.current = { code: clean, at: now };

    const res = scanLabelForDispatch(liveOrder.id, clean);
    setScanFeedback({
      type: res.success ? 'success' : 'error',
      text: res.message,
    });
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'دسترسی دوربین در این مرورگر در دسترس نیست. از بارکدخوان لیزری یا انتخاب دستی استفاده کنید.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();

          const scanFrame = () => {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (!video || !canvas || !streamRef.current) return;

            if (video.readyState === video.HAVE_ENOUGH_DATA) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                  inversionAttempts: 'dontInvert',
                });
                if (decoded && decoded.data) {
                  handleCodeDetected(decoded.data);
                }
              }
            }
            rafRef.current = requestAnimationFrame(scanFrame);
          };

          rafRef.current = requestAnimationFrame(scanFrame);
        }
      }, 100);
    } catch {
      setCameraError(
        'امکان باز کردن دوربین وجود ندارد (مجوز دوربین یا HTTPS بررسی شود). می‌توانید از کادر اسکن بارکدخوان یا لیست طاقه‌های موجود استفاده کنید.'
      );
      stopCamera();
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    const res = scanLabelForDispatch(liveOrder.id, manualCode.trim());
    setScanFeedback({
      type: res.success ? 'success' : 'error',
      text: res.message,
    });
    if (res.success) setManualCode('');
    manualInputRef.current?.focus();
  };

  // Matching in-stock labels for quick tap selection
  const matchingAvailableLabels = useMemo(() => {
    const requestedProductIds = new Set(liveOrder.lines.map((l) => l.productId));
    return fabricLabels.filter(
      (l) => l.status === 'in_stock' && requestedProductIds.has(l.productId)
    );
  }, [fabricLabels, liveOrder.lines]);

  const totalRequestedCount = liveOrder.lines.reduce((s, l) => s + l.requestedCount, 0);
  const totalScannedCount = liveOrder.scannedRolls.length;
  const totalScannedWeight = liveOrder.scannedRolls.reduce(
    (s, r) => s + (Number(r.weightKg) || 0),
    0
  );

  const handleFinalizeExit = async () => {
    if (liveOrder.scannedRolls.length === 0) {
      setScanFeedback({
        type: 'error',
        text: 'حداقل یک طاقه یا کامپکت باید اسکن شده باشد.',
      });
      return;
    }
    setFinalizing(true);
    try {
      stopCamera();
      const res = await finalizeWarehouseDispatch(
        liveOrder.id,
        clerkName.trim() || 'انباردار',
        warehouseNotes.trim() || undefined
      );
      setScanFeedback({
        type: res.success ? 'success' : 'error',
        text: res.message,
      });
      if (res.success && onFinalized) {
        setTimeout(() => {
          onFinalized();
        }, 900);
      }
    } finally {
      setFinalizing(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-4xl max-h-[94dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Header — STRICTLY NO PRICES (بیجک بدون فی) */}
        <div className="px-5 py-4 border-b border-[#EFEFEA] bg-[#FBFBF9] flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F5C52] flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-[#171717] flex items-center gap-2 flex-wrap">
                <span>اسکن بارکدهای بیجک #{liveOrder.dispatchNumber}</span>
                <span className="text-[10px] px-2 py-0.5 bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] rounded-md font-semibold">
                  بدون فی
                </span>
              </h3>
              <p className="text-[11px] text-[#5C5C57] mt-0.5 tabular-nums">
                مشتری: {liveOrder.contactName} · تاریخ: {liveOrder.date}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 text-[#8A8A82] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Progress Overview */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {liveOrder.lines.map((ln) => (
              <div
                key={ln.id}
                className={`p-3 rounded-xl border ${
                  ln.actualCount >= ln.requestedCount
                    ? 'bg-[#ECF5F3] border-[#C6E2DC]'
                    : 'bg-[#FBFBF9] border-[#EFEFEA]'
                }`}
              >
                <div className="font-bold text-[#171717] truncate">{ln.productTitle}</div>
                <div className="text-[11px] text-[#5C5C57] mt-0.5 flex items-center justify-between">
                  <span>
                    رنگ: <strong>{ln.colorName || 'آزاد'}</strong> |{' '}
                    {ln.packageType === 'roll'
                      ? 'طاقه'
                      : ln.packageType === 'compact'
                      ? 'کامپکت'
                      : 'هر دو'}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between font-mono font-bold tabular-nums">
                  <span className="text-[#171717]">
                    اسکن: {ln.actualCount} / {ln.requestedCount} عدد
                  </span>
                  <span className="text-[#0F5C52]">
                    {Number(ln.actualWeightKg).toFixed(2)} kg
                  </span>
                </div>
              </div>
            ))}
          </div>

          {scanFeedback && (
            <div
              className={`p-3 rounded-xl border font-semibold flex items-center gap-2 ${
                scanFeedback.type === 'success'
                  ? 'bg-[#ECF5F3] border-[#C6E2DC] text-[#0F5C52]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              {scanFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{scanFeedback.text}</span>
            </div>
          )}

          {/* Camera + Barcode Gun Input */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 bg-[#FBFBF9] border border-[#E5E5DF] rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#171717] flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-[#0F5C52]" />
                  <span>اسکن با دوربین یا بارکدخوان</span>
                </span>
                {cameraActive ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3 py-1 bg-[#B91C1C] text-white rounded-lg font-semibold text-[11px]"
                  >
                    توقف دوربین
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-lg font-semibold text-[11px] flex items-center gap-1 transition"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>روشن کردن دوربین QR</span>
                  </button>
                )}
              </div>

              {cameraError && (
                <div className="p-2.5 bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] rounded-xl text-[11px]">
                  {cameraError}
                </div>
              )}

              {cameraActive && (
                <div className="relative rounded-xl overflow-hidden bg-[#171717] border border-[#2C2C2A] aspect-video flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <canvas ref={canvasRef} className="hidden" />
                  <div className="absolute inset-0 border-2 border-[#0F5C52] m-6 rounded-xl pointer-events-none" />
                </div>
              )}

              <form onSubmit={handleManualSubmit} className="flex gap-2">
                <div className="relative flex-1">
                  <ScanLine className="w-4 h-4 text-[#8A8A82] absolute right-3 top-2.5" />
                  <input
                    ref={manualInputRef}
                    type="text"
                    autoFocus
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="کد QR طاقه را اسکن یا تایپ و Enter بزنید..."
                    dir="ltr"
                    className="ledger-input pr-9 pl-3 py-2 font-mono text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#171717] hover:bg-[#2C2C2A] text-white rounded-xl font-semibold shrink-0 transition"
                >
                  ثبت اسکن
                </button>
              </form>

              {/* Quick Tap Available Matching Rolls */}
              <div className="space-y-1.5">
                <div className="font-semibold text-[#5C5C57] text-[11px]">
                  طاقه‌ها / کامپکت‌های موجود متناسب با اقلام این بیجک ({matchingAvailableLabels.length}):
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                  {matchingAvailableLabels.length === 0 ? (
                    <div className="p-3 text-center text-[#8A8A82] bg-white rounded-xl border border-dashed border-[#D4D4CC]">
                      لیبل آزادی برای پارچه‌های این حواله یافت نشد. ابتدا در بخش «لیبل طاقه و کامپکت» ورود بزنید.
                    </div>
                  ) : (
                    matchingAvailableLabels.map((lbl: FabricLabel) => (
                      <button
                        key={lbl.id}
                        type="button"
                        onClick={() => handleCodeDetected(lbl.qrCode)}
                        className="w-full p-2 bg-white hover:bg-[#ECF5F3] border border-[#E5E5DF] hover:border-[#C6E2DC] rounded-xl flex items-center justify-between gap-2 text-right transition"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#171717] truncate">
                            {lbl.productTitle} —{' '}
                            <span className="text-[#0F5C52]">{lbl.colorName}</span>
                          </div>
                          <div className="text-[10px] text-[#8A8A82] flex items-center gap-2">
                            <span className="font-mono" dir="ltr">
                              {lbl.qrCode}
                            </span>
                            <span>•</span>
                            <span>{lbl.packageType === 'roll' ? 'طاقه' : 'کامپکت'}</span>
                            <span>•</span>
                            <span className="truncate">
                              {lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses)}
                            </span>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 bg-[#ECF5F3] text-[#0F5C52] rounded-lg font-mono font-bold shrink-0 tabular-nums">
                          {Number(lbl.weightKg).toFixed(2)} kg
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Scanned Rolls List */}
            <div className="p-4 bg-white border border-[#E5E5DF] rounded-xl flex flex-col justify-between space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#171717]">
                    اقلام اسکن‌شده ({totalScannedCount} از {totalRequestedCount})
                  </span>
                  <span className="px-2.5 py-1 bg-[#ECF5F3] text-[#0F5C52] rounded-lg font-mono font-bold tabular-nums">
                    جمع وزن: {totalScannedWeight.toFixed(2)} kg
                  </span>
                </div>

                <div className="max-h-64 overflow-y-auto space-y-1.5 pr-0.5">
                  {liveOrder.scannedRolls.length === 0 ? (
                    <div className="p-8 text-center text-[#8A8A82] border border-dashed border-[#E5E5DF] rounded-xl">
                      هنوز طاقه‌ای برای این بیجک اسکن نشده است.
                    </div>
                  ) : (
                    liveOrder.scannedRolls.map((r, idx) => (
                      <div
                        key={r.labelId}
                        className="p-2.5 bg-[#FBFBF9] border border-[#EFEFEA] rounded-xl flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#171717] flex items-center gap-1.5">
                            <span className="text-[#8A8A82] font-mono">#{idx + 1}</span>
                            <span className="truncate">{r.productTitle}</span>
                            <span className="text-[10px] px-1.5 py-0.5 bg-white border border-[#E5E5DF] rounded text-[#5C5C57]">
                              {r.colorName}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#8A8A82] font-mono flex items-center gap-2 mt-0.5">
                            <span dir="ltr">{r.qrCode}</span>
                            <span>•</span>
                            <span>{r.packageType === 'roll' ? 'طاقه' : 'کامپکت'}</span>
                            <span>•</span>
                            <span>{r.scannedAt}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-[#0F5C52] tabular-nums">
                            {Number(r.weightKg).toFixed(2)} kg
                          </span>
                          <button
                            type="button"
                            onClick={() => unscanLabelFromDispatch(liveOrder.id, r.labelId)}
                            title="حذف از اسکن"
                            className="p-1 text-[#8A8A82] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Finalize Warehouse Exit Form */}
              <div className="pt-3 border-t border-[#EFEFEA] space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="ledger-label">نام انباردار تحویل‌دهنده</label>
                    <input
                      type="text"
                      value={clerkName}
                      onChange={(e) => setClerkName(e.target.value)}
                      className="ledger-input py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="ledger-label">یادداشت انبار (اختیاری)</label>
                    <input
                      type="text"
                      value={warehouseNotes}
                      onChange={(e) => setWarehouseNotes(e.target.value)}
                      placeholder="شماره باربری، راننده..."
                      className="ledger-input py-1.5 text-xs"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={finalizing || liveOrder.scannedRolls.length === 0}
                  onClick={handleFinalizeExit}
                  className="w-full py-2.5 bg-[#0F5C52] hover:bg-[#0B463E] disabled:opacity-50 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition"
                >
                  <PackageCheck className="w-4 h-4" />
                  <span>
                    {finalizing
                      ? 'در حال ثبت نهایی خروج و انتقال وزن‌ها...'
                      : liveOrder.autoIssueInvoiceOnFinalize
                      ? 'نهایی‌سازی رسید خروج (صدور خودکار فاکتور در صورت تطابق دقیق)'
                      : 'نهایی‌سازی رسید خروج از انبار و ثبت وزن‌های دقیق'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
