import React from 'react';
import { Product } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import { calculateProductCardex } from '../../utils/financialCalculations';
import { formatCurrency } from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  type ExportColumn,
} from '../../utils/reportExportUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import { Printer, X, Package, Building2, FileSpreadsheet } from 'lucide-react';

interface ProductCardexModalProps {
  product: Product;
  onClose: () => void;
}

export const ProductCardexModal: React.FC<ProductCardexModalProps> = ({ product: propProduct, onClose }) => {
  const { products, invoices, settings } = useAccounting();
  const product = products.find((p) => p.id === propProduct.id) || propProduct;

  const cardex = calculateProductCardex(product, invoices);
  const effectiveBuyPrice = cardex.effectiveBuyPrice || product.buyPrice || 0;

  const buildExportPayload = () => {
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
      { header: 'شماره مدرک', key: 'documentNumber', align: 'center', width: 14 },
      { header: 'شرح رویداد', key: 'documentType', align: 'right', width: 22 },
      { header: 'طرف‌حساب / جزئیات', key: 'contactAndNotes', align: 'right', width: 26 },
      { header: `وارده (${product.unit})`, key: 'inQuantity', align: 'left', format: 'decimal', width: 13 },
      { header: `فی وارده (${settings.currency})`, key: 'inUnitPrice', align: 'left', format: 'number', width: 15 },
      { header: `صادره (${product.unit})`, key: 'outQuantity', align: 'left', format: 'decimal', width: 13 },
      { header: `فی صادره (${settings.currency})`, key: 'outUnitPrice', align: 'left', format: 'number', width: 15 },
      { header: `مانده (${product.unit})`, key: 'remainingQuantity', align: 'left', format: 'decimal', width: 14 },
      { header: `ارزش مانده (${settings.currency})`, key: 'remainingValue', align: 'left', format: 'number', width: 18 },
    ];
    const rows = cardex.rows.map((r, i) => ({
      idx: i + 1,
      date: r.date,
      documentNumber: String(r.documentNumber),
      documentType: r.documentType,
      contactAndNotes: [r.contactName, r.notes].filter(Boolean).join(' — '),
      inQuantity: r.inQuantity,
      inUnitPrice: r.inUnitPrice,
      outQuantity: r.outQuantity,
      outUnitPrice: r.outUnitPrice,
      remainingQuantity: r.remainingQuantity,
      remainingValue: r.remainingValue,
    }));
    const totalsRow = {
      idx: '',
      date: '',
      documentNumber: '',
      documentType: 'جمع کل کاردکس',
      contactAndNotes: '',
      inQuantity: cardex.totalInQty,
      inUnitPrice: '',
      outQuantity: cardex.totalOutQty,
      outUnitPrice: '',
      remainingQuantity: cardex.currentStock,
      remainingValue: cardex.currentStockValue,
    };
    return { columns, rows, totalsRow };
  };

  const handleExportExcel = () => {
    const { columns, rows, totalsRow } = buildExportPayload();
    exportStructuredExcel(`کاردکس-کالا-${product.code}.xlsx`, [
      {
        sheetName: `کاردکس ${product.title}`,
        companyName: settings.companyName,
        reportTitle: `کاردکس مقداری و ریالی کالا — ${product.title}`,
        subtitle: `کد کالا: ${product.code} | واحد: ${product.unit}`,
        metaPairs: [
          { label: 'نام کالا', value: product.title },
          { label: 'کد کالا', value: product.code },
          { label: 'موجودی اول دوره', value: `${cardex.initialStock} ${product.unit}` },
          { label: 'موجودی فعلی', value: `${cardex.currentStock} ${product.unit}` },
        ],
        columns,
        rows,
        totalsRow,
        footerNote: `ارزش کل موجودی پایان دوره: ${formatCurrency(cardex.currentStockValue, settings.currency)}`,
      },
    ]);
  };

  const handleExportPdf = () => {
    const { columns, rows, totalsRow } = buildExportPayload();
    exportStructuredPdf({
      companyName: settings.companyName,
      reportTitle: `کاردکس مقداری و ریالی کالا — ${product.title}`,
      subtitle: `کد کالا: ${product.code} | واحد سنجش: ${product.unit}`,
      landscape: true,
      metaPairs: [
        { label: 'نام کالا', value: product.title },
        { label: 'گروه کالا', value: product.categoryTitle || 'عمومی' },
        { label: 'آخرین بهای خرید', value: formatCurrency(effectiveBuyPrice, settings.currency) },
        { label: 'قیمت فروش', value: formatCurrency(product.salePrice, settings.currency) },
      ],
      summaryCards: [
        { label: 'موجودی اول دوره', value: `${cardex.initialStock} ${product.unit}` },
        { label: 'وارده طی دوره', value: `${cardex.periodInQty} ${product.unit}`, tone: 'positive' },
        { label: 'صادره طی دوره', value: `${cardex.totalOutQty} ${product.unit}`, tone: 'negative' },
        { label: 'موجودی پایان دوره', value: `${cardex.currentStock} ${product.unit}`, tone: 'accent' },
      ],
      columns,
      rows,
      totalsRow,
      footerNote: `ارزش کل موجودی انبار: ${formatCurrency(cardex.currentStockValue, settings.currency)}`,
      signatures: ['انباردار مسئول (امضا و تاریخ)', 'امور مالی و حسابداری (مهر و امضا)'],
    });
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-6xl max-h-[100dvh] sm:max-h-[94dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Top Controls */}
        <div className="no-print px-3 py-2 sm:px-4 sm:py-3 border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 bg-[#FBFBF9] rounded-t-2xl shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-[#171717] text-sm">
                کاردکس ریالی و تعدادی کالا: {product.title} ({product.code})
              </h3>
              <span className="text-[11px] text-[#5C5C57]">
                گردش دقیق ورود، خروج، مرجوعی‌ها و مانده خط به خط انبار
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-xl text-xs font-semibold transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>خروجی اکسل (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              id="btn-print-product-cardex"
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>چاپ / PDF رسمی</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-[#EFEFEA] text-[#5C5C57] hover:text-[#171717] rounded-xl transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Cardex Area — Fit-to-Screen + 2-Finger Pinch-to-Zoom on Mobile */}
        <div className="p-2 sm:p-4 overflow-y-auto overflow-x-hidden print-page font-sans text-[#171717] space-y-3">
          <PinchZoomReportWrapper contentMinWidth={940} className="rounded-lg border border-[#E5E5DF] bg-white">
          <div className="border-2 border-[#171717] p-3.5 rounded-lg space-y-3 bg-white">
            {/* Header */}
            <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[#0F5C52] text-white rounded-lg flex items-center justify-center font-bold">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">{settings.companyName}</h2>
                  <p className="text-[11px] text-slate-600">سیستم انبارداری و کنترل موجودی کالا</p>
                </div>
              </div>

              <div className="text-center">
                <h1 className="text-base font-black text-slate-900 border-b border-slate-400 pb-0.5">
                  کاردکس مقداری و ریالی کالا
                </h1>
                <span className="text-[10px] text-slate-500">کنترل انبار و بهای تمام‌شده</span>
              </div>

              <div className="text-left text-xs space-y-1 font-mono">
                <div>کد کالا: <span className="font-bold">{product.code}</span></div>
                <div>تاریخ گزارش: <span className="font-bold">{new Date().toLocaleDateString('fa-IR')}</span></div>
              </div>
            </div>

            {/* Product Meta */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 bg-slate-50 p-2.5 rounded border border-slate-300 text-xs">
              <div>نام کالا: <strong>{product.title}</strong></div>
              <div>گروه کالا: <span>{product.categoryTitle || 'کالای عمومی'}</span></div>
              <div>واحد سنجش: <span>{product.unit}</span></div>
              <div>موجودی اول دوره: <span className="font-mono font-bold text-indigo-700">{cardex.initialStock} {product.unit}</span></div>
              <div>آخرین قیمت خرید: <span className="font-mono font-bold">{formatCurrency(effectiveBuyPrice, settings.currency)}</span></div>
              <div>قیمت مصوب فروش: <span className="font-mono">{formatCurrency(product.salePrice, settings.currency)}</span></div>
              <div>نقطه سفارش بحرانی: <span className="font-mono">{product.reorderPoint || 0} {product.unit}</span></div>
              {product.warehouseLocation && (
                <div>محل نگهداری در انبار: <span className="font-bold">{product.warehouseLocation}</span></div>
              )}
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded text-xs">
                <div className="text-indigo-800 font-semibold">موجودی اول دوره انبار</div>
                <div className="text-sm font-bold font-mono text-indigo-900 mt-1">
                  {cardex.initialStock} {product.unit}
                </div>
              </div>
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs">
                <div className="text-emerald-800 font-semibold">وارده طی دوره (خرید/برگشت)</div>
                <div className="text-sm font-bold font-mono text-emerald-900 mt-1">
                  {cardex.periodInQty} {product.unit}
                </div>
              </div>
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs">
                <div className="text-rose-800 font-semibold">صادره طی دوره (فروش/کسری)</div>
                <div className="text-sm font-bold font-mono text-rose-900 mt-1">
                  {cardex.totalOutQty} {product.unit}
                </div>
              </div>
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-xs">
                <div className="text-amber-800 font-semibold">موجودی پایان دوره در انبار</div>
                <div className="text-sm font-bold font-mono text-amber-950 mt-1">
                  {cardex.currentStock} {product.unit}
                </div>
              </div>
            </div>

            {/* Cardex Table */}
            <div>
              <table className="w-full text-right text-xs border border-slate-300">
                <thead className="bg-slate-200 text-slate-800 font-bold border-b border-slate-300">
                  <tr>
                    <th className="py-2 px-2 w-8 text-center border-l border-slate-300" rowSpan={2}>#</th>
                    <th className="py-2 px-2.5 w-24 border-l border-slate-300 font-mono" rowSpan={2}>تاریخ</th>
                    <th className="py-2 px-2.5 w-20 border-l border-slate-300 font-mono" rowSpan={2}>شماره مدرک</th>
                    <th className="py-2 px-3 border-l border-slate-300" rowSpan={2}>شرح رویداد و طرف حساب</th>
                    <th className="py-1 px-3 text-center border-l border-slate-300 bg-emerald-100" colSpan={2}>
                      وارده به انبار
                    </th>
                    <th className="py-1 px-3 text-center border-l border-slate-300 bg-rose-100" colSpan={2}>
                      صادره از انبار
                    </th>
                    <th className="py-1 px-3 text-center bg-slate-300" colSpan={2}>
                      موجودی در انبار
                    </th>
                  </tr>
                  <tr>
                    <th className="py-1 px-2 text-center border-l border-slate-300 w-16">تعداد</th>
                    <th className="py-1 px-2 text-left border-l border-slate-300 w-24">مبلغ واحد</th>
                    <th className="py-1 px-2 text-center border-l border-slate-300 w-16">تعداد</th>
                    <th className="py-1 px-2 text-left border-l border-slate-300 w-24">مبلغ واحد</th>
                    <th className="py-1 px-2 text-center border-l border-slate-300 w-16">تعداد</th>
                    <th className="py-1 px-2 text-left w-28">ارزش کل ({settings.currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {cardex.rows.map((row, idx) => (
                    <tr key={idx} className={row.id === 'init-stock' ? 'bg-indigo-50/50 font-semibold' : 'hover:bg-slate-50'}>
                      <td className="py-2 px-2 text-center border-l border-slate-200 font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2.5 border-l border-slate-200 font-mono text-slate-600">{row.date}</td>
                      <td className="py-2 px-2.5 border-l border-slate-200 font-mono font-semibold text-slate-800">
                        {row.documentNumber}
                      </td>
                      <td className="py-2 px-3 border-l border-slate-200 font-medium text-slate-900">
                        <div>
                          {row.documentType} {row.contactName ? `(${row.contactName})` : ''}
                        </div>
                        {row.notes && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{row.notes}</div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center border-l border-slate-200 font-mono font-bold text-emerald-700">
                        {row.inQuantity > 0 ? row.inQuantity : '-'}
                      </td>
                      <td className="py-2 px-2 text-left border-l border-slate-200 font-mono text-slate-700">
                        {row.inUnitPrice > 0 ? row.inUnitPrice.toLocaleString() : '-'}
                      </td>
                      <td className="py-2 px-2 text-center border-l border-slate-200 font-mono font-bold text-rose-700">
                        {row.outQuantity > 0 ? row.outQuantity : '-'}
                      </td>
                      <td className="py-2 px-2 text-left border-l border-slate-200 font-mono text-slate-700">
                        {row.outUnitPrice > 0 ? row.outUnitPrice.toLocaleString() : '-'}
                      </td>
                      <td className="py-2 px-2 text-center border-l border-slate-200 font-mono font-black text-slate-900 bg-slate-50">
                        {row.remainingQuantity}
                      </td>
                      <td className="py-2 px-2 text-left font-mono font-bold text-slate-900 bg-slate-50">
                        {row.remainingValue.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-400">
                  <tr>
                    <td colSpan={4} className="py-2 px-3 border-l border-slate-300 text-right">
                      مجموع کل (شامل موجودی اول دوره و وارده):
                    </td>
                    <td className="py-2 px-2 text-center border-l border-slate-300 font-mono text-emerald-900">
                      {cardex.totalInQty}
                    </td>
                    <td className="py-2 px-2 border-l border-slate-300"></td>
                    <td className="py-2 px-2 text-center border-l border-slate-300 font-mono text-rose-900">
                      {cardex.totalOutQty}
                    </td>
                    <td className="py-2 px-2 border-l border-slate-300"></td>
                    <td className="py-2 px-2 text-center border-l border-slate-300 font-mono text-slate-900 font-black">
                      {cardex.currentStock}
                    </td>
                    <td className="py-2 px-2 text-left font-mono text-slate-900 font-black">
                      {cardex.currentStockValue.toLocaleString()}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Signatures */}
            <div className="grid grid-cols-2 gap-8 pt-6 text-center text-xs font-semibold text-slate-700">
              <div>انباردار مسئول (امضا و تاریخ)</div>
              <div>امور مالی و حسابداری (مهر و امضا)</div>
            </div>
          </div>
          </PinchZoomReportWrapper>
        </div>
      </div>
    </div>
  );
};
