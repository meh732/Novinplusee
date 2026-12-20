import React, { useMemo, useState } from 'react';
import { Product } from '../../types/accounting';
import { useAccounting } from '../../context/AccountingContext';
import {
  calculateProductCardex,
  calculateWarehouseItemCardex,
  type WarehouseCardexMovementKind,
} from '../../utils/financialCalculations';
import { formatCurrency } from '../../utils/dateUtils';
import {
  exportStructuredExcel,
  exportStructuredPdf,
  printStructuredReport,
  type ExportColumn,
  type PdfReportDefinition,
} from '../../utils/reportExportUtils';
import { PinchZoomReportWrapper } from '../common/PinchZoomReportWrapper';
import {
  Printer,
  X,
  Package,
  Building2,
  FileSpreadsheet,
  Download,
  Warehouse as WarehouseIcon,
  ReceiptText,
  Info,
  Search,
} from 'lucide-react';

interface ProductCardexModalProps {
  product: Product;
  onClose: () => void;
}

const fmtQty = (n: number) =>
  Number.isInteger(n)
    ? n.toLocaleString('en-US')
    : Number(n.toFixed(2)).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

const getKindBadgeClass = (kind: WarehouseCardexMovementKind): string => {
  switch (kind) {
    case 'opening':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'receipt_in':
    case 'direct_in':
    case 'return_in':
    case 'adjustment_in':
      return 'bg-[#ECF5F3] text-[#0F5C52] border-[#C6E2DC]';
    case 'transfer_in':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'transfer_out':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'dispatch_out':
    case 'direct_out':
    case 'return_out':
    case 'adjustment_out':
      return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
    default:
      return 'bg-[#F7F7F5] text-[#5C5C57] border-[#E5E5DF]';
  }
};

export const ProductCardexModal: React.FC<ProductCardexModalProps> = ({ product: propProduct, onClose }) => {
  const {
    products,
    invoices,
    warehouses,
    fabricLabels,
    dispatchOrders,
    warehouseReceipts,
    warehouseTransfers,
    settings,
  } = useAccounting();

  const [tab, setTab] = useState<'warehouse' | 'financial'>('warehouse');
  const [searchQuery, setSearchQuery] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const product = products.find((p) => p.id === propProduct.id) || propProduct;

  const whCardex = useMemo(
    () =>
      calculateWarehouseItemCardex(
        product,
        warehouses,
        invoices,
        fabricLabels,
        dispatchOrders,
        warehouseReceipts,
        warehouseTransfers,
        { search: searchQuery }
      ),
    [
      product,
      warehouses,
      invoices,
      fabricLabels,
      dispatchOrders,
      warehouseReceipts,
      warehouseTransfers,
      searchQuery,
    ]
  );

  const finCardex = useMemo(
    () => calculateProductCardex(product, invoices),
    [product, invoices]
  );

  const effectiveBuyPrice = finCardex.effectiveBuyPrice || product.buyPrice || 0;
  const hasDirectUnlinked = whCardex.rows.some((r) => r.kind === 'direct_in' || r.kind === 'direct_out');

  const buildWarehousePayload = () => {
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
      { header: 'نوع حرکت انبار', key: 'movementLabel', align: 'right', width: 22 },
      { header: 'کد ارجاع', key: 'referenceCode', align: 'center', width: 15 },
      { header: 'شماره مدرک / QR', key: 'documentRef', align: 'center', width: 20 },
      { header: 'انبار / زیرانبار', key: 'warehousePath', align: 'right', width: 18 },
      { header: 'بسته‌بندی', key: 'packageSummary', align: 'center', width: 14 },
      { header: 'طرف‌حساب / مسیر', key: 'counterparty', align: 'right', width: 18 },
      { header: `وارده (${product.unit})`, key: 'inQty', align: 'left', format: 'decimal', width: 13 },
      { header: `صادره (${product.unit})`, key: 'outQty', align: 'left', format: 'decimal', width: 13 },
      { header: `مانده (${product.unit})`, key: 'runningBalance', align: 'left', format: 'decimal', width: 14 },
    ];
    const rows = whCardex.rows.map((r, i) => ({
      idx: i + 1,
      date: r.date,
      movementLabel: r.movementLabel,
      referenceCode: r.referenceCode || '-',
      documentRef: r.documentRef,
      warehousePath: r.warehousePath,
      packageSummary: r.packageSummary,
      counterparty: r.counterparty,
      inQty: r.inQty,
      outQty: r.outQty,
      runningBalance: r.runningBalance,
    }));
    const totalsRow = {
      idx: '',
      date: '',
      movementLabel: 'جمع کل گردش فیزیکی انبار',
      referenceCode: '',
      documentRef: '',
      warehousePath: '',
      packageSummary: '',
      counterparty: '',
      inQty: whCardex.initialStock + whCardex.totalInQty,
      outQty: whCardex.totalOutQty,
      runningBalance: whCardex.currentBalance,
    };
    return { columns, rows, totalsRow };
  };

  const buildFinancialPayload = () => {
    const columns: ExportColumn[] = [
      { header: 'ردیف', key: 'idx', align: 'center', format: 'number', width: 7 },
      { header: 'تاریخ', key: 'date', align: 'center', width: 13 },
      { header: 'شماره مدرک', key: 'documentNumber', align: 'center', width: 14 },
      { header: 'شرح رویداد', key: 'documentType', align: 'right', width: 22 },
      { header: 'طرف‌حساب / جزئیات', key: 'contactAndNotes', align: 'right', width: 24 },
      { header: `وارده (${product.unit})`, key: 'inQuantity', align: 'left', format: 'decimal', width: 13 },
      { header: `فی وارده (${settings.currency})`, key: 'inUnitPrice', align: 'left', format: 'number', width: 15 },
      { header: `صادره (${product.unit})`, key: 'outQuantity', align: 'left', format: 'decimal', width: 13 },
      { header: `فی صادره (${settings.currency})`, key: 'outUnitPrice', align: 'left', format: 'number', width: 15 },
      { header: `مانده (${product.unit})`, key: 'remainingQuantity', align: 'left', format: 'decimal', width: 14 },
      { header: `ارزش مانده (${settings.currency})`, key: 'remainingValue', align: 'left', format: 'number', width: 18 },
    ];
    const rows = finCardex.rows.map((r, i) => ({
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
      inQuantity: finCardex.totalInQty,
      inUnitPrice: '',
      outQuantity: finCardex.totalOutQty,
      outUnitPrice: '',
      remainingQuantity: finCardex.currentStock,
      remainingValue: finCardex.currentStockValue,
    };
    return { columns, rows, totalsRow };
  };

  const buildPdfDef = (): PdfReportDefinition => {
    if (tab === 'warehouse') {
      const { columns, rows, totalsRow } = buildWarehousePayload();
      return {
        companyName: settings.companyName,
        reportTitle: `کاردکس فیزیکی انبار — ${product.title}`,
        subtitle: `کد کالا: ${product.code} | واحد سنجش: ${product.unit}`,
        fileName: `کاردکس-انبار-${product.code}.pdf`,
        landscape: true,
        metaPairs: [
          { label: 'نام کالا', value: product.title },
          { label: 'کد کالا', value: product.code },
          { label: 'گروه کالا', value: product.categoryTitle || 'عمومی' },
          { label: 'لیبل فعال در انبار', value: `${whCardex.inStockLabelsCount} طاقه (${fmtQty(whCardex.inStockLabelsWeight)} ${product.unit})` },
        ],
        summaryCards: [
          { label: 'موجودی اول دوره', value: `${fmtQty(whCardex.initialStock)} ${product.unit}` },
          { label: 'وارده طی دوره', value: `${fmtQty(whCardex.totalInQty)} ${product.unit}`, tone: 'positive' },
          { label: 'صادره طی دوره', value: `${fmtQty(whCardex.totalOutQty)} ${product.unit}`, tone: 'negative' },
          { label: 'مانده فعلی انبار', value: `${fmtQty(whCardex.currentBalance)} ${product.unit}`, tone: 'accent' },
        ],
        columns,
        rows,
        totalsRow,
        footerNote: `موجودی دارای لیبل QR فعال: ${whCardex.inStockLabelsCount} عدد (${fmtQty(whCardex.inStockLabelsWeight)} ${product.unit})`,
        signatures: ['انباردار مسئول (امضا و تاریخ)', 'سرپرست انبار (مهر و امضا)'],
      };
    }

    const { columns, rows, totalsRow } = buildFinancialPayload();
    return {
      companyName: settings.companyName,
      reportTitle: `کاردکس مقداری و ریالی کالا — ${product.title}`,
      subtitle: `کد کالا: ${product.code} | واحد سنجش: ${product.unit}`,
      fileName: `کاردکس-ریالی-${product.code}.pdf`,
      landscape: true,
      metaPairs: [
        { label: 'نام کالا', value: product.title },
        { label: 'گروه کالا', value: product.categoryTitle || 'عمومی' },
        { label: 'آخرین بهای خرید', value: formatCurrency(effectiveBuyPrice, settings.currency) },
        { label: 'قیمت فروش', value: formatCurrency(product.salePrice, settings.currency) },
      ],
      summaryCards: [
        { label: 'موجودی اول دوره', value: `${fmtQty(finCardex.initialStock)} ${product.unit}` },
        { label: 'وارده طی دوره', value: `${fmtQty(finCardex.periodInQty)} ${product.unit}`, tone: 'positive' },
        { label: 'صادره طی دوره', value: `${fmtQty(finCardex.totalOutQty)} ${product.unit}`, tone: 'negative' },
        { label: 'موجودی پایان دوره', value: `${fmtQty(finCardex.currentStock)} ${product.unit}`, tone: 'accent' },
      ],
      columns,
      rows,
      totalsRow,
      footerNote: `ارزش کل موجودی انبار: ${formatCurrency(finCardex.currentStockValue, settings.currency)}`,
      signatures: ['انباردار مسئول (امضا و تاریخ)', 'امور مالی و حسابداری (مهر و امضا)'],
    };
  };

  const handleExportExcel = () => {
    if (tab === 'warehouse') {
      const { columns, rows, totalsRow } = buildWarehousePayload();
      void exportStructuredExcel(`کاردکس-انبار-${product.code}.xlsx`, [
        {
          sheetName: `کاردکس انبار ${product.title}`,
          companyName: settings.companyName,
          reportTitle: `کاردکس فیزیکی انبار — ${product.title}`,
          subtitle: `کد کالا: ${product.code} | واحد: ${product.unit}`,
          metaPairs: [
            { label: 'نام کالا', value: product.title },
            { label: 'کد کالا', value: product.code },
            { label: 'موجودی اول دوره', value: `${fmtQty(whCardex.initialStock)} ${product.unit}` },
            { label: 'مانده فعلی انبار', value: `${fmtQty(whCardex.currentBalance)} ${product.unit}` },
          ],
          columns,
          rows,
          totalsRow,
          footerNote: `تعداد لیبل فعال QR در انبار: ${whCardex.inStockLabelsCount} طاقه (${fmtQty(whCardex.inStockLabelsWeight)} ${product.unit})`,
        },
      ]);
    } else {
      const { columns, rows, totalsRow } = buildFinancialPayload();
      void exportStructuredExcel(`کاردکس-ریالی-${product.code}.xlsx`, [
        {
          sheetName: `کاردکس ریالی ${product.title}`,
          companyName: settings.companyName,
          reportTitle: `کاردکس مقداری و ریالی کالا — ${product.title}`,
          subtitle: `کد کالا: ${product.code} | واحد: ${product.unit}`,
          metaPairs: [
            { label: 'نام کالا', value: product.title },
            { label: 'کد کالا', value: product.code },
            { label: 'موجودی اول دوره', value: `${fmtQty(finCardex.initialStock)} ${product.unit}` },
            { label: 'موجودی فعلی', value: `${fmtQty(finCardex.currentStock)} ${product.unit}` },
          ],
          columns,
          rows,
          totalsRow,
          footerNote: `ارزش کل موجودی پایان دوره: ${formatCurrency(finCardex.currentStockValue, settings.currency)}`,
        },
      ]);
    }
  };

  const handleDownloadPdf = async () => {
    setIsExportingPdf(true);
    try {
      await exportStructuredPdf(buildPdfDef());
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrint = () => {
    printStructuredReport(buildPdfDef());
  };

  return (
    <div className="fixed inset-0 bg-[#171717]/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-3 z-50 overflow-hidden">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-6xl max-h-[100dvh] sm:max-h-[94dvh] flex flex-col border border-[#E5E5DF] overflow-hidden">
        {/* Top Controls */}
        <div className="no-print px-3 py-2.5 sm:px-4 sm:py-3 border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 bg-[#FBFBF9] rounded-t-2xl shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ECF5F3] border border-[#C6E2DC] text-[#0F5C52] flex items-center justify-center shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-[#171717] text-sm">
                کاردکس کالا: {product.title} ({product.code})
              </h3>
              <span className="text-[11px] text-[#5C5C57]">
                تاریخچه دقیق ورود، خروج، انتقال، کد ارجاع و مانده لحظه‌ای انبار
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C52] hover:bg-[#0B463E] text-white rounded-xl text-xs font-semibold transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>اکسل (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#ECF5F3] text-[#0F5C52] border border-[#C6E2DC] rounded-xl text-xs font-semibold transition disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? 'در حال ساخت...' : 'دانلود PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              id="btn-print-product-cardex"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#F2F2EE] text-[#171717] border border-[#D4D4CC] rounded-xl text-xs font-semibold transition"
            >
              <Printer className="w-3.5 h-3.5 text-[#5C5C57]" />
              <span>چاپ</span>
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

        {/* Mode Switch + Quick Search by Reference Code / QR */}
        <div className="no-print px-3 sm:px-4 py-2 border-b border-[#EFEFEA] bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center p-0.5 bg-[#EFEFEA] rounded-lg gap-0.5">
            <button
              type="button"
              onClick={() => setTab('warehouse')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition ${
                tab === 'warehouse'
                  ? 'bg-white text-[#0F5C52] shadow-2xs ring-1 ring-black/5'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <WarehouseIcon className="w-3.5 h-3.5" />
              <span>کاردکس انبار (ورود و خروج)</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('financial')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition ${
                tab === 'financial'
                  ? 'bg-white text-[#0F5C52] shadow-2xs ring-1 ring-black/5'
                  : 'text-[#5C5C57] hover:text-[#171717]'
              }`}
            >
              <ReceiptText className="w-3.5 h-3.5" />
              <span>کاردکس ریالی (مالی و فاکتورها)</span>
            </button>
          </div>

          {tab === 'warehouse' && (
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#8A8A82] absolute right-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجو با کد ارجاع، بارکد QR، رسید..."
                className="w-full pr-8 pl-2.5 py-1.5 text-xs bg-[#FBFBF9] border border-[#D4D4CC] focus:border-[#0F5C52] rounded-lg outline-none"
              />
            </div>
          )}
        </div>

        {/* Printable Cardex Area */}
        <div className="p-2 sm:p-4 overflow-y-auto overflow-x-hidden print-page font-sans text-[#171717] space-y-3">
          {/* Calm Contextual Explanation when stock is 0 or direct unlinked invoices exist */}
          {whCardex.currentBalance === 0 && whCardex.initialStock + whCardex.totalInQty > 0 && whCardex.totalOutQty > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-[#C6E2DC] bg-[#ECF5F3] px-3 py-2 text-xs text-[#0B463E]">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0F5C52]" />
              <span>
                موجودی فعلی این کالا <strong>۰ {product.unit}</strong> است چون مجموع ورود/اول دوره (
                <strong className="font-mono">{fmtQty(whCardex.initialStock + whCardex.totalInQty)} {product.unit}</strong>)
                با مجموع خروج (<strong className="font-mono">{fmtQty(whCardex.totalOutQty)} {product.unit}</strong>) برابر بوده است.
              </span>
            </div>
          )}

          {tab === 'warehouse' && hasDirectUnlinked && (
            <div className="flex items-start gap-2 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] px-3 py-2 text-[11px] text-[#5C5C57]">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#8A8A82]" />
              <span>
                ردیف‌های با برچسب «ورود/خروج مستقیم به انبار» از فاکتور بدون رسید باسکول یا حواله خروج ثبت شده‌اند و لیبل QR فعال ندارند.
              </span>
            </div>
          )}

          <PinchZoomReportWrapper contentMinWidth={940} className="rounded-xl border border-[#E5E5DF] bg-white">
            <div className="border-2 border-[#0F5C52] rounded-xl overflow-hidden bg-white">
              {/* Branded Banner Header */}
              <div className="flex items-center justify-between bg-[#0F5C52] text-white px-4 py-3 gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-white/15 rounded-lg flex items-center justify-center font-bold">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-black">{settings.companyName}</h2>
                    <p className="text-[10.5px] text-white/85">سامانه یکپارچه حسابداری و انبارداری</p>
                  </div>
                </div>

                <div className="text-center">
                  <h1 className="text-sm sm:text-base font-black">
                    {tab === 'warehouse' ? 'کاردکس فیزیکی انبار (ورود و خروج)' : 'کاردکس مقداری و ریالی کالا'}
                  </h1>
                  <span className="text-[10px] text-white/85">
                    {tab === 'warehouse' ? 'تاریخچه واقعی رسید، انتقال، خروج و کد ارجاع' : 'گردش ریالی و بهای تمام‌شده میانگین'}
                  </span>
                </div>

                <div className="text-left text-[11px] space-y-0.5 font-mono">
                  <div>کد کالا: <span className="font-bold">{product.code}</span></div>
                  <div>تاریخ: <span className="font-bold">{new Date().toLocaleDateString('fa-IR')}</span></div>
                </div>
              </div>

              <div className="p-3.5 space-y-3">
                {/* Product Meta */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 bg-[#FBFBF9] p-2.5 rounded-lg border border-[#E5E5DF] text-xs">
                  <div>نام کالا: <strong>{product.title}</strong></div>
                  <div>گروه کالا: <span>{product.categoryTitle || 'کالای عمومی'}</span></div>
                  <div>واحد سنجش: <span>{product.unit}</span></div>
                  <div>
                    موجودی دارای لیبل QR:{' '}
                    <span className="font-mono font-bold text-[#0F5C52]">
                      {whCardex.inStockLabelsCount} طاقه ({fmtQty(whCardex.inStockLabelsWeight)} {product.unit})
                    </span>
                  </div>
                  {tab === 'financial' && (
                    <>
                      <div>آخرین قیمت خرید: <span className="font-mono font-bold">{formatCurrency(effectiveBuyPrice, settings.currency)}</span></div>
                      <div>قیمت مصوب فروش: <span className="font-mono">{formatCurrency(product.salePrice, settings.currency)}</span></div>
                      <div>نقطه سفارش بحرانی: <span className="font-mono">{product.reorderPoint || 0} {product.unit}</span></div>
                      <div>ارزش فعلی انبار: <span className="font-mono font-bold text-[#0F5C52]">{formatCurrency(finCardex.currentStockValue, settings.currency)}</span></div>
                    </>
                  )}
                </div>

                {/* Summary Strip */}
                {tab === 'warehouse' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                      <div className="text-slate-600 font-semibold">موجودی اول دوره</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-1">
                        {fmtQty(whCardex.initialStock)} {product.unit}
                      </div>
                    </div>
                    <div className="p-2.5 bg-[#ECF5F3] border border-[#C6E2DC] rounded-lg text-xs">
                      <div className="text-[#0F5C52] font-semibold">وارده طی دوره</div>
                      <div className="text-sm font-bold font-mono text-[#0B463E] mt-1">
                        +{fmtQty(whCardex.totalInQty)} {product.unit}
                      </div>
                    </div>
                    <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs">
                      <div className="text-[#B91C1C] font-semibold">صادره طی دوره</div>
                      <div className="text-sm font-bold font-mono text-[#B91C1C] mt-1">
                        -{fmtQty(whCardex.totalOutQty)} {product.unit}
                      </div>
                    </div>
                    <div className="p-2.5 bg-[#FBFBF9] border border-[#0F5C52]/40 rounded-lg text-xs">
                      <div className="text-[#0B463E] font-semibold">مانده فعلی انبار</div>
                      <div className="text-sm font-black font-mono text-[#0F5C52] mt-1">
                        {fmtQty(whCardex.currentBalance)} {product.unit}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                      <div className="text-slate-600 font-semibold">موجودی اول دوره انبار</div>
                      <div className="text-sm font-bold font-mono text-slate-900 mt-1">
                        {fmtQty(finCardex.initialStock)} {product.unit}
                      </div>
                    </div>
                    <div className="p-2.5 bg-[#ECF5F3] border border-[#C6E2DC] rounded-lg text-xs">
                      <div className="text-[#0F5C52] font-semibold">وارده طی دوره (خرید/برگشت)</div>
                      <div className="text-sm font-bold font-mono text-[#0B463E] mt-1">
                        {fmtQty(finCardex.periodInQty)} {product.unit}
                      </div>
                    </div>
                    <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs">
                      <div className="text-[#B91C1C] font-semibold">صادره طی دوره (فروش/کسری)</div>
                      <div className="text-sm font-bold font-mono text-[#B91C1C] mt-1">
                        {fmtQty(finCardex.totalOutQty)} {product.unit}
                      </div>
                    </div>
                    <div className="p-2.5 bg-[#FBFBF9] border border-[#0F5C52]/40 rounded-lg text-xs">
                      <div className="text-[#0B463E] font-semibold">موجودی پایان دوره</div>
                      <div className="text-sm font-black font-mono text-[#0F5C52] mt-1">
                        {fmtQty(finCardex.currentStock)} {product.unit}
                      </div>
                    </div>
                  </div>
                )}

                {/* Tables */}
                {tab === 'warehouse' ? (
                  <table className="w-full text-right text-xs border border-[#C6E2DC]">
                    <thead className="bg-[#0B463E] text-white font-bold">
                      <tr>
                        <th className="py-2 px-2 w-8 text-center border-l border-[#1E6E63]">#</th>
                        <th className="py-2 px-2.5 w-24 border-l border-[#1E6E63]">تاریخ</th>
                        <th className="py-2 px-2.5 border-l border-[#1E6E63]">نوع حرکت انبار</th>
                        <th className="py-2 px-2 text-center border-l border-[#1E6E63] w-28">کد ارجاع</th>
                        <th className="py-2 px-2.5 border-l border-[#1E6E63]">شماره مدرک / QR</th>
                        <th className="py-2 px-2.5 border-l border-[#1E6E63]">انبار</th>
                        <th className="py-2 px-2.5 border-l border-[#1E6E63]">طرف‌حساب / مسیر</th>
                        <th className="py-2 px-2 text-center border-l border-[#1E6E63] w-20 bg-[#0F5C52]">وارده</th>
                        <th className="py-2 px-2 text-center border-l border-[#1E6E63] w-20 bg-[#7F1D1D]">صادره</th>
                        <th className="py-2 px-2 text-center w-24">مانده</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5DF]">
                      {whCardex.rows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-[#8A8A82]">
                            هیچ گردشی مطابق جستجوی شما ثبت نشده است.
                          </td>
                        </tr>
                      ) : (
                        whCardex.rows.map((row, idx) => (
                          <tr key={row.id} className={idx % 2 === 1 ? 'bg-[#F7F8F7]' : 'bg-white'}>
                            <td className="py-2 px-2 text-center border-l border-[#E5E5DF] font-mono text-[#8A8A82]">{idx + 1}</td>
                            <td className="py-2 px-2.5 border-l border-[#E5E5DF] font-mono text-[#5C5C57] whitespace-nowrap">{row.date}</td>
                            <td className="py-2 px-2.5 border-l border-[#E5E5DF]">
                              <span className={`inline-block px-2 py-0.5 rounded-md border text-[10.5px] font-bold ${getKindBadgeClass(row.kind)}`}>
                                {row.movementLabel}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center border-l border-[#E5E5DF] font-mono text-[11px] font-bold text-[#0F5C52]" dir="ltr">
                              {row.referenceCode || '-'}
                            </td>
                            <td className="py-2 px-2.5 border-l border-[#E5E5DF] font-mono text-[11px] text-[#171717]">
                              {row.documentRef}
                            </td>
                            <td className="py-2 px-2.5 border-l border-[#E5E5DF] text-[11px] text-[#5C5C57]">
                              {row.warehousePath}
                            </td>
                            <td className="py-2 px-2.5 border-l border-[#E5E5DF] text-[11px] text-[#171717]">
                              <div>{row.counterparty}</div>
                              {row.notes && <div className="text-[10px] text-[#8A8A82] mt-0.5">{row.notes}</div>}
                            </td>
                            <td className="py-2 px-2 text-center border-l border-[#E5E5DF] font-mono font-bold text-[#0F5C52] bg-[#ECF5F3]/50">
                              {row.inQty > 0 ? `+${fmtQty(row.inQty)}` : '-'}
                            </td>
                            <td className="py-2 px-2 text-center border-l border-[#E5E5DF] font-mono font-bold text-[#B91C1C] bg-[#FEF2F2]/50">
                              {row.outQty > 0 ? `-${fmtQty(row.outQty)}` : '-'}
                            </td>
                            <td className={`py-2 px-2 text-center font-mono font-black ${row.runningBalance < 0 ? 'text-[#B91C1C] bg-[#FEF2F2]' : 'text-[#171717] bg-[#FBFBF9]'}`}>
                              {fmtQty(row.runningBalance)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot className="bg-[#ECF5F3] text-[#0B463E] font-bold border-t-2 border-[#0F5C52]">
                      <tr>
                        <td colSpan={7} className="py-2 px-3 border-l border-[#C6E2DC] text-right">
                          جمع کل گردش فیزیکی (شامل اول دوره):
                        </td>
                        <td className="py-2 px-2 text-center border-l border-[#C6E2DC] font-mono">
                          +{fmtQty(whCardex.initialStock + whCardex.totalInQty)}
                        </td>
                        <td className="py-2 px-2 text-center border-l border-[#C6E2DC] font-mono text-[#B91C1C]">
                          -{fmtQty(whCardex.totalOutQty)}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-black">
                          {fmtQty(whCardex.currentBalance)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                ) : (
                  <table className="w-full text-right text-xs border border-[#C6E2DC]">
                    <thead className="bg-[#0B463E] text-white font-bold">
                      <tr>
                        <th className="py-2 px-2 w-8 text-center border-l border-[#1E6E63]" rowSpan={2}>#</th>
                        <th className="py-2 px-2.5 w-24 border-l border-[#1E6E63]" rowSpan={2}>تاریخ</th>
                        <th className="py-2 px-2.5 w-20 border-l border-[#1E6E63]" rowSpan={2}>شماره مدرک</th>
                        <th className="py-2 px-3 border-l border-[#1E6E63]" rowSpan={2}>شرح رویداد و طرف‌حساب</th>
                        <th className="py-1 px-3 text-center border-l border-[#1E6E63] bg-[#0F5C52]" colSpan={2}>
                          وارده به انبار
                        </th>
                        <th className="py-1 px-3 text-center border-l border-[#1E6E63] bg-[#7F1D1D]" colSpan={2}>
                          صادره از انبار
                        </th>
                        <th className="py-1 px-3 text-center bg-[#0B463E]" colSpan={2}>
                          موجودی در انبار
                        </th>
                      </tr>
                      <tr>
                        <th className="py-1 px-2 text-center border-l border-[#1E6E63] w-16 bg-[#0F5C52]">تعداد</th>
                        <th className="py-1 px-2 text-left border-l border-[#1E6E63] w-24 bg-[#0F5C52]">مبلغ واحد</th>
                        <th className="py-1 px-2 text-center border-l border-[#1E6E63] w-16 bg-[#7F1D1D]">تعداد</th>
                        <th className="py-1 px-2 text-left border-l border-[#1E6E63] w-24 bg-[#7F1D1D]">مبلغ واحد</th>
                        <th className="py-1 px-2 text-center border-l border-[#1E6E63] w-16">تعداد</th>
                        <th className="py-1 px-2 text-left w-28">ارزش کل ({settings.currency})</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E5DF]">
                      {finCardex.rows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-[#8A8A82]">
                            گردش مالی یا فاکتوری برای این کالا ثبت نشده است.
                          </td>
                        </tr>
                      ) : (
                        finCardex.rows.map((row, idx) => (
                          <tr key={row.id} className={row.id === 'init-stock' ? 'bg-slate-50 font-semibold' : idx % 2 === 1 ? 'bg-[#F7F8F7]' : 'bg-white'}>
                            <td className="py-2 px-2 text-center border-l border-[#E5E5DF] font-mono text-[#8A8A82]">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-2.5 border-l border-[#E5E5DF] font-mono text-[#5C5C57]">{row.date}</td>
                            <td className="py-2 px-2.5 border-l border-[#E5E5DF] font-mono font-semibold text-[#171717]">
                              {row.documentNumber}
                            </td>
                            <td className="py-2 px-3 border-l border-[#E5E5DF] font-medium text-[#171717]">
                              <div>
                                {row.documentType} {row.contactName ? `(${row.contactName})` : ''}
                              </div>
                              {row.notes && (
                                <div className="text-[10px] text-[#8A8A82] mt-0.5">{row.notes}</div>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center border-l border-[#E5E5DF] font-mono font-bold text-[#0F5C52] bg-[#ECF5F3]/50">
                              {row.inQuantity > 0 ? fmtQty(row.inQuantity) : '-'}
                            </td>
                            <td className="py-2 px-2 text-left border-l border-[#E5E5DF] font-mono text-[#5C5C57]">
                              {row.inUnitPrice > 0 ? row.inUnitPrice.toLocaleString() : '-'}
                            </td>
                            <td className="py-2 px-2 text-center border-l border-[#E5E5DF] font-mono font-bold text-[#B91C1C] bg-[#FEF2F2]/50">
                              {row.outQuantity > 0 ? fmtQty(row.outQuantity) : '-'}
                            </td>
                            <td className="py-2 px-2 text-left border-l border-[#E5E5DF] font-mono text-[#5C5C57]">
                              {row.outUnitPrice > 0 ? row.outUnitPrice.toLocaleString() : '-'}
                            </td>
                            <td className={`py-2 px-2 text-center border-l border-[#E5E5DF] font-mono font-black ${row.remainingQuantity < 0 ? 'text-[#B91C1C] bg-[#FEF2F2]' : 'text-[#171717] bg-[#FBFBF9]'}`}>
                              {fmtQty(row.remainingQuantity)}
                            </td>
                            <td className="py-2 px-2 text-left font-mono font-bold text-[#171717] bg-[#FBFBF9]">
                              {row.remainingValue.toLocaleString()}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot className="bg-[#ECF5F3] text-[#0B463E] font-bold border-t-2 border-[#0F5C52]">
                      <tr>
                        <td colSpan={4} className="py-2 px-3 border-l border-[#C6E2DC] text-right">
                          مجموع کل (شامل موجودی اول دوره و وارده):
                        </td>
                        <td className="py-2 px-2 text-center border-l border-[#C6E2DC] font-mono">
                          {fmtQty(finCardex.totalInQty)}
                        </td>
                        <td className="py-2 px-2 border-l border-[#C6E2DC]"></td>
                        <td className="py-2 px-2 text-center border-l border-[#C6E2DC] font-mono text-[#B91C1C]">
                          {fmtQty(finCardex.totalOutQty)}
                        </td>
                        <td className="py-2 px-2 border-l border-[#C6E2DC]"></td>
                        <td className="py-2 px-2 text-center border-l border-[#C6E2DC] font-mono font-black">
                          {fmtQty(finCardex.currentStock)}
                        </td>
                        <td className="py-2 px-2 text-left font-mono font-black">
                          {finCardex.currentStockValue.toLocaleString()}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                )}

                {/* Signatures */}
                <div className="grid grid-cols-2 gap-8 pt-6 border-t border-dashed border-[#D4D4CC] text-center text-xs font-semibold text-[#5C5C57]">
                  <div>انباردار مسئول (امضا و تاریخ)</div>
                  <div>{tab === 'warehouse' ? 'سرپرست انبار (مهر و امضا)' : 'امور مالی و حسابداری (مهر و امضا)'}</div>
                </div>
              </div>
            </div>
          </PinchZoomReportWrapper>
        </div>
      </div>
    </div>
  );
};
