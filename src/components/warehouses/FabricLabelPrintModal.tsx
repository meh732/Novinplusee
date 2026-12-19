import React, { useEffect, useState } from 'react';
import { FabricLabel } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import { generateQrDataUrl, getWarehouseFullPath } from '../../utils/warehouseUtils';
import { Printer, X, QrCode, Tag } from 'lucide-react';

interface FabricLabelPrintModalProps {
  labels: FabricLabel[];
  onClose: () => void;
}

export const FabricLabelPrintModal: React.FC<FabricLabelPrintModalProps> = ({
  labels,
  onClose,
}) => {
  const { settings, warehouses } = useAccounting();
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const loadQrs = async () => {
      const entries = await Promise.all(
        labels.map(async (lbl) => [lbl.id, await generateQrDataUrl(lbl.qrCode, 170)] as const)
      );
      if (active) {
        const next: Record<string, string> = {};
        entries.forEach(([id, url]) => {
          next[id] = url;
        });
        setQrMap(next);
      }
    };
    void loadQrs();
    return () => {
      active = false;
    };
  }, [labels]);

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden print:p-0 print:bg-white print:static">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-4xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden print:shadow-none print:border-none print:max-h-none print:w-full">
        {/* Toolbar */}
        <div className="px-5 py-3.5 border-b border-[#E5E5DF] flex items-center justify-between bg-[#FBFBF9] text-[#171717] rounded-t-2xl no-print">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm">پیش‌نمایش و چاپ لیبل اختصاصی طاقه / کامپکت پارچه</h3>
              <p className="text-[11px] text-[#5C5C57]">
                تعداد {labels.length} برچسب QR آماده الصاق روی طاقه یا کامپکت
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ لیبل‌ها</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Sticker Grid */}
        <div className="p-5 overflow-y-auto flex-1 print:overflow-visible print:p-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 print:grid-cols-2 print:gap-3">
            {labels.map((lbl) => {
              const whPath = lbl.warehousePath || getWarehouseFullPath(lbl.warehouseId, warehouses);
              const pkgText = lbl.packageType === 'roll' ? 'طاقه پارچه' : 'کامپکت پارچه';

              return (
                <div
                  key={lbl.id}
                  className="border-2 border-slate-900 rounded-xl p-3.5 bg-white flex items-center justify-between gap-3 break-inside-avoid"
                >
                  <div className="flex-1 min-w-0 space-y-1.5 text-right">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1">
                      <span className="text-[11px] font-bold text-slate-600 truncate">
                        {settings.companyName || 'حسابداری مِه'}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#171717] text-white flex items-center gap-1 shrink-0">
                        <Tag className="w-2.5 h-2.5" />
                        {pkgText}
                      </span>
                    </div>

                    <div className="font-black text-slate-950 text-sm leading-snug truncate">
                      {lbl.productTitle}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                      <div className="bg-slate-100 rounded-lg px-2 py-1 flex items-center gap-1.5">
                        {lbl.colorCode && (
                          <span
                            className="w-3 h-3 rounded-full border border-slate-400 shrink-0"
                            style={{ backgroundColor: lbl.colorCode }}
                          />
                        )}
                        <span className="truncate font-bold text-slate-800">{lbl.colorName}</span>
                      </div>
                      <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1 text-center font-black text-emerald-900 font-mono">
                        {Number(lbl.weightKg).toFixed(2)} kg
                      </div>
                    </div>

                    <div className="text-[10px] text-slate-600 space-y-0.5">
                      <div className="truncate">
                        <strong>انبار:</strong> {whPath || '-'}
                      </div>
                      <div className="flex items-center justify-between">
                        <span>تاریخ ورود: {lbl.entryDate}</span>
                        {lbl.lotNumber && <span className="font-mono">پارت: {lbl.lotNumber}</span>}
                      </div>
                    </div>
                  </div>

                  {/* QR Code */}
                  <div className="shrink-0 flex flex-col items-center justify-center bg-white border border-slate-200 rounded-lg p-1.5">
                    {qrMap[lbl.id] ? (
                      <img
                        src={qrMap[lbl.id]}
                        alt={lbl.qrCode}
                        className="w-24 h-24 object-contain"
                      />
                    ) : (
                      <div className="w-24 h-24 bg-slate-100 animate-pulse rounded" />
                    )}
                    <span className="text-[9px] font-mono font-bold text-slate-800 mt-1" dir="ltr">
                      {lbl.qrCode}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
