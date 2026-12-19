import React, { useState } from 'react';
import { DispatchOrder } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import { formatCurrency, numberToWordsPersian } from '../../utils/dateUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { Printer, X, FileText, Building2 } from 'lucide-react';

interface BijakPrintModalProps {
  dispatchOrder: DispatchOrder;
  onClose: () => void;
  /** Default print mode; locked to 'blind' when hidePrices is true */
  initialMode?: 'blind' | 'priced';
  /** When true (warehouse view), prices are strictly hidden and cannot be toggled on */
  hidePrices?: boolean;
}

/**
 * Dual-Mode Printable Sales Dispatch / Blind Warehouse Bijak:
 * - 'blind': بیجک انبار (بدون فی و مبلغ ریالی) — ویژه انبار و باربری
 * - 'priced': حواله فروش رسمی (با فی، تخفیف، مالیات و مبلغ نهایی) — ویژه مدیریت و مشتری
 */
export const BijakPrintModal: React.FC<BijakPrintModalProps> = ({
  dispatchOrder,
  onClose,
  initialMode = 'blind',
  hidePrices = false,
}) => {
  const { settings, contacts } = useAccounting();
  const [printMode, setPrintMode] = useState<'blind' | 'priced'>(
    hidePrices ? 'blind' : initialMode
  );
  const showPrices = !hidePrices && printMode === 'priced';

  const contact = contacts.find((c) => c.id === dispatchOrder.contactId);

  const pkgLabel = (t: string) =>
    t === 'roll' ? 'طاقه' : t === 'compact' ? 'کامپکت' : 'طاقه / کامپکت';

  const totalRequested = dispatchOrder.lines.reduce(
    (s, l) => s + (Number(l.requestedCount) || 0),
    0
  );
  const totalScanned = dispatchOrder.scannedRolls.length;
  const totalWeight = dispatchOrder.scannedRolls.reduce(
    (s, r) => s + (Number(r.weightKg) || 0),
    0
  );

  // Compute exact line totals when showing priced sales dispatch
  const pricedRows = dispatchOrder.lines.map((ln) => {
    const qtyBasis = ln.actualWeightKg > 0 ? Number(ln.actualWeightKg) : 0;
    const unitPrice = Number(ln.unitPrice) || 0;
    const gross = Math.round(qtyBasis * unitPrice);
    const discountPct = Number(ln.discountPercent) || 0;
    const discountAmt = Math.round((gross * discountPct) / 100);
    const afterDiscount = Math.max(0, gross - discountAmt);
    const taxPct = Number(ln.taxPercent) || 0;
    const taxAmt = Math.round((afterDiscount * taxPct) / 100);
    const lineTotal = afterDiscount + taxAmt;
    return {
      ...ln,
      qtyBasis,
      unitPrice,
      gross,
      discountAmt,
      taxAmt,
      lineTotal,
    };
  });

  const subTotal = pricedRows.reduce((s, r) => s + r.gross, 0);
  const totalDiscount = pricedRows.reduce((s, r) => s + r.discountAmt, 0);
  const totalTax = pricedRows.reduce((s, r) => s + r.taxAmt, 0);
  const grandTotal = pricedRows.reduce((s, r) => s + r.lineTotal, 0);

  const statusText =
    dispatchOrder.status === 'invoiced'
      ? `فاکتور شده${dispatchOrder.finalInvoiceNumber ? ` (#${dispatchOrder.finalInvoiceNumber})` : ''}`
      : dispatchOrder.status === 'warehouse_finalized'
      ? 'خروج نهایی انبار (آماده فاکتور)'
      : dispatchOrder.status === 'scanning'
      ? 'در حال الصاق و اسکن بارکد'
      : 'در انتظار خروج از انبار';

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden print:p-0 print:bg-white print:static print:inset-auto">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-4xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col border border-[#E5E5DF] overflow-hidden print:shadow-none print:border-none print:max-h-none print:rounded-none">
        {/* Control Bar (Hidden on Print) */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 bg-[#FBFBF9] text-[#171717] rounded-t-2xl no-print shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-xs sm:text-sm truncate">
                {showPrices
                  ? `چاپ حواله فروش رسمی (با فی) — #${dispatchOrder.dispatchNumber}`
                  : `چاپ بیجک انبار (بدون فی) — #${dispatchOrder.dispatchNumber}`}
              </div>
              <div className="text-[10px] text-[#5C5C57] truncate">
                {dispatchOrder.contactName} • {totalScanned} بارکد • {totalWeight.toFixed(2)} کیلوگرم
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!hidePrices && (
              <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg border border-[#E5E5DF]">
                <button
                  type="button"
                  onClick={() => setPrintMode('priced')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                    printMode === 'priced'
                      ? 'bg-white text-[#0F5C52] shadow-xs'
                      : 'text-[#5C5C57] hover:text-[#171717]'
                  }`}
                >
                  حواله فروش (با فی)
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode('blind')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                    printMode === 'blind'
                      ? 'bg-white text-[#171717] shadow-xs'
                      : 'text-[#5C5C57] hover:text-[#171717]'
                  }`}
                >
                  بیجک انبار (بدون فی)
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Printer className="w-4 h-4" />
              <span>{showPrices ? 'چاپ حواله فروش' : 'چاپ بیجک انبار'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#5C5C57] hover:text-[#171717] hover:bg-[#EFEFEA] rounded-lg transition"
              title="بستن"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body — Fit-to-Screen + 2-Finger Pinch Zoom on Mobile */}
        <div className="p-2.5 sm:p-5 overflow-y-auto overflow-x-hidden flex-1 text-xs print:p-0 print:overflow-visible">
          <PinchZoomReportWrapper
            contentMinWidth={showPrices ? 820 : 720}
            className="rounded-xl border border-[#E5E5DF] bg-white print:border-none"
          >
            <div className="border-2 border-slate-900 rounded-lg p-4 sm:p-5 space-y-4 bg-white print:rounded-none">
              {/* Document Header */}
              <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3 gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 bg-[#0F5C52] text-white rounded-lg flex items-center justify-center shrink-0">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      {settings.companyName || 'حسابداری مِه'}
                    </h2>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {settings.tagline || 'سامانه جامع حسابداری و انبارداری'}
                    </p>
                  </div>
                </div>

                <div className="text-center">
                  <h1 className="text-lg font-black text-slate-900 border-b border-slate-400 pb-1">
                    {showPrices ? 'حواله فروش کالا و خروج از انبار' : 'بیجک خروج انبار (بدون فی)'}
                  </h1>
                  <div className="text-[10px] font-semibold mt-1 text-slate-600">
                    {showPrices ? 'نسخه فروش و مالی (همراه با قیمت)' : 'رسید فیزیکی ویژه انبار و باربری'}
                  </div>
                </div>

                <div className="text-left text-[11px] space-y-1 font-mono tabular-nums">
                  <div>
                    <span className="font-sans text-slate-500">شماره حواله: </span>
                    <strong className="text-slate-900">#{dispatchOrder.dispatchNumber}</strong>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">تاریخ صدور: </span>
                    <strong className="text-slate-900">{dispatchOrder.date}</strong>
                  </div>
                  {dispatchOrder.finalInvoiceNumber && (
                    <div>
                      <span className="font-sans text-slate-500">شماره فاکتور: </span>
                      <strong className="text-[#0F5C52]">#{dispatchOrder.finalInvoiceNumber}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* Meta Box */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 p-3 rounded-lg border border-slate-300 text-[11px]">
                <div>
                  <span className="text-slate-500 block text-[10px]">مشتری / خریدار:</span>
                  <strong className="text-slate-900">{dispatchOrder.contactName}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">تلفن تماس:</span>
                  <strong className="text-slate-900 font-mono">
                    {contact?.phone || contact?.mobile || '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">انباردار / متصدی خروج:</span>
                  <strong className="text-slate-900">
                    {dispatchOrder.warehouseClerkName || 'در انتظار تحویل'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">وضعیت حواله:</span>
                  <strong className="text-[#0F5C52]">{statusText}</strong>
                </div>
                {contact?.address && (
                  <div className="col-span-2 sm:col-span-4 border-t border-slate-200 pt-1.5 text-slate-700">
                    <span className="text-slate-500">نشانی تحویل: </span>
                    {contact.address}
                  </div>
                )}
              </div>

              {/* Requested Lines Table */}
              <div>
                <h4 className="font-bold text-slate-800 mb-2">اقلام حواله فروش و وضعیت تحویل</h4>
                <table className="w-full border-collapse border border-slate-300 text-center text-[11px]">
                  <thead className="bg-slate-100 text-slate-800 font-bold">
                    <tr>
                      <th className="border border-slate-300 p-2 w-8">#</th>
                      <th className="border border-slate-300 p-2 text-right">شرح پارچه / کالا</th>
                      <th className="border border-slate-300 p-2">رنگ</th>
                      <th className="border border-slate-300 p-2">بسته‌بندی</th>
                      <th className="border border-slate-300 p-2">درخواستی</th>
                      <th className="border border-slate-300 p-2">الصاق‌شده</th>
                      <th className="border border-slate-300 p-2">وزن نهایی (kg)</th>
                      {showPrices && (
                        <>
                          <th className="border border-slate-300 p-2 text-left">
                            فی ({settings.currency})
                          </th>
                          <th className="border border-slate-300 p-2 text-left">تخفیف</th>
                          <th className="border border-slate-300 p-2 text-left">مالیات</th>
                          <th className="border border-slate-300 p-2 text-left">
                            مبلغ کل ({settings.currency})
                          </th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {pricedRows.map((ln, idx) => (
                      <tr key={ln.id} className={idx % 2 === 1 ? 'bg-slate-50/60' : ''}>
                        <td className="border border-slate-300 p-2 font-mono">{idx + 1}</td>
                        <td className="border border-slate-300 p-2 font-bold text-right text-slate-900">
                          {ln.productTitle}
                        </td>
                        <td className="border border-slate-300 p-2">{ln.colorName || 'بدون قید'}</td>
                        <td className="border border-slate-300 p-2">{pkgLabel(ln.packageType)}</td>
                        <td className="border border-slate-300 p-2 font-mono font-bold tabular-nums">
                          {ln.requestedCount}
                        </td>
                        <td className="border border-slate-300 p-2 font-mono tabular-nums">
                          {ln.actualCount}
                        </td>
                        <td className="border border-slate-300 p-2 font-mono font-bold tabular-nums">
                          {ln.actualWeightKg > 0 ? Number(ln.actualWeightKg).toFixed(2) : '—'}
                        </td>
                        {showPrices && (
                          <>
                            <td className="border border-slate-300 p-2 text-left font-mono tabular-nums">
                              {ln.unitPrice.toLocaleString()}
                            </td>
                            <td className="border border-slate-300 p-2 text-left font-mono tabular-nums text-slate-600">
                              {ln.discountAmt > 0 ? ln.discountAmt.toLocaleString() : '۰'}
                            </td>
                            <td className="border border-slate-300 p-2 text-left font-mono tabular-nums text-slate-600">
                              {ln.taxAmt > 0 ? ln.taxAmt.toLocaleString() : '۰'}
                            </td>
                            <td className="border border-slate-300 p-2 text-left font-mono font-bold tabular-nums text-slate-900">
                              {ln.qtyBasis > 0 ? ln.lineTotal.toLocaleString() : 'در انتظار وزن'}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-[#ECF5F3] font-bold text-slate-900">
                    <tr>
                      <td colSpan={4} className="border border-slate-300 p-2 text-right">
                        جمع کل حواله
                      </td>
                      <td className="border border-slate-300 p-2 font-mono tabular-nums">
                        {totalRequested}
                      </td>
                      <td className="border border-slate-300 p-2 font-mono tabular-nums">
                        {totalScanned}
                      </td>
                      <td className="border border-slate-300 p-2 font-mono tabular-nums">
                        {totalWeight.toFixed(2)} kg
                      </td>
                      {showPrices && (
                        <>
                          <td className="border border-slate-300 p-2" />
                          <td className="border border-slate-300 p-2 text-left font-mono tabular-nums">
                            {totalDiscount > 0 ? totalDiscount.toLocaleString() : '۰'}
                          </td>
                          <td className="border border-slate-300 p-2 text-left font-mono tabular-nums">
                            {totalTax > 0 ? totalTax.toLocaleString() : '۰'}
                          </td>
                          <td className="border border-slate-300 p-2 text-left font-mono text-[#0F5C52] tabular-nums">
                            {grandTotal.toLocaleString()}
                          </td>
                        </>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Priced Totals Summary */}
              {showPrices && totalWeight > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch text-[11px]">
                  <div className="p-3 bg-slate-50 border border-slate-300 rounded-lg flex flex-col justify-center">
                    <span className="text-slate-500 font-semibold">مبلغ کل حواله به حروف:</span>
                    <span className="font-bold text-slate-900 mt-1">
                      {numberToWordsPersian(grandTotal)} {settings.currency} تمام
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-300 rounded-lg space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-600">جمع ناخالص (بر مبنای وزن الصاق‌شده):</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(subTotal, settings.currency)}
                      </span>
                    </div>
                    {totalDiscount > 0 && (
                      <div className="flex justify-between text-rose-700">
                        <span>جمع تخفیفات:</span>
                        <span className="font-mono font-semibold tabular-nums">
                          -{formatCurrency(totalDiscount, settings.currency)}
                        </span>
                      </div>
                    )}
                    {totalTax > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>مالیات و عوارض ارزش افزوده:</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCurrency(totalTax, settings.currency)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-1 text-xs font-black text-[#0F5C52]">
                      <span>مبلغ قابل پرداخت:</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(grandTotal, settings.currency)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Attached Barcodes / Scanned Rolls Table */}
              {dispatchOrder.scannedRolls.length > 0 && (
                <div>
                  <h4 className="font-bold text-slate-800 mb-2">
                    ریز طاقه‌ها / کامپکت‌های الصاق‌شده ({totalScanned} بارکد — مجموع وزن:{' '}
                    {totalWeight.toFixed(2)} کیلوگرم)
                  </h4>
                  <table className="w-full border-collapse border border-slate-300 text-center text-[10.5px]">
                    <thead className="bg-slate-100 text-slate-800">
                      <tr>
                        <th className="border border-slate-300 p-1.5 w-8">#</th>
                        <th className="border border-slate-300 p-1.5">کد QR / بارکد</th>
                        <th className="border border-slate-300 p-1.5 text-right">پارچه</th>
                        <th className="border border-slate-300 p-1.5">بسته‌بندی</th>
                        <th className="border border-slate-300 p-1.5">رنگ</th>
                        <th className="border border-slate-300 p-1.5">وزن (kg)</th>
                        <th className="border border-slate-300 p-1.5 text-right">موقعیت انبار</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dispatchOrder.scannedRolls.map((r, i) => (
                        <tr key={r.labelId || `${r.qrCode}-${i}`}>
                          <td className="border border-slate-300 p-1.5 font-mono">{i + 1}</td>
                          <td className="border border-slate-300 p-1.5 font-mono" dir="ltr">
                            {r.qrCode}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right font-medium">
                            {r.productTitle}
                          </td>
                          <td className="border border-slate-300 p-1.5">{pkgLabel(r.packageType)}</td>
                          <td className="border border-slate-300 p-1.5">{r.colorName}</td>
                          <td className="border border-slate-300 p-1.5 font-mono font-bold tabular-nums">
                            {Number(r.weightKg).toFixed(2)}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-right text-slate-600">
                            {r.warehousePath || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Notes */}
              {(dispatchOrder.notes || dispatchOrder.warehouseNotes) && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-700 space-y-1">
                  {dispatchOrder.notes && (
                    <div>
                      <strong>توضیحات حواله فروش:</strong> {dispatchOrder.notes}
                    </div>
                  )}
                  {dispatchOrder.warehouseNotes && (
                    <div>
                      <strong>توضیحات انبار / باربری:</strong> {dispatchOrder.warehouseNotes}
                    </div>
                  )}
                </div>
              )}

              {!showPrices && (
                <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-[11px] text-amber-900 font-medium">
                  این سند صرفاً جهت کنترل خروج فیزیکی طاقه‌ها در انبار و باربری است و فاقد هرگونه فی و مبلغ ریالی می‌باشد.
                </div>
              )}

              {/* Signature Footer */}
              <div className="grid grid-cols-4 gap-4 pt-5 text-center text-[11px] font-semibold text-slate-700 border-t border-slate-200">
                <div className="space-y-9">
                  <div>مدیریت فروش</div>
                  <div className="text-[9.5px] text-slate-400">مهر و امضا</div>
                </div>
                <div className="space-y-9">
                  <div>انباردار / تحویل‌دهنده</div>
                  <div className="text-[9.5px] text-slate-400">امضا و ساعت خروج</div>
                </div>
                <div className="space-y-9">
                  <div>راننده / باربری</div>
                  <div className="text-[9.5px] text-slate-400">نام و امضا</div>
                </div>
                <div className="space-y-9">
                  <div>تحویل‌گیرنده / خریدار</div>
                  <div className="text-[9.5px] text-slate-400">امضا و تاریخ تحویل</div>
                </div>
              </div>
            </div>
          </PinchZoomReportWrapper>
        </div>
      </div>
    </div>
  );
};
